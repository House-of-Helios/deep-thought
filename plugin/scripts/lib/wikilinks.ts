
import { readdirSync } from "node:fs";
import { join, basename } from "node:path";

export const SCAN_DIRS = ["04-Knowledge", "00-Wisdom", "05-Connections"];

export function listNoteFiles(vaultRoot: string): string[] {
	const files: string[] = [];
	const walk = (dir: string): void => {
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			const p = join(dir, e.name);
			if (e.isDirectory()) walk(p);
			else if (e.name.endsWith(".md") && !e.name.startsWith("_")) files.push(p);
		}
	};
	for (const d of SCAN_DIRS) walk(join(vaultRoot, d));
	return files;
}

export function noteTitles(files: string[]): Set<string> {
	return new Set(files.map((f) => basename(f, ".md").toLowerCase()));
}

export function stripCode(text: string): string {
	return text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
}

export function resolveTarget(raw: string): string {
	let t = raw.split("|")[0] ?? "";
	if (t.endsWith("\\")) t = t.slice(0, -1);
	t = t.split("#")[0] ?? "";
	t = t.trim();
	const slash = t.lastIndexOf("/");
	if (slash >= 0) t = t.slice(slash + 1).trim();
	if (t.toLowerCase().endsWith(".md")) t = t.slice(0, -3);
	return t.toLowerCase();
}

const ATTACHMENT_EXT = /\.[a-z][a-z0-9]{0,4}$/i;

export function linkTargets(text: string): string[] {
	const out: string[] = [];
	const re = /(!?)\[\[([^\]]+)\]\]/g;
	let m: RegExpExecArray | null;
	const body = stripCode(text);
	while ((m = re.exec(body))) {
		const target = resolveTarget(m[2] ?? "");
		if (!target) continue;
		if (m[1] === "!" && ATTACHMENT_EXT.test(target)) continue;
		out.push(target);
	}
	return out;
}
