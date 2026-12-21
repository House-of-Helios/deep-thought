import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENRICH = join(HERE, "..", "jobs", "enrich.ts");
const BUNDLE = join(HERE, "..", "jobs", "bundle.ts");
const FAKE = join(HERE, "fixtures", "fake-claude.mjs");

function fixtureVault(state: object = {}): string {
	const v = mkdtempSync(join(tmpdir(), "dt-enrich-"));
	for (const d of ["04-Knowledge", "06-Sessions/_bundles", "_Claude", "agents"]) {
		mkdirSync(join(v, d), { recursive: true });
	}
	writeFileSync(join(v, "agents/enricher.md"), "---\nname: enricher\n---\nShape notes.\n");
	writeFileSync(join(v, "agents/bundle-auditor.md"), "---\nname: bundle-auditor\n---\nAudit.\n");
	writeFileSync(join(v, ".dt-state.json"), JSON.stringify({
		schema_version: 1, session_count: 0, current_bundle: 1, session_in_bundle: 2, bundle_size: 7, ...state,
	}));
	const git = (...a: string[]) => execFileSync("git", a, { cwd: v, stdio: "pipe" });
	git("init", "-q", "-b", "main");
	git("config", "user.email", "t@t");
	git("config", "user.name", "t");
	git("add", "-A");
	git("commit", "-q", "-m", "init");
	return v;
}

function run(script: string, v: string, env: Record<string, string> = {}) {
	return spawnSync(process.execPath, ["--experimental-strip-types", script], {
		cwd: v, encoding: "utf-8",
		env: { ...process.env, DT_VAULT_ROOT: v, DT_AGENTS_DIR: join(v, "agents"), DT_CLAUDE_BIN: FAKE, DT_FORCE: "1", ...env },
	});
}

const git = (v: string, ...a: string[]): string => execFileSync("git", a, { cwd: v, encoding: "utf-8" });
const STATE_CLI = join(HERE, "..", "bundle-state.ts");

function seq(scripts: string[]): string {
	const d = mkdtempSync(join(tmpdir(), "dt-seq-"));
	scripts.forEach((body, i) => writeFileSync(join(d, `${i + 1}.sh`), body));
	return d;
}
const calls = (d: string): number => (existsSync(join(d, "calls.log")) ? readFileSync(join(d, "calls.log"), "utf-8").trim().split("\n").length : 0);

const OK = JSON.stringify({ result: "done", num_turns: 2, usage: { output_tokens: 10 } });
const LONG = "A bare claim that is long enough to pass the body check.\n";
const SHAPE = (text: string): string => `f=$(sed -n 's/^Working copy: //p' "$FAKE_PROMPT")\nprintf -- '${text}' > "$f"`;
const scratchLeft = (v: string): string[] => {
	const d = join(v, "_Claude", "scratch", "enrich");
	return existsSync(d) ? readdirSync(d) : [];
};

describe("enrich", () => {
	it("enrich_skips_claude_on_empty_queue", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Typed.md"), "---\ntype: learning\n---\nA claim that is long enough to pass, see [[Other]].\n");
		writeFileSync(join(v, "04-Knowledge", "Other.md"), "---\ntype: learning\n---\nAnother claim long enough to pass, see [[Typed]].\n");
		const r = run(ENRICH, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.stdout.trim(), "nothing to enrich");
	});

	it("enrich_queues_a_typed_note_with_no_link", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "typed alone.md"), "---\ntype: learning\n---\n" + LONG);
		const r = run(ENRICH, v, { FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout.trim().split("\n").pop()!, /^enriched 0\/1 · queue 1 · \d+tok$/);
	});

	it("enrich_restores_a_note_left_without_type", () => {
		const v = fixtureVault();
		const note = join(v, "04-Knowledge", "bare note.md");
		writeFileSync(note, LONG);
		const r = run(ENRICH, v, { FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout.trim().split("\n").pop()!, /^enriched 0\/1 · queue 1 · \d+tok$/);
		assert.equal(readFileSync(note, "utf-8"), LONG);
		assert.deepEqual(scratchLeft(v), [], "run's scratch folder removed");
	});

	it("enrich_exits_nonzero_when_every_call_fails", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "bare note.md"), LONG);
		const r = run(ENRICH, v, { FAKE_CLAUDE_OUT: "usage limit reached" });
		assert.equal(r.status, 1);
		assert.match(r.stdout, /^enrich failed · claude failed · .* · enriched 0\/1$/m);
		assert.equal(readFileSync(join(v, "04-Knowledge", "bare note.md"), "utf-8"), LONG);
	});

	it("enrich_stops_at_the_first_failed_call_and_logs_what_it_spent", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Target.md"), "---\ntype: learning\n---\nA target note with enough body text. [[Target]]\n");
		for (const [i, n] of ["a", "b", "c"].entries()) {
			writeFileSync(join(v, "04-Knowledge", `${n}.md`), LONG);
			utimesSync(join(v, "04-Knowledge", `${n}.md`), 1000 + i, 1000 + i);
		}
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		const d = seq([SHAPE("---\\ntype: learning\\n---\\nA bare claim that is long enough to pass the body check. [[Target]]\\n")]);
		writeFileSync(join(d, "1.out"), OK);
		writeFileSync(join(d, "2.out"), "usage limit reached");
		const r = run(ENRICH, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 1);
		assert.equal(r.stdout.trim(), "enrich failed · claude failed · not JSON: usage limit reached · enriched 1/2");
		assert.equal(calls(d), 2, "no call after the failure");
		assert.match(git(v, "log", "-1", "--format=%s"), /enrich: a/);
		assert.match(readFileSync(join(v, "_Claude", "jobs.log"), "utf-8"), /enrich · enrich failed · .* · 2t 10tok/);
		assert.deepEqual(scratchLeft(v), []);
	});

	it("enrich_ignores_tombstones", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Dead.md"), "---\nsuperseded: 2026-01-01\n---\nsee [[Winner]]\n");
		const r = run(ENRICH, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.stdout.trim(), "nothing to enrich");
	});

	it("enrich_skips_a_note_marked_no_link_found", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "alone.md"), "---\ntype: learning\nno_link_found: 2026-11-20\n---\n" + LONG);
		const r = run(ENRICH, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.stdout.trim(), "nothing to enrich");
	});

	it("enrich_queues_an_off_list_type_even_when_linked", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "odd.md"), "---\ntype: incident\n---\nA linked claim long enough to pass, see [[odd]].\n");
		const r = run(ENRICH, v, { FAKE_CLAUDE_OUT: OK });
		assert.match(r.stdout.trim().split("\n").pop()!, /^enriched 0\/1 · queue 1 · /);
	});

	it("a_note_the_enricher_could_not_fix_waits_until_it_changes", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "odd.md"), "---\ntype: incident\n---\nA linked claim long enough to pass, see [[odd]].\n");
		const first = run(ENRICH, v, { FAKE_CLAUDE_OUT: OK });
		assert.match(first.stdout.trim().split("\n").pop()!, /^enriched 0\/1 · queue 1 · /);
		const again = run(ENRICH, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.match(again.stdout.trim().split("\n").pop()!, /^enriched 0\/0 · stuck 1 · queue 1 · /, "held: no second call");
		writeFileSync(join(v, "04-Knowledge", "odd.md"), "---\ntype: incident\n---\nAn edited claim long enough to pass, see [[odd]].\n");
		const edited = run(ENRICH, v, { FAKE_CLAUDE_OUT: OK });
		assert.match(edited.stdout.trim().split("\n").pop()!, /^enriched 0\/1 · /);
	});

	it("enrich_keeps_a_copy_marked_no_link_found_and_it_leaves_the_queue", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "bare.md"), LONG);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		const d = seq([SHAPE("---\\ntype: learning\\nno_link_found: 2026-11-20\\n---\\nA bare claim that is long enough to pass the body check.\\n")]);
		writeFileSync(join(d, "1.out"), OK);
		const r = run(ENRICH, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout.trim().split("\n").pop()!, /^enriched 1\/1 · queue 0 · /);
		const again = run(ENRICH, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(again.stdout.trim(), "nothing to enrich");
	});
});

describe("enrich success path", () => {
	it("enrich_commits_only_its_own_path", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Target.md"), "---\ntype: learning\n---\nA target note with enough body text. [[Target]]\n");
		const note = join(v, "04-Knowledge", "bare.md");
		writeFileSync(note, LONG);
		utimesSync(note, 1000, 1000);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		writeFileSync(join(v, "04-Knowledge", "other session capture.md"), "dirty, not ours, but long enough to be queued.\n");
		const d = seq([SHAPE("---\\ntype: learning\\n---\\nA bare claim that is long enough to pass the body check. See [[Target]].\\n")]);
		const r = run(ENRICH, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout.trim(), /^enriched 1\/2 · queue 1 · /);
		assert.equal(git(v, "show", "--name-only", "--format=%s", "HEAD").trim().replace(/\n+/g, "|"), "enrich: bare|04-Knowledge/bare.md");
		assert.match(git(v, "status", "--porcelain"), /\?\? "?04-Knowledge\/other session capture\.md/);
	});

	it("enrich_caps_a_run_at_eight_notes", () => {
		const v = fixtureVault();
		for (let i = 0; i < 10; i++) writeFileSync(join(v, "04-Knowledge", `n${i}.md`), LONG);
		const d = seq([]);
		const r = run(ENRICH, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.match(r.stdout.trim(), /^enriched 0\/8 · queue 10 · /);
		assert.equal(calls(d), 8);
	});

	it("enrich_takes_the_oldest_note_first", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Target.md"), "---\ntype: learning\n---\nA target note with enough body text. [[Target]]\n");
		const oldP = join(v, "04-Knowledge", "zold.md");
		const newP = join(v, "04-Knowledge", "anew.md");
		writeFileSync(oldP, "old bare claim, long enough to pass the body check.\n");
		writeFileSync(newP, "new bare claim, long enough to pass the body check.\n");
		utimesSync(oldP, 1000, 1000); utimesSync(newP, 2000, 2000);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		const d = seq([SHAPE("---\\ntype: learning\\n---\\nold bare claim, long enough to pass the body check. [[Target]]\\n")]);
		const r = run(ENRICH, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.match(r.stdout.trim(), /^enriched 1\/2 /);
		assert.match(git(v, "log", "-1", "--format=%s"), /enrich: zold/);
	});

	it("enrich_drains_a_name_with_rule_metacharacters_through_its_scratch_copy", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Target.md"), "---\ntype: learning\n---\nA target note with enough body text. [[Target]]\n");
		writeFileSync(join(v, "04-Knowledge", "ab c.md"), "---\ntype: learning\n---\nA sibling the glob [b] would also match. [[Target]]\n");
		writeFileSync(join(v, "04-Knowledge", "a [b] c.md"), LONG);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		writeFileSync(join(v, "04-Knowledge", "ab c.md"), "---\ntype: learning\n---\nAnother session's edit, long enough to stay out of the queue. [[Target]]\n");
		const d = seq([SHAPE("---\\ntype: learning\\n---\\nA bare claim that is long enough to pass the body check. [[Target]]\\n")]);
		const r = run(ENRICH, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout.trim(), /^enriched 1\/1 · queue 0 · /);
		const prompt = readFileSync(join(d, "prompt-1.txt"), "utf-8");
		assert.match(prompt, /^Note: 04-Knowledge\/a \[b\] c\.md$/m, "prompt names the original path");
		assert.match(prompt, /^Working copy: _Claude\/scratch\/enrich\/[0-9-]+\/1\.md$/m);
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "04-Knowledge/a [b] c.md");
		assert.match(git(v, "status", "--porcelain"), /M "?04-Knowledge\/ab c\.md/, "literal pathspec: the sibling is not committed");
	});

	it("enrich_reports_stuck_notes_without_a_call", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "short.md"), "too short\n");
		writeFileSync(join(v, "04-Knowledge", "dangles.md"), "A long enough claim that points at [[no such note]] here.\n");
		const r = run(ENRICH, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.stdout.trim(), "enriched 0/0 · stuck 2 · queue 2 · 0tok");
	});

	it("enrich_counts_a_conflict_when_another_session_edits_the_original", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Target.md"), "---\ntype: learning\n---\nA target note with enough body text. [[Target]]\n");
		const note = join(v, "04-Knowledge", "bare.md");
		writeFileSync(note, LONG);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		const sh = `${SHAPE("---\\ntype: learning\\n---\\nA bare claim that is long enough to pass the body check. [[Target]]\\n")}\necho "another session's line" >> "04-Knowledge/bare.md"`;
		const d = seq([sh]);
		const r = run(ENRICH, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout.trim(), /^enriched 0\/1 · conflict 1 · queue 1 · /);
		assert.equal(readFileSync(note, "utf-8"), `${LONG}another session's line\n`);
		assert.equal(git(v, "log", "-1", "--format=%s").trim(), "seed");
	});

	it("enrich_ignores_underscore_folders", () => {
		const v = fixtureVault();
		mkdirSync(join(v, "04-Knowledge", "_drafts"), { recursive: true });
		writeFileSync(join(v, "04-Knowledge", "_drafts", "x.md"), "bare\n");
		const r = run(ENRICH, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.stdout.trim(), "nothing to enrich");
	});
});

describe("bundle", () => {
	it("bundle_claude_failure_clears_the_audit_and_restores_docs", () => {
		const v = fixtureVault({ session_in_bundle: 7 });
		writeFileSync(join(v, "06-Sessions/_bundles/bundle-000.md"), "original\n");
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		const d = seq([`node --experimental-strip-types "${STATE_CLI}" open 1 && echo partial >> 06-Sessions/_bundles/bundle-000.md && echo half > 06-Sessions/_bundles/bundle-001.md`]);
		const r = run(BUNDLE, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: "usage limit reached" });
		assert.equal(r.status, 1);
		assert.match(r.stdout, /claude failed · /);
		assert.equal(JSON.parse(readFileSync(join(v, ".dt-state.json"), "utf-8")).audit_in_progress, null);
		assert.equal(readFileSync(join(v, "06-Sessions/_bundles/bundle-000.md"), "utf-8"), "original\n");
		assert.equal(existsSync(join(v, "06-Sessions/_bundles/bundle-001.md")), false);
	});

	it("bundle_rollback_restores_docs_even_when_abort_throws_and_keeps_the_original_error", () => {
		const v = fixtureVault({ session_in_bundle: 7 });
		writeFileSync(join(v, "06-Sessions/_bundles/bundle-000.md"), "original\n");
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "seed");
		const d = seq([`node --experimental-strip-types "${STATE_CLI}" open 1 && echo partial >> 06-Sessions/_bundles/bundle-000.md && echo half > 06-Sessions/_bundles/bundle-001.md && mkdir .dt-state.lock`]);
		const r = run(BUNDLE, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: "usage limit reached" });
		assert.equal(r.status, 1);
		assert.match(r.stdout.trim(), /^bundle failed · claude failed · /);
		assert.match(r.stderr, /rollback incomplete/);
		assert.equal(readFileSync(join(v, "06-Sessions/_bundles/bundle-000.md"), "utf-8"), "original\n");
		assert.equal(existsSync(join(v, "06-Sessions/_bundles/bundle-001.md")), false);
	});

	it("bundle_aborts_a_stale_audit_before_running", () => {
		const old = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
		const v = fixtureVault({ session_in_bundle: 7, audit_in_progress: 1, audit_started_at: old, audit_status: "in_progress" });
		const d = seq([]);
		const r = run(BUNDLE, v, { FAKE_CLAUDE_SEQ: d, FAKE_CLAUDE_OUT: OK });
		assert.equal(calls(d), 1, "claude ran after the abort");
		assert.match(r.stdout, /did not close/);
		const st = JSON.parse(readFileSync(join(v, ".dt-state.json"), "utf-8"));
		assert.equal(st.audit_in_progress, null);
		assert.equal(st.audit_status, "aborted");
	});

	it("bundle_fresh_audit_is_left_alone", () => {
		const v = fixtureVault({ session_in_bundle: 7, audit_in_progress: 1, audit_started_at: new Date().toISOString() });
		const r = run(BUNDLE, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.status, 0);
		assert.equal(r.stdout.trim(), "bundle 1 audit in progress");
	});

	it("bundle_not_due_says_so", () => {
		const v = fixtureVault();
		const r = run(BUNDLE, v, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.stdout.trim(), "no bundle due (2/7)");
	});

	it("bundle_that_does_not_close_is_a_failure", () => {
		const v = fixtureVault({ session_in_bundle: 7 });
		const r = run(BUNDLE, v, { FAKE_CLAUDE_OUT: OK });
		assert.equal(r.status, 1);
		assert.match(r.stdout, /bundle failed · bundle 1 did not close/);
	});
});
