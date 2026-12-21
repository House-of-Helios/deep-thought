import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STATE_DEFAULTS } from "../lib/dt-state.ts";
import { dayOf } from "../lib/day.ts";

const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "session-start.ts");

function run(state: object): string {
	const practice = mkdtempSync(join(tmpdir(), "dt-start-"));
	const vault = join(practice, "Deep Thought");
	for (const d of ["04-Knowledge", "00-Wisdom", "06-Sessions"]) mkdirSync(join(vault, d), { recursive: true });
	writeFileSync(join(vault, ".dt-state.json"), JSON.stringify({ ...STATE_DEFAULTS, ...state }));
	const r = spawnSync(process.execPath, ["--experimental-strip-types", hook], {
		input: "{}", encoding: "utf-8",
		env: { ...process.env, DT_VAULT_ROOT: vault, DT_PROJECTS_ROOT: practice, CLAUDE_PROJECT_DIR: join(practice, "Some.Project") },
	});
	return r.stdout;
}

test("a_bundle_audit_is_one_section_and_capture_still_follows", () => {
	const out = run({ audit_in_progress: 19, audit_status: "in_progress", last_light_pass: new Date().toISOString() });
	assert.match(out, /### ⏳ Bundle audit recovering/);
	assert.match(out, /### ✍️ Capture/);
	assert.ok(out.indexOf("Bundle audit") < out.indexOf("Capture"));
});

test("the_date_line_is_the_local_day", () => {
	assert.match(run({}), new RegExp(`- Date: ${dayOf()} \\(`));
});

test("the_L1_path_turns_every_non_alphanumeric_into_a_dash", () => {
	assert.match(run({}), /-Some-Project\/memory\//);
});
