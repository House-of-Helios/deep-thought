import { readFileSync, writeFileSync, unlinkSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { VAULT_ROOT } from "../../lib/config.ts";
import { ATOMIC_TYPES, extractFrontmatter, getField } from "../../lib/frontmatter.ts";
import { listNoteFiles, noteTitles, linkTargets } from "../../lib/wikilinks.ts";

const MIN_BODY = 40;

function checkedPath(relPath: string): string {
	if (!relPath || isAbsolute(relPath) || relPath.split(/[\\/]/).includes("..")) {
		throw new Error(`unsafe path: ${relPath}`);
	}
	const abs = join(VAULT_ROOT, relPath);
	try {
		if (statSync(abs).isDirectory()) throw new Error(`path is a directory: ${relPath}`);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
	}
	return abs;
}

function yamlLooksValid(fm: string): boolean {
	for (const line of fm.split("\n")) {
		if (!line.trim() || line.trimStart().startsWith("#")) continue;
		if (/^\s/.test(line) || /^-(\s|$)/.test(line)) continue;
		if (!/^[A-Za-z0-9_][\w .-]*:(\s|$)/.test(line)) return false;
	}
	return true;
}

export function snapshot(relPath: string): string | null {
	const abs = checkedPath(relPath);
	try {
		return readFileSync(abs, "utf-8");
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw e;
	}
}

export function noteProblems(relPath: string, need: { type?: boolean; link?: boolean }): string[] {
	const abs = checkedPath(relPath);
	let text: string;
	try {
		text = readFileSync(abs, "utf-8");
	} catch {
		return [`cannot read ${relPath}`];
	}
	const problems: string[] = [];
	const ex = extractFrontmatter(text);
	const fmOk = !!ex && yamlLooksValid(ex.fm);
	if (!fmOk) problems.push(FM_PROBLEM);
	const body = ex ? ex.body : text;
	if (need.type && !(fmOk && ATOMIC_TYPES.has(getField(ex!.fm, "type") ?? ""))) {
		problems.push("missing or off-list `type:` in frontmatter");
	}
	const targets = linkTargets(body);
	if (need.link && targets.length === 0) problems.push("no [[wikilink]] in body");
	if (targets.length) {
		const titles = noteTitles(listNoteFiles(VAULT_ROOT));
		for (const t of new Set(targets)) if (!titles.has(t)) problems.push(`${DANGLING}[[${t}]]`);
	}
	if (body.trim().length < MIN_BODY) problems.push(SHORT_PROBLEM);
	return problems;
}

const FM_PROBLEM = "frontmatter missing or won't parse";
const DANGLING = "dangling wikilink ";
const SHORT_PROBLEM = `body shorter than ${MIN_BODY} chars`;

export function stuckProblems(relPath: string): string[] {
	return noteProblems(relPath, {}).filter((p) => p === SHORT_PROBLEM || p.startsWith(DANGLING) || p.startsWith("cannot read"));
}

export function restore(relPath: string, before: string | null): void {
	const abs = checkedPath(relPath);
	if (before !== null) {
		if (snapshot(relPath) !== before) writeFileSync(abs, before);
	} else {
		try { unlinkSync(abs); } catch {}
	}
}
