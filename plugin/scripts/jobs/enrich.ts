import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VAULT_ROOT } from "../lib/config.ts";
import type { ClaudeResult } from "./lib/claude.ts";
import { deniedSuffix, reportDenials } from "./lib/denials.ts";
import { stuckProblems } from "./lib/checks.ts";
import { enrichNote, enrichQueue } from "./lib/enrich-note.ts";
import { withJob } from "./lib/run.ts";
import { gate } from "./lib/gate.ts";
import { makeScratch } from "./lib/scratch.ts";

const MAX_PER_RUN = 8;
const HELD_FILE = join(VAULT_ROOT, "_Claude", "enrich-held.json");
const HOLD_MS = 7 * 86_400_000;
const HELD_CAP = 500;
type Held = Record<string, { mtime: number; at: number }>;

function mtimeOf(rel: string): number | null {
	try { return statSync(join(VAULT_ROOT, rel)).mtimeMs; } catch { return null; }
}

function loadHeld(now: number): Held {
	let raw: Held = {};
	try { raw = JSON.parse(readFileSync(HELD_FILE, "utf-8")) as Held; } catch {}
	return Object.fromEntries(Object.entries(raw).filter(([rel, h]) => h && mtimeOf(rel) === h.mtime && now - h.at < HOLD_MS));
}

function saveHeld(held: Held): void {
	const kept = Object.entries(held).sort(([, a], [, b]) => b.at - a.at).slice(0, HELD_CAP);
	const tmp = `${HELD_FILE}.tmp`;
	writeFileSync(tmp, JSON.stringify(Object.fromEntries(kept), null, 1) + "\n");
	renameSync(tmp, HELD_FILE);
}

withJob("enrich", () => {
	const wait = gate("enrich", "building");
	if (wait) return { line: wait, quiet: true };
	const pending = enrichQueue();
	if (pending.length === 0) return { line: "nothing to enrich" };

	const now = Date.now();
	const held = loadHeld(now);
	const stuck = pending.filter((rel) => rel in held || stuckProblems(rel).length > 0);
	const batch = pending.filter((rel) => !stuck.includes(rel)).slice(0, MAX_PER_RUN);
	const spent: ClaudeResult[] = [];
	let ok = 0;
	let conflicts = 0;
	const scratch = makeScratch("enrich");
	const summary = (tried: number): string =>
		`enriched ${ok}/${tried}${stuck.length ? ` · stuck ${stuck.length}` : ""}${conflicts ? ` · conflict ${conflicts}` : ""}${deniedSuffix(spent)}`;
	try {
		for (const [i, rel] of batch.entries()) {
			const out = enrichNote(rel, { type: true, link: true, noLinkOk: true }, "Shape this one note.", scratch, i + 1);
			spent.push(out.result);
			reportDenials("enrich", out.result);
			if (!out.result.ok) {
				throw new Error(`claude failed · ${out.result.reason ?? "unknown"} · ${summary(i + 1)}`);
			}
			if (out.kept) ok++;
			if (out.conflict) conflicts++;
			const m = !out.kept && !out.conflict ? mtimeOf(rel) : null;
			if (m !== null) held[rel] = { mtime: m, at: now };
		}
	} finally {
		scratch.drop();
		saveHeld(held);
	}

	const tokens = spent.reduce((n, s) => n + s.tokens, 0);
	return { line: `${summary(batch.length)} · queue ${pending.length - ok} · ${tokens}tok` };
});
