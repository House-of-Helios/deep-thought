import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VAULT_ROOT } from "../lib/config.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const JOBS = ["tend", "enrich", "bundle", "synthesize", "deep"];

const said: string[] = [];
let failed = 0;
for (const job of JOBS) {
	const r = spawnSync(process.execPath, ["--experimental-strip-types", join(HERE, `${job}.ts`)], {
		cwd: VAULT_ROOT,
		encoding: "utf-8",
		env: process.argv.includes("--gated") ? process.env : { ...process.env, DT_FORCE: "1" },
	});
	const line = (r.stdout ?? "").trim().split("\n").pop() || `exited ${r.status}`;
	if (r.status !== 0) failed++;
	said.push(`${job}: ${line}`);
	if (r.stderr?.trim()) process.stderr.write(r.stderr);
}
const line = `ran ${JOBS.length}${failed ? ` · ${failed} failed` : ""} · ${said.join(" | ")}`;
console.log(line);
if (failed) console.error(line);
process.exit(failed ? 1 : 0);
