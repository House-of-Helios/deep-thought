import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	STATE_DEFAULTS,
	normalizeState,
	journalKey,
	applyJournalTick,
	reconcileCounters,
	shouldReclaimLock,
	openAudit,
	closeAudit,
	abortAudit,
} from "../lib/dt-state.ts";

describe("abortAudit", () => {
	it("clears the in-flight audit WITHOUT advancing the bundle (rollback)", () => {
		const s = abortAudit(
			normalizeState({ current_bundle: 5, audit_in_progress: 5, audit_started_at: "x", audit_status: "in_progress" }),
		);
		assert.equal(s.audit_in_progress, null);
		assert.equal(s.audit_status, "aborted");
		assert.equal(s.audit_started_at, null);
		assert.equal(s.current_bundle, 5);
	});
});

describe("openAudit", () => {
	it("sets audit_in_progress + audit_started_at when idle", () => {
		const r = openAudit(normalizeState({ audit_in_progress: null }), 5, "2026-06-04T02:00:00Z");
		assert.equal(r.error, undefined);
		assert.equal(r.state.audit_in_progress, 5);
		assert.equal(r.state.audit_started_at, "2026-06-04T02:00:00Z");
		assert.equal(r.state.audit_status, "in_progress");
	});
	it("refuses to open over an in-flight audit while one is in flight", () => {
		const r = openAudit(normalizeState({ audit_in_progress: 4 }), 5, "2026-06-04T02:00:00Z");
		assert.ok(r.error);
		assert.equal(r.state.audit_in_progress, 4);
	});
});

describe("closeAudit", () => {
	it("advances bundle and clears audit fields whole", () => {
		const s = closeAudit(
			normalizeState({ current_bundle: 5, audit_in_progress: 5, audit_started_at: "x", audit_status: "in_progress" }),
			5,
			"2026-06-04T02:05:00Z",
		);
		assert.equal(s.current_bundle, 6);
		assert.equal(s.audit_in_progress, null);
		assert.equal(s.audit_status, "complete");
		assert.equal(s.audit_started_at, null);
		assert.equal(s.last_audit_completed_at, "2026-06-04T02:05:00Z");
	});
});

describe("normalizeState", () => {
	it("fills the new keys with defaults", () => {
		const s = normalizeState({});
		assert.deepEqual(s.counted_journals, []);
		assert.equal(s.audit_started_at, null);
		assert.equal(s.last_deep_pass, null);
		assert.equal(s.last_light_pass, null);
	});

	it("preserves audit_started_at written by bundle-auditor", () => {
		const s = normalizeState({ audit_started_at: "2026-05-28T20:32:10Z" });
		assert.equal(s.audit_started_at, "2026-05-28T20:32:10Z");
	});

	it("raw values override defaults", () => {
		const s = normalizeState({ session_in_bundle: 7, current_bundle: 5 });
		assert.equal(s.session_in_bundle, 7);
		assert.equal(s.current_bundle, 5);
	});
});

describe("journalKey", () => {
	it("strips directory and .md extension", () => {
		assert.equal(
			journalKey("06-Sessions/2026-05-30-some-session.md"),
			"2026-05-30-some-session",
		);
	});
});

describe("applyJournalTick", () => {
	const base = () => normalizeState({ session_count: 35, session_in_bundle: 7, counted_journals: [] });

	it("ticks a never-seen journal: both counters +1, key recorded", () => {
		const { state, ticked } = applyJournalTick(base(), "06-Sessions/2026-06-04-new-session.md");
		assert.equal(ticked, true);
		assert.equal(state.session_count, 36);
		assert.equal(state.session_in_bundle, 8);
		assert.ok(state.counted_journals.includes("2026-06-04-new-session"));
	});

	it("does NOT re-tick an already-counted journal (Edit after create)", () => {
		const first = applyJournalTick(base(), "06-Sessions/2026-06-04-new-session.md").state;
		const { state, ticked } = applyJournalTick(first, "06-Sessions/2026-06-04-new-session.md");
		assert.equal(ticked, false);
		assert.equal(state.session_count, 36);
		assert.equal(state.session_in_bundle, 8);
	});

	it("two distinct journals same day → two ticks", () => {
		const a = applyJournalTick(base(), "06-Sessions/2026-06-04-one.md").state;
		const { state, ticked } = applyJournalTick(a, "06-Sessions/2026-06-04-two.md");
		assert.equal(ticked, true);
		assert.equal(state.session_in_bundle, 9);
	});

	it("caps counted_journals at 200 (tail-kept)", () => {
		let s = normalizeState({
			counted_journals: Array.from({ length: 200 }, (_, i) => `old-${i}`),
		});
		s = applyJournalTick(s, "06-Sessions/2026-06-04-fresh.md").state;
		assert.equal(s.counted_journals.length, 200);
		assert.ok(s.counted_journals.includes("2026-06-04-fresh"));
		assert.ok(!s.counted_journals.includes("old-0"));
	});
});

describe("reconcileCounters", () => {
	it("corrects a counter that drifted from the journals on disk", () => {
		const all = Array.from({ length: 35 }, (_, i) => `06-Sessions/j-${i}.md`);
		const closed = new Set(all.slice(0, 28).map((p) => journalKey(p)));
		const drifted = normalizeState({ session_count: 37, session_in_bundle: 9, current_bundle: 5 });
		const s = reconcileCounters(drifted, all, closed);
		assert.equal(s.session_count, 35);
		assert.equal(s.session_in_bundle, 7);
		assert.equal(s.current_bundle, 5);
	});

	it("is idempotent — a second pass changes nothing", () => {
		const all = Array.from({ length: 35 }, (_, i) => `06-Sessions/j-${i}.md`);
		const closed = new Set(all.slice(0, 28).map((p) => journalKey(p)));
		const once = reconcileCounters(normalizeState({}), all, closed);
		const twice = reconcileCounters(once, all, closed);
		assert.deepEqual(twice, once);
	});
});

describe("shouldReclaimLock", () => {
	const now = 1_000_000;
	const TTL = 10_000;
	it("reclaims when holder pid is dead", () => {
		assert.equal(shouldReclaimLock({ pidAlive: false, mtimeMs: now - 100, nowMs: now, ttlMs: TTL }), true);
	});
	it("reclaims when lock is older than TTL even if pid unknown-alive", () => {
		assert.equal(shouldReclaimLock({ pidAlive: true, mtimeMs: now - 20_000, nowMs: now, ttlMs: TTL }), true);
	});
	it("does NOT reclaim a fresh lock held by a live pid", () => {
		assert.equal(shouldReclaimLock({ pidAlive: true, mtimeMs: now - 100, nowMs: now, ttlMs: TTL }), false);
	});
});

describe("classifyPath is exported from frontmatter", () => {
	it("distinguishes journal / bundle / state / staging", async () => {
		const { classifyPath } = await import("../lib/frontmatter.ts");
		assert.equal(classifyPath("06-Sessions/2026-06-04-foo.md"), "session-journal");
		assert.equal(classifyPath("06-Sessions/_bundles/bundle-005.md"), "bundle");
		assert.equal(classifyPath("_Staging/heal-log.jsonl"), "exempt");
		assert.equal(classifyPath("_Staging/wisdom-candidate-x.md"), "scratch");
	});
});
