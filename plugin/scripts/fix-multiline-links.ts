#!/usr/bin/env node

import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
const apply = process.argv.includes("--apply");
if (!root) {
	console.error("usage: fix-multiline-links.ts <dir> [--apply]");
	process.exit(2);
}

function walk(dir: string): string[] {
	const out: string[] = [];
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const p = join(dir, e.name);
		if (e.isDirectory()) {
			if (e.name.startsWith(".") || e.name === "node_modules") continue;
			out.push(...walk(p));
		} else if (e.name.endsWith(".md")) {
			out.push(p);
		}
	}
	return out;
}

const MULTILINK = /\[\[([^\[\]]*?)\]\]/gs;

let filesChanged = 0;
let linksFixed = 0;
for (const file of walk(root)) {
	const src = readFileSync(file, "utf-8");
	let fileHits = 0;
	const next = src.replace(MULTILINK, (whole, inner: string) => {
		if (!/\n/.test(inner)) return whole;
		fileHits++;
		const collapsed = inner.replace(/\s+/g, " ").trim();
		return `[[${collapsed}]]`;
	});
	if (fileHits > 0) {
		filesChanged++;
		linksFixed += fileHits;
		console.log(`${apply ? "FIX " : "WOULD-FIX "} ${fileHits}  ${file.replace(root, "").replace(/^\//, "")}`);
		if (apply) writeFileSync(file, next);
	}
}
console.log(`\n${apply ? "fixed" : "would fix"} ${linksFixed} multiline links across ${filesChanged} files`);
