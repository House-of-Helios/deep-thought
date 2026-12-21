import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	splitFrontmatter,
	fmSet,
	fmGet,
	buildTombstone,
	isSuperseded,
	parseConsultedWisdom,
	appendConsultation,
	recallScore,
	typeWeight,
} from "../lib/archivist.ts";

const NOTE = `---
type: observation
version: 1
project: sample-project
---

# old claim

The old claim, expanded. Links [[some other note]] in prose.
`;

describe("splitFrontmatter", () => {
	it("splits a well-formed note", () => {
		const p = splitFrontmatter(NOTE);
		assert.ok(p);
		assert.match(p.fm, /type: observation/);
		assert.match(p.body, /# old claim/);
	});
	it("returns null with no frontmatter", () => {
		assert.equal(splitFrontmatter("# just a title\n"), null);
	});
});

describe("fmSet / fmGet", () => {
	it("replaces an existing field in place", () => {
		const fm = fmSet("type: observation\nversion: 1", "type", "decision");
		assert.equal(fmGet(fm, "type"), "decision");
		assert.equal(fmGet(fm, "version"), "1");
	});
	it("appends a missing field", () => {
		const fm = fmSet("type: observation", "superseded", "2026-06-15");
		assert.equal(fmGet(fm, "superseded"), "2026-06-15");
	});
});

describe("buildTombstone", () => {
	it("collapses to a one-line tombstone with a forward link", () => {
		const { content, alreadyDone } = buildTombstone(NOTE, "old claim", {
			winnerTitle: "new better claim",
			reason: "newer evidence",
			date: "2026-06-15",
			verdict: "refinement",
		});
		assert.equal(alreadyDone, false);
		assert.match(content, /superseded: 2026-06-15/);
		assert.match(content, /superseded-by: "\[\[new better claim\]\]"/);
		assert.match(content, /superseded-as: refinement/);
		assert.match(content, /Superseded by \[\[new better claim\]\] on 2026-06-15 — held "old claim"/);
		assert.match(content, /\[\[new better claim\]\]/);
		assert.doesNotMatch(content, /expanded. Links/);
	});
	it("is idempotent — a tombstoned note is returned unchanged", () => {
		const once = buildTombstone(NOTE, "old claim", {
			winnerTitle: "w",
			reason: "r",
			date: "2026-06-15",
		}).content;
		const twice = buildTombstone(once, "old claim", {
			winnerTitle: "w",
			reason: "r",
			date: "2026-06-16",
		});
		assert.equal(twice.alreadyDone, true);
		assert.equal(twice.content, once);
	});
	it("synthesises frontmatter for a bare capture", () => {
		const { content } = buildTombstone("# bare\n\nno frontmatter here\n", "bare", {
			winnerTitle: "w",
			reason: "r",
			date: "2026-06-15",
		});
		assert.match(content, /^---\n/);
		assert.match(content, /superseded: 2026-06-15/);
	});
});

describe("isSuperseded", () => {
	it("true once superseded: is set", () => {
		const { content } = buildTombstone(NOTE, "old claim", {
			winnerTitle: "w",
			reason: "r",
			date: "2026-06-15",
		});
		assert.equal(isSuperseded(content), true);
	});
	it("false for a normal note", () => {
		assert.equal(isSuperseded(NOTE), false);
	});
});

describe("parseConsultedWisdom", () => {
	const blockJournal = `---
bundle: 8
consulted_wisdom:
  - Playbook A
  - Playbook B
---

# Session journal

Journals carry NO wikilinks — consulted Wisdom is named in frontmatter, not body.
`;
	it("reads a frontmatter block list, deduped", () => {
		assert.deepEqual(parseConsultedWisdom(blockJournal), [
			"Playbook A",
			"Playbook B",
		]);
	});
	it("reads an inline frontmatter array", () => {
		const inline = `---
bundle: 8
consulted_wisdom: [Playbook A, Playbook C]
---

# journal
`;
		assert.deepEqual(parseConsultedWisdom(inline), [
			"Playbook A",
			"Playbook C",
		]);
	});
	it("empty when the field is absent", () => {
		assert.deepEqual(parseConsultedWisdom("---\nbundle: 8\n---\n\n# journal\n"), []);
	});
	it("empty when there's no frontmatter", () => {
		assert.deepEqual(parseConsultedWisdom("# journal\n\nno fm\n"), []);
	});
});

describe("appendConsultation", () => {
	const wisdom = `---
type: wisdom
version: 1
last_revised: 2026-05-11
last_consulted: []
---

# A playbook
`;
	it("fills an empty array", () => {
		const { content, changed } = appendConsultation(wisdom, "2026-06-15");
		assert.equal(changed, true);
		assert.match(content, /last_consulted: \[2026-06-15\]/);
	});
	it("prepends newest and dedups", () => {
		let c = appendConsultation(wisdom, "2026-06-10").content;
		c = appendConsultation(c, "2026-06-15").content;
		assert.match(c, /last_consulted: \[2026-06-15, 2026-06-10\]/);
		const again = appendConsultation(c, "2026-06-15");
		assert.equal(again.changed, false);
	});
});

describe("recallScore", () => {
	it("decays with age", () => {
		const fresh = recallScore({ type: "observation", ageDays: 0 });
		const old = recallScore({ type: "observation", ageDays: 60 });
		assert.ok(fresh > old);
	});
	it("weights a decision over an observation at equal age", () => {
		assert.ok(
			recallScore({ type: "decision", ageDays: 5 }) >
				recallScore({ type: "observation", ageDays: 5 }),
		);
	});
	it("consultation lifts importance", () => {
		assert.ok(
			recallScore({ type: "pattern", ageDays: 5, consulted: 3 }) >
				recallScore({ type: "pattern", ageDays: 5, consulted: 0 }),
		);
	});
	it("typeWeight defaults for unknown type", () => {
		assert.equal(typeWeight("nonsense"), 0.4);
		assert.equal(typeWeight(null), 0.4);
	});
});
