import { spawnSync } from "node:child_process";
import { accessSync, constants, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { PLUGIN_ROOT, VAULT_ROOT } from "../../lib/config.ts";

export type ClaudeCall = {
	agent: string;
	prompt: string;
	model: "sonnet" | "opus";
	maxTurns: number;
	tools: string[];
	allowed: string[];
	schema?: object;
	timeoutSec: number;
};

export type ClaudeResult = {
	ok: boolean;
	answer: unknown | null;
	turns: number;
	tokens: number;
	usd: number;
	denials: string[];
	said?: string;
	reason?: string;
};

const fail = (reason: string): ClaudeResult => ({ ok: false, answer: null, turns: 0, tokens: 0, usd: 0, denials: [], reason });

function agentBody(agent: string): string {
	const dir = process.env["DT_AGENTS_DIR"] ?? join(PLUGIN_ROOT, "agents");
	const text = readFileSync(join(dir, `${agent}.md`), "utf-8");
	const m = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
	return (m ? text.slice(m[0].length) : text)
		.trim()
		.replaceAll("${CLAUDE_PLUGIN_ROOT}", PLUGIN_ROOT)
		.replaceAll("${user_config.vault_path}", VAULT_ROOT);
}

const isExecutable = (p: string): boolean => {
	try {
		accessSync(p, constants.X_OK);
		return statSync(p).isFile();
	} catch {
		return false;
	}
};

export function claudeBin(): string | null {
	const pinned = process.env["DT_CLAUDE_BIN"];
	if (pinned) return pinned;
	for (const dir of (process.env["PATH"] ?? "").split(delimiter)) {
		if (dir && isExecutable(join(dir, "claude"))) return join(dir, "claude");
	}
	const local = join(homedir(), ".local", "bin", "claude");
	return isExecutable(local) ? local : null;
}

function headless(call: ClaudeCall): string {
	return (
		"## This run\n\n" +
		"Headless run from a scheduled healer job: no human is present and no one will answer a question. " +
		"Never stop to ask or to offer options — finish the task, or end with a plain statement of what was not done and why.\n\n" +
		`Tools you have: ${call.tools.length ? call.tools.join(", ") : "none"}. ` +
		`Permitted: ${call.allowed.join(", ") || "nothing"}. ` +
		"Anything else is denied without retry (no MCP tools, no other shell commands) — where this doc names one, use Read, Grep or Glob instead."
	);
}

function keepCall(agent: string, record: Record<string, unknown>): void {
	try {
		const dir = join(VAULT_ROOT, "_Claude", "calls");
		mkdirSync(dir, { recursive: true });
		const path = join(dir, `${agent}.json`);
		writeFileSync(`${path}.tmp`, JSON.stringify({ ts: new Date().toISOString(), agent, ...record }, null, 1));
		renameSync(`${path}.tmp`, path);
	} catch {}
}

export const callsThisRun: ClaudeResult[] = [];

export function runClaude(call: ClaudeCall): ClaudeResult {
	const started = Date.now();
	const out = runClaudeInner(call);
	callsThisRun.push(out.result);
	keepCall(call.agent, {
		ms: Date.now() - started,
		model: call.model,
		maxTurns: call.maxTurns,
		allowed: call.allowed,
		prompt: call.prompt,
		result: { ...out.result },
		stderr: out.stderr.slice(-4000),
		transcript: out.transcript,
	});
	return out.result;
}

function runClaudeInner(call: ClaudeCall): { result: ClaudeResult; stderr: string; transcript: unknown } {
	const done = (result: ClaudeResult, stderr = "", transcript: unknown = null) => ({ result, stderr, transcript });
	let system: string;
	try {
		system = agentBody(call.agent);
	} catch (e) {
		return done(fail(`agent ${call.agent} unreadable: ${(e as Error).message}`));
	}
	const args = [
		"-p",
		"--model", call.model,
		"--max-turns", String(call.maxTurns),
		"--no-session-persistence",
		"--setting-sources", "",
		"--strict-mcp-config",
		"--disable-slash-commands",
		"--permission-mode", "dontAsk",
		"--tools", ...(call.tools.length ? call.tools : [""]),
		"--allowedTools", ...(call.allowed.length ? call.allowed : [""]),
		"--append-system-prompt", `${system}\n\n${headless(call)}`,
		"--output-format", "json",
		"--verbose",
	];
	if (call.schema) args.push("--json-schema", JSON.stringify(call.schema));

	const bin = claudeBin();
	if (!bin) return done(fail("claude not found"));
	const r = spawnSync(bin, args, {
		input: call.prompt,
		encoding: "utf-8",
		cwd: VAULT_ROOT,
		env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
		timeout: call.timeoutSec * 1000,
		maxBuffer: 64 * 1024 * 1024,
	});
	if (r.error) {
		const code = (r.error as NodeJS.ErrnoException).code;
		const err = r.stderr ?? "";
		if (code === "ETIMEDOUT") return done(fail(`timeout after ${call.timeoutSec}s`), err, r.stdout ?? null);
		if (code === "ENOENT") return done(fail("claude not found"), err);
		return done(fail(`spawn failed: ${r.error.message}`), err);
	}
	const stdout = (r.stdout ?? "").trim();
	const stderr = r.stderr ?? "";
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		return done(fail(`not JSON: ${(stdout || stderr).trim().slice(0, 200)}`), stderr, stdout);
	}
	const result = (Array.isArray(parsed) ? parsed[parsed.length - 1] : parsed) as Record<string, any> | null;
	if (!result || typeof result !== "object") return done(fail(`unexpected output: ${stdout.slice(0, 200)}`), stderr, parsed);

	const u = (result["usage"] ?? {}) as Record<string, number>;
	const tokens = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens"].reduce(
		(n, k) => n + (u[k] ?? 0),
		0,
	);
	const denials = ((result["permission_denials"] ?? []) as any[]).map((d) => {
		const input = d?.tool_input ?? {};
		const target = input.file_path ?? input.path ?? input.command ?? input.pattern ?? "";
		return `${d?.tool_name ? `${d.tool_name} ` : ""}${String(target)}`.trim().slice(0, 120);
	});
	const base = {
		turns: result["num_turns"] ?? 0,
		tokens,
		usd: result["total_cost_usd"] ?? 0,
		denials,
		said: typeof result["result"] === "string" ? result["result"].trim().replace(/\s+/g, " ").slice(-300) : undefined,
	};
	const answer = result["structured_output"] ?? null;
	if (result["is_error"] === true) {
		return done({ ...base, ok: false, answer: null, reason: String(result["result"] ?? result["subtype"] ?? "error").slice(0, 200) }, stderr, parsed);
	}
	if (call.schema && answer === null) {
		return done({ ...base, ok: false, answer: null, reason: `no answer (${result["terminal_reason"] ?? result["subtype"] ?? "unknown"})` }, stderr, parsed);
	}
	return done({ ...base, ok: true, answer }, stderr, parsed);
}
