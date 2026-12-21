import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VAULT_ROOT } from "../../lib/config.ts";
import { dayOf } from "../../lib/day.ts";

export { dayOf };

export const SPEND_DAYS = 14;
export type Spend = Record<string, Record<string, number>>;

const spendPath = (): string => join(VAULT_ROOT, "_Claude", "spend.json");
const ledgerPath = (): string => join(VAULT_ROOT, "_Claude", "jobs.log");

function add(s: Spend, day: string, job: string, tokens: number): void {
	if (!(tokens > 0)) return;
	const d = (s[day] ??= {});
	d[job] = (d[job] ?? 0) + tokens;
}

export function keepDays(s: Spend, now = new Date()): Spend {
	const first = new Date(now);
	first.setDate(first.getDate() - (SPEND_DAYS - 1));
	const from = dayOf(first);
	return Object.fromEntries(Object.entries(s).filter(([d]) => d >= from).sort(([a], [b]) => a.localeCompare(b)));
}

export function spendFromLedger(text: string, now = new Date()): Spend {
	const s: Spend = {};
	for (const line of text.split("\n")) {
		const m = line.match(/^(\S+) (\S+) · .* (\d+)tok \$[\d.]+$/);
		const t = m ? new Date(m[1]) : null;
		if (m && t && !Number.isNaN(t.getTime())) add(s, dayOf(t), m[2], Number(m[3]));
	}
	return keepDays(s, now);
}

export function addSpend(job: string, tokens: number, now = new Date(), path = spendPath(), ledger = ledgerPath()): void {
	let s: Spend | null = null;
	if (existsSync(path)) {
		try { s = JSON.parse(readFileSync(path, "utf-8")) ?? null; } catch {}
		if (s) add(s, dayOf(now), job, tokens);
	}
	if (!s) s = existsSync(ledger) ? spendFromLedger(readFileSync(ledger, "utf-8"), now) : {};
	const tmp = `${path}.tmp`;
	writeFileSync(tmp, JSON.stringify(keepDays(s, now), null, 1) + "\n");
	renameSync(tmp, path);
}
