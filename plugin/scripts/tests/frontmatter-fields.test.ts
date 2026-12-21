import { test } from "node:test";
import assert from "node:assert/strict";
import { fmGet, fmHas, fmSet, splitFrontmatter } from "../lib/archivist.ts";
import { validateContent } from "../lib/frontmatter.ts";

test("an_empty_field_reads_empty_never_the_next_line", () => {
	const fm = 'superseded:\nsuperseded-by: "[[x]]"\ntype:\nversion: 1';
	assert.equal(fmGet(fm, "superseded"), "");
	assert.equal(fmGet(fm, "type"), "");
	assert.equal(fmHas(fm, "type"), true);
});

test("fmSet_keeps_dollar_signs_literal", () => {
	assert.equal(fmSet("winner: old", "winner", "Costs $& more"), "winner: Costs $& more");
});

test("the_body_runs_past_a_horizontal_rule", () => {
	const p = splitFrontmatter("---\ndate: 2026-11-29\n---\n\nintro\n\n---\n\nafter the rule [[x]]\n");
	assert.ok(p?.body.includes("after the rule [[x]]"));
});

test("a_journal_wikilink_after_a_rule_is_still_caught", () => {
	const journal = "---\ndate: 2026-11-29\nproject: deep-thought\ntype: session\n---\n\n# J\n\n---\n\nsee [[2026-11-28-some-session]]\n";
	const w = validateContent("06-Sessions/2026-11-29-j.md", journal);
	assert.ok(w.some((x) => /session journal/i.test(x.message)), JSON.stringify(w));
});

test("a_backfilled_old_consult_date_never_evicts_newer_ones", async () => {
	const { appendConsultation } = await import("../lib/archivist.ts");
	const ten = Array.from({ length: 10 }, (_, i) => `2026-11-${String(20 - i).padStart(2, "0")}`);
	const doc = `---\ntitle: W\nlast_consulted: [${ten.join(", ")}]\n---\nbody\n`;
	assert.equal(appendConsultation(doc, "2026-10-01").changed, false);
	const r = appendConsultation(doc, "2026-11-25");
	assert.match(r.content, /last_consulted: \[2026-11-25, 2026-11-20,/);
	assert.doesNotMatch(r.content, /2026-11-11/);
});
