#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { VAULT_ROOT } from "./lib/config.ts";

const apply = process.argv.includes("--apply");

export function unlinkProse(md: string): { text: string; links: number } {
	let links = 0;
	const prose = (s: string) =>
		s.replace(/!?\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g, (_, target: string) => {
			links++;
			return "`" + target.trim() + "`";
		});
	const out = md
		.split(/(```[\s\S]*?```)/g)
		.map((block) => (block.startsWith("```") ? block : block.split(/(`[^`\n]*`)/g).map((s) => (s.startsWith("`") ? s : prose(s))).join("")))
		.join("");
	return { text: out, links };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const dir = join(VAULT_ROOT, "06-Sessions");
	let files = 0;
	let total = 0;
	for (const name of existsSync(dir) ? readdirSync(dir) : []) {
		if (!name.endsWith(".md")) continue;
		const p = join(dir, name);
		const before = readFileSync(p, "utf-8");
		const { text, links } = unlinkProse(before);
		if (!links) continue;
		files++;
		total += links;
		console.log(`${apply ? "unlinked" : "would unlink"} ${links} · ${name}`);
		if (apply) writeFileSync(p, text);
	}
	console.log(`summary: ${files} journals unlinked (${total} links)`);
}
