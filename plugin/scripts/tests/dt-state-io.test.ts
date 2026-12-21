import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "dt-state-io-"));
process.env["DT_VAULT_ROOT"] = root;
const { writeState, readState, acquireLock, releaseLock, STATE_DEFAULTS } = await import("../lib/dt-state.ts");

test("writeState_renames_into_place_and_leaves_no_temp_file", () => {
	writeState({ ...STATE_DEFAULTS, session_count: 7 });
	assert.equal(readState()?.session_count, 7);
	assert.deepEqual(readdirSync(root).filter((n) => n.endsWith(".tmp")), []);
	assert.ok(readFileSync(join(root, ".dt-state.json"), "utf-8").endsWith("}\n"));
});

test("a_fresh_empty_lock_is_a_live_holder_not_a_dead_one", async () => {
	const lock = join(root, ".dt-state.lock");
	writeFileSync(lock, "");
	assert.equal(await acquireLock(300), false);
	assert.ok(existsSync(lock), "the fresh lock must not be stolen");
	const old = new Date(Date.now() - 5000);
	utimesSync(lock, old, old);
	assert.equal(await acquireLock(300), true);
	releaseLock();
	assert.equal(existsSync(lock), false);
});

test("release_never_unlinks_a_lock_someone_else_holds", async () => {
	const lock = join(root, ".dt-state.lock");
	assert.equal(await acquireLock(300), true);
	writeFileSync(lock, "999999");
	releaseLock();
	assert.equal(readFileSync(lock, "utf-8"), "999999");
	writeFileSync(lock, String(process.pid));
	releaseLock();
	assert.equal(existsSync(lock), false);
});
