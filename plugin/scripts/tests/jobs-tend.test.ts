import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEND = join(HERE, "..", "jobs", "tend.ts");

const { draftVerdict } = await import("../jobs/draft-gate.ts");
const { ageOutVault } = await import("../jobs/age-out.ts");

const wisdom = (extra: { links: number; omit?: string }): string => {
	const fields: Record<string, string> = {
		type: "wisdom", scope: "meta", version: "1", last_revised: "2026-10-01",
		linked_branches: "3", trigger: '"when a thing happens"', status: "draft",
	};
	if (extra.omit) delete fields[extra.omit];
	const fm = Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n");
	const links = Array.from({ length: extra.links }, (_, i) => `[[Branch ${i}]]`).join("\n");
	return `---\n${fm}\n---\n\n# A playbook\n\n${links}\n`;
};

describe("draft gate", () => {
	it("draft_with_three_branches_and_a_link_passes", () => {
		const v = draftVerdict(wisdom({ links: 3 }));
		assert.equal(v.ok, true, v.why.join("; "));
	});
	it("draft_missing_link_stays_draft", () => {
		const v = draftVerdict(wisdom({ links: 0 }));
		assert.equal(v.ok, false);
		assert.ok(v.why.some((w) => /wikilink/.test(w)));
	});
	it("draft_missing_trigger_stays_draft", () => {
		const v = draftVerdict(wisdom({ links: 3, omit: "trigger" }));
		assert.equal(v.ok, false);
		assert.ok(v.why.some((w) => /trigger/.test(w)));
	});
});

function fixtureVault(): string {
	const v = mkdtempSync(join(tmpdir(), "dt-tend-"));
	for (const d of ["04-Knowledge", "00-Wisdom", "01-Atlas/projects", "06-Sessions/_bundles", "_Claude"]) {
		mkdirSync(join(v, d), { recursive: true });
	}
	writeFileSync(join(v, ".dt-state.json"), JSON.stringify({
		schema_version: 1, session_count: 0, current_bundle: 1, session_in_bundle: 0, bundle_size: 7,
	}));
	const git = (...a: string[]) => execFileSync("git", a, { cwd: v, stdio: "pipe" });
	writeFileSync(join(v, ".gitignore"), ".dt-state.json\n.dt-state.lock\n_Claude/.jobs.lock*\n_Claude/jobs.log\n_Claude/spend.json*\n");
	git("init", "-q", "-b", "main");
	git("config", "user.email", "t@t");
	git("config", "user.name", "t");
	git("add", "-A");
	git("commit", "-q", "-m", "init");
	return v;
}

describe("age out", () => {
	it("aged_only_old_unlinked_tombstones", () => {
		const v = fixtureVault();
		const k = join(v, "04-Knowledge");
		const tomb = (d: string) => `---\nsuperseded: ${d}\n---\nsee [[Winner]]\n`;
		writeFileSync(join(k, "Winner.md"), "---\ntype: learning\nversion: 1\n---\n[[Linked old]]\n");
		writeFileSync(join(k, "Old dead.md"), tomb("2026-01-01"));
		writeFileSync(join(k, "Linked old.md"), tomb("2026-01-01"));
		writeFileSync(join(k, "Fresh dead.md"), tomb("2026-10-20"));
		const r = ageOutVault(v, true, new Date("2026-10-27"));
		assert.deepEqual(r.moved, ["Old dead.md"]);
		assert.ok(existsSync(join(v, "_Past", "superseded", "Old dead.md")));
		assert.ok(existsSync(join(k, "Linked old.md")));
		assert.ok(existsSync(join(k, "Fresh dead.md")));
	});
});

describe("age out inbound", () => {
	it("tombstone_linked_only_from_a_bundle_stays_put", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "Bundle linked.md"), "---\nsuperseded: 2026-01-01\n---\nsee [[Winner]]\n");
		writeFileSync(join(v, "06-Sessions", "_bundles", "bundle-001.md"), "# b\n[[Bundle linked]]\n");
		const r = ageOutVault(v, true, new Date("2026-10-27"));
		assert.deepEqual(r.moved, []);
		assert.ok(existsSync(join(v, "04-Knowledge", "Bundle linked.md")));
	});
});

describe("tend", () => {
	const run = (v: string, extra: Record<string, string> = {}) => spawnSync(process.execPath, ["--experimental-strip-types", TEND], {
		cwd: v, encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v, DT_CLAUDE_BIN: "/nonexistent/claude", ...extra },
	});

	it("tend_repeat_run_is_quiet_and_leaves_a_clean_tree", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "06-Sessions", "2026-10-01 a session.md"), "---\ntype: session\n---\nbody\n");
		writeFileSync(join(v, "04-Knowledge", "x.md"), "---\ntype: observation\nversion: 1\n---\nclaim [[y]]\n");
		assert.equal(run(v).status, 0);
		const count = () => execFileSync("git", ["rev-list", "--count", "HEAD"], { cwd: v, encoding: "utf-8" }).trim();
		const status = () => execFileSync("git", ["status", "--porcelain"], { cwd: v, encoding: "utf-8" });
		const n = count();
		assert.equal(status(), "");
		assert.equal(run(v).status, 0);
		assert.equal(count(), n);
		assert.equal(status(), "");
	});

	it("tend_reports_a_failing_script_and_exits_1", () => {
		const v = fixtureVault();
		writeFileSync(join(v, ".dt-state.json"), "not json{");
		const r = run(v);
		assert.equal(r.status, 1);
		assert.match(r.stdout.trim(), /^tend failed · /);
	});

	it("tend_on_a_quiet_vault_says_nothing_moved", () => {
		const v = fixtureVault();
		const r = spawnSync(process.execPath, ["--experimental-strip-types", TEND], {
			cwd: v, encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v, DT_CLAUDE_BIN: "/nonexistent/claude" },
		});
		assert.equal(r.status, 0, r.stderr);
		const lines = r.stdout.trim().split("\n");
		assert.equal(lines.length, 1, r.stdout);
		assert.match(lines[0]!, /^tended · filed 0 · typed 0 · atlas 0 · drafts 0\/0 active · aged 0 · enrich queue 0$/);
		const state = JSON.parse(readFileSync(join(v, ".dt-state.json"), "utf-8"));
		assert.ok(state.last_light_pass, "light pass stamped");
	});

	it("tend_parses_every_child_script_count", () => {
		const v = fixtureVault();
		mkdirSync(join(v, "04-Knowledge", "projects", "p"), { recursive: true });
		writeFileSync(join(v, "04-Knowledge", "projects", "p", "home.md"), "---\ntype: learning\nversion: 1\n---\nA note that gives project p a home.\n");
		writeFileSync(join(v, "04-Knowledge", "flat.md"), "---\ntype: learning\nversion: 1\nproject: p\n---\nA flat capture for project p.\n");
		writeFileSync(join(v, "04-Knowledge", "odd type.md"), "---\ntype: insight\nversion: 1\n---\nA note with a legacy type.\n");
		const r = run(v);
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout.trim(), /^tended · filed 1 · typed [1-9]\d* · atlas 1 · /);
	});

	it("tend_counts_the_same_queue_enrich_drains", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "04-Knowledge", "bare.md"), "a bare capture\n");
		writeFileSync(join(v, "04-Knowledge", "crlf.md"), "---\r\ntype: learning\r\nversion: 1\r\n---\r\ntyped, with CRLF line ends, see [[bare]]\r\n");
		writeFileSync(join(v, "04-Knowledge", "dead.md"), "---\nsuperseded: 2026-10-26\n---\nsee [[bare]]\n");
		mkdirSync(join(v, "04-Knowledge", "_drafts"), { recursive: true });
		writeFileSync(join(v, "04-Knowledge", "_drafts", "x.md"), "bare in an underscore folder\n");
		const r = run(v);
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout, /enrich queue 1$/m);
	});

	it("tend_flips_a_passing_draft_and_counts_the_enrich_queue", () => {
		const v = fixtureVault();
		writeFileSync(join(v, "00-Wisdom", "Good.md"), wisdom({ links: 3 }));
		writeFileSync(join(v, "04-Knowledge", "bare note.md"), "just a claim\n");
		const r = spawnSync(process.execPath, ["--experimental-strip-types", TEND], {
			cwd: v, encoding: "utf-8", env: { ...process.env, DT_VAULT_ROOT: v, DT_CLAUDE_BIN: "/nonexistent/claude" },
		});
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout, /drafts 1\/1 active/);
		assert.match(r.stdout, /enrich queue 1$/m);
		assert.match(readFileSync(join(v, "00-Wisdom", "Good.md"), "utf-8"), /^status: active$/m);
		const log = execFileSync("git", ["log", "--format=%s"], { cwd: v, encoding: "utf-8" });
		assert.match(log, /^vault backup: /m);
	});
});
