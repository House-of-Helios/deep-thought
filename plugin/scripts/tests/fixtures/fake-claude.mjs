#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
if (process.env.FAKE_CLAUDE_SLEEP) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_CLAUDE_SLEEP) * 1000);
const argv = process.argv.slice(2);
if (argv[0] === "agents") {
	process.stdout.write(process.env.FAKE_AGENTS ?? "[]");
	process.exit(0);
}
const seq = process.env.FAKE_CLAUDE_SEQ;
let out = process.env.FAKE_CLAUDE_OUT ?? "";
if (seq) {
	const sys = argv[argv.indexOf("--append-system-prompt") + 1] ?? "";
	appendFileSync(join(seq, "calls.log"), sys.split("\n")[0] + "\n");
	appendFileSync(join(seq, "argv.log"), JSON.stringify(argv) + "\n");
	const n = readFileSync(join(seq, "calls.log"), "utf-8").trim().split("\n").length;
	try { writeFileSync(join(seq, `prompt-${n}.txt`), readFileSync(0, "utf-8")); } catch {}
	if (existsSync(join(seq, `${n}.sh`))) spawnSync("sh", [join(seq, `${n}.sh`)], { stdio: "ignore", env: { ...process.env, FAKE_PROMPT: join(seq, `prompt-${n}.txt`) } });
	if (existsSync(join(seq, `${n}.out`))) out = readFileSync(join(seq, `${n}.out`), "utf-8");
}
if (process.env.FAKE_CLAUDE_ECHO === "1") {
	process.stdout.write(JSON.stringify({ structured_output: { argv, autoMemory: process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY === "1" ? "off" : "on" }, num_turns: 1, usage: {} }));
} else {
	process.stdout.write(out);
}
