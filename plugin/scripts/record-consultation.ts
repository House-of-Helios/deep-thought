#!/usr/bin/env node

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseConsultedWisdom, appendConsultation } from "./lib/archivist.ts";

import { VAULT_ROOT } from "./lib/config.ts";
const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const sinceIdx = argv.indexOf("--since");
const since = sinceIdx !== -1 ? (argv[sinceIdx + 1] ?? null) : null;

const SESSIONS = join(VAULT_ROOT, "06-Sessions");
const WISDOM = join(VAULT_ROOT, "00-Wisdom");

function journalDate(name: string): string | null {
	const m = name.match(/^(\d{4}-\d{2}-\d{2})-/);
	return m ? (m[1] ?? null) : null;
}

function wisdomPath(title: string): string | null {
	const p = join(WISDOM, `${title}.md`);
	return existsSync(p) ? p : null;
}

const journals = existsSync(SESSIONS)
	? readdirSync(SESSIONS, { withFileTypes: true })
			.filter((e) => e.isFile() && e.name.endsWith(".md") && !e.name.startsWith("_"))
			.map((e) => e.name)
			.filter((n) => {
				const d = journalDate(n);
				return d != null && (since == null || d >= since);
			})
	: [];

const byWisdom = new Map<string, Set<string>>();
const unresolved = new Set<string>();

for (const name of journals) {
	const date = journalDate(name);
	if (!date) continue;
	const content = readFileSync(join(SESSIONS, name), "utf-8");
	for (const title of parseConsultedWisdom(content)) {
		if (!wisdomPath(title)) {
			unresolved.add(title);
			continue;
		}
		if (!byWisdom.has(title)) byWisdom.set(title, new Set());
		byWisdom.get(title)?.add(date);
	}
}

const updated: string[] = [];
for (const [title, dates] of byWisdom) {
	const path = wisdomPath(title);
	if (!path) continue;
	let content = readFileSync(path, "utf-8");
	let changed = false;
	for (const date of Array.from(dates).sort()) {
		const res = appendConsultation(content, date);
		content = res.content;
		changed = changed || res.changed;
	}
	if (changed) {
		updated.push(`${title} ← ${Array.from(dates).sort().join(", ")}`);
		if (!dryRun) writeFileSync(path, content);
	}
}

const tag = dryRun ? "[dry-run] " : "";
if (updated.length === 0 && unresolved.size === 0) {
	console.log("no new Wisdom consultations to record");
} else {
	for (const u of updated) console.log(`${tag}consulted: ${u}`);
	for (const u of unresolved) console.log(`⚠ unresolved Wisdom title in a journal: [[${u}]]`);
	console.log(`${tag}summary: ${updated.length} Wisdom docs updated, ${unresolved.size} unresolved titles`);
}
