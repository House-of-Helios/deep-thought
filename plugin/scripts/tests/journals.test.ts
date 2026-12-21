import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseClosedJournalKeys, isClosedBundle, countNewNoteWrites } from "../lib/journals.ts";

describe("countNewNoteWrites", () => {
	it("counts only Write entries (new notes), not Edit churn", () => {
		const log = [
			'{"tool":"Write","path":"04-Knowledge/a.md"}',
			'{"tool":"Edit","path":"04-Knowledge/a.md"}',
			'{"tool":"Write","path":"04-Knowledge/b.md"}',
			'{"tool":"Edit","path":"04-Knowledge/c.md"}',
		].join("\n");
		assert.equal(countNewNoteWrites(log), 2);
	});
	it("ignores blank and malformed lines", () => {
		const log = '{"tool":"Write","path":"x"}\n\nnot json\n{"tool":"Write","path":"y"}';
		assert.equal(countNewNoteWrites(log), 2);
	});
	it("returns 0 for empty input", () => {
		assert.equal(countNewNoteWrites(""), 0);
	});
});

describe("isClosedBundle", () => {
	it("true when audit_status is complete", () => {
		assert.equal(isClosedBundle(`---\ntype: bundle\naudit_status: complete\n---\n`), true);
	});
	it("false when audit_status is open (current bundle not yet absorbed)", () => {
		assert.equal(isClosedBundle(`---\ntype: bundle\naudit_status: open\n---\n`), false);
	});
	it("false when audit_status is absent", () => {
		assert.equal(isClosedBundle(`---\ntype: bundle\n---\n`), false);
	});
});

describe("parseClosedJournalKeys", () => {
	it("extracts the sessions: YAML list from a bundle doc", () => {
		const bundle = `---
type: bundle
bundle_number: "004"
sessions:
  - "2026-05-20-batch-1"
  - "2026-05-21-second-session"
  - "2026-05-22-third-session"
prev_bundle: "bundle-003"
next_bundle: "bundle-005"
---

## Sessions Included in Bundle
[[2026-05-20-batch-1]]
`;
		const keys = parseClosedJournalKeys([bundle]);
		assert.equal(keys.size, 3);
		assert.ok(keys.has("2026-05-20-batch-1"));
		assert.ok(keys.has("2026-05-21-second-session"));
		assert.ok(keys.has("2026-05-22-third-session"));
	});

	it("unions across multiple bundle docs and ignores docs without sessions:", () => {
		const b1 = `---\nsessions:\n  - "a"\n  - "b"\nprev_bundle: x\n---\n`;
		const b2 = `---\nsessions:\n  - "c"\nprev_bundle: y\n---\n`;
		const b3 = `---\ntype: bundle\nprev_bundle: z\n---\nno sessions here\n`;
		const keys = parseClosedJournalKeys([b1, b2, b3]);
		assert.deepEqual([...keys].sort(), ["a", "b", "c"]);
	});

	it("tolerates unquoted list items", () => {
		const b = `---\nsessions:\n  - 2026-05-20-foo\n  - 2026-05-21-bar\nclosed: 2026-05-21\n---\n`;
		const keys = parseClosedJournalKeys([b]);
		assert.deepEqual([...keys].sort(), ["2026-05-20-foo", "2026-05-21-bar"]);
	});
});
