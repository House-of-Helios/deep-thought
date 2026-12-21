import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { VAULT_ROOT } from "../lib/config.ts";
import { withIndexRetry, withJob } from "./lib/run.ts";
import { gate as activityGate } from "./lib/gate.ts";
import { script } from "./lib/script.ts";
import { gateVault } from "./draft-gate.ts";
import { ageOutVault } from "./age-out.ts";
import { weekCalibration } from "./lib/usage.ts";
import { enrichQueue } from "./lib/enrich-note.ts";

const num = (out: string, re: RegExp): number => Number(out.match(re)?.[1] ?? 0);

withJob("tend", () => {
	const wait = activityGate("tend", "building");
	if (wait) {
		script("heal-stamp.ts", ["light"]);
		return { line: wait, quiet: true };
	}
	script("reconcile-state.ts");
	script("ensure-open-bundle.ts", ["--apply"]);
	const filed = num(script("file-project-notes.ts"), /summary: (\d+) filed/);
	const t = script("normalize-types.ts");
	const typed = num(t, /summary: (\d+) remapped/) + num(t, /summary: \d+ remapped, (\d+) cleared/) + num(t, /summary: \d+ remapped, \d+ cleared, (\d+) versioned/);
	const atlas = num(script("sync-atlas.ts", ["--apply"]), /summary: (\d+) overviews created/);
	script("fix-multiline-links.ts", [join(VAULT_ROOT, "04-Knowledge"), "--apply"]);
	const gate = gateVault(VAULT_ROOT, true);
	const aged = ageOutVault(VAULT_ROOT, true).moved.length;
	const queue = enrichQueue().length;
	const unlinked = num(script("unlink-journals.ts", ["--apply"]), /summary: (\d+) journals unlinked/);

	script("heal-stamp.ts", ["light"]);
	const git = (args: string[]): string => execFileSync("git", args, { cwd: VAULT_ROOT, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] });
	if (existsSync(join(VAULT_ROOT, ".git"))) withIndexRetry(() => {
		git(["add", "-A"]);
		const staged = git(["diff", "--cached", "--name-only"]).trim().split("\n").filter(Boolean);
		if (staged.length === 1 && staged[0] === ".dt-state.json") git(["reset", "-q", "--", ".dt-state.json"]);
		else if (staged.length) git(["commit", "-m", `vault backup: ${new Date().toISOString()}`]);
	});
	let week = "";
	try {
		const w = weekCalibration();
		if (w) week = ` · week ${w.pct}% used · 1% = ${(w.perPct / 1e6).toFixed(1)}M tok`;
	} catch {}
	return { line: `tended · filed ${filed} · typed ${typed} · atlas ${atlas} · drafts ${gate.flipped.length}/${gate.drafts} active · aged ${aged} · enrich queue ${queue}${unlinked ? ` · journals unlinked ${unlinked}` : ""}${week}` };
});
