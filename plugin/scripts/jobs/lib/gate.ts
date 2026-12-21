import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECTS_ROOT, VAULT_ROOT } from "../../lib/config.ts";
import { claudeBin } from "./claude.ts";

const DAY_MS = 20 * 3600 * 1000;
const CAP_MS = 3 * 86400 * 1000;

export function countSessions(list: unknown, root: string, busyOnly: boolean): number | null {
	if (!Array.isArray(list)) return null;
	return (list as Array<Record<string, unknown>>).filter((a) => {
		const inRoot = typeof a["cwd"] === "string" && (a["cwd"] === root || a["cwd"].startsWith(`${root}/`));
		const running = a["state"] === "running";
		const counted = busyOnly ? a["status"] === "busy" || running : typeof a["pid"] === "number" || running;
		return inRoot && counted;
	}).length;
}

export function liveSessions(busyOnly = false): number | null {
	const bin = claudeBin();
	if (!bin) return null;
	const r = spawnSync(bin, ["agents", "--json", "--all"], { cwd: VAULT_ROOT, encoding: "utf-8", timeout: 30_000 });
	if (r.status !== 0) return null;
	try {
		return countSessions(JSON.parse(r.stdout), PROJECTS_ROOT, busyOnly);
	} catch {
		return null;
	}
}

function lastRun(job: string): number | null {
	let text: string;
	try { text = readFileSync(join(VAULT_ROOT, "_Claude", "jobs.log"), "utf-8"); } catch { return null; }
	const lines = text.trimEnd().split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const [at, name, ...rest] = lines[i]!.split(" ");
		if (name !== job) continue;
		const line = rest.join(" ");
		if (line.includes(" failed · ")) continue;
		const t = Date.parse(at ?? "");
		if (Number.isFinite(t)) return t;
	}
	return null;
}

export function gate(job: string, when: "building" | "quiet"): string | null {
	if (process.env["DT_FORCE"] === "1") return null;
	if (when === "building") {
		return liveSessions() === 0 ? "waiting · nobody building" : null;
	}
	const last = lastRun(job);
	const age = last == null ? Infinity : Date.now() - last;
	if (age < DAY_MS) return "waiting · ran today";
	if (age < CAP_MS && (liveSessions(true) ?? 0) > 0) return "waiting · building";
	return null;
}
