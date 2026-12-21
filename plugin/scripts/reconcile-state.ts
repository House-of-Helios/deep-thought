#!/usr/bin/env node

import {
	readState,
	writeState,
	acquireLock,
	releaseLock,
	reconcileCounters,
	type DTState,
} from "./lib/dt-state.ts";
import { listJournalRelPaths, listClosedJournalKeys } from "./lib/journals.ts";

import { VAULT_ROOT } from "./lib/config.ts";
const dryRun = process.argv.includes("--dry-run");

const before = readState();
if (!before) {
	console.error("reconcile: could not read .dt-state.json");
	process.exit(1);
}

const journals = listJournalRelPaths(VAULT_ROOT);
const closed = listClosedJournalKeys(VAULT_ROOT);
const after = reconcileCounters(before, journals, closed);

const summary = {
	journals_on_disk: journals.length,
	closed_journal_keys: closed.size,
	session_count: { before: before.session_count, after: after.session_count },
	session_in_bundle: { before: before.session_in_bundle, after: after.session_in_bundle },
	current_bundle: after.current_bundle,
};
console.log(JSON.stringify(summary, null, 2));

const changed =
	before.session_count !== after.session_count ||
	before.session_in_bundle !== after.session_in_bundle;

if (dryRun) {
	console.log(changed ? "[dry-run] would update state" : "[dry-run] no change");
	process.exit(0);
}

if (!changed) {
	console.log("no change — state already reconciled");
	process.exit(0);
}

const lockOk = await acquireLock(5000);
if (!lockOk) {
	console.error("reconcile: could not acquire lock — aborting");
	process.exit(1);
}
try {
	const fresh = readState() as DTState;
	const reconciled = reconcileCounters(fresh, journals, closed);
	writeState(reconciled);
} finally {
	releaseLock();
}

console.log("state reconciled", JSON.stringify(summary));
