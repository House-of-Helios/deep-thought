import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { VAULT_ROOT } from "../lib/config.ts";
import { readState } from "../lib/dt-state.ts";
import { extractFrontmatter, getField } from "../lib/frontmatter.ts";
import { runClaude, type ClaudeResult } from "./lib/claude.ts";
import { deniedSuffix, reportDenials } from "./lib/denials.ts";
import { noteProblems } from "./lib/checks.ts";
import { commitOwned, withJob } from "./lib/run.ts";
import { gate } from "./lib/gate.ts";
import { makeScratch, moveIntoPlace } from "./lib/scratch.ts";
import { script } from "./lib/script.ts";

const SLICE = 40;
const MAX_CLUSTERS = 2;
const MIN_NOTES = 3;
const KNOWLEDGE = "04-Knowledge/";

type Cluster = { title: string; notes: string[]; why: string };

const SCHEMA = {
	type: "object",
	properties: {
		clusters: {
			type: "array",
			items: {
				type: "object",
				properties: { title: { type: "string" }, notes: { type: "array", items: { type: "string" } }, why: { type: "string" } },
				required: ["title", "notes", "why"],
			},
		},
	},
	required: ["clusters"],
};

function slice(project: string): { notes: string[]; oldestDropped: number | null } {
	const dir = join(VAULT_ROOT, "04-Knowledge", "projects", project);
	const last = Date.parse(readState()?.project_synth_scans?.[project] ?? "");
	const found: { rel: string; mtime: number }[] = [];
	for (const name of readdirSync(dir)) {
		if (!name.endsWith(".md") || name.startsWith("_")) continue;
		const abs = join(dir, name);
		const mtime = statSync(abs).mtimeMs;
		if (!Number.isNaN(last) && mtime <= last) continue;
		const fm = extractFrontmatter(readFileSync(abs, "utf-8"))?.fm ?? "";
		if (/^superseded\s*:/m.test(fm)) continue;
		found.push({ rel: relative(VAULT_ROOT, abs), mtime });
	}
	found.sort((a, b) => a.mtime - b.mtime || a.rel.localeCompare(b.rel));
	const dropped = found.slice(SLICE);
	return {
		notes: found.slice(0, SLICE).map((n) => n.rel),
		oldestDropped: dropped.length ? Math.min(...dropped.map((d) => d.mtime)) : null,
	};
}

function keepClusters(answer: unknown): Cluster[] {
	const raw = (answer as { clusters?: unknown })?.clusters;
	if (!Array.isArray(raw)) return [];
	const kept: Cluster[] = [];
	for (const c of raw) {
		if (typeof c?.title !== "string" || !Array.isArray(c?.notes) || !c.title.trim()) continue;
		const notes: string[] = [...new Set<string>(c.notes.filter((n: unknown): n is string => typeof n === "string"))];
		const real = notes.every((n) => n.startsWith(KNOWLEDGE) && !n.split("/").includes("..") && n.endsWith(".md") && existsSync(join(VAULT_ROOT, n)));
		if (notes.length >= MIN_NOTES && real) kept.push({ title: c.title.trim(), notes, why: String(c.why ?? "") });
	}
	return kept;
}

const okName = (name: string): boolean => name.endsWith(".md") && !name.startsWith("_") && !name.startsWith(".") && !name.includes("/");

withJob("synthesize", () => {
	const wait = gate("synthesize", "quiet");
	if (wait) return { line: wait, quiet: true };
	const startedAt = Date.now();
	const m = script("starved-project-scan.ts").match(/^PICK: (\S+) \(/m);
	const pick = m && m[1] !== "none" ? m[1] : undefined;
	if (!pick) return { line: "nothing to synthesize · no project due" };
	const { notes, oldestDropped } = slice(pick);
	const stampAt = new Date(oldestDropped !== null ? Math.min(startedAt, Math.floor(oldestDropped) - 1) : startedAt).toISOString();
	if (notes.length === 0) {
		script("starved-project-scan.ts", ["--stamp", pick, stampAt]);
		return { line: `nothing to synthesize · ${pick} has no new notes` };
	}

	const spent: ClaudeResult[] = [];
	const watcher = runClaude({
		agent: "pattern-watcher",
		model: "opus",
		maxTurns: 25,
		tools: ["Read", "Grep", "Glob"],
		allowed: ["Read", "Grep", "Glob"],
		schema: SCHEMA,
		timeoutSec: 1500,
		prompt: `Project: ${pick}. Candidate notes (vault-relative paths):\n${notes.map((n) => `- ${n}`).join("\n")}\n\n` +
			`Find Wisdom-promotion clusters among these. Return them as the structured answer: ` +
			`title (working title), notes (vault-relative paths from the list above), why (one or two sentences). ` +
			`Return {"clusters": []} when none qualify. No search server in this run; use Grep and Glob.`,
	});
	spent.push(watcher);
	reportDenials("synthesize", watcher);
	if (!watcher.ok) throw new Error(`claude failed · ${watcher.reason ?? "unknown"}`);

	const clusters = keepClusters(watcher.answer).slice(0, MAX_CLUSTERS);
	let drafts = 0;
	const collisions: string[] = [];
	let failure: string | null = null;
	const scratch = makeScratch("synthesize");
	try {
		for (const [i, c] of clusters.entries()) {
			const dirRel = `${scratch.rel}/c${i + 1}`;
			const dirAbs = join(scratch.abs, `c${i + 1}`);
			mkdirSync(dirAbs, { recursive: true });
			const r = runClaude({
				agent: "wisdom-synthesizer",
				model: "opus",
				maxTurns: 30,
				tools: ["Read", "Grep", "Glob", "Write"],
				allowed: ["Read", "Grep", "Glob", `Edit(${dirRel}/**)`],
				timeoutSec: 1500,
				prompt: `Cluster: ${c.title}\nWhy: ${c.why}\nAtomic notes:\n${c.notes.map((n) => `- ${n}`).join("\n")}\n` +
					`Draft directory: ${dirRel}/\n\n` +
					`Draft ONE new Wisdom playbook with \`status: draft\`. Write it as \`${dirRel}/<title>.md\` — ` +
					`the Draft directory, NOT 00-Wisdom/; code checks it and files it in 00-Wisdom/ under the same name. ` +
					`Write nothing anywhere else: do not edit existing Wisdom docs or the source notes ` +
					`(skip the Related-section update and any contradicts edit).`,
			});
			spent.push(r);
			reportDenials("synthesize", r);
			if (!r.ok) {
				failure = r.reason ?? "unknown";
				break;
			}
			const kept: string[] = [];
			const names = existsSync(dirAbs) ? readdirSync(dirAbs, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name) : [];
			if (names.length === 0) console.error(`synthesize: cluster "${c.title}" filed 0 drafts: no file written`);
			for (const name of names) {
				const why = (reason: string): void => console.error(`synthesize: cluster "${c.title}" filed 0 from ${name}: ${reason}`);
				if (!okName(name)) { why("bad name"); continue; }
				const fileRel = `${dirRel}/${name}`;
				const fm = extractFrontmatter(readFileSync(join(dirAbs, name), "utf-8"))?.fm ?? "";
				if (getField(fm, "status") !== "draft") { why("not status: draft"); continue; }
				const problems = noteProblems(fileRel, { link: true });
				if (problems.length > 0) { why(`note problems: ${problems.join("; ")}`); continue; }
				const dest = `00-Wisdom/${name}`;
				if (moveIntoPlace(join(dirAbs, name), dest, null)) kept.push(dest);
				else { collisions.push(dest); why("collision: name already in 00-Wisdom"); }
			}
			if (kept.length) {
				commitOwned(kept, `synthesize: draft ${c.title.slice(0, 60)}`);
				drafts += kept.length;
			}
		}
	} finally {
		scratch.drop();
	}
	if (collisions.length) console.error(`synthesize: draft name already taken in 00-Wisdom (not filed): ${collisions.join(", ")}`);
	if (failure !== null) {
		if (drafts > 0) script("starved-project-scan.ts", ["--stamp", pick, stampAt]);
		throw new Error(`claude failed · ${failure}${drafts ? ` · ${drafts} drafts filed` : ""}`);
	}

	script("starved-project-scan.ts", ["--stamp", pick, stampAt]);
	const tokens = spent.reduce((n, s) => n + s.tokens, 0);
	const coll = collisions.length ? ` · collision ${collisions.length}` : "";
	return { line: `synthesized ${drafts} drafts from ${clusters.length} clusters${coll} · ${tokens}tok${deniedSuffix(spent)}` };
});
