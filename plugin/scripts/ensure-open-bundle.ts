#!/usr/bin/env node

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readState, journalKey } from "./lib/dt-state.ts";
import { listJournalRelPaths, listClosedJournalKeys } from "./lib/journals.ts";

import { VAULT_ROOT } from "./lib/config.ts";
import { splitFrontmatter, fmGet } from "./lib/archivist.ts";
const apply = process.argv.includes("--apply");
const pad = (n: number) => String(n).padStart(3, "0");
const bundlePath = (n: number) => join(VAULT_ROOT, "06-Sessions", "_bundles", `bundle-${pad(n)}.md`);

function openSessionKeys(): string[] {
	const closed = listClosedJournalKeys(VAULT_ROOT);
	return listJournalRelPaths(VAULT_ROOT)
		.map(journalKey)
		.filter((k) => !closed.has(k))
		.sort();
}

function setSessionsBlock(fm: string, keys: readonly string[]): string {
	const items = keys.map((k) => `  - "${k}"`).join("\n");
	return fm.replace(/^sessions\s*:\s*\n(?:[ \t]+-.*\n?)*/m, `sessions:\n${items}\n`);
}

function setIncludedBlock(body: string, keys: readonly string[]): string {
	const links = keys.map((k) => `[[${k}]]`).join("\n");
	const re = /(## Sessions Included in Bundle\n)(?:\[\[.*\]\]\n?)*/;
	if (re.test(body)) return body.replace(re, `$1${links}\n`);
	return body;
}

function buildStub(n: number, keys: readonly string[]): string {
	const opened = keys.length ? (keys[0].match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "") : "";
	const prev = n > 1 ? `"bundle-${pad(n - 1)}"` : "null";
	const fm = [
		"---",
		"type: bundle",
		"version: 1",
		`bundle_number: "${pad(n)}"`,
		"sessions:",
		...keys.map((k) => `  - "${k}"`),
		`prev_bundle: ${prev}`,
		"next_bundle: null",
		`opened: ${opened}`,
		"closed: null",
		"audit_status: in_progress",
		"retroactive: false",
		"---",
	].join("\n");
	const included = keys.map((k) => `[[${k}]]`).join("\n");
	const chainBack = n > 1 ? `← [[bundle-${pad(n - 1)}]]\n\n` : "";
	const body = [
		"",
		"## Sessions Included in Bundle",
		included,
		"",
		`# Bundle ${pad(n)} (open — ${keys.length} of 7 sessions)`,
		"",
		chainBack +
			"_Bundle open — `audit_status: in_progress`. `bundle-auditor` writes the narrative and the audit summary when the bundle closes. The healer keeps `sessions:` in step as journals land._",
		"",
	].join("\n");
	return fm + "\n" + body;
}

const state = readState();
if (!state) {
	console.error("ensure-open-bundle: cannot read state");
	process.exit(1);
}
const n = state.current_bundle;
const keys = openSessionKeys();
const path = bundlePath(n);
const changes: string[] = [];

if (!existsSync(path)) {
	changes.push(`create bundle-${pad(n)}.md (${keys.length} sessions, audit_status: in_progress)`);
	if (apply) writeFileSync(path, buildStub(n, keys));
} else {
	const src = readFileSync(path, "utf-8");
	const parsed = splitFrontmatter(src);
	const status = parsed ? fmGet(parsed.fm, "audit_status") : null;
	if (!parsed || src.includes("\r")) {
		console.error(`bundle-${pad(n)}: frontmatter not readable as LF ---/--- — left untouched`);
	} else if (status === "complete") {
		console.log(`bundle-${pad(n)} is complete — owned by bundle-auditor; nothing to do`);
	} else {
		const newFm = setSessionsBlock(parsed.fm, keys);
		const newBody = setIncludedBlock(parsed.body, keys);
		const next = `---\n${newFm}\n---\n${newBody}`;
		if (next !== src) {
			changes.push(`sync bundle-${pad(n)} session list → ${keys.length} sessions`);
			if (apply) writeFileSync(path, next);
		}
	}
}

if (n > 1) {
	const prevPath = bundlePath(n - 1);
	if (existsSync(prevPath)) {
		const src = readFileSync(prevPath, "utf-8");
		if (/^next_bundle[ \t]*:[ \t]*null[ \t]*$/m.test(src) && /^audit_status[ \t]*:[ \t]*complete/m.test(src)) {
			changes.push(`backfill bundle-${pad(n - 1)} next_bundle → bundle-${pad(n)}`);
			if (apply) {
				let out = src.replace(/^next_bundle[ \t]*:[ \t]*null[ \t]*$/m, `next_bundle: "bundle-${pad(n)}"`);
				out = out.replace(/(^← \[\[bundle-.*\]\]\n)/m, `$1\n→ [[bundle-${pad(n)}]]\n`);
				writeFileSync(prevPath, out);
			}
		}
	}
}

if (!changes.length) console.log(`open bundle bundle-${pad(n)} is present and synced — no change`);
else for (const c of changes) console.log(`${apply ? "DONE" : "WOULD"} ${c}`);
