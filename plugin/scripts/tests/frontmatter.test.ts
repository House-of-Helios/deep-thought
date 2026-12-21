import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { detectPhantomVaultPath, shouldSkipFile, validateContent } from "../lib/frontmatter.ts";

const ROOT = "/home/testuser/projects/Deep Thought";

describe("detectPhantomVaultPath", () => {
	it("passes a real canonical vault write", () => {
		assert.equal(
			detectPhantomVaultPath(`${ROOT}/04-Knowledge/projects/sample-project/x.md`, ROOT),
			null,
		);
	});
	it("passes the vault root itself", () => {
		assert.equal(detectPhantomVaultPath(ROOT, ROOT), null);
	});
	it("catches the doubled-root tree", () => {
		const phantom = `/home/testuser/projects/projects/Deep Thought/04-Knowledge/x.md`;
		const r = detectPhantomVaultPath(phantom, ROOT);
		assert.ok(r && r.includes("doubles the segment"));
	});
	it("catches the doubled root from the raw ../-form path", () => {
		const raw = `/home/testuser/projects/other/../projects/Deep Thought/04-Knowledge/x.md`;
		const r = detectPhantomVaultPath(raw, ROOT);
		assert.ok(r && r.includes("doubles the segment"));
	});
	it("catches a vault tier under a non-canonical Deep Thought parent", () => {
		const phantom = `/home/testuser/Documents/Deep Thought/04-Knowledge/x.md`;
		const r = detectPhantomVaultPath(phantom, ROOT);
		assert.ok(r && r.includes("targets a vault tier"));
	});
	it("ignores an unrelated outside-vault write", () => {
		assert.equal(
			detectPhantomVaultPath("/home/testuser/projects/other/src/main.ts", ROOT),
			null,
		);
	});
});

describe("shouldSkipFile", () => {
	it("skips non-markdown", () => {
		assert.equal(shouldSkipFile("foo.txt"), true);
	});
	it("skips _index files", () => {
		assert.equal(shouldSkipFile("04-Knowledge/workflows/_workflows index.md"), true);
	});
	it("skips dotfile paths", () => {
		assert.equal(shouldSkipFile(".claude/scripts/foo.md"), true);
		assert.equal(shouldSkipFile(".obsidian/foo.md"), true);
	});
	it("skips exempt prefixes", () => {
		assert.equal(shouldSkipFile("_References/foo.md"), true);
		assert.equal(shouldSkipFile("_Past/foo.md"), true);
		assert.equal(shouldSkipFile("_Plans/foo.md"), true);
		assert.equal(shouldSkipFile("01-Atlas/Decisions.md"), true);
		assert.equal(shouldSkipFile("00-Home/Index.md"), true);
	});
	it("skips root docs", () => {
		assert.equal(shouldSkipFile("CLAUDE.md"), true);
		assert.equal(shouldSkipFile("README.md"), true);
	});
	it("does not skip atomic notes", () => {
		assert.equal(shouldSkipFile("04-Knowledge/workflows/sample.md"), false);
	});
	it("does not skip wisdom docs", () => {
		assert.equal(shouldSkipFile("00-Wisdom/playbook.md"), false);
	});
	it("does not skip session journals", () => {
		assert.equal(shouldSkipFile("06-Sessions/2026-05-10-foo.md"), false);
	});
});

describe("validateContent — atomic notes (hook is a no-op)", () => {
	it("no warnings for a bare note with no frontmatter", () => {
		const warnings = validateContent("04-Knowledge/meta/some claim.md", "just a claim, one line");
		assert.equal(warnings.length, 0);
	});

	it("no warnings for missing type / version", () => {
		const content = `---
project: foo
---

body`;
		const warnings = validateContent("04-Knowledge/projects/foo/note.md", content);
		assert.equal(warnings.length, 0);
	});

	it("no warnings for an orphan (no wikilink)", () => {
		const content = `---
type: decision
version: 1
---

body with no links at all`;
		const warnings = validateContent("04-Knowledge/meta/note.md", content);
		assert.equal(warnings.length, 0);
	});

	it("no warnings even for type: wisdom on an atomic note (enricher fixes it)", () => {
		const content = `---
type: wisdom
version: 1
---

body`;
		const warnings = validateContent("04-Knowledge/projects/foo/note.md", content);
		assert.equal(warnings.length, 0);
	});
});

describe("validateContent — wisdom docs", () => {
	it("flags missing wisdom-specific fields", () => {
		const content = `---
type: wisdom
version: 1
---

body`;
		const warnings = validateContent("00-Wisdom/playbook.md", content);
		assert.ok(warnings.some((w) => w.message.includes("last_revised")));
		assert.ok(warnings.some((w) => w.message.includes("trigger")));
	});

	it("passes clean wisdom doc", () => {
		const content = `---
type: wisdom
version: 1
last_revised: 2026-05-10
trigger: "test scenario"
---

body`;
		const warnings = validateContent("00-Wisdom/playbook.md", content);
		assert.equal(warnings.filter((w) => w.severity === "high").length, 0);
	});
});

describe("validateContent — session journals", () => {
	it("does not demand a bundle field (the bundle doc owns membership)", () => {
		const content = `---
date: 2026-05-10
---

body without wikilinks`;
		const warnings = validateContent("06-Sessions/2026-05-10-foo.md", content);
		assert.equal(warnings.filter((w) => w.severity === "high").length, 0);
	});

	it("does not require wikilinks in session journal", () => {
		const content = `---
bundle: 14
---

body with no wikilinks`;
		const warnings = validateContent("06-Sessions/2026-05-10-foo.md", content);
		assert.equal(warnings.filter((w) => w.severity === "high").length, 0);
	});
});

describe("validateContent — bundles", () => {
	it("flags missing prev_bundle/next_bundle chain fields", () => {
		const content = `---
type: bundle
bundle_number: 14
version: 1
---

body without any links`;
		const warnings = validateContent("06-Sessions/_bundles/bundle-014.md", content);
		assert.ok(warnings.some((w) => w.message.includes("prev_bundle")));
		assert.ok(warnings.some((w) => w.message.includes("next_bundle")));
	});

	it("passes clean bundle doc with chain fields (no wikilinks required)", () => {
		const content = `---
type: bundle
bundle_number: 14
version: 1
prev_bundle: "bundle-013"
next_bundle: null
---

body without wikilinks is fine`;
		const warnings = validateContent("06-Sessions/_bundles/bundle-014.md", content);
		assert.equal(warnings.filter((w) => w.severity === "high").length, 0);
	});

	it("flags a stray wikilink in audit prose outside Sessions Included / chain arrows", () => {
		const content = `---
type: bundle
bundle_number: 14
version: 1
prev_bundle: "bundle-013"
next_bundle: null
---

## Sessions Included in Bundle
[[2026-09-17-some-session]]

# Bundle 014

← [[bundle-013]]

→ [[bundle-015]]

Corrected for the gap named in [[a sample note]]; no boundary files fell in the gap.`;
		const warnings = validateContent("06-Sessions/_bundles/bundle-014.md", content);
		assert.ok(warnings.some((w) => w.message.includes("Bundle doc contains a") && w.message.includes("wikilink")));
	});

	it("does not flag the sanctioned Sessions Included block or bundle-chain arrows", () => {
		const content = `---
type: bundle
bundle_number: 14
version: 1
prev_bundle: "bundle-013"
next_bundle: null
---

## Sessions Included in Bundle
[[2026-09-17-some-session]]
[[2026-09-16-another-session]]

# Bundle 014

← [[bundle-013]]

→ [[bundle-015]]

Audit prose with no stray links.`;
		const warnings = validateContent("06-Sessions/_bundles/bundle-014.md", content);
		assert.equal(warnings.filter((w) => w.message.includes("wikilink")).length, 0);
	});

	it("does not flag a backtick-wrapped pseudo-wikilink (inert, not a live link)", () => {
		const content = `---
type: bundle
bundle_number: 14
version: 1
prev_bundle: "bundle-013"
next_bundle: null
---

Link to \`[[Some real note]]\` (its natural home per the note above).`;
		const warnings = validateContent("06-Sessions/_bundles/bundle-014.md", content);
		assert.equal(warnings.filter((w) => w.message.includes("wikilink")).length, 0);
	});

	it("still catches a live wikilink separated from an earlier unbalanced backtick", () => {
		const content = `---
type: bundle
bundle_number: 14
version: 1
prev_bundle: "bundle-013"
next_bundle: null
---

A stray \`unbalanced backtick starts here with no partner on this line.

Much later, a real link slips in: [[Some real note]] and then \`a balanced span\` closes normally.`;
		const warnings = validateContent("06-Sessions/_bundles/bundle-014.md", content);
		assert.ok(warnings.some((w) => w.message.includes("Bundle doc contains a") && w.message.includes("wikilink")));
	});
});

describe("validateContent — connections", () => {
	it("flags invalid connection type", () => {
		const content = `---
type: Z
version: 1
---

[[some link]]`;
		const warnings = validateContent("05-Connections/foo.md", content);
		assert.ok(warnings.some((w) => w.message.includes("A/B/C/D")));
	});

	it("passes A/B/C/D connection with wikilinks", () => {
		const content = `---
type: A
version: 1
---

[[link]]`;
		const warnings = validateContent("05-Connections/foo.md", content);
		assert.equal(warnings.filter((w) => w.severity === "high").length, 0);
	});
});
