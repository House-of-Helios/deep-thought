import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { VAULT_ROOT } from "../../lib/config.ts";
import { ATOMIC_TYPES } from "../../lib/frontmatter.ts";
import { linkTargets, listNoteFiles } from "../../lib/wikilinks.ts";
import { runClaude, type ClaudeResult } from "./claude.ts";
import { noteProblems, snapshot } from "./checks.ts";
import { commitOwned } from "./run.ts";
import { moveIntoPlace, type Scratch } from "./scratch.ts";

export type EnrichNeed = { type?: boolean; link?: boolean; noLinkOk?: boolean };
export type EnrichOutcome = { result: ClaudeResult; kept: boolean; conflict?: boolean };

const NO_LINK_FOUND = /^no_link_found\s*:.*\r?\n/m;
const NO_LINK_PROBLEM = "no [[wikilink]] in body";

export function enrichQueue(): string[] {
	const knowledge = join(VAULT_ROOT, "04-Knowledge") + "/";
	const found: { rel: string; mtime: number }[] = [];
	for (const f of listNoteFiles(VAULT_ROOT)) {
		if (!f.startsWith(knowledge)) continue;
		if (relative(VAULT_ROOT, f).split("/").some((seg) => seg.startsWith("_"))) continue;
		const text = readFileSync(f, "utf-8");
		const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
		const fm = m?.[1] ?? "";
		if (/^superseded\s*:/m.test(fm)) continue;
		const type = fm.match(/^type[ \t]*:[ \t]*["']?([^"'\r\n]*?)["']?\s*$/m)?.[1] ?? "";
		const linked = linkTargets(m ? text.slice(m[0].length) : text).length > 0;
		if (ATOMIC_TYPES.has(type) && (linked || NO_LINK_FOUND.test(fm + "\n"))) continue;
		found.push({ rel: relative(VAULT_ROOT, f), mtime: statSync(f).mtimeMs });
	}
	return found.sort((a, b) => a.mtime - b.mtime || a.rel.localeCompare(b.rel)).map((n) => n.rel);
}

export function enrichNote(rel: string, need: EnrichNeed, task: string, scratch: Scratch, n: number): EnrichOutcome {
	const before = snapshot(rel);
	const copyRel = `${scratch.rel}/${n}.md`;
	const copyAbs = join(scratch.abs, `${n}.md`);
	writeFileSync(copyAbs, before ?? "");
	const result = runClaude({
		agent: "enricher",
		model: "sonnet",
		maxTurns: 12,
		tools: ["Read", "Grep", "Glob", "Edit"],
		allowed: ["Read", "Grep", "Glob", `Edit(${copyRel})`],
		timeoutSec: 600,
		prompt:
			`Note: ${rel}\nWorking copy: ${copyRel}\n\n${task}\n\n` +
			`The note lives at ${rel}; use that path for its project and folder context. ` +
			`Make your edits ONLY to the working copy at ${copyRel} — do not edit ${rel} or any other file, ` +
			`and do not rename or split it. Code checks the working copy and moves it into place.`,
	});
	if (before === null || !result.ok) return { result, kept: false };
	const copy = readFileSync(copyAbs, "utf-8");
	const copyFm = copy.match(/^---\r?\n([\s\S]*?\r?\n)---/)?.[1] ?? "";
	const marked = NO_LINK_FOUND.test(copyFm);
	const problems = noteProblems(copyRel, need).filter((p) => !(p === NO_LINK_PROBLEM && need.noLinkOk && marked));
	if (problems.length > 0) return { result, kept: false };
	if (marked && !problems.length && linkTargets(copy.slice(copy.indexOf("\n---", 3) + 4)).length > 0) {
		writeFileSync(copyAbs, copy.replace(NO_LINK_FOUND, ""));
	}
	if (!moveIntoPlace(copyAbs, rel, before)) return { result, kept: false, conflict: true };
	commitOwned([rel], `enrich: ${basename(rel, ".md")}`);
	return { result, kept: true };
}
