#!/usr/bin/env node

import { acquireLock, releaseLock, readState, writeState } from "./lib/dt-state.ts";

const mode = process.argv[2];
const at = process.argv[3];
if ((mode !== "light" && mode !== "deep") || (at !== undefined && Number.isNaN(Date.parse(at)))) {
	console.error("usage: heal-stamp.ts <light|deep> [ISO time]");
	process.exit(2);
}

const lockOk = await acquireLock(3000);
if (!lockOk) {
	console.error("heal-stamp: could not acquire lock — skipping stamp");
	process.exit(1);
}
try {
	const state = readState();
	if (!state) {
		console.error("heal-stamp: could not read state");
		process.exit(1);
	}
	const now = new Date().toISOString();
	const stamp = at !== undefined ? new Date(Date.parse(at)).toISOString() : now;
	state.last_light_pass = mode === "light" ? stamp : now;
	if (mode === "deep") state.last_deep_pass = stamp;
	writeState(state);
	console.log(`stamped ${mode} pass at ${stamp}`);
} finally {
	releaseLock();
}
