
export type Parsed = { fm: string; body: string } | null;

export function splitFrontmatter(content: string): Parsed {
	if (!content.startsWith("---")) return null;
	const end = content.indexOf("\n---", 3);
	if (end === -1) return null;
	const fm = content.slice(3, end).replace(/^\n/, "");
	const afterFence = content.indexOf("\n", end + 1);
	const body = afterFence === -1 ? "" : content.slice(afterFence + 1);
	return { fm, body };
}

export function fmHas(fm: string, field: string): boolean {
	return new RegExp(`^${field}[ \\t]*:`, "m").test(fm);
}

export function fmGet(fm: string, field: string): string | null {
	const m = fm.match(new RegExp(`^${field}[ \\t]*:[ \\t]*(.*)$`, "m"));
	return m ? (m[1] ?? "").trim().replace(/^["']|["']$/g, "") : null;
}

export function fmSet(fm: string, field: string, value: string): string {
	const line = `${field}: ${value}`;
	if (fmHas(fm, field)) {
		return fm.replace(new RegExp(`^${field}[ \\t]*:.*$`, "m"), () => line);
	}
	const trimmed = fm.replace(/\n+$/, "");
	return trimmed.length ? `${trimmed}\n${line}` : line;
}

function reassemble(fm: string, body: string): string {
	return `---\n${fm.replace(/\n+$/, "")}\n---\n\n${body.replace(/^\n+/, "")}`;
}

export type TombstoneOpts = {
	winnerTitle: string;
	reason: string;
	date: string;
	verdict?: "duplicate" | "refinement" | "contradiction";
};

export function buildTombstone(
	content: string,
	loserClaim: string,
	opts: TombstoneOpts,
): { content: string; alreadyDone: boolean } {
	const parsed = splitFrontmatter(content);
	let fm = parsed?.fm ?? "type: observation\nversion: 1";
	if (parsed && fmGet(parsed.fm, "superseded")) {
		return { content, alreadyDone: true };
	}
	fm = fmSet(fm, "superseded", opts.date);
	fm = fmSet(fm, "superseded-by", `"[[${opts.winnerTitle}]]"`);
	if (opts.verdict) fm = fmSet(fm, "superseded-as", opts.verdict);
	if (!fmHas(fm, "version")) fm = fmSet(fm, "version", "1");
	const body = `Superseded by [[${opts.winnerTitle}]] on ${opts.date} — held "${loserClaim}"; changed because ${opts.reason}\n`;
	return { content: reassemble(fm, body), alreadyDone: false };
}

export function isSuperseded(content: string): boolean {
	const parsed = splitFrontmatter(content);
	return parsed ? Boolean(fmGet(parsed.fm, "superseded")) : false;
}

export function parseConsultedWisdom(journal: string): string[] {
	const parsed = splitFrontmatter(journal);
	if (!parsed) return [];
	const { fm } = parsed;
	const out: string[] = [];

	const inline = fm.match(/^consulted_wisdom:[ \t]*\[(.*)\]\s*$/m);
	if (inline) {
		for (const item of (inline[1] ?? "").split(",")) {
			const t = item.trim().replace(/^["']|["']$/g, "");
			if (t) out.push(t);
		}
		return Array.from(new Set(out));
	}

	const lines = fm.split("\n");
	let inList = false;
	for (const line of lines) {
		if (/^consulted_wisdom\s*:\s*$/.test(line)) {
			inList = true;
			continue;
		}
		if (inList) {
			const m = line.match(/^\s+-\s+(.+?)\s*$/);
			if (m) out.push((m[1] ?? "").replace(/^["']|["']$/g, ""));
			else if (/^\S/.test(line)) break;
		}
	}
	return Array.from(new Set(out));
}

const CONSULT_CAP = 10;

export function appendConsultation(content: string, date: string): { content: string; changed: boolean } {
	const parsed = splitFrontmatter(content);
	if (!parsed) return { content, changed: false };
	let { fm } = parsed;
	const existing = fmGet(fm, "last_consulted");
	let dates: string[] = [];
	if (existing != null) {
		const inner = existing.replace(/^\[|\]$/g, "").trim();
		dates = inner.length ? inner.split(",").map((d) => d.trim().replace(/^["']|["']$/g, "")) : [];
	}
	if (dates.includes(date)) return { content, changed: false };
	const next = [...new Set([date, ...dates])].sort().reverse().slice(0, CONSULT_CAP);
	if (next.join() === dates.join()) return { content, changed: false };
	dates = next;
	const value = `[${dates.join(", ")}]`;
	fm = fmSet(fm, "last_consulted", value);
	return { content: reassemble(fm, parsed.body), changed: true };
}

const TYPE_WEIGHT: Record<string, number> = {
	decision: 1.0,
	learning: 0.9,
	pattern: 0.8,
	experiment: 0.7,
	"tool-note": 0.6,
	number: 0.5,
	observation: 0.4,
	question: 0.3,
};

export function typeWeight(type: string | null): number {
	return type ? (TYPE_WEIGHT[type] ?? 0.4) : 0.4;
}

export function recallScore(args: {
	type: string | null;
	ageDays: number;
	consulted?: number;
}): number {
	const recency = Math.pow(0.5, Math.max(0, args.ageDays) / 30);
	const importance = typeWeight(args.type) + Math.min(0.3, (args.consulted ?? 0) * 0.1);
	return recency * importance;
}
