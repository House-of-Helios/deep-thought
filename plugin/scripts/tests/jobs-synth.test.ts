import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, "..");
const SYNTH = join(SCRIPTS, "jobs", "synthesize.ts");
const DEEP = join(SCRIPTS, "jobs", "deep.ts");
const FAKE = join(HERE, "fixtures", "fake-claude.mjs");

const NOTE = (extra = "") => `---\ntype: learning\n---\nA claim that is long enough to pass the body check. ${extra}\n`;

function fixtureVault(): string {
	const v = mkdtempSync(join(tmpdir(), "dt-synth-"));
	for (const d of ["04-Knowledge/projects/p", "00-Wisdom", "06-Sessions", "_Claude", "agents"]) {
		mkdirSync(join(v, d), { recursive: true });
	}
	for (const [name, body] of [
		["enricher", "ENRICHER"], ["pattern-watcher", "WATCHER"], ["wisdom-synthesizer", "SYNTHESIZER"], ["contradiction-archivist", "ARCHIVIST"],
	]) writeFileSync(join(v, `agents/${name}.md`), `---\nname: ${name}\n---\n${body}\n`);
	writeFileSync(join(v, ".dt-state.json"), JSON.stringify({
		schema_version: 1, session_count: 0, current_bundle: 1, session_in_bundle: 2, bundle_size: 7,
	}));
	for (let i = 0; i < 8; i++) {
		writeFileSync(join(v, `04-Knowledge/projects/p/note ${i}.md`), NOTE(`See [[note ${(i + 1) % 8}]].`));
	}
	const git = (...a: string[]) => execFileSync("git", a, { cwd: v, stdio: "pipe" });
	git("init", "-q", "-b", "main");
	git("config", "user.email", "t@t");
	git("config", "user.name", "t");
	git("add", "-A");
	git("commit", "-q", "-m", "init");
	return v;
}

function seq(calls: { out?: string; sh?: string }[]): string {
	const d = mkdtempSync(join(tmpdir(), "dt-seq-"));
	writeFileSync(join(d, "calls.log"), "");
	calls.forEach((c, i) => {
		if (c.out !== undefined) writeFileSync(join(d, `${i + 1}.out`), c.out);
		if (c.sh !== undefined) writeFileSync(join(d, `${i + 1}.sh`), c.sh);
	});
	return d;
}
const calls = (d: string): string[] => readFileSync(join(d, "calls.log"), "utf-8").trim().split("\n").filter(Boolean);

const answer = (o: unknown) => JSON.stringify({ structured_output: o, num_turns: 2, usage: { output_tokens: 10 } });
const OK = JSON.stringify({ result: "done", num_turns: 2, usage: { output_tokens: 10 } });

function run(script: string, v: string, seqDir: string | null, env: Record<string, string> = {}) {
	return spawnSync(process.execPath, ["--experimental-strip-types", script], {
		cwd: v, encoding: "utf-8",
		env: { ...process.env, DT_VAULT_ROOT: v, DT_AGENTS_DIR: join(v, "agents"), DT_CLAUDE_BIN: FAKE, DT_FORCE: "1", ...(seqDir ? { FAKE_CLAUDE_SEQ: seqDir } : {}), ...env },
	});
}
const last = (r: { stdout: string }) => r.stdout.trim().split("\n").pop()!;
const git = (v: string, ...a: string[]) => execFileSync("git", a, { cwd: v, encoding: "utf-8" });
const state = (v: string) => JSON.parse(readFileSync(join(v, ".dt-state.json"), "utf-8"));

const CLUSTER = (notes: string[]) => answer({ clusters: [{ title: "Ring method", notes, why: "they repeat" }] });
const REAL = [0, 1, 2].map((i) => `04-Knowledge/projects/p/note ${i}.md`);
const WRITE = (name: string, status: string) =>
	`d=$(sed -n 's/^Draft directory: //p' "$FAKE_PROMPT")\n` +
	`printf -- '---\\ntype: wisdom\\nstatus: ${status}\\n---\\n# Ring\\nA playbook body that is long enough, see [[note 0]].\\n' > "$DT_VAULT_ROOT/$\{d}${name}"`;
const WISDOM_OLD = "---\ntype: wisdom\nstatus: active\n---\n# Old\nAn existing playbook with a body long enough to pass.\n";
const RELATE = `f=$(sed -n 's/^Working copy: //p' "$FAKE_PROMPT")\nprintf 'Related: [[note 0]].\\n' >> "$f"`;
const scratchLeft = (v: string, job: string): string[] => {
	const d = join(v, "_Claude", "scratch", job);
	return existsSync(d) ? readdirSync(d) : [];
};

describe("synthesize", () => {
	it("synthesize_drops_a_cluster_naming_a_missing_note", () => {
		const v = fixtureVault();
		const s = seq([{ out: CLUSTER([...REAL.slice(0, 2), "04-Knowledge/projects/p/ghost.md"]) }]);
		const r = run(SYNTH, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /^synthesized 0 drafts from 0 clusters · \d+tok$/);
		assert.deepEqual(calls(s), ["WATCHER"]);
		assert.ok(state(v).project_synth_scans.p, "scan stamped");
	});

	it("synthesize_drops_a_cluster_of_two", () => {
		const v = fixtureVault();
		const s = seq([{ out: CLUSTER(REAL.slice(0, 2)) }]);
		const r = run(SYNTH, v, s);
		assert.match(last(r), /^synthesized 0 drafts from 0 clusters/);
		assert.equal(calls(s).length, 1);
	});

	it("synthesize_discards_a_non_draft", () => {
		const v = fixtureVault();
		const s = seq([{ out: CLUSTER(REAL) }, { out: OK, sh: WRITE("Ring.md", "active") }]);
		const r = run(SYNTH, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /^synthesized 0 drafts from 1 clusters/);
		assert.equal(existsSync(join(v, "00-Wisdom/Ring.md")), false);
		assert.equal(git(v, "log", "--oneline").trim().split("\n").length, 1, "nothing committed");
		assert.deepEqual(scratchLeft(v, "synthesize"), [], "run's scratch folder removed");
	});

	it("synthesize_grants_its_scratch_write_as_an_edit_rule_never_write", () => {
		const v = fixtureVault();
		const s = seq([{ out: CLUSTER(REAL) }, { out: OK, sh: WRITE("Ring.md", "draft") }]);
		run(SYNTH, v, s);
		const argvs = readFileSync(join(s, "argv.log"), "utf-8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
		assert.equal(argvs.length, 2);
		for (const a of argvs) assert.equal(a.filter((x) => /^Write\(/.test(x)).length, 0, "no Write( rule");
		assert.ok(argvs[1]!.some((x) => /^Edit\(_Claude\/scratch\/synthesize\/[0-9-]+\/c1\/\*\*\)$/.test(x)), "Edit rule for the draft dir");
	});

	it("no_job_source_passes_a_Write_permission_rule", () => {
		const dirs = [join(SCRIPTS, "jobs"), join(SCRIPTS, "jobs", "lib")];
		for (const d of dirs) {
			for (const f of readdirSync(d).filter((n) => n.endsWith(".ts"))) {
				const text = readFileSync(join(d, f), "utf-8");
				assert.doesNotMatch(text, /["'`]Write\(/, `${f} must grant writes as Edit(...) rules`);
			}
		}
	});

	it("synthesize_surfaces_denials_and_says_why_a_cluster_filed_nothing", () => {
		const v = fixtureVault();
		const denied = JSON.stringify({ result: "done", num_turns: 2, usage: { output_tokens: 10 },
			permission_denials: [{ tool_name: "Write", tool_input: { file_path: "_Claude/scratch/x/c1/Ring.md" } }] });
		const s = seq([{ out: CLUSTER(REAL) }, { out: denied }]);
		const r = run(SYNTH, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stderr, /synthesize: denied 1 · Write _Claude\/scratch\/x\/c1\/Ring\.md/);
		assert.match(r.stderr, /cluster "Ring method" filed 0 drafts: no file written/);
		assert.match(last(r), /^synthesized 0 drafts from 1 clusters · \d+tok · denied 1$/);
	});

	it("synthesize_names_the_reason_a_written_file_was_not_filed", () => {
		const v = fixtureVault();
		const s = seq([{ out: CLUSTER(REAL) }, { out: OK, sh: WRITE("Ring.md", "active") }]);
		const r = run(SYNTH, v, s);
		assert.match(r.stderr, /Ring\.md: not status: draft/);
	});

	it("synthesize_keeps_and_commits_a_draft", () => {
		const v = fixtureVault();
		const s = seq([{ out: CLUSTER(REAL) }, { out: OK, sh: WRITE("Ring.md", "draft") }]);
		const r = run(SYNTH, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /^synthesized 1 drafts from 1 clusters/);
		assert.ok(existsSync(join(v, "00-Wisdom/Ring.md")));
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "00-Wisdom/Ring.md");
		assert.deepEqual(calls(s), ["WATCHER", "SYNTHESIZER"]);
		const prompt = readFileSync(join(s, "prompt-2.txt"), "utf-8");
		assert.match(prompt, /^Draft directory: _Claude\/scratch\/synthesize\/[0-9-]+\/c1\/$/m);
	});

	it("synthesize_leaves_a_concurrent_wisdom_edit_alone", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "00-Wisdom/Old.md"), WISDOM_OLD);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "old");
		const sh = `${WRITE("Ring.md", "draft")}\necho "curated" >> "$DT_VAULT_ROOT/00-Wisdom/Old.md"\n` +
			`printf 'a promote in progress, not a draft\\n' > "$DT_VAULT_ROOT/00-Wisdom/Fresh.md"`;
		const s = seq([{ out: CLUSTER(REAL) }, { out: OK, sh }]);
		const r = run(SYNTH, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /^synthesized 1 drafts from 1 clusters/);
		assert.equal(readFileSync(join(v, "00-Wisdom/Old.md"), "utf-8"), `${WISDOM_OLD}curated\n`);
		assert.ok(existsSync(join(v, "00-Wisdom/Fresh.md")), "another session's new file kept");
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "00-Wisdom/Ring.md");
	});

	it("synthesize_refuses_a_draft_name_already_in_wisdom", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "00-Wisdom/Old.md"), WISDOM_OLD);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "old");
		const s = seq([{ out: CLUSTER(REAL) }, { out: OK, sh: WRITE("Old.md", "draft") }]);
		const r = run(SYNTH, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /^synthesized 0 drafts from 1 clusters · collision 1 · /);
		assert.match(r.stderr, /00-Wisdom\/Old\.md/);
		assert.equal(readFileSync(join(v, "00-Wisdom/Old.md"), "utf-8"), WISDOM_OLD);
	});

	it("synthesize_partial_failure_commits_passed_drafts_and_stamps", () => {
		const v = fixtureVault();
		const two = answer({ clusters: ["A", "B"].map((t) => ({ title: t, notes: REAL, why: "w" })) });
		const s = seq([{ out: two }, { out: OK, sh: WRITE("A.md", "draft") }, { out: "usage limit reached" }]);
		const r = run(SYNTH, v, s);
		assert.equal(r.status, 1);
		assert.equal(last(r), "synthesize failed · claude failed · not JSON: usage limit reached · 1 drafts filed");
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "00-Wisdom/A.md");
		assert.ok(state(v).project_synth_scans?.p, "a filed draft stamps the project, so the next run doesn't redraft it");
	});

	it("synthesize_stamps_below_the_oldest_note_the_slice_left_out", () => {
		const v = fixtureVault();
		for (let i = 8; i < 45; i++) writeFileSync(join(v, `04-Knowledge/projects/p/note ${i}.md`), NOTE(`See [[note ${i - 1}]].`));
		const base = Date.parse("2026-01-01T00:00:00Z") / 1000;
		for (let i = 0; i < 45; i++) utimesSync(join(v, `04-Knowledge/projects/p/note ${i}.md`), base + i * 60, base + i * 60);
		const listed = (s: string, n: number) => readFileSync(join(s, `prompt-${n}.txt`), "utf-8").split("\n").filter((l) => l.startsWith("- 04-Knowledge/"));
		const s1 = seq([{ out: answer({ clusters: [] }) }]);
		assert.equal(run(SYNTH, v, s1).status, 0);
		assert.equal(listed(s1, 1).length, 40);
		assert.equal(listed(s1, 1)[0], "- 04-Knowledge/projects/p/note 0.md", "oldest first");
		assert.equal(state(v).project_synth_scans.p, new Date((base + 40 * 60) * 1000 - 1).toISOString());
		const s2 = seq([{ out: answer({ clusters: [] }) }]);
		assert.equal(run(SYNTH, v, s2).status, 0);
		assert.deepEqual(listed(s2, 1), [40, 41, 42, 43, 44].map((i) => `- 04-Knowledge/projects/p/note ${i}.md`));
		assert.ok(Date.parse(state(v).project_synth_scans.p) > Date.now() - 60_000, "full slice: stamped at the job's start");
	});

	it("synthesize_exits_nonzero_and_does_not_stamp_when_claude_fails", () => {
		const v = fixtureVault();
		const r = run(SYNTH, v, null, { FAKE_CLAUDE_OUT: "usage limit reached" });
		assert.equal(r.status, 1);
		assert.match(r.stdout, /claude failed · /);
		assert.equal(state(v).project_synth_scans?.p, undefined);
	});
});

describe("synthesize edges", () => {
	it("synthesize_with_no_project_due_makes_no_claude_call", () => {
		const v = fixtureVault();
		for (let i = 4; i < 8; i++) execFileSync("git", ["rm", "-q", `04-Knowledge/projects/p/note ${i}.md`], { cwd: v });
		const r = run(SYNTH, v, null, { DT_CLAUDE_BIN: "/nonexistent/claude" });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(last(r), "nothing to synthesize · no project due");
	});

	it("synthesize_drafts_at_most_two_clusters", () => {
		const v = fixtureVault();
		const three = answer({ clusters: ["A", "B", "C"].map((t) => ({ title: t, notes: REAL, why: "w" })) });
		const s = seq([
			{ out: three },
			{ out: OK, sh: WRITE("A.md", "draft") },
			{ out: OK, sh: WRITE("B.md", "draft") },
			{ out: OK, sh: WRITE("C.md", "draft") },
		]);
		const r = run(SYNTH, v, s);
		assert.match(last(r), /^synthesized 2 drafts from 2 clusters/);
		assert.deepEqual(calls(s), ["WATCHER", "SYNTHESIZER", "SYNTHESIZER"]);
		assert.equal(existsSync(join(v, "00-Wisdom/C.md")), false);
	});
});

describe("stamp CLIs", () => {
	const cli = (v: string, file: string, args: string[]) =>
		spawnSync(process.execPath, ["--experimental-strip-types", join(SCRIPTS, file), ...args], { cwd: v, encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v } });

	it("heal_stamp_takes_an_optional_time_and_keeps_its_old_form", () => {
		const v = fixtureVault();
		assert.equal(cli(v, "heal-stamp.ts", ["deep", "2026-03-04T05:06:07.000Z"]).status, 0);
		assert.equal(state(v).last_deep_pass, "2026-03-04T05:06:07.000Z");
		assert.ok(Date.parse(state(v).last_light_pass) > Date.now() - 60_000);
		assert.equal(cli(v, "heal-stamp.ts", ["deep"]).status, 0);
		assert.ok(Date.parse(state(v).last_deep_pass) > Date.now() - 60_000);
		assert.equal(cli(v, "heal-stamp.ts", ["deep", "not a time"]).status, 2);
	});

	it("starved_stamp_takes_an_optional_time_and_fails_without_the_lock", () => {
		const v = fixtureVault();
		assert.equal(cli(v, "starved-project-scan.ts", ["--stamp", "p", "2026-03-04T05:06:07.000Z"]).status, 0);
		assert.equal(state(v).project_synth_scans.p, "2026-03-04T05:06:07.000Z");
		assert.equal(cli(v, "starved-project-scan.ts", ["--stamp", "p"]).status, 0);
		assert.ok(Date.parse(state(v).project_synth_scans.p) > Date.now() - 60_000);
		mkdirSync(join(v, ".dt-state.lock"));
		const r = cli(v, "starved-project-scan.ts", ["--stamp", "q"]);
		assert.equal(r.status, 1);
		assert.match(r.stderr, /could not acquire state lock/);
	});
});

describe("tombstone-note boundary", () => {
	const tomb = (v: string, loser: string, env: Record<string, string> = {}) =>
		spawnSync(process.execPath, ["--experimental-strip-types", join(SCRIPTS, "tombstone-note.ts"), loser, "note 4", "why", "--verdict", "duplicate"], {
			cwd: v, encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v, ...env },
		});

	it("tombstone_rejects_paths_outside_04_knowledge", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "06-Sessions/x.md"), NOTE());
		writeFileSync(join(v, "04-Knowledge/projects/p/data.txt"), "x");
		for (const bad of [
			"06-Sessions/x.md", join(v, "04-Knowledge/projects/p/note 5.md"), "04-Knowledge/../00-Wisdom/Old.md",
			"04-Knowledge/projects/p/data.txt",
		]) {
			const r = tomb(v, bad);
			assert.notEqual(r.status, 0, bad);
		}
		assert.equal(readFileSync(join(v, "06-Sessions/x.md"), "utf-8"), NOTE());
		assert.equal(git(v, "status", "--short").includes("note 5"), false);
	});

	it("tombstone_refuses_a_wisdom_loser_by_default_and_allows_it_on_env_opt_in", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "00-Wisdom/Old.md"), NOTE());
		assert.notEqual(tomb(v, "00-Wisdom/Old.md").status, 0);
		assert.equal(readFileSync(join(v, "00-Wisdom/Old.md"), "utf-8"), NOTE());
		assert.equal(tomb(v, "00-Wisdom/Old.md", { DT_TOMBSTONE_SCOPE: "04-Knowledge/,00-Wisdom/" }).status, 0);
		assert.notEqual(readFileSync(join(v, "00-Wisdom/Old.md"), "utf-8"), NOTE());
	});

	it("tombstone_rejects_a_symlink_escaping_the_scope", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "06-Sessions/x.md"), NOTE());
		execFileSync("ln", ["-s", join(v, "06-Sessions/x.md"), join(v, "04-Knowledge/link.md")]);
		assert.notEqual(tomb(v, "04-Knowledge/link.md").status, 0);
		assert.equal(readFileSync(join(v, "06-Sessions/x.md"), "utf-8"), NOTE());
	});

	it("tombstone_still_works_on_a_04_knowledge_note", () => {
		const v = fixtureVault();
		assert.equal(tomb(v, "04-Knowledge/projects/p/note 5.md").status, 0);
	});
});

describe("deep", () => {
	it("deep_with_no_orphans_calls_only_the_archivist", () => {
		const v = fixtureVault();
		const s = seq([{ out: OK }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /^deep · ghosts 0 · orphans 0\/0 · tombstoned 0 · \d+tok$/);
		assert.deepEqual(calls(s), ["ARCHIVIST"]);
		assert.ok(state(v).last_deep_pass, "deep pass stamped");
	});

	it("deep_skips_the_archivist_after_a_usage_limit", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge/projects/p/lonely.md"), NOTE());
		const s = seq([{ out: "usage limit reached" }, { out: OK }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 1);
		assert.deepEqual(calls(s), ["ENRICHER"], "the opus archivist would fail the same way");
	});

	it("deep_commit_names_only_the_tombstoned_paths", () => {
		const v = fixtureVault();
		const sh = [
			`cd "$DT_VAULT_ROOT"`,
			`printf -- '---\\ntype: learning\\n---\\nA fresh capture from another session, long enough.\\n' > "04-Knowledge/projects/p/concurrent.md"`,
			`node --experimental-strip-types "${join(SCRIPTS, "tombstone-note.ts")}" "04-Knowledge/projects/p/note 5.md" "note 4" "same claim" --verdict duplicate`,
		].join("\n");
		const s = seq([{ out: OK, sh }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /tombstoned 1 ·/);
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "04-Knowledge/projects/p/note 5.md");
		assert.match(git(v, "status", "--short"), /\?\? 04-Knowledge\/projects\/p\/concurrent\.md/);
	});

	it("deep_never_tombstones_outside_04_knowledge", () => {
		const v = fixtureVault();
		const wis = "---\ntype: wisdom\nstatus: active\n---\n# Old\nAn existing playbook with a body long enough to pass.\n";
		writeFileSync(join(v, "00-Wisdom/Old.md"), wis);
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "old");
		const sh = `cd "$DT_VAULT_ROOT"\nunset DT_TOMBSTONE_SCOPE\nnode --experimental-strip-types "${join(SCRIPTS, "tombstone-note.ts")}" "00-Wisdom/Old.md" "note 4" "nope" --verdict duplicate`;
		const s = seq([{ out: OK, sh }]);
		const r = run(DEEP, v, s);
		assert.match(last(r), /tombstoned 0 ·/);
		assert.equal(readFileSync(join(v, "00-Wisdom/Old.md"), "utf-8"), wis);
	});

	it("deep_narrows_the_archivists_tombstone_scope_to_04_knowledge", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "00-Wisdom/Old.md"), NOTE());
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "old");
		const sh = `cd "$DT_VAULT_ROOT"\nnode --experimental-strip-types "${join(SCRIPTS, "tombstone-note.ts")}" "00-Wisdom/Old.md" "note 4" "x" --verdict duplicate`;
		const r = run(DEEP, v, seq([{ out: OK, sh }]));
		assert.match(last(r), /tombstoned 0 ·/);
		assert.equal(readFileSync(join(v, "00-Wisdom/Old.md"), "utf-8"), NOTE());
		assert.equal(git(v, "status", "--short").includes("Old.md"), false);
	});

	it("deep_repairs_an_orphan_through_the_enricher", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge/projects/p/lonely.md"), NOTE("Nothing links here."));
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "lonely");
		const s = seq([{ out: OK, sh: RELATE }, { out: OK }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /orphans 1\/1/);
		assert.deepEqual(calls(s), ["ENRICHER", "ARCHIVIST"]);
		assert.match(git(v, "log", "--format=%s", "-3"), /enrich: lonely/);
		assert.match(readFileSync(join(v, "04-Knowledge/projects/p/lonely.md"), "utf-8"), /Related: \[\[note 0\]\]/);
		assert.deepEqual(scratchLeft(v, "deep"), [], "run's scratch folder removed");
	});

	it("deep_archivist_failure_keeps_orphan_fixes_and_fails_unstamped", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge/projects/p/lonely.md"), NOTE("Nothing links here."));
		git(v, "add", "-A"); git(v, "commit", "-q", "-m", "lonely");
		const s = seq([{ out: OK, sh: RELATE }, { out: "usage limit reached" }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 1);
		assert.equal(last(r), "deep failed · claude failed · not JSON: usage limit reached");
		assert.match(git(v, "log", "-1", "--format=%s"), /enrich: lonely/);
		assert.equal(state(v).last_deep_pass ?? null, null);
		assert.match(readFileSync(join(v, "_Claude/jobs.log"), "utf-8"), /deep · deep failed · .* · 2t 10tok/);
	});

	it("deep_does_not_commit_a_tombstone_another_session_wrote", () => {
		const v = fixtureVault();
		const sh = `cd "$DT_VAULT_ROOT"\n${TOMB(5)}\n(unset DT_TOMBSTONE_LOG; ${TOMB(6)})`;
		const r = run(DEEP, v, seq([{ out: OK, sh }]));
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /tombstoned 1 · stray 1 · /);
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "04-Knowledge/projects/p/note 5.md");
		assert.match(git(v, "status", "--short"), /M "?04-Knowledge\/projects\/p\/note 6\.md/);
	});

	it("deep_stamps_back_to_the_oldest_note_the_sweep_cap_left_out", () => {
		const v = fixtureVault();
		for (let i = 8; i < 70; i++) writeFileSync(join(v, `04-Knowledge/projects/p/note ${i}.md`), NOTE(`See [[note ${i - 1}]].`));
		const base = Date.parse("2026-01-01T00:00:00Z") / 1000;
		for (let i = 0; i < 70; i++) utimesSync(join(v, `04-Knowledge/projects/p/note ${i}.md`), base + i * 60, base + i * 60);
		const s = seq([{ out: OK }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 0, r.stderr);
		const listed = readFileSync(join(s, "prompt-1.txt"), "utf-8").split("\n").filter((l) => l.startsWith("- 04-Knowledge/"));
		assert.equal(listed.length, 60);
		assert.equal(listed[0], "- 04-Knowledge/projects/p/note 0.md", "oldest first");
		assert.equal(state(v).last_deep_pass, new Date((base + 60 * 60) * 1000).toISOString());
		assert.ok(Date.parse(state(v).last_light_pass) > Date.now() - 60_000, "liveness still says now");
	});

	it("deep_exits_nonzero_and_does_not_stamp_when_every_call_fails", () => {
		const v = fixtureVault();
		const r = run(DEEP, v, null, { FAKE_CLAUDE_OUT: "usage limit reached" });
		assert.equal(r.status, 1);
		assert.match(r.stdout, /claude failed · /);
		assert.equal(state(v).last_deep_pass ?? null, null);
	});

	const TOMB = (n: number) => `node --experimental-strip-types "${join(SCRIPTS, "tombstone-note.ts")}" "04-Knowledge/projects/p/note ${n}.md" "note 4" "same claim" --verdict duplicate`;

	it("deep_reports_a_stray_write_and_leaves_it_alone", () => {
		const v = fixtureVault();
		const mine = join(v, "04-Knowledge/projects/p/note 2.md");
		writeFileSync(mine, NOTE("See [[note 3]]. Another session's unsaved edit."));
		const sh = `cd "$DT_VAULT_ROOT"\necho vandalised >> "04-Knowledge/projects/p/note 3.md"\necho more >> "04-Knowledge/projects/p/note 2.md"\n${TOMB(5)}`;
		const r = run(DEEP, v, seq([{ out: OK, sh }]));
		assert.equal(r.status, 0, r.stderr);
		assert.match(last(r), /tombstoned 1 · stray 1 · /);
		assert.equal(readFileSync(join(v, "04-Knowledge/projects/p/note 3.md"), "utf-8").includes("vandalised"), true);
		assert.match(r.stderr, /stray changes.*note 3\.md/);
		assert.match(readFileSync(mine, "utf-8"), /unsaved edit/);
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "04-Knowledge/projects/p/note 5.md");
	});

	it("deep_keeps_a_tombstone_written_before_the_archivist_failed", () => {
		const v = fixtureVault();
		const s = seq([{ out: "usage limit reached", sh: `cd "$DT_VAULT_ROOT"\n${TOMB(5)}` }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 1);
		assert.match(r.stdout, /claude failed · /);
		assert.equal(git(v, "show", "--name-only", "--format=", "HEAD").trim(), "04-Knowledge/projects/p/note 5.md");
		assert.equal(state(v).last_deep_pass ?? null, null);
	});

	it("deep_sweeps_at_most_sixty_notes", () => {
		const v = fixtureVault();
		for (let i = 8; i < 78; i++) writeFileSync(join(v, `04-Knowledge/projects/p/note ${i}.md`), NOTE(`See [[note ${i - 1}]].`));
		const s = seq([{ out: OK }]);
		const r = run(DEEP, v, s);
		assert.equal(r.status, 0, r.stderr);
		const listed = readFileSync(join(s, "prompt-1.txt"), "utf-8").split("\n").filter((l) => l.startsWith("- 04-Knowledge/"));
		assert.equal(listed.length, 60);
	});
});

describe("tombstone-note winner", () => {
	const tomb = (v: string, loser: string, winner: string) =>
		spawnSync(process.execPath, ["--experimental-strip-types", join(SCRIPTS, "tombstone-note.ts"), loser, winner, "why"], {
			cwd: v, encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v },
		});

	it("a_note_cannot_supersede_itself", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge/projects/p/solo.md"), NOTE());
		const r = tomb(v, "04-Knowledge/projects/p/solo.md", "solo");
		assert.equal(r.status, 1);
		assert.match(r.stderr, /is the loser itself/);
		assert.equal(readFileSync(join(v, "04-Knowledge/projects/p/solo.md"), "utf-8"), NOTE());
	});

	it("a_tombstone_never_points_at_another_tombstone", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge/projects/p/loser.md"), NOTE());
		writeFileSync(join(v, "04-Knowledge/projects/p/gone.md"), `---\ntype: learning\nsuperseded: 2026-11-01\nsuperseded-by: "[[alive]]"\n---\nSuperseded by [[alive]].\n`);
		const r = tomb(v, "04-Knowledge/projects/p/loser.md", "gone");
		assert.equal(r.status, 1);
		assert.match(r.stderr, /itself superseded/);
	});
});
