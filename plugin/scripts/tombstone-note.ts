#!/usr/bin/env node

import { readFileSync, writeFileSync, existsSync, readdirSync, realpathSync, appendFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { buildTombstone, isSuperseded, type TombstoneOpts } from "./lib/archivist.ts";

import { VAULT_ROOT } from "./lib/config.ts";
import { dayOf } from "./lib/day.ts";

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const FLAG_VALUE_OPTS = new Set(["--verdict", "--date"]);

function flagValue(name: string): string | null {
	const i = argv.indexOf(name);
	return i !== -1 && argv[i + 1] ? (argv[i + 1] ?? null) : null;
}

const pos: string[] = [];
for (let i = 0; i < argv.length; i++) {
	const a = argv[i] ?? "";
	if (a.startsWith("--")) {
		if (FLAG_VALUE_OPTS.has(a)) i++;
		continue;
	}
	pos.push(a);
}

const [loserArg, winnerTitle, reason] = pos;
if (!loserArg || !winnerTitle || !reason) {
	console.error(
		'usage: tombstone-note.ts <loser> <winnerTitle> "<reason>" [--verdict ...] [--date YYYY-MM-DD] [--dry-run]',
	);
	process.exit(2);
}

if (isAbsolute(loserArg) || loserArg.split(/[\\/]/).includes("..") || !loserArg.endsWith(".md")) {
	console.error(`tombstone: refusing ${loserArg} — need a vault-relative .md path with no ..`);
	process.exit(1);
}
const loserAbs = join(VAULT_ROOT, loserArg);
if (!existsSync(loserAbs)) {
	console.error(`tombstone: loser note not found: ${loserAbs}`);
	process.exit(1);
}

{
	const root = realpathSync(VAULT_ROOT);
	const scope = (process.env["DT_TOMBSTONE_SCOPE"] ?? "04-Knowledge/")
		.split(",").map((p) => p.trim().replace(/\/*$/, "")).filter(Boolean);
	const real = realpathSync(loserAbs);
	if (!scope.some((p) => real.startsWith(join(root, p) + "/"))) {
		console.error(`tombstone: refusing ${loserArg} — resolves outside ${scope.join(", ")}`);
		process.exit(1);
	}
}

function findNote(title: string): string | null {
	const want = `${title}.md`;
	const roots = [join(VAULT_ROOT, "04-Knowledge"), join(VAULT_ROOT, "00-Wisdom")];
	const walk = (dir: string): string | null => {
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return null;
		}
		for (const e of entries) {
			const p = join(dir, e.name);
			if (e.isDirectory()) {
				const hit = walk(p);
				if (hit) return hit;
			} else if (e.name === want) {
				return p;
			}
		}
		return null;
	};
	for (const r of roots) {
		const hit = walk(r);
		if (hit) return hit;
	}
	return null;
}

const winnerPath = findNote(winnerTitle);
if (!winnerPath) {
	console.error(`tombstone: winner [[${winnerTitle}]] does not resolve to a real note — refusing to point a tombstone at a ghost`);
	process.exit(1);
}
if (winnerTitle.toLowerCase() === basename(loserAbs, ".md").toLowerCase()) {
	console.error(`tombstone: winner [[${winnerTitle}]] is the loser itself — refusing`);
	process.exit(1);
}
if (isSuperseded(readFileSync(winnerPath, "utf-8"))) {
	console.error(`tombstone: winner [[${winnerTitle}]] is itself superseded — point at the note that replaced it`);
	process.exit(1);
}

const date = flagValue("--date") ?? dayOf();
const verdict = flagValue("--verdict") as TombstoneOpts["verdict"] | null;
const loserClaim = basename(loserAbs).replace(/\.md$/, "");

const original = readFileSync(loserAbs, "utf-8");
const { content, alreadyDone } = buildTombstone(original, loserClaim, {
	winnerTitle,
	reason,
	date,
	...(verdict ? { verdict } : {}),
});

if (alreadyDone) {
	console.log(`already tombstoned: ${loserArg}`);
	process.exit(0);
}
if (dryRun) {
	console.log(`[dry-run] would tombstone: ${loserArg} → superseded-by [[${winnerTitle}]] (${verdict ?? "supersede"})`);
	process.exit(0);
}

writeFileSync(loserAbs, content);
const ownedLog = process.env["DT_TOMBSTONE_LOG"];
if (ownedLog) appendFileSync(ownedLog, `${loserArg}\n`);
console.log(`tombstoned: ${loserArg} → [[${winnerTitle}]] (${date}, ${verdict ?? "supersede"})`);
