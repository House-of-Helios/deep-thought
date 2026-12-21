#!/usr/bin/env node

import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";

import { VAULT_ROOT } from "./lib/config.ts";
import { listNoteFiles, linkTargets } from "./lib/wikilinks.ts";
const asJson = process.argv.includes("--json");
const sinceArg = (() => {
	const i = process.argv.indexOf("--since");
	return i !== -1 ? process.argv[i + 1] : undefined;
})();
const sinceMs = sinceArg ? Date.parse(sinceArg) : undefined;

type Note = {
	path: string;
	title: string;
	mtimeMs: number;
	superseded: boolean;
	text: string;
};

const notes: Note[] = [];
const titleToNote = new Map<string, Note>();

for (const p of listNoteFiles(VAULT_ROOT)) {
	const title = basename(p, ".md").toLowerCase();
	const text = readFileSync(p, "utf-8");
	const fmEnd = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
	const fm = fmEnd !== -1 ? text.slice(3, fmEnd) : "";
	const superseded = /^superseded:[ \t]*\S/m.test(fm);
	const note: Note = { path: p, title, mtimeMs: statSync(p).mtimeMs, superseded, text };
	notes.push(note);
	if (!titleToNote.has(title)) titleToNote.set(title, note);
}

const outboundResolved = new Map<string, number>();
const inbound = new Map<string, number>();

for (const n of notes) {
	const seenTargets = new Set<string>();
	for (const target of linkTargets(n.text)) {
		if (target === n.title) continue;
		if (!titleToNote.has(target)) continue;
		seenTargets.add(target);
	}
	outboundResolved.set(n.title, seenTargets.size);
	for (const t of seenTargets) inbound.set(t, (inbound.get(t) ?? 0) + 1);
}

const orphans = notes
	.filter((n) => !n.superseded)
	.filter((n) => (outboundResolved.get(n.title) ?? 0) === 0 && (inbound.get(n.title) ?? 0) === 0)
	.filter((n) => sinceMs === undefined || n.mtimeMs >= sinceMs)
	.map((n) => n.path.slice(VAULT_ROOT.length + 1))
	.sort();

const scopeLabel = sinceArg ? ` (touched since ${sinceArg})` : "";

if (asJson) {
	console.log(JSON.stringify({ scanned: notes.length, orphans }, null, 2));
} else if (orphans.length === 0) {
	console.log(`${notes.length} notes scanned — no orphans${scopeLabel}. Every note is linked.`);
} else {
	console.log(`${notes.length} notes scanned — ${orphans.length} orphan(s)${scopeLabel} (degree 0, weave a wikilink-as-prose):\n`);
	for (const o of orphans) console.log(`  ○ ${o}`);
}
