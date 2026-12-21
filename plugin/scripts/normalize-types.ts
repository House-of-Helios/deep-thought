#!/usr/bin/env node

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { VAULT_ROOT } from "./lib/config.ts";
const dryRun = process.argv.includes("--dry-run");
const KNOWLEDGE = join(VAULT_ROOT, "04-Knowledge");

const VALID = new Set([
	"observation", "pattern", "question", "number",
	"decision", "experiment", "learning", "tool-note", "wisdom",
]);

const SYNONYMS: Record<string, string> = {
	insight: "observation",
	gotcha: "observation",
	note: "observation",
	fix: "tool-note",
	recipe: "tool-note",
	"tool": "tool-note",
	lesson: "learning",
	finding: "observation",
	"root-cause": "observation",
	claim: "observation",
	principle: "learning",
	workflow: "tool-note",
	method: "tool-note",
	convention: "decision",
	standard: "decision",
	hypothesis: "experiment",
	bet: "experiment",
	technique: "tool-note",
	trick: "tool-note",
};

const FIELD_CONFUSIONS = new Set([
	"project", "source", "distilled", "tags", "related", "status", "version", "type",
	"knowledge", "04-knowledge", "04 knowledge",
	"user", "feedback", "reference",
]);

function walk(dir: string): string[] {
	const out: string[] = [];
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const p = join(dir, e.name);
		if (e.isDirectory()) out.push(...walk(p));
		else if (e.name.endsWith(".md") && !e.name.startsWith("_")) out.push(p);
	}
	return out;
}

const remapped: string[] = [];
const cleared: string[] = [];
const unknown: string[] = [];
const versioned: string[] = [];

for (const f of walk(KNOWLEDGE)) {
	const text = readFileSync(f, "utf-8");
	if (!text.startsWith("---")) continue;
	const end = text.indexOf("\n---", 3);
	if (end === -1) continue;
	const fm = text.slice(3, end);
	const m = fm.match(/^type:[ \t]*["']?([^"'\n]+?)["']?\s*$/m);
	if (!m) continue;
	const type = (m[1] ?? "").trim().toLowerCase();
	const name = f.split("/").pop();

	let next = text;
	let touched = false;

	if (!VALID.has(type)) {
		const target = SYNONYMS[type];
		if (target) {
			remapped.push(`${name}: '${type}' → '${target}'`);
			next = next.replace(/^type:\s*["']?[^"'\n]+?["']?\s*$/m, `type: ${target}`);
			touched = true;
		} else if (FIELD_CONFUSIONS.has(type)) {
			cleared.push(`${name} ('${type}' is not a valid type → re-queued for enrich)`);
			next = next.replace(/^type:\s*["']?[^"'\n]+?["']?\s*\n/m, "");
			touched = true;
		} else {
			unknown.push(`${name} → '${type}' (no safe mapping)`);
		}
	}

	if (!/^version[ \t]*:/m.test(fm) && /^type: .+$/m.test(next)) {
		next = next.replace(/^type: .+$/m, (line) => `${line}\nversion: 1`);
		versioned.push(`${name}`);
		touched = true;
	}

	if (touched && !dryRun) writeFileSync(f, next);
}

const tag = dryRun ? "[dry-run] " : "";
if (remapped.length === 0 && cleared.length === 0 && unknown.length === 0 && versioned.length === 0) {
	console.log("all type: values valid + versioned — nothing to normalize");
} else {
	for (const r of remapped) console.log(`${tag}remapped ${r}`);
	for (const c of cleared) console.log(`${tag}cleared ${c}`);
	for (const v of versioned) console.log(`${tag}+version: ${v}`);
	for (const u of unknown) console.log(`${tag}left for enrich: ${u}`);
	console.log(
		`${tag}summary: ${remapped.length} remapped, ${cleared.length} cleared, ${versioned.length} versioned, ${unknown.length} unknown`,
	);
}
