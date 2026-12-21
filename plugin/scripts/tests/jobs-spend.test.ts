import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addSpend, dayOf, spendFromLedger } from "../jobs/lib/spend.ts";

const at = (d: number, h = 12) => new Date(2026, 9, d, h, 0);
const line = (t: Date, job: string, tok: number) => `${t.toISOString()} ${job} · ${job} · did a thing · 3t ${tok}tok $0.10`;

test("ledger_rebuilds_a_per_day_tally_of_the_last_fourteen_days", () => {
	const text = [line(at(1), "deep", 9), line(at(20), "enrich", 100), line(at(20, 15), "enrich", 50), line(at(31), "tend", 0), line(at(31), "deep", 7), "not a run"].join("\n");
	assert.deepEqual(spendFromLedger(text, at(31)), { "2026-10-20": { enrich: 150 }, "2026-10-31": { deep: 7 } });
});

test("a_run_adds_to_today_and_old_days_fall_away", () => {
	const dir = mkdtempSync(join(tmpdir(), "dt-spend-"));
	const p = join(dir, "spend.json");
	const ledger = join(dir, "jobs.log");
	writeFileSync(ledger, [line(at(10), "deep", 40), line(at(30), "enrich", 5)].join("\n") + "\n");
	addSpend("enrich", 5, at(30), p, ledger);
	assert.deepEqual(JSON.parse(readFileSync(p, "utf-8")), { "2026-10-30": { enrich: 5 } });
	addSpend("deep", 20, at(31), p, ledger);
	addSpend("deep", 2, at(31), p, ledger);
	addSpend("tend", 0, at(31), p, ledger);
	assert.deepEqual(JSON.parse(readFileSync(p, "utf-8")), { "2026-10-30": { enrich: 5 }, "2026-10-31": { deep: 22 } });
	addSpend("deep", 1, new Date(2026, 10, 13, 9), p, ledger);
	assert.deepEqual(Object.keys(JSON.parse(readFileSync(p, "utf-8"))), ["2026-10-31", "2026-11-13"]);
	assert.equal(dayOf(at(5)), "2026-10-05");
});

test("a_corrupt_tally_is_rebuilt_from_the_ledger_not_reset", () => {
	const dir = mkdtempSync(join(tmpdir(), "dt-spend-"));
	const p = join(dir, "spend.json");
	const ledger = join(dir, "jobs.log");
	writeFileSync(ledger, [line(at(29), "deep", 40), line(at(30), "enrich", 5)].join("\n") + "\n");
	writeFileSync(p, '{"2026-10-29": {"deep": 4');
	addSpend("enrich", 5, at(30), p, ledger);
	assert.deepEqual(JSON.parse(readFileSync(p, "utf-8")), { "2026-10-29": { deep: 40 }, "2026-10-30": { enrich: 5 } });
});
