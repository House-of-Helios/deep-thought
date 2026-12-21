import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { VAULT_ROOT, scriptCommand } from "../lib/config.ts";
import { readState } from "../lib/dt-state.ts";
import { listNoteFiles } from "../lib/wikilinks.ts";
import { runClaude, type ClaudeResult } from "./lib/claude.ts";
import { deniedSuffix, reportDenials } from "./lib/denials.ts";
import { stuckProblems } from "./lib/checks.ts";
import { enrichNote } from "./lib/enrich-note.ts";
import { commitOwned, withJob } from "./lib/run.ts";
import { gate } from "./lib/gate.ts";
import { makeScratch } from "./lib/scratch.ts";
import { script } from "./lib/script.ts";

const MAX_ORPHANS = 8;
const MAX_SWEEP = 60;
const KNOWLEDGE = "04-Knowledge/";

const isTombstone = (text: string): boolean => /^superseded\s*:/m.test(text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "");
const mtimeOf = (rel: string): number => statSync(join(VAULT_ROOT, rel)).mtimeMs;

function capOldestFirst(items: { rel: string; mtime: number }[], cap: number): { kept: string[]; oldestDropped: number | null } {
	const sorted = [...items].sort((a, b) => a.mtime - b.mtime || a.rel.localeCompare(b.rel));
	const dropped = sorted.slice(cap);
	return { kept: sorted.slice(0, cap).map((n) => n.rel), oldestDropped: dropped.length ? Math.min(...dropped.map((d) => d.mtime)) : null };
}

function sweepSet(since: number | null): { kept: string[]; oldestDropped: number | null } {
	const found: { rel: string; mtime: number }[] = [];
	for (const f of listNoteFiles(VAULT_ROOT)) {
		const rel = relative(VAULT_ROOT, f);
		if (!rel.startsWith(KNOWLEDGE)) continue;
		const mtime = statSync(f).mtimeMs;
		if (since !== null && mtime < since) continue;
		if (isTombstone(readFileSync(f, "utf-8"))) continue;
		found.push({ rel, mtime });
	}
	return capOldestFirst(found, MAX_SWEEP);
}

function dirty(): Set<string> {
	const out = execFileSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], { cwd: VAULT_ROOT, encoding: "utf-8" });
	const set = new Set<string>();
	const parts = out.split("\0");
	for (let i = 0; i < parts.length; i++) {
		const e = parts[i] ?? "";
		if (e.length < 4) continue;
		if (e[0] === "R" || e[0] === "C") i++;
		const path = e.slice(3);
		if (path === ".dt-state.json" || path.startsWith("_Claude/")) continue;
		set.add(path);
	}
	return set;
}

withJob("deep", () => {
	const wait = gate("deep", "quiet");
	if (wait) return { line: wait, quiet: true };
	const startedAt = Date.now();
	script("fix-multiline-links.ts", [join(VAULT_ROOT, KNOWLEDGE), "--apply"]);
	const ghosts = (JSON.parse(script("ghost-scan.ts", ["--json"])) as unknown[]).length;

	const lastDeep = readState()?.last_deep_pass ?? null;
	const sinceMs = lastDeep && !Number.isNaN(Date.parse(lastDeep)) ? Date.parse(lastDeep) : null;
	const orphanArgs = ["--json", ...(lastDeep && sinceMs !== null ? ["--since", lastDeep.slice(0, 10)] : [])];
	const orphanCands = (JSON.parse(script("orphan-scan.ts", orphanArgs)) as { orphans: string[] }).orphans
		.filter((o) => o.startsWith(KNOWLEDGE))
		.filter((o) => stuckProblems(o).length === 0)
		.map((rel) => ({ rel, mtime: mtimeOf(rel) }));
	const orphanCap = capOldestFirst(orphanCands, MAX_ORPHANS);
	const orphans = orphanCap.kept;

	const spent: ClaudeResult[] = [];
	let failure: string | null = null;
	let fixed = 0;
	let conflicts = 0;
	let tombstoned = 0;
	let stray = 0;
	const sweep = sweepSet(sinceMs);
	const scratch = makeScratch("deep");
	try {
		for (const [i, rel] of orphans.entries()) {
			const out = enrichNote(rel, { link: true }, "This note is an orphan: nothing links to it and it links to nothing. Weave one real wikilink-as-prose to an existing note.", scratch, i + 1);
			spent.push(out.result);
			reportDenials("deep", out.result);
			if (!out.result.ok) {
				failure = out.result.reason ?? "unknown";
				break;
			}
			if (out.kept) fixed++;
			if (out.conflict) conflicts++;
		}

		if (sweep.kept.length > 0 && failure === null) {
			const dirtyBefore = dirty();
			const log = join(scratch.abs, "tombstones.log");
			process.env["DT_TOMBSTONE_SCOPE"] = KNOWLEDGE;
			process.env["DT_TOMBSTONE_LOG"] = log;
			let r: ClaudeResult;
			try {
				r = runClaude({
					agent: "contradiction-archivist",
					model: "opus",
					maxTurns: 40,
					tools: ["Read", "Grep", "Glob", "Bash"],
					allowed: ["Read", "Grep", "Glob", `Bash(${scriptCommand("tombstone-note.ts")} *)`],
					timeoutSec: 2400,
					prompt: `Sweep these notes (vault-relative), judging each against its neighbors:\n${sweep.kept.map((n) => `- ${n}`).join("\n")}`,
				});
			} finally {
				delete process.env["DT_TOMBSTONE_SCOPE"];
				delete process.env["DT_TOMBSTONE_LOG"];
			}
			spent.push(r);
			reportDenials("deep", r);
			if (!r.ok) failure ??= r.reason ?? "unknown";
			const written = existsSync(log) ? readFileSync(log, "utf-8").split("\n").filter(Boolean) : [];
			const mine = [...new Set(written)].filter((rel) => rel.startsWith(KNOWLEDGE) && existsSync(join(VAULT_ROOT, rel)));
			const strays = [...dirty()].filter((p) => !dirtyBefore.has(p) && !mine.includes(p));
			stray = strays.length;
			if (stray) console.error(`deep: stray changes during archivist call (left as-is): ${strays.join(", ")}`);
			if (mine.length) commitOwned(mine, `deep: tombstone ${mine.length} superseded note${mine.length === 1 ? "" : "s"}`);
			tombstoned = mine.length;
		}
	} finally {
		scratch.drop();
	}

	if (failure !== null) throw new Error(`claude failed · ${failure}`);

	const stampMs = Math.min(startedAt, ...[orphanCap.oldestDropped, sweep.oldestDropped].filter((m): m is number => m !== null).map(Math.floor));
	script("record-consultation.ts");
	script("heal-stamp.ts", ["deep", new Date(stampMs).toISOString()]);
	const tokens = spent.reduce((n, s) => n + s.tokens, 0);
	const extra = `${conflicts ? ` · conflict ${conflicts}` : ""}${stray ? ` · stray ${stray}` : ""}${deniedSuffix(spent)}`;
	return { line: `deep · ghosts ${ghosts} · orphans ${fixed}/${orphans.length} · tombstoned ${tombstoned}${extra} · ${tokens}tok` };
});
