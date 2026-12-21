import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const FAKE = join(HERE, "fixtures", "fake-claude.mjs");

const root = mkdtempSync(join(tmpdir(), "dt-gate-"));
const vault = join(root, "Deep Thought");
mkdirSync(join(vault, "_Claude"), { recursive: true });
process.env["DT_VAULT_ROOT"] = vault;
process.env["DT_CLAUDE_BIN"] = FAKE;
delete process.env["DT_FORCE"];
const { countSessions, gate } = await import("../jobs/lib/gate.ts");

const idle = { pid: 1, cwd: `${root}/project-a`, kind: "interactive", status: "idle" };
const waiting = { pid: 2, cwd: `${root}/project-b`, kind: "interactive", status: "waiting" };
const busy = { pid: 3, cwd: `${root}/project-c`, kind: "interactive", status: "busy" };
const outside = { pid: 4, cwd: "/elsewhere/repo", kind: "interactive", status: "busy" };
const stopped = { cwd: `${root}/project-d`, kind: "background", state: "stopped" };
const running = { cwd: `${root}/project-d`, kind: "background", state: "running" };

function withAgents<T>(list: unknown[], fn: () => T): T {
	const saved = process.env["FAKE_AGENTS"];
	process.env["FAKE_AGENTS"] = JSON.stringify(list);
	try {
		return fn();
	} finally {
		saved === undefined ? delete process.env["FAKE_AGENTS"] : (process.env["FAKE_AGENTS"] = saved);
	}
}

function ranAgo(job: string, hoursAgo: number) {
	const at = new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
	writeFileSync(join(vault, "_Claude", "jobs.log"), `${at} ${job} · done · 0t 0tok $0.00\n`);
}

describe("countSessions", () => {
	it("counts_every_open_session_under_the_root_as_live", () => {
		assert.equal(countSessions([idle, waiting, busy, outside, stopped], root, false), 3);
	});
	it("counts_only_busy_sessions_under_the_root_as_busy", () => {
		assert.equal(countSessions([idle, waiting, busy, outside, stopped], root, true), 1);
	});
	it("counts_a_running_background_agent_as_live_and_busy", () => {
		assert.equal(countSessions([running], root, false), 1);
		assert.equal(countSessions([running], root, true), 1);
	});
	it("returns_null_for_a_list_it_cannot_read", () => {
		assert.equal(countSessions({ not: "a list" }, root, true), null);
	});
});

describe("gate", () => {
	it("building_job_waits_when_nobody_is_building", () => {
		assert.equal(withAgents([], () => gate("enrich", "building")), "waiting · nobody building");
	});
	it("building_job_runs_while_an_idle_session_is_open", () => {
		assert.equal(withAgents([idle], () => gate("enrich", "building")), null);
	});
	it("quiet_job_runs_when_open_sessions_are_only_idle_or_waiting", () => {
		ranAgo("deep", 21);
		assert.equal(withAgents([idle, waiting], () => gate("deep", "quiet")), null);
	});
	it("quiet_job_waits_while_a_session_is_busy", () => {
		ranAgo("deep", 21);
		assert.equal(withAgents([idle, busy], () => gate("deep", "quiet")), "waiting · building");
	});
	it("quiet_job_waits_when_it_ran_today", () => {
		ranAgo("deep", 2);
		assert.equal(withAgents([], () => gate("deep", "quiet")), "waiting · ran today");
	});
	it("quiet_job_runs_after_three_days_even_while_busy", () => {
		ranAgo("deep", 73);
		assert.equal(withAgents([busy], () => gate("deep", "quiet")), null);
	});
	it("force_skips_the_gate", () => {
		process.env["DT_FORCE"] = "1";
		try {
			assert.equal(withAgents([], () => gate("enrich", "building")), null);
		} finally {
			delete process.env["DT_FORCE"];
		}
	});
});
