import type { ClaudeResult } from "./claude.ts";

export function reportDenials(job: string, r: ClaudeResult): void {
	if (r.denials.length === 0) return;
	console.error(`${job}: denied ${r.denials.length} · ${r.denials.slice(0, 3).join(" | ")}`);
}

export function deniedSuffix(spent: ClaudeResult[]): string {
	const n = spent.reduce((sum, s) => sum + s.denials.length, 0);
	return n > 0 ? ` · denied ${n}` : "";
}
