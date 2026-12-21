import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VAULT_ROOT } from "../lib/config.ts";
import { SCAN_DIRS, linkTargets } from "../lib/wikilinks.ts";

const DAY_MS = 86_400_000;
const AGE_DAYS = 90;

function walk(dir: string): string[] {
	const out: string[] = [];
	let entries;
	try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
	for (const e of entries) {
		const p = join(dir, e.name);
		if (e.isDirectory()) out.push(...walk(p));
		else if (e.name.endsWith(".md") && !e.name.startsWith("_")) out.push(p);
	}
	return out;
}

function walkAll(dir: string): string[] {
	const out: string[] = [];
	let entries;
	try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
	for (const e of entries) {
		const p = join(dir, e.name);
		if (e.isDirectory()) {
			if (e.name.startsWith(".") || e.name === "_Past" || e.name === "node_modules") continue;
			out.push(...walkAll(p));
		} else if (e.name.endsWith(".md")) out.push(p);
	}
	return out;
}

export function ageOutVault(root: string, apply: boolean, now = new Date()): { moved: string[] } {
	const files = [...SCAN_DIRS, "01-Atlas"].flatMap((d) => walk(join(root, d)));
	const candidates = new Set(files);
	const texts = new Map(walkAll(root).map((f) => [f, readFileSync(f, "utf-8")]));
	const inbound = new Map<string, Set<string>>();
	for (const [f, text] of texts) {
		for (const t of linkTargets(text)) {
			if (!inbound.has(t)) inbound.set(t, new Set());
			inbound.get(t)!.add(f);
		}
	}
	const moved: string[] = [];
	for (const [f, text] of texts) {
		if (!candidates.has(f)) continue;
		const fm = text.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
		const d = fm.match(/^superseded[ \t]*:[ \t]*["']?(\d{4}-\d{2}-\d{2})/m)?.[1];
		if (!d) continue;
		const age = (now.getTime() - new Date(d).getTime()) / DAY_MS;
		if (!(age > AGE_DAYS)) continue;
		const title = basename(f, ".md").toLowerCase();
		const others = [...(inbound.get(title) ?? [])].filter((x) => x !== f);
		if (others.length > 0) continue;
		const dest = join(root, "_Past", "superseded", basename(f));
		if (existsSync(dest)) continue;
		moved.push(basename(f));
		if (apply) {
			mkdirSync(join(root, "_Past", "superseded"), { recursive: true });
			renameSync(f, dest);
		}
	}
	return { moved };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const apply = process.argv.includes("--apply");
	const r = ageOutVault(VAULT_ROOT, apply);
	for (const m of r.moved) console.log(`${apply ? "aged" : "[dry-run] would age"}: ${m}`);
	console.log(`${apply ? "" : "[dry-run] "}aged ${r.moved.length}`);
}
