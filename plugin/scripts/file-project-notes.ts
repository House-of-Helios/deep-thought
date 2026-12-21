#!/usr/bin/env node

import { readdirSync, readFileSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";

import { VAULT_ROOT } from "./lib/config.ts";
const dryRun = process.argv.includes("--dry-run");

const KNOWLEDGE = join(VAULT_ROOT, "04-Knowledge");
const PROJECTS = join(KNOWLEDGE, "projects");

const validProjects = new Set(
	existsSync(PROJECTS)
		? readdirSync(PROJECTS, { withFileTypes: true })
				.filter((e) => e.isDirectory())
				.map((e) => e.name)
		: [],
);

function readProject(abs: string): string | null {
	let text: string;
	try {
		text = readFileSync(abs, "utf-8");
	} catch {
		return null;
	}
	if (!text.startsWith("---")) return null;
	const end = text.indexOf("\n---", 3);
	if (end === -1) return null;
	const fm = text.slice(3, end);
	const m = fm.match(/^project:[ \t]*["']?([a-z0-9-]+)["']?\s*$/m);
	return m ? (m[1] ?? null) : null;
}

const moved: string[] = [];
const collisions: string[] = [];
const skipped: string[] = [];

const flat = readdirSync(KNOWLEDGE, { withFileTypes: true }).filter(
	(e) => e.isFile() && e.name.endsWith(".md") && !e.name.startsWith("_"),
);

for (const entry of flat) {
	const src = join(KNOWLEDGE, entry.name);
	const project = readProject(src);
	if (!project) continue;
	if (!validProjects.has(project)) {
		skipped.push(`${entry.name} → unknown project '${project}'`);
		continue;
	}
	const dest = join(PROJECTS, project, entry.name);
	if (existsSync(dest)) {
		collisions.push(`${entry.name} → projects/${project}/ (target exists)`);
		continue;
	}
	if (!dryRun) renameSync(src, dest);
	moved.push(`${entry.name} → projects/${project}/`);
}

const tag = dryRun ? "[dry-run] " : "";
if (moved.length === 0 && collisions.length === 0 && skipped.length === 0) {
	console.log("no flat project-tagged notes — nothing to file");
} else {
	for (const m of moved) console.log(`${tag}filed: ${m}`);
	for (const c of collisions) console.log(`⚠ collision (left in root): ${c}`);
	for (const s of skipped) console.log(`⚠ skipped: ${s}`);
	console.log(
		`${tag}summary: ${moved.length} filed, ${collisions.length} collisions, ${skipped.length} skipped`,
	);
}
