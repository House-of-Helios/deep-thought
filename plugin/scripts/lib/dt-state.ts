
import {
	readFileSync,
	writeFileSync,
	openSync,
	writeSync,
	closeSync,
	unlinkSync,
	statSync,
	renameSync,
} from "node:fs";
import { basename } from "node:path";

import { VAULT_ROOT } from "./config.ts";
const STATE_FILE = `${VAULT_ROOT}/.dt-state.json`;
const STATE_LOCK = `${VAULT_ROOT}/.dt-state.lock`;

export const LOCK_TTL_MS = 10_000;

export type DTState = {
	schema_version: number;
	session_count: number;
	current_bundle: number;
	session_in_bundle: number;
	bundle_size: number;
	audit_in_progress: number | null;
	audit_status: string | null;
	audit_started_at: string | null;
	last_audit_completed_at: string | null;
	last_deep_pass: string | null;
	last_light_pass: string | null;
	narrative_review_cadence: number;
	cross_bundle_audit_cadence: number;
	semantic_threshold_in_project: number;
	semantic_threshold_cross_project: number;
	connection_drafts_promoted: number;
	connection_drafts_rejected: number;
	counted_sessions: string[];
	counted_journals: string[];
	project_synth_scans: Record<string, string>;
};

export const STATE_DEFAULTS: DTState = {
	schema_version: 1,
	session_count: 0,
	current_bundle: 1,
	session_in_bundle: 0,
	bundle_size: 7,
	audit_in_progress: null,
	audit_status: null,
	audit_started_at: null,
	last_audit_completed_at: null,
	last_deep_pass: null,
	last_light_pass: null,
	narrative_review_cadence: 10,
	cross_bundle_audit_cadence: 10,
	semantic_threshold_in_project: 0.7,
	semantic_threshold_cross_project: 0.85,
	connection_drafts_promoted: 0,
	connection_drafts_rejected: 0,
	counted_sessions: [],
	counted_journals: [],
	project_synth_scans: {},
};

export function normalizeState(raw: Partial<DTState>): DTState {
	return { ...STATE_DEFAULTS, ...raw };
}

export function journalKey(relPath: string): string {
	return basename(relPath.replaceAll("\\", "/")).replace(/\.md$/, "");
}

const JOURNAL_CAP = 200;

export function applyJournalTick(
	state: DTState,
	relPath: string,
): { state: DTState; ticked: boolean } {
	const key = journalKey(relPath);
	if (state.counted_journals.includes(key)) {
		return { state, ticked: false };
	}
	const counted_journals = [...state.counted_journals, key].slice(-JOURNAL_CAP);
	return {
		state: {
			...state,
			session_count: state.session_count + 1,
			session_in_bundle: state.session_in_bundle + 1,
			counted_journals,
		},
		ticked: true,
	};
}

export function reconcileCounters(
	state: DTState,
	allJournalRelPaths: readonly string[],
	closedJournalKeys: ReadonlySet<string>,
): DTState {
	const allKeys = Array.from(new Set(allJournalRelPaths.map(journalKey)));
	const openKeys = allKeys.filter((k) => !closedJournalKeys.has(k));
	return {
		...state,
		session_count: allKeys.length,
		session_in_bundle: openKeys.length,
		counted_journals: allKeys.slice(-JOURNAL_CAP),
	};
}

export function openAudit(
	state: DTState,
	bundleNumber: number,
	nowIso: string,
): { state: DTState; error?: string } {
	if (state.audit_in_progress != null) {
		return {
			state,
			error: `audit already in progress for bundle ${state.audit_in_progress}. Run jobs/bundle.ts (it rolls back a stale audit) or bundle-state.ts abort`,
		};
	}
	return {
		state: {
			...state,
			audit_in_progress: bundleNumber,
			audit_started_at: nowIso,
			audit_status: "in_progress",
		},
	};
}

export function closeAudit(state: DTState, bundleNumber: number, nowIso: string): DTState {
	return {
		...state,
		current_bundle: bundleNumber + 1,
		audit_in_progress: null,
		audit_status: "complete",
		audit_started_at: null,
		last_audit_completed_at: nowIso,
	};
}

export function abortAudit(state: DTState): DTState {
	return {
		...state,
		audit_in_progress: null,
		audit_status: "aborted",
		audit_started_at: null,
	};
}

export function shouldReclaimLock(args: {
	pidAlive: boolean;
	mtimeMs: number;
	nowMs: number;
	ttlMs: number;
}): boolean {
	if (!args.pidAlive) return true;
	return args.nowMs - args.mtimeMs > args.ttlMs;
}

export function readState(): DTState | null {
	try {
		const raw = JSON.parse(readFileSync(STATE_FILE, "utf-8")) as Partial<DTState>;
		return normalizeState(raw);
	} catch {
		return null;
	}
}

export function writeState(state: DTState): void {
	const tmp = `${STATE_FILE}.${process.pid}.tmp`;
	writeFileSync(tmp, JSON.stringify(normalizeState(state), null, 2) + "\n");
	renameSync(tmp, STATE_FILE);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pidAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === "EPERM";
	}
}

function tryReclaimStaleLock(): void {
	try {
		const raw = readFileSync(STATE_LOCK, "utf-8").trim();
		const pid = Number.parseInt(raw, 10);
		const mtimeMs = statSync(STATE_LOCK).mtimeMs;
		const alive = Number.isFinite(pid) ? pidAlive(pid) : Date.now() - mtimeMs < 1000;
		if (
			shouldReclaimLock({ pidAlive: alive, mtimeMs, nowMs: Date.now(), ttlMs: LOCK_TTL_MS })
		) {
			unlinkSync(STATE_LOCK);
		}
	} catch {
	}
}

let held = false;
let exitHooked = false;

export async function acquireLock(timeoutMs = 5000): Promise<boolean> {
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		try {
			const fd = openSync(STATE_LOCK, "wx");
			writeSync(fd, String(process.pid));
			closeSync(fd);
			held = true;
			if (!exitHooked) {
				exitHooked = true;
				process.on("exit", () => { if (held) releaseLock(); });
			}
			return true;
		} catch (e: unknown) {
			const err = e as NodeJS.ErrnoException;
			if (err.code !== "EEXIST") return false;
			tryReclaimStaleLock();
			await sleep(100);
		}
	}
	return false;
}

export function releaseLock(): void {
	held = false;
	try {
		if (readFileSync(STATE_LOCK, "utf-8").trim() !== String(process.pid)) return;
		unlinkSync(STATE_LOCK);
	} catch {
	}
}
