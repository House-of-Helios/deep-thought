#!/usr/bin/env node

import {
	readState,
	writeState,
	acquireLock,
	releaseLock,
	openAudit,
	closeAudit,
	abortAudit,
	reconcileCounters,
	type DTState,
} from "./lib/dt-state.ts";
import { listJournalRelPaths, listClosedJournalKeys } from "./lib/journals.ts";

import { VAULT_ROOT } from "./lib/config.ts";

function logLedger(entry: Record<string, unknown>): void {
	console.error(JSON.stringify({ ts: new Date().toISOString(), ...entry }));
}

const [cmd, nArg] = process.argv.slice(2);
const bundleNumber = Number.parseInt(nArg ?? "", 10);
const needsNumber = cmd === "open" || cmd === "close";
if ((cmd !== "open" && cmd !== "close" && cmd !== "abort") || (needsNumber && !Number.isFinite(bundleNumber))) {
	console.error("usage: bundle-state.ts <open|close|abort> [bundleNumber]");
	process.exit(2);
}

const lockOk = await acquireLock(5000);
if (!lockOk) {
	console.error("bundle-state: could not acquire lock — aborting");
	process.exit(1);
}

try {
	const state = readState();
	if (!state) {
		console.error("bundle-state: could not read .dt-state.json");
		process.exit(1);
	}

	if (cmd === "open") {
		const { state: opened, error } = openAudit(state, bundleNumber, new Date().toISOString());
		if (error) {
			console.error(`bundle-state: ${error}`);
			process.exit(1);
		}
		writeState(opened);
		logLedger({ action: "audit-open", bundle: bundleNumber });
		console.log(`audit opened for bundle ${bundleNumber}`);
	} else if (cmd === "abort") {
		writeState(abortAudit(state));
		logLedger({ action: "audit-abort", was: state.audit_in_progress });
		console.log(`audit aborted (rolled back) — was bundle ${state.audit_in_progress}`);
	} else {
		const closed = closeAudit(state, bundleNumber, new Date().toISOString());
		const journals = listJournalRelPaths(VAULT_ROOT);
		const closedKeys = listClosedJournalKeys(VAULT_ROOT);
		const final: DTState = reconcileCounters(closed, journals, closedKeys);
		writeState(final);
		logLedger({
			action: "audit-close",
			bundle: bundleNumber,
			current_bundle: final.current_bundle,
			session_in_bundle: final.session_in_bundle,
		});
		console.log(
			`audit closed for bundle ${bundleNumber} → current_bundle ${final.current_bundle}, session_in_bundle ${final.session_in_bundle}`,
		);
	}
} finally {
	releaseLock();
}

const verify = readState();
if (!verify || !("audit_in_progress" in verify)) {
	console.error("bundle-state: post-write verify FAILED — audit_in_progress missing");
	process.exit(1);
}
