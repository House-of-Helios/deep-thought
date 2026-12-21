import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VAULT_ROOT } from "../../lib/config.ts";

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function script(file: string, args: string[] = []): string {
	const r = spawnSync(process.execPath, ["--experimental-strip-types", join(SCRIPTS, file), ...args], {
		cwd: VAULT_ROOT, encoding: "utf-8", env: process.env,
		timeout: 600_000,
	});
	if (r.status !== 0) throw new Error(`${file} exited ${r.status}: ${(r.stderr || r.stdout).trim().split("\n").pop()}`);
	return r.stdout;
}
