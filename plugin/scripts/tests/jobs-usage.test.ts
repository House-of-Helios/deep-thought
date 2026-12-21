import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReset, parseUsage } from "../jobs/lib/usage.ts";

test("reset_time_reads_month_day_and_hour", () => {
	const now = new Date(2026, 9, 28, 12, 0);
	assert.equal(parseReset("Nov 1 at 7pm", now)?.getTime(), new Date(2026, 10, 1, 19, 0).getTime());
	assert.equal(parseReset("Oct 28 at 1:20pm", now)?.getTime(), new Date(2026, 9, 28, 13, 20).getTime());
	assert.equal(parseReset("Jan 2 at 9am", new Date(2026, 11, 30))?.getFullYear(), 2027);
});

test("usage_screen_gives_the_weeks_percent_and_start", () => {
	const now = new Date(2026, 9, 28, 12, 0);
	const u = parseUsage("Current session: 5% used · resets Oct 28 at 1:20pm (America/New_York)\nCurrent week (all models): 40% used · resets Nov 1 at 7pm (America/New_York)\n", now);
	assert.equal(u?.pct, 40);
	assert.equal(u?.since.getTime(), new Date(2026, 9, 25, 19, 0).getTime());
	const extra = parseUsage("Current week (all models): 60% used · day 7 of 7 · resets Nov 1 at 7pm (America/New_York)\n", now);
	assert.equal(extra?.pct, 60);
	assert.equal(extra?.since.getTime(), u?.since.getTime());
	assert.equal(parseUsage("no usage here", now), null);
});
