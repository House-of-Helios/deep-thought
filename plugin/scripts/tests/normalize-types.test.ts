import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "normalize-types.ts");

test("any_existing_version_counts_and_only_typed_notes_get_one", () => {
	const v = mkdtempSync(join(tmpdir(), "dt-norm-"));
	mkdirSync(join(v, "04-Knowledge"), { recursive: true });
	const quoted = "---\ntype: learning\nversion: \"1\"\n---\nA claim long enough to count.\n";
	const bare = "---\ntype: learning\n---\nA claim long enough to count.\n";
	const untyped = "---\nproject: p\n---\nA claim long enough to count.\n";
	writeFileSync(join(v, "04-Knowledge", "quoted.md"), quoted);
	writeFileSync(join(v, "04-Knowledge", "bare.md"), bare);
	writeFileSync(join(v, "04-Knowledge", "untyped.md"), untyped);
	const r = spawnSync(process.execPath, ["--experimental-strip-types", CLI], { encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v } });
	assert.equal(r.status, 0, r.stderr);
	assert.equal(readFileSync(join(v, "04-Knowledge", "quoted.md"), "utf-8"), quoted);
	assert.match(readFileSync(join(v, "04-Knowledge", "bare.md"), "utf-8"), /^type: learning\nversion: 1$/m);
	assert.equal(readFileSync(join(v, "04-Knowledge", "untyped.md"), "utf-8"), untyped);
	assert.doesNotMatch(r.stdout, /\+version: untyped/);
});
