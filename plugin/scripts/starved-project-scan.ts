#!/usr/bin/env node

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { readState, writeState, acquireLock, releaseLock, type DTState } from "./lib/dt-state.ts";

import { VAULT_ROOT } from "./lib/config.ts";
import { isSuperseded } from "./lib/archivist.ts";
const PROJECTS_DIR = join(VAULT_ROOT, "04-Knowledge", "projects");
const WISDOM_DIR = join(VAULT_ROOT, "00-Wisdom");

const MIN_FOR_SYNTH = 8;
const RECENT_DAYS = 14;

function atomicCount(project: string): number {
	const dir = join(PROJECTS_DIR, project);
	try {
		const living = (f: string): boolean => {
			try { return !isSuperseded(readFileSync(join(dir, f), "utf-8")); } catch { return true; }
		};
		return readdirSync(dir).filter((f) => f.endsWith(".md") && !f.startsWith("_") && living(f)).length;
	} catch {
		return 0;
	}
}

function playbooksByProject(): Record<string, number> {
	const out: Record<string, number> = {};
	if (!existsSync(WISDOM_DIR)) return out;
	let files: string[];
	try {
		files = readdirSync(WISDOM_DIR).filter((f) => f.endsWith(".md") && !f.startsWith("_"));
	} catch {
		return out;
	}
	for (const f of files) {
		let c = "";
		try {
			c = readFileSync(join(WISDOM_DIR, f), "utf-8");
		} catch {
			continue;
		}
		if (isSuperseded(c)) continue;
		const projs = (c.match(/^projects:[ \t]*\[([^\]]*)\]/m)?.[1] ?? "")
			.split(",").map((s) => s.trim()).filter(Boolean);
		for (const p of projs) out[p] = (out[p] ?? 0) + 1;
	}
	return out;
}

function daysSince(iso: string | undefined): number {
	if (!iso) return Infinity;
	const t = Date.parse(iso);
	return Number.isNaN(t) ? Infinity : (Date.now() - t) / 86_400_000;
}

type Row = { project: string; atomic: number; playbooks: number; score: number; recent: boolean };

function rank(state: DTState): Row[] {
	const scans = (state as DTState & { project_synth_scans?: Record<string, string> })
		.project_synth_scans ?? {};
	const pbs = playbooksByProject();
	let projects: string[] = [];
	try {
		projects = readdirSync(PROJECTS_DIR, { withFileTypes: true })
			.filter((e) => e.isDirectory()).map((e) => e.name);
	} catch {
		return [];
	}
	const rows: Row[] = projects.map((project) => {
		const atomic = atomicCount(project);
		const playbooks = pbs[project] ?? 0;
		const score = playbooks === 0 ? atomic : atomic / (playbooks + 1);
		const recent = daysSince(scans[project]) < RECENT_DAYS;
		return { project, atomic, playbooks, score, recent };
	});
	return rows.sort((a, b) => b.score - a.score);
}

async function stamp(project: string, at: string): Promise<void> {
	if (!(await acquireLock())) {
		process.stderr.write("could not acquire state lock\n");
		process.exit(1);
	}
	try {
		const state = readState();
		if (!state) {
			process.stderr.write("could not read state\n");
			process.exitCode = 1;
			return;
		}
		const s = state as DTState & { project_synth_scans?: Record<string, string> };
		s.project_synth_scans = { ...(s.project_synth_scans ?? {}), [project]: at };
		writeState(s);
		process.stdout.write(`stamped project_synth_scans[${project}]\n`);
	} finally {
		releaseLock();
	}
}

async function main() {
	const args = process.argv.slice(2);
	const stampIdx = args.indexOf("--stamp");
	if (stampIdx !== -1) {
		const project = args[stampIdx + 1];
		const at = args[stampIdx + 2];
		if (!project || (at !== undefined && Number.isNaN(Date.parse(at)))) {
			process.stderr.write("--stamp needs a project name (and optionally an ISO time)\n");
			process.exit(1);
		}
		try {
			await stamp(project, at !== undefined ? new Date(Date.parse(at)).toISOString() : new Date().toISOString());
		} catch (e) {
			process.stderr.write(`stamp failed: ${(e as Error).message}\n`);
			process.exit(1);
		}
		return;
	}

	const state = readState();
	if (!state) {
		process.stdout.write("PICK: none (no state)\n");
		process.exit(0);
	}
	const rows = rank(state);
	process.stdout.write("project           atomic  playbooks  score  recent-scan\n");
	for (const r of rows) {
		process.stdout.write(
			`${r.project.padEnd(17)} ${String(r.atomic).padStart(6)} ${String(r.playbooks).padStart(10)} ${r.score.toFixed(1).padStart(6)}  ${r.recent ? "yes" : "-"}\n`,
		);
	}
	const pick = rows.find((r) => r.atomic >= MIN_FOR_SYNTH && !r.recent);
	process.stdout.write(
		pick
			? `\nPICK: ${pick.project} (${pick.atomic} notes, ${pick.playbooks} playbooks) — feed its corpus to pattern-watcher in ≤40-note slices; draft survivors; then --stamp ${pick.project}\n`
			: "\nPICK: none (all starved projects swept within 14d, or none ≥8 notes)\n",
	);
	process.exit(0);
}

main().catch(() => process.exit(0));
