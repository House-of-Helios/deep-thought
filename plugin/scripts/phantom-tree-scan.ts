#!/usr/bin/env node

import { readdirSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";

import { VAULT_ROOT, VAULT_NAME, PROJECTS_NAME } from "./lib/config.ts";

const asJson = process.argv.includes("--json");

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TIER_UNDER_VAULT = new RegExp(`/${esc(VAULT_NAME)}$`);
const DOUBLED_SEGMENT = new RegExp(`/(${esc(PROJECTS_NAME)}|${esc(VAULT_NAME)})/\\1$`);

const SCAN_ROOT = dirname(VAULT_ROOT);
const PRUNE = new Set([
	"node_modules",
	".git",
	"dist",
	".vite",
	".turbo",
	".next",
	".obsidian",
	".build",
]);
const TIERS = /^(04-Knowledge|00-Wisdom|05-Connections|06-Sessions|01-Atlas)$/;

type Phantom = { dir: string; reason: string; mdCount: number };
const phantoms: Phantom[] = [];

function countMd(dir: string): number {
	let n = 0;
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return 0;
	}
	for (const e of entries) {
		if (e.isDirectory()) n += countMd(join(dir, e.name));
		else if (e.name.endsWith(".md")) n++;
	}
	return n;
}

function walk(dir: string): void {
	if (resolve(dir) === resolve(VAULT_ROOT)) return;
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const e of entries) {
		if (!e.isDirectory() || PRUNE.has(e.name)) continue;
		const p = join(dir, e.name);
		const norm = resolve(p).replaceAll("\\", "/");

		if (TIERS.test(e.name) && TIER_UNDER_VAULT.test(resolve(dir))) {
			phantoms.push({
				dir: norm,
				reason: `vault tier "${e.name}" under a non-canonical Deep Thought root`,
				mdCount: countMd(p),
			});
			continue;
		}
		const doubled = norm.match(DOUBLED_SEGMENT);
		if (doubled) {
			phantoms.push({
				dir: norm,
				reason: `doubled path segment "${doubled[1]}"`,
				mdCount: countMd(p),
			});
		}
		walk(p);
	}
}
walk(SCAN_ROOT);

if (asJson) {
	console.log(JSON.stringify(phantoms, null, 2));
} else if (phantoms.length === 0) {
	console.log(`No phantom vault trees under ${SCAN_ROOT}. Canonical root is whole.`);
} else {
	console.log(`⚠️ ${phantoms.length} phantom vault tree(s) — fabricated OUTSIDE ${VAULT_ROOT}:\n`);
	for (const p of phantoms) {
		console.log(`  ✖ ${p.dir}\n      ${p.reason} — ${p.mdCount} .md file(s) to relocate, then delete the tree.`);
	}
}
