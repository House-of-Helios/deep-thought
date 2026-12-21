import { test } from "node:test";
import assert from "node:assert/strict";
import { unlinkProse } from "../unlink-journals.ts";

test("journal_links_become_backticks_and_code_stays", () => {
	const md = "See [[a note]] and [[b|bee]] and ![[c#h]].\n`[[kept]]`\n```\n[[fenced]]\n```\n";
	const { text, links } = unlinkProse(md);
	assert.equal(links, 3);
	assert.equal(text, "See `a note` and `b` and `c`.\n`[[kept]]`\n```\n[[fenced]]\n```\n");
});

test("a_clean_journal_is_untouched", () => {
	const md = "No links here, only `[[examples]]` in code.\n";
	assert.deepEqual(unlinkProse(md), { text: md, links: 0 });
});
