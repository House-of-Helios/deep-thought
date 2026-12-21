#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { VAULT_ROOT } from "./lib/config.ts";
import { listNoteFiles, noteTitles, linkTargets } from "./lib/wikilinks.ts";
const asJson = process.argv.includes("--json");

const files = listNoteFiles(VAULT_ROOT);
const titles = noteTitles(files);

const ghosts = new Map<string, string[]>();
for (const f of files) {
	for (const target of linkTargets(readFileSync(f, "utf-8"))) {
		if (!titles.has(target)) {
			if (!ghosts.has(target)) ghosts.set(target, []);
			ghosts.get(target)!.push(basename(f));
		}
	}
}

const sorted = [...ghosts.entries()].sort((a, b) => b[1].length - a[1].length);

if (asJson) {
	console.log(
		JSON.stringify(
			sorted.map(([target, refs]) => ({ target, refs })),
			null,
			2,
		),
	);
} else if (sorted.length === 0) {
	console.log(`${files.length} notes scanned — no ghost wikilinks. Graph is whole.`);
} else {
	console.log(
		`${files.length} notes scanned — ${sorted.length} ghost targets (link → no file):\n`,
	);
	for (const [target, refs] of sorted) {
		console.log(`  ✖ [[${target}]]  (${refs.length}×)  ← ${refs.join(", ")}`);
	}
}
