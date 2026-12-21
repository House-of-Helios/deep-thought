#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readState, type DTState } from "./lib/dt-state.ts";
import { dayOf } from "./lib/day.ts";
import { isSuperseded, recallScore } from "./lib/archivist.ts";
import { VAULT_ROOT, PROJECTS_ROOT, PLUGIN_ROOT, L1_MEMORY_ROOT, detectProject, isVault } from "./lib/config.ts";

const SESSION_CWD =
	process.env["CLAUDE_PROJECT_DIR"] ??
	process.env["CODEX_PROJECT_DIR"] ??
	process.env["GEMINI_PROJECT_DIR"] ??
	process.cwd();

type Cand = { name: string; abs: string; mtime: number };

function readType(content: string): string | null {
	const m = content.match(/^type:[ \t]*["']?([^"'\n]+?)["']?\s*$/m);
	return m ? (m[1] ?? "").trim().toLowerCase() : null;
}

const RANK_PREFILTER = 24;
function rankByRecall(cands: Cand[], limit: number): string[] {
	const now = Date.now();
	const fresh = cands.sort((a, b) => b.mtime - a.mtime).slice(0, RANK_PREFILTER);
	const scored: { name: string; score: number }[] = [];
	for (const c of fresh) {
		let content = "";
		try {
			content = readFileSync(c.abs, "utf-8");
		} catch {
			continue;
		}
		if (isSuperseded(content)) continue;
		const ageDays = (now - c.mtime) / 86_400_000;
		scored.push({ name: c.name, score: recallScore({ type: readType(content), ageDays }) });
	}
	return scored
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((s) => `[[${s.name.replace(/\.md$/, "")}]]`);
}

function candsIn(dir: string): Cand[] {
	if (!existsSync(dir)) return [];
	try {
		return readdirSync(dir, { withFileTypes: true })
			.filter((e) => e.isFile() && e.name.endsWith(".md") && !e.name.startsWith("_"))
			.map((e) => ({ name: e.name, abs: join(dir, e.name), mtime: statSync(join(dir, e.name)).mtimeMs }));
	} catch {
		return [];
	}
}

const SMALL_PROJECT = 20;
function recentAtomic(project: string | null): string[] {
	if (!project) return [];
	const cands = candsIn(join(VAULT_ROOT, "04-Knowledge", "projects", project));
	const limit = cands.length <= SMALL_PROJECT ? cands.length : 5;
	return rankByRecall(cands, limit);
}

function recentCrossCutting(): string[] {
	const cands: Cand[] = [];
	for (const sub of ["meta", "workflows", "tools"]) {
		cands.push(...candsIn(join(VAULT_ROOT, "04-Knowledge", sub)));
	}
	return rankByRecall(cands, 4);
}

type WisdomEntry = {
	title: string;
	trigger: string;
	lastRevised: string;
	status: string;
	scope: string;
	projects: string[];
	lastConsulted: string[];
	superseded: boolean;
};

function listWisdom(): WisdomEntry[] {
	const wisdomDir = join(VAULT_ROOT, "00-Wisdom");
	if (!existsSync(wisdomDir)) return [];
	try {
		const entries = readdirSync(wisdomDir, { withFileTypes: true }).filter(
			(e) => e.isFile() && e.name.endsWith(".md") && !e.name.startsWith("_"),
		);
		return entries
			.map((e) => {
				const content = readFileSync(join(wisdomDir, e.name), "utf-8");
				const title = e.name.replace(/\.md$/, "");
				const trigger = (content.match(/^trigger:[ \t]*"?([^"\n]+)"?/m)?.[1] ?? "").trim();
				const lastRevised = (content.match(/^last_revised:[ \t]*(\S+)/m)?.[1] ?? "").trim();
				const status = (content.match(/^status:[ \t]*(\S+)/m)?.[1] ?? "active").trim();
				const scope = (content.match(/^scope:[ \t]*(\S+)/m)?.[1] ?? "meta").trim();
				const projects = (content.match(/^projects:[ \t]*\[([^\]]*)\]/m)?.[1] ?? "")
					.split(",").map((s) => s.trim()).filter(Boolean);
				const lastConsulted = (content.match(/^last_consulted:[ \t]*\[([^\]]*)\]/m)?.[1] ?? "")
					.split(",").map((s) => s.trim()).filter(Boolean);
				const superseded = isSuperseded(content);
				return { title, trigger, lastRevised, status, scope, projects, lastConsulted, superseded };
			})
			.filter((w) => (w.status === "active" || w.status === "draft") && !w.superseded);
	} catch {
		return [];
	}
}

const RECALL_CAP = 3;
function recallWisdomFor(project: string | null): WisdomEntry[] {
	const wisdoms = listWisdom();
	if (wisdoms.length === 0) return [];
	const byRevisedDesc = (a: WisdomEntry, b: WisdomEntry): number => b.lastRevised.localeCompare(a.lastRevised);
	const lastConsultKey = (w: WisdomEntry): string => (w.lastConsulted.length ? w.lastConsulted.slice().sort().at(-1)! : "");
	const handbooks =
		project != null
			? wisdoms.filter((w) => w.scope === "project" && w.projects.includes(project)).sort(byRevisedDesc)
			: [];
	const meta = wisdoms
		.filter((w) => w.scope === "meta")
		.sort((a, b) => lastConsultKey(a).localeCompare(lastConsultKey(b)) || byRevisedDesc(a, b));
	const out: WisdomEntry[] = [];
	const seen = new Set<string>();
	for (const w of [...handbooks, ...meta]) {
		if (seen.has(w.title)) continue;
		seen.add(w.title);
		out.push(w);
		if (out.length >= RECALL_CAP) break;
	}
	return out;
}

function isRecent(iso: string | null, windowMs: number): boolean {
	if (!iso) return false;
	const t = Date.parse(iso);
	if (Number.isNaN(t)) return false;
	return Date.now() - t < windowMs;
}

function auditSection(state: DTState): string[] {
	if (state.audit_in_progress == null) return [];
	if (isRecent(state.last_light_pass, 30 * 60 * 1000)) {
		return [
			"### ⏳ Bundle audit recovering",
			"",
			`The healer is recovering the audit of bundle ${state.audit_in_progress} (last pass ${state.last_light_pass}). Nothing to do: its next pass resumes or rolls it back.`,
			"",
		];
	}
	return [
		"### ⚠ Bundle audit interrupted",
		"",
		`The audit of bundle ${state.audit_in_progress} stopped and the healer is not running. Run the healer (the \`deep-thought:heal\` skill says how) before you go on.`,
		"",
	];
}

function notePluginRoot(): void {
	const data = process.env["CLAUDE_PLUGIN_DATA"];
	if (!data || data.includes("${")) return;
	const file = join(data, "plugin-root");
	try {
		if (existsSync(file) && readFileSync(file, "utf-8").trim() === PLUGIN_ROOT) return;
		mkdirSync(data, { recursive: true });
		writeFileSync(file, `${PLUGIN_ROOT}\n`);
	} catch {}
}

async function main() {
	for await (const _ of process.stdin) {}
	notePluginRoot();

	const sessionCwd = SESSION_CWD;
	if (!isVault(VAULT_ROOT)) process.exit(0);
	if (!sessionCwd.startsWith(PROJECTS_ROOT) && !sessionCwd.startsWith(VAULT_ROOT)) process.exit(0);

	const project = detectProject(sessionCwd);
	const state: DTState | null = readState();
	if (!state) process.exit(0);

	const now = new Date();
	const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][now.getDay()] ?? "";
	const recent = recentAtomic(project);
	const crossCutting = recentCrossCutting();
	const recallWisdom = recallWisdomFor(project);

	const out: string[] = [];
	out.push("## Deep Thought: session context", "");
	out.push("### Where");
	out.push(`- Date: ${dayOf(now)} (${dow})`);
	out.push(`- Project: ${project ?? "(none)"}`);
	out.push(`- Vault: ${VAULT_ROOT} (session ${state.session_count})`);
	out.push("");
	out.push(...auditSection(state));

	const captureTarget =
		project != null
			? `\`04-Knowledge/projects/${project}/<the claim as its title>.md\` with \`project: ${project}\` in the frontmatter`
			: "`04-Knowledge/<the claim as its title>.md`";
	out.push("### ✍️ Capture first, and often");
	out.push(
		`When a decision, a number, a gotcha or a pattern comes up, write it at once to ${captureTarget}. The body is the claim, nothing more. The healer adds the type and the links later. A note is cheap; a forgotten lesson is not.`,
	);
	out.push(
		'For deeper recall before you build, or for the journal when real work ends ("wrap up", "journal"), use the `deep-thought:session` skill.',
	);
	out.push("");

	if (project != null) {
		const l1Dir = `${L1_MEMORY_ROOT}/${sessionCwd.replace(/[^A-Za-z0-9]/g, "-")}/memory`;
		out.push("### 📌 Gates also go to auto-memory");
		out.push(
			`A few notes are gates: a tool, permission or setup fact that the next session would get wrong without it. For those, also write a one-line pointer in \`${l1Dir}/<slug>.md\` and one line in \`MEMORY.md\` there, with a \`[[link]]\` to the vault note. Auto-memory is the only store loaded word for word into the next session, so keep it tiny and true. If a recalled fact proves wrong, fix the vault note and its pointer before you go on.`,
		);
		out.push("");
	}

	if (recallWisdom.length > 0) {
		out.push("### 📖 Recall before you build");
		for (const w of recallWisdom) {
			const tag = w.scope === "meta" ? " _(general)_" : "";
			const gist = (w.trigger.split(";")[0] ?? "").trim();
			out.push(`- [[${w.title}]]${tag}${gist ? ` — _${gist}…_` : ""}`);
		}
		out.push(
			"Read the one that fits before you decide, and list it in `consulted_wisdom:` in the session journal.",
		);
		out.push("");
	}

	if (state.last_light_pass != null && !isRecent(state.last_light_pass, 3 * 24 * 60 * 60 * 1000)) {
		const days = Math.floor((Date.now() - new Date(state.last_light_pass).getTime()) / 86_400_000);
		out.push(`### ⚠ The healer has not run for ${days} days. Captures wait unshaped until it does.`, "");
	}

	if (project && recent.length > 0) {
		out.push(`### Recent notes in \`${project}\``);
		for (const r of recent) out.push(`- ${r}`);
		out.push("");
	}

	if (crossCutting.length > 0) {
		out.push("### Notes that hold across projects");
		for (const r of crossCutting) out.push(`- ${r}`);
		out.push(
			"_Before you decide that the vault does not know something, search it: `search_notes` (meaning) or grep `04-Knowledge/`._",
		);
		out.push("");
	}

	process.stdout.write(out.join("\n"));
	process.exit(0);
}

main().catch((e: unknown) => {
	if (process.env["HOOK_DEBUG"] === "1") process.stderr.write(`session-start: ${e instanceof Error ? e.message : String(e)}\n`);
	process.exit(0);
});
