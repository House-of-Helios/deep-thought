import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { VAULT_ROOT } from "../lib/config.ts";
import { dayOf } from "../lib/day.ts";
import { linkTargets } from "../lib/wikilinks.ts";

const split = (md: string): { fm: string; body: string } | null => {
	const m = md.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
	return m ? { fm: m[1] ?? "", body: m[2] ?? "" } : null;
};
const field = (fm: string, name: string): string | null => {
	const m = fm.match(new RegExp(`^${name}[ \\t]*:[ \\t]*(.*?)\\s*$`, "m"));
	return m ? (m[1] ?? "") : null;
};

export function draftVerdict(md: string): { ok: boolean; why: string[] } {
	const parts = split(md);
	if (!parts) return { ok: false, why: ["no frontmatter"] };
	const { fm, body } = parts;
	const why: string[] = [];
	for (const f of ["trigger", "last_revised", "version", "scope"]) {
		const v = field(fm, f);
		if (v === null || v === "" || v === '""') why.push(`missing ${f}`);
	}
	if (field(fm, "type") !== "wisdom") why.push("type is not wisdom");
	const links = new Set(linkTargets(body));
	if (links.size < 1) why.push("no wikilink");
	const declared = Number(field(fm, "linked_branches"));
	const branches = Number.isFinite(declared) && field(fm, "linked_branches") !== null ? Math.min(declared, links.size) : links.size;
	if (branches < 3) why.push(`only ${branches} branches (need 3)`);
	return { ok: why.length === 0, why };
}

export function gateVault(root: string, apply: boolean, today = dayOf()): { drafts: number; flipped: string[]; stayed: string[] } {
	const dir = join(root, "00-Wisdom");
	let names: string[] = [];
	try { names = readdirSync(dir).filter((n) => n.endsWith(".md") && !n.startsWith("_")); } catch {}
	let drafts = 0;
	const flipped: string[] = [];
	const stayed: string[] = [];
	for (const name of names) {
		const path = join(dir, name);
		const md = readFileSync(path, "utf-8");
		const parts = split(md);
		if (!parts || field(parts.fm, "status") !== "draft") continue;
		drafts++;
		const v = draftVerdict(md);
		if (!v.ok) { stayed.push(`${name}: ${v.why.join(", ")}`); continue; }
		flipped.push(name);
		if (apply) {
			const fm = parts.fm
				.replace(/^status\s*:.*$/m, "status: active")
				.replace(/^last_revised\s*:.*$/m, `last_revised: ${today}`);
			writeFileSync(path, md.replace(parts.fm, () => fm));
		}
	}
	return { drafts, flipped, stayed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const apply = process.argv.includes("--apply");
	const r = gateVault(VAULT_ROOT, apply);
	for (const s of r.stayed) console.log(`stays draft · ${s}`);
	console.log(`${apply ? "" : "[dry-run] "}drafts ${r.flipped.length}/${r.drafts} active`);
}
