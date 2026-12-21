import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { VAULT_ROOT } from "../../lib/config.ts";
import { claudeBin } from "./claude.ts";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function parseReset(s: string, now = new Date()): Date | null {
	const m = s.trim().toLowerCase().match(/^([a-z]{3})\w* (\d{1,2})(?: at (\d{1,2})(?::(\d{2}))?\s*(am|pm))?/);
	if (!m) return null;
	const mon = MONTHS.indexOf(m[1]);
	if (mon < 0) return null;
	let h = m[3] ? Number(m[3]) % 12 : 0;
	if (m[5] === "pm") h += 12;
	const d = new Date(now.getFullYear(), mon, Number(m[2]), h, m[4] ? Number(m[4]) : 0);
	if (d.getTime() < now.getTime() - 864e5) d.setFullYear(d.getFullYear() + 1);
	return d;
}

export function parseUsage(text: string, now = new Date()): { pct: number; since: Date } | null {
	const m = text.match(/Current week \(all models\): (\d+)% used\b.*?· resets ([^(\n]+)/);
	if (!m) return null;
	const reset = parseReset(m[2], now);
	if (!reset) return null;
	const since = new Date(reset);
	since.setDate(since.getDate() - 7);
	return { pct: Number(m[1]), since };
}

function sessionTokens(since: Date): number {
	const root = join(homedir(), ".claude", "projects");
	if (!existsSync(root)) return 0;
	const seen = new Set<string>();
	let sum = 0;
	const walk = (dir: string) => {
		for (const e of readdirSync(dir, { withFileTypes: true })) {
			const p = join(dir, e.name);
			if (e.isDirectory()) walk(p);
			else if (e.name.endsWith(".jsonl") && statSync(p).mtimeMs >= since.getTime()) {
				for (const line of readFileSync(p, "utf-8").split("\n")) {
					if (!line.includes('"usage"')) continue;
					let o: any;
					try { o = JSON.parse(line); } catch { continue; }
					const u = o?.message?.usage;
					if (!u || !o.timestamp || Date.parse(o.timestamp) < since.getTime()) continue;
					const key = `${o.message.id ?? ""}:${o.requestId ?? ""}`;
					if (key !== ":" && seen.has(key)) continue;
					seen.add(key);
					sum += (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
				}
			}
		}
	};
	walk(root);
	return sum;
}

function ledgerTokens(since: Date): number {
	const p = join(VAULT_ROOT, "_Claude", "jobs.log");
	if (!existsSync(p)) return 0;
	let sum = 0;
	for (const line of readFileSync(p, "utf-8").split("\n")) {
		const m = line.match(/^(\S+) .* (\d+)tok \$[\d.]+$/);
		if (m && Date.parse(m[1]) >= since.getTime()) sum += Number(m[2]);
	}
	return sum;
}

export function weekCalibration(): { pct: number; perPct: number } | null {
	const bin = claudeBin();
	if (!bin) return null;
	const r = spawnSync(bin, ["-p", "/usage", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"], { encoding: "utf-8", timeout: 90_000 });
	const u = parseUsage(r.stdout ?? "");
	if (!u || u.pct <= 0) return null;
	const total = sessionTokens(u.since) + ledgerTokens(u.since);
	return total > 0 ? { pct: u.pct, perPct: Math.round(total / u.pct) } : null;
}
