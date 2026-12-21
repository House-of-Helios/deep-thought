import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync, execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const FAKE = join(HERE, "fixtures", "fake-claude.mjs");
const RUN_TS = join(HERE, "..", "jobs", "lib", "run.ts");
const CLAUDE_TS = join(HERE, "..", "jobs", "lib", "claude.ts");

const vault = mkdtempSync(join(tmpdir(), "dt-jobs-"));
mkdirSync(join(vault, "agents"), { recursive: true });
mkdirSync(join(vault, "_Claude"), { recursive: true });
writeFileSync(join(vault, "agents", "tester.md"), "---\nname: tester\n---\nBe a tester.\n");
process.env["DT_VAULT_ROOT"] = vault;
process.env["DT_AGENTS_DIR"] = join(vault, "agents");
process.env["DT_CLAUDE_BIN"] = FAKE;
const { runClaude, claudeBin } = await import("../jobs/lib/claude.ts");

const call = {
	agent: "tester", prompt: "hi", model: "sonnet" as const, maxTurns: 3,
	tools: ["Read"], allowed: ["Read"], schema: { type: "object" }, timeoutSec: 30,
};

function withEnv<T>(env: Record<string, string | undefined>, fn: () => T): T {
	const saved: Record<string, string | undefined> = {};
	for (const k of Object.keys(env)) saved[k] = process.env[k];
	try {
		for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
		return fn();
	} finally {
		for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v);
	}
}

describe("runClaude", () => {
	it("run_claude_parses_structured_output", () => {
		const r = withEnv({
			FAKE_CLAUDE_OUT: '{"structured_output":{"x":1},"num_turns":3,"total_cost_usd":0.02,"usage":{"input_tokens":10,"output_tokens":5}}',
		}, () => runClaude(call));
		assert.equal(r.ok, true);
		assert.deepEqual(r.answer, { x: 1 });
		assert.equal(r.turns, 3);
		assert.equal(r.tokens, 15);
		assert.equal(r.usd, 0.02);
	});

	it("run_claude_sums_all_four_usage_counters_and_reads_array_output", () => {
		const r = withEnv({
			FAKE_CLAUDE_OUT: JSON.stringify([
				{ type: "system" },
				{ structured_output: { y: 2 }, num_turns: 2, usage: { input_tokens: 1, cache_read_input_tokens: 2, cache_creation_input_tokens: 3, output_tokens: 4 },
				  permission_denials: [{ tool_input: { command: "rm -rf x" } }] },
			]),
		}, () => runClaude(call));
		assert.equal(r.ok, true);
		assert.deepEqual(r.answer, { y: 2 });
		assert.equal(r.tokens, 10);
		assert.deepEqual(r.denials, ["rm -rf x"]);
	});

	it("run_claude_reports_garbage_as_failure", () => {
		const r = withEnv({ FAKE_CLAUDE_OUT: "Usage limit reached" }, () => runClaude(call));
		assert.equal(r.ok, false);
		assert.equal(r.answer, null);
		assert.match(r.reason ?? "", /Usage limit reached/);
	});

	it("run_claude_reports_is_error_as_failure", () => {
		const r = withEnv({ FAKE_CLAUDE_OUT: '{"is_error":true,"result":"boom","structured_output":{"x":1}}' }, () => runClaude(call));
		assert.equal(r.ok, false);
		assert.equal(r.answer, null);
		assert.match(r.reason ?? "", /boom/);
	});

	it("run_claude_fails_when_schema_given_but_no_structured_output", () => {
		const r = withEnv({ FAKE_CLAUDE_OUT: '{"result":"prose","terminal_reason":"max_turns"}' }, () => runClaude(call));
		assert.equal(r.ok, false);
		assert.match(r.reason ?? "", /no answer.*max_turns/);
		const { schema: _s, ...noSchema } = call;
		const r2 = withEnv({ FAKE_CLAUDE_OUT: '{"result":"prose"}' }, () => runClaude(noSchema));
		assert.equal(r2.ok, true);
		assert.equal(r2.answer, null);
	});

	it("run_claude_times_out", () => {
		const r = withEnv({ FAKE_CLAUDE_SLEEP: "5", FAKE_CLAUDE_OUT: "{}" }, () => runClaude({ ...call, timeoutSec: 1 }));
		assert.equal(r.ok, false);
		assert.match(r.reason ?? "", /timeout/);
	});

	it("run_claude_reports_spawn_failure", () => {
		const r = withEnv({ DT_CLAUDE_BIN: join(vault, "no-such-claude") }, () => runClaude(call));
		assert.equal(r.ok, false);
		assert.equal(r.reason, "claude not found");
	});

	it("claude_bin_falls_back_to_local_bin_and_reports_not_found_cleanly", () => {
		const home = mkdtempSync(join(tmpdir(), "dt-home-"));
		const env = { DT_CLAUDE_BIN: undefined, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: home };
		withEnv(env, () => {
			assert.equal(claudeBin(), null);
			const r = runClaude(call);
			assert.equal(r.ok, false);
			assert.equal(r.reason, "claude not found");
		});
		const local = join(home, ".local", "bin", "claude");
		mkdirSync(dirname(local), { recursive: true });
		writeFileSync(local, "#!/bin/sh\nexit 0\n");
		chmodSync(local, 0o755);
		withEnv(env, () => assert.equal(claudeBin(), local));
		rmSync(home, { recursive: true, force: true });
	});

	it("run_claude_reports_missing_agent", () => {
		const r = runClaude({ ...call, agent: "ghost" });
		assert.equal(r.ok, false);
		assert.match(r.reason ?? "", /ghost/);
	});

	it("run_claude_passes_the_lockdown_flags", () => {
		const rule = "Edit(04-Knowledge/projects/x/a b, c's.md)";
		const r = withEnv({ FAKE_CLAUDE_ECHO: "1" }, () =>
			runClaude({ ...call, tools: ["Read", "Edit"], allowed: ["Read", rule], maxTurns: 7 }));
		const answer = r.answer as { argv: string[]; autoMemory: string };
		const argv = answer.argv;
		assert.equal(answer.autoMemory, "off", "the child must not load the vault's auto-memory");
		for (const f of ["--setting-sources", "", "--strict-mcp-config", "--permission-mode", "dontAsk", "--no-session-persistence", "--disable-slash-commands", "--json-schema"]) {
			assert.ok(argv.includes(f), `missing ${JSON.stringify(f)}`);
		}
		assert.ok(!argv.includes("--add-dir"));
		assert.equal(argv[argv.indexOf("--model") + 1], "sonnet");
		assert.equal(argv[argv.indexOf("--max-turns") + 1], "7");
		assert.equal(argv[argv.indexOf("--setting-sources") + 1], "");
		assert.equal(argv[argv.indexOf("--permission-mode") + 1], "dontAsk");
		const ti = argv.indexOf("--tools");
		assert.deepEqual(argv.slice(ti + 1, ti + 3), ["Read", "Edit"]);
		assert.ok(argv[ti + 3]!.startsWith("--"), "--tools list must end at the next flag");
		const ai = argv.indexOf("--allowedTools");
		assert.deepEqual(argv.slice(ai + 1, ai + 3), ["Read", rule]);
		assert.ok(argv[ai + 3]!.startsWith("--"), "--allowedTools list must end at the next flag");
		const system = argv[argv.indexOf("--append-system-prompt") + 1]!;
		assert.ok(system.startsWith("Be a tester.\n\n## This run\n"), "agent body first, then the headless note");
		assert.ok(system.includes("no human is present"));
	});
});

function runJob(root: string, bodySrc: string, name = "enrich") {
	return spawnSync(
		process.execPath,
		["--experimental-strip-types", "--input-type=module", "-e",
			`import { withJob } from ${JSON.stringify(RUN_TS)}; import { callsThisRun } from ${JSON.stringify(CLAUDE_TS)}; withJob(${JSON.stringify(name)}, ${bodySrc});`],
		{ encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: root } },
	);
}
const freshVault = (): string => {
	const v = mkdtempSync(join(tmpdir(), "dt-job-"));
	mkdirSync(join(v, "_Claude"), { recursive: true });
	return v;
};

describe("withJob", () => {
	it("second_job_sees_busy", () => {
		writeFileSync(join(vault, "_Claude", ".jobs.lock"), "tend 1 2 3");
		const r = runJob(vault, `() => ({ line: "never" })`);
		assert.equal(r.status, 0);
		assert.equal(r.stdout.trim(), "busy · tend");
	});

	it("job_prints_line_logs_it_and_releases_the_lock", () => {
		const v = freshVault();
		const r = runJob(v, `() => { callsThisRun.push({ ok: true, answer: null, turns: 2, tokens: 50, usd: 0.5, denials: [] }); return { line: "3 enriched" }; }`);
		assert.equal(r.status, 0);
		assert.equal(r.stdout.trim(), "3 enriched");
		assert.match(readFileSync(join(v, "_Claude", "jobs.log"), "utf-8"), /^\S+ enrich · 3 enriched · 2t 50tok \$0\.50\n$/);
		assert.ok(!existsSync(join(v, "_Claude", ".jobs.lock")));
	});

	it("failed_job_prints_logs_and_exits_1", () => {
		const v = freshVault();
		const r = runJob(v, `() => { throw new Error("kaput"); }`);
		assert.equal(r.status, 1);
		assert.equal(r.stdout.trim(), "enrich failed · kaput");
		assert.match(readFileSync(join(v, "_Claude", "jobs.log"), "utf-8"), /enrich · enrich failed · kaput/);
		assert.ok(!existsSync(join(v, "_Claude", ".jobs.lock")));
	});

	it("stale_lock_is_reaped", () => {
		const v = freshVault();
		const lock = join(v, "_Claude", ".jobs.lock");
		writeFileSync(lock, "tend 1 2 3");
		const old = new Date(Date.now() - 7 * 3600 * 1000);
		utimesSync(lock, old, old);
		const r = runJob(v, `() => ({ line: "ran" })`);
		assert.equal(r.stdout.trim(), "ran");
		assert.ok(!existsSync(lock));
	});

	it("dead_holders_lock_is_reaped_at_once", () => {
		const v = freshVault();
		const lock = join(v, "_Claude", ".jobs.lock");
		const dead = spawnSync("true").pid;
		writeFileSync(lock, `deep ${dead} ${Date.now()} abc`);
		const r = runJob(v, `() => ({ line: "ran" })`);
		assert.equal(r.stdout.trim(), "ran");
		assert.ok(!existsSync(lock));
	});

	it("failed_job_logs_the_tokens_it_spent", () => {
		const v = freshVault();
		const r = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e",
			`import { withJob } from ${JSON.stringify(RUN_TS)}; import { callsThisRun } from ${JSON.stringify(CLAUDE_TS)}; withJob("enrich", () => { callsThisRun.push({ ok: true, answer: null, turns: 2, tokens: 50, usd: 0.5, denials: [] }); throw new Error("claude failed · x"); });`],
			{ encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v } });
		assert.equal(r.status, 1);
		assert.equal(r.stdout.trim(), "enrich failed · claude failed · x");
		assert.match(readFileSync(join(v, "_Claude", "jobs.log"), "utf-8"), /enrich · enrich failed · claude failed · x · 2t 50tok \$0\.50/);
	});

	it("job_does_not_delete_a_lock_another_job_took", () => {
		const v = freshVault();
		const lock = join(v, "_Claude", ".jobs.lock");
		const r = runJob(v, `() => { process.getBuiltinModule("node:fs").writeFileSync(${JSON.stringify(lock)}, "other 9 9 9"); return { line: "done" }; }`);
		assert.equal(r.stdout.trim(), "done");
		assert.equal(readFileSync(lock, "utf-8"), "other 9 9 9");
	});

	it("log_is_trimmed_to_its_last_half_past_2mb", () => {
		const v = freshVault();
		const log = join(v, "_Claude", "jobs.log");
		const row = "2026-01-01T00:00:00.000Z old · x · 0t 0tok $0.00\n";
		writeFileSync(log, row.repeat(Math.ceil((2 * 1024 * 1024 + 1000) / row.length)));
		runJob(v, `() => ({ line: "fresh" })`);
		const out = readFileSync(log, "utf-8");
		assert.ok(out.length < 1.2 * 1024 * 1024, `size ${out.length}`);
		assert.ok(out.endsWith("\n") && /fresh/.test(out.trim().split("\n").pop()!));
		assert.ok(out.split("\n").filter(Boolean).every((l) => /^\d{4}-/.test(l)), "no torn first line");
	});

	it("log_failure_does_not_fail_the_job", () => {
		const v = freshVault();
		mkdirSync(join(v, "_Claude", "jobs.log"));
		const r = runJob(v, `() => ({ line: "ok anyway" })`);
		assert.equal(r.status, 0);
		assert.equal(r.stdout.trim(), "ok anyway");
	});
});

describe("commitOwned", () => {
	it("job_commit_names_only_its_paths", async () => {
		const repo = mkdtempSync(join(tmpdir(), "dt-git-"));
		const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, encoding: "utf-8" });
		git("init", "-q");
		git("config", "user.email", "t@t");
		git("config", "user.name", "t");
		writeFileSync(join(repo, "a.md"), "a");
		writeFileSync(join(repo, "b.md"), "b");
		git("add", "."); git("commit", "-qm", "init");
		writeFileSync(join(repo, "a.md"), "a2");
		writeFileSync(join(repo, "b.md"), "b2");
		const r = spawnSync(
			process.execPath,
			["--experimental-strip-types", "--input-type=module", "-e",
				`import { commitOwned } from ${JSON.stringify(RUN_TS)}; commitOwned(["a.md"], "m"); commitOwned(["a.md"], "again");`],
			{ encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: repo } },
		);
		assert.equal(r.status, 0, r.stderr);
		assert.equal(git("status", "--porcelain").trim(), "M b.md");
		assert.equal(git("log", "--oneline").trim().split("\n").length, 2);
	});

	const repoWith = (files: Record<string, string>): { repo: string; git: (...a: string[]) => string } => {
		const repo = mkdtempSync(join(tmpdir(), "dt-git-"));
		const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, encoding: "utf-8" });
		git("init", "-q");
		git("config", "user.email", "t@t");
		git("config", "user.name", "t");
		for (const [f, t] of Object.entries(files)) writeFileSync(join(repo, f), t);
		git("add", "."); git("commit", "-qm", "init");
		return { repo, git };
	};
	const commitSrc = (paths: string[]) =>
		["--experimental-strip-types", "--input-type=module", "-e", `import { commitOwned } from ${JSON.stringify(RUN_TS)}; commitOwned(${JSON.stringify(paths)}, "m");`];

	it("commit_pathspecs_are_literal", () => {
		const { repo, git } = repoWith({ "a[b].md": "1", "ab.md": "1" });
		writeFileSync(join(repo, "a[b].md"), "2");
		writeFileSync(join(repo, "ab.md"), "2");
		const r = spawnSync(process.execPath, commitSrc(["a[b].md"]), { encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: repo } });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(git("status", "--porcelain").trim(), "M ab.md");
	});

	it("commit_retries_once_when_another_git_holds_the_index_lock", async () => {
		const { repo, git } = repoWith({ "a.md": "1" });
		writeFileSync(join(repo, "a.md"), "2");
		const indexLock = join(repo, ".git", "index.lock");
		writeFileSync(indexLock, "");
		const child = spawn(process.execPath, commitSrc(["a.md"]), { env: { ...process.env, DT_VAULT_ROOT: repo }, stdio: "ignore" });
		setTimeout(() => rmSync(indexLock, { force: true }), 700);
		const code = await new Promise<number | null>((res) => child.on("exit", res));
		assert.equal(code, 0);
		assert.equal(git("status", "--porcelain").trim(), "");
		assert.equal(git("log", "--oneline").trim().split("\n").length, 2);
	});
});
