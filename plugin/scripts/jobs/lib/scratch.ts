import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { VAULT_ROOT } from "../../lib/config.ts";

export type Scratch = {
	rel: string;
	abs: string;
	drop: () => void;
};

export function makeScratch(job: string): Scratch {
	rmSync(join(VAULT_ROOT, "_Claude", "scratch", job), { recursive: true, force: true });
	const runid = `${new Date().toISOString().replace(/[-:.]/g, "").replace("T", "-").replace("Z", "")}-${process.pid}`;
	const rel = `_Claude/scratch/${job}/${runid}`;
	const abs = join(VAULT_ROOT, rel);
	mkdirSync(abs, { recursive: true });
	return { rel, abs, drop: () => rmSync(abs, { recursive: true, force: true }) };
}

export function moveIntoPlace(scratchAbs: string, destRel: string, before: string | null): boolean {
	const dest = join(VAULT_ROOT, destRel);
	if (before === null) {
		try {
			linkSync(scratchAbs, dest);
		} catch {
			return false;
		}
		unlinkSync(scratchAbs);
		return true;
	}
	let now: string | null;
	try {
		now = readFileSync(dest, "utf-8");
	} catch {
		now = null;
	}
	if (now !== before) return false;
	renameSync(scratchAbs, dest);
	return true;
}
