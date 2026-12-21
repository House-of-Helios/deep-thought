import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const vault = mkdtempSync(join(tmpdir(), "dt-checks-"));
const git = (...a: string[]) => execFileSync("git", ["-C", vault, ...a], { encoding: "utf-8" });
git("init", "-q");
git("config", "user.email", "t@t");
git("config", "user.name", "t");
mkdirSync(join(vault, "04-Knowledge"), { recursive: true });
const BODY = "A claim long enough to clear the forty character floor easily.";
const put = (rel: string, text: string) => writeFileSync(join(vault, rel), text);
put("04-Knowledge/target note.md", `---\ntype: observation\n---\n${BODY}\n`);
put("a.md", "original a\n");
put("b.md", "original b\n");
git("add", "-A");
git("commit", "-q", "-m", "seed");
process.env["DT_VAULT_ROOT"] = vault;
const { noteProblems, restore, snapshot, stuckProblems } = await import("../jobs/lib/checks.ts");
after(() => rmSync(vault, { recursive: true, force: true }));

describe("checks", () => {
	it("flags_missing_type", () => {
		put("04-Knowledge/n1.md", `---\nversion: 1\n---\n${BODY} [[target note]]\n`);
		const p = noteProblems("04-Knowledge/n1.md", { type: true });
		assert.ok(p.some((x: string) => /type/.test(x)), p.join("|"));
		assert.deepEqual(noteProblems("04-Knowledge/n1.md", {}), []);
	});

	it("flags_dangling_wikilink", () => {
		put("04-Knowledge/n2.md", `---\ntype: observation\n---\n${BODY} [[no such note]]\n`);
		const p = noteProblems("04-Knowledge/n2.md", { link: true });
		assert.ok(p.some((x: string) => /no such note/.test(x)), p.join("|"));
	});

	it("passes_a_shaped_note", () => {
		put("04-Knowledge/n3.md", `---\ntype: observation\n---\n${BODY} See [[Target Note]].\n`);
		assert.deepEqual(noteProblems("04-Knowledge/n3.md", { type: true, link: true }), []);
	});

	it("flags_missing_link_short_body_and_bad_frontmatter", () => {
		put("04-Knowledge/n4.md", `---\ntype: observation\n---\n${BODY}\n`);
		assert.ok(noteProblems("04-Knowledge/n4.md", { link: true }).some((x: string) => /wikilink/.test(x)));
		put("04-Knowledge/n5.md", `---\ntype: observation\n---\nshort [[target note]]\n`);
		assert.ok(noteProblems("04-Knowledge/n5.md", {}).some((x: string) => /shorter/.test(x)));
		put("04-Knowledge/n6.md", `---\ntype: observation\nthis is not yaml\n---\n${BODY}\n`);
		assert.ok(noteProblems("04-Knowledge/n6.md", {}).some((x: string) => /frontmatter/.test(x)));
		put("04-Knowledge/n7.md", `${BODY}\n`);
		assert.ok(noteProblems("04-Knowledge/n7.md", {}).some((x: string) => /frontmatter/.test(x)));
		put("04-Knowledge/n8.md", `---\ntype:\n---\n${BODY}\n`);
		assert.ok(noteProblems("04-Knowledge/n8.md", { type: true }).some((x: string) => /type/.test(x)));
	});

	it("resolves_alias_heading_path_embed_and_ignores_code", () => {
		const links = "[[target note|alias]] [[target note#Some heading]] [[target note#h|al]] [[04-Knowledge/target note]] ![[target note]]";
		put("04-Knowledge/n9.md", `---\ntype: observation\n---\n${BODY} ${links}\n\`\`\`\n[[in a fence]]\n\`\`\`\n\`[[inline code]]\`\n`);
		assert.deepEqual(noteProblems("04-Knowledge/n9.md", { link: true }), []);
		put("04-Knowledge/n10.md", `---\ntype: observation\n---\n${BODY} [[ghost#heading]] [[x/ghost two|a]]\n`);
		const p = noteProblems("04-Knowledge/n10.md", {});
		assert.ok(p.some((x: string) => /\[\[ghost\]\]/.test(x)) && p.some((x: string) => /ghost two/.test(x)), p.join("|"));
	});

	it("attachment_embeds_and_table_escaped_aliases_are_not_dangling", () => {
		put("04-Knowledge/n11.md", `---\ntype: observation\n---\n${BODY} ![[diagram.png]] ![[scan.pdf|200]]\n| a | [[target note\\|alias]] |\n`);
		assert.deepEqual(noteProblems("04-Knowledge/n11.md", { link: true }), []);
		put("04-Knowledge/n12.md", `---\ntype: observation\n---\n${BODY} ![[diagram.png]]\n`);
		assert.ok(noteProblems("04-Knowledge/n12.md", { link: true }).some((x: string) => /no \[\[wikilink\]\]/.test(x)), "an image is not a note link");
	});

	it("stuck_problems_are_what_the_enricher_cannot_fix", () => {
		put("04-Knowledge/bare ok.md", `${BODY}\n`);
		assert.deepEqual(stuckProblems("04-Knowledge/bare ok.md"), []);
		put("04-Knowledge/bare short.md", "too short\n");
		assert.ok(stuckProblems("04-Knowledge/bare short.md").some((x: string) => /shorter/.test(x)));
		put("04-Knowledge/bare ghost.md", `${BODY} [[no such note]]\n`);
		assert.ok(stuckProblems("04-Knowledge/bare ghost.md").some((x: string) => /dangling/.test(x)));
	});

	it("restore_leaves_an_unchanged_file_untouched", () => {
		const sa = snapshot("a.md");
		utimesSync(join(vault, "a.md"), 1000, 1000);
		restore("a.md", sa);
		assert.equal(statSync(join(vault, "a.md")).mtimeMs, 1000 * 1000);
	});

	it("check_restores_only_the_owned_file", () => {
		const sa = snapshot("a.md");
		put("a.md", "dirty a\n");
		put("b.md", "dirty b\n");
		restore("a.md", sa);
		assert.equal(readFileSync(join(vault, "a.md"), "utf-8"), "original a\n");
		assert.equal(readFileSync(join(vault, "b.md"), "utf-8"), "dirty b\n");
	});

	it("restore_puts_back_an_untracked_capture_the_job_edited", () => {
		put("04-Knowledge/cap.md", "bare capture\n");
		const before = snapshot("04-Knowledge/cap.md");
		put("04-Knowledge/cap.md", "job edit\n");
		restore("04-Knowledge/cap.md", before);
		assert.equal(readFileSync(join(vault, "04-Knowledge/cap.md"), "utf-8"), "bare capture\n");
	});

	it("restore_deletes_a_file_the_job_created", () => {
		const before = snapshot("04-Knowledge/made.md");
		assert.equal(before, null);
		put("04-Knowledge/made.md", "job made");
		restore("04-Knowledge/made.md", before);
		assert.equal(existsSync(join(vault, "04-Knowledge/made.md")), false);
	});

	it("restore_rejects_dotdot_and_directories", () => {
		assert.throws(() => restore("../x.md", null));
		assert.throws(() => restore("04-Knowledge/../a.md", "x"));
		assert.throws(() => restore(join(vault, "a.md"), "x"));
		assert.throws(() => restore("04-Knowledge", null));
		assert.throws(() => snapshot("04-Knowledge"));
		assert.throws(() => noteProblems("../x.md", {}));
		assert.ok(existsSync(join(vault, "04-Knowledge")));
	});
});
