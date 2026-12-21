import { readdirSync } from "node:fs";
import { join } from "node:path";
import { VAULT_ROOT, scriptCommand } from "../lib/config.ts";
import { readState } from "../lib/dt-state.ts";
import { runClaude } from "./lib/claude.ts";
import { deniedSuffix, reportDenials } from "./lib/denials.ts";
import { restore, snapshot } from "./lib/checks.ts";
import { commitOwned, withJob } from "./lib/run.ts";
import { gate } from "./lib/gate.ts";
import { script } from "./lib/script.ts";

const STALE_AUDIT_MS = 2 * 3600 * 1000;
const BUNDLE_DIR = "06-Sessions/_bundles";
const STATE_CLI = scriptCommand("bundle-state.ts");

const SCAN_MAX = 6000;

const scan = (file: string, args: string[]): string => {
	let out: string;
	try { out = script(file, args).trim(); } catch (e) { out = `(scan failed: ${(e as Error).message})`; }
	return out.length > SCAN_MAX ? `${out.slice(0, SCAN_MAX)}\n… (${out.length - SCAN_MAX} more chars cut)` : out;
};

const docs = (): string[] => {
	try { return readdirSync(join(VAULT_ROOT, BUNDLE_DIR)).map((f) => `${BUNDLE_DIR}/${f}`); } catch { return []; }
};

withJob("bundle", () => {
	const wait = gate("bundle", "building");
	if (wait) return { line: wait, quiet: true };
	const state = readState();
	if (!state) throw new Error("cannot read .dt-state.json");
	const progress = `${state.session_in_bundle}/${state.bundle_size}`;

	if (state.audit_in_progress != null) {
		const started = state.audit_started_at ? Date.parse(state.audit_started_at) : NaN;
		if (Number.isFinite(started) && Date.now() - started <= STALE_AUDIT_MS) {
			return { line: `bundle ${state.audit_in_progress} audit in progress` };
		}
		script("bundle-state.ts", ["abort"]);
	} else if (state.session_in_bundle < state.bundle_size) {
		return { line: `no bundle due (${progress})` };
	}

	const before = readState()!;
	const n = before.current_bundle;
	const snap = new Map(docs().map((p) => [p, snapshot(p)] as const));
	const rollBack = (): void => {
		const now = readState();
		if (now && now.current_bundle > n) return;
		try {
			if (now?.audit_in_progress != null) script("bundle-state.ts", ["abort"]);
		} finally {
			for (const p of new Set([...snap.keys(), ...docs()])) restore(p, snap.get(p) ?? null);
		}
	};
	const fail = (message: string): never => {
		try {
			rollBack();
		} catch (e) {
			console.error(`bundle: rollback incomplete: ${(e as Error).message}`);
		}
		throw new Error(message);
	};
	const since = (before.last_audit_completed_at ?? new Date(Date.now() - 7 * 86400e3).toISOString()).slice(0, 10);
	const scans =
		`### normalize-types.ts --dry-run\n${scan("normalize-types.ts", ["--dry-run"])}\n\n` +
		`### ghost-scan.ts\n${scan("ghost-scan.ts", [])}\n\n` +
		`### orphan-scan.ts --since ${since}\n${scan("orphan-scan.ts", ["--since", since])}`;
	const r = runClaude({
		agent: "bundle-auditor",
		model: "sonnet",
		maxTurns: 30,
		tools: ["Read", "Grep", "Glob", "Edit", "Write", "Bash"],
		allowed: [
			"Read", "Grep", "Glob",
			`Edit(${BUNDLE_DIR}/**)`,
			`Bash(${STATE_CLI} *)`,
			`Bash(${scriptCommand("ensure-open-bundle.ts")} --apply)`,
		],
		timeoutSec: 1800,
		prompt:
			`Close bundle ${n} now.\n\n` +
			"This is a headless run: no human is present, so never stop to ask or offer options — finish the close. " +
			"Bash runs only `bundle-state.ts` and `ensure-open-bundle.ts --apply`; use Read, Grep and Glob for everything else. " +
			"If a section can't be filled, say so in that section and still close.\n\n" +
			"The mechanical scans already ran; use their output below for the audit sections, don't re-run them.\n\n" +
			scans,
	});
	reportDenials("bundle", r);
	if (!r.ok) fail(`claude failed · ${r.reason ?? "unknown"}`);

	const after = readState();
	if (!after || after.audit_in_progress != null || after.current_bundle <= n) fail(`bundle ${n} did not close; rolled back${r.said ? ` · said: ${r.said.slice(-160)}` : ""} · see _Claude/calls/bundle-auditor.json`);
	commitOwned([BUNDLE_DIR, ".dt-state.json"], `bundle: close ${String(n).padStart(3, "0")}`);
	return { line: `bundle ${n} closed · now ${after.current_bundle} (${after.session_in_bundle}/${after.bundle_size}) · ${r.tokens}tok${deniedSuffix([r])}` };
});
