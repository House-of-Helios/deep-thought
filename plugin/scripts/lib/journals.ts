
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { VAULT_ROOT } from "./config.ts";

export function parseClosedJournalKeys(bundleContents: readonly string[]): Set<string> {
	const keys = new Set<string>();
	for (const content of bundleContents) {
		const lines = content.split("\n");
		let inSessions = false;
		for (const line of lines) {
			if (/^sessions\s*:\s*$/.test(line)) {
				inSessions = true;
				continue;
			}
			if (inSessions) {
				const m = line.match(/^\s+-\s+(.+?)\s*$/);
				if (m) {
					keys.add(m[1].replace(/^["']|["']$/g, ""));
				} else {
					inSessions = false;
				}
			}
		}
	}
	return keys;
}

export function countNewNoteWrites(jsonlContent: string): number {
	let n = 0;
	for (const line of jsonlContent.split("\n")) {
		if (!line.trim()) continue;
		try {
			if ((JSON.parse(line) as { tool?: string }).tool === "Write") n++;
		} catch {
		}
	}
	return n;
}

export function listJournalRelPaths(vaultRoot = VAULT_ROOT): string[] {
	const dir = join(vaultRoot, "06-Sessions");
	try {
		return readdirSync(dir, { withFileTypes: true })
			.filter((e) => e.isFile() && e.name.endsWith(".md") && !e.name.startsWith("_"))
			.map((e) => `06-Sessions/${e.name}`);
	} catch {
		return [];
	}
}

export function isClosedBundle(content: string): boolean {
	return /^audit_status[ \t]*:[ \t]*complete\b/m.test(content);
}

export function listClosedJournalKeys(vaultRoot = VAULT_ROOT): Set<string> {
	const dir = join(vaultRoot, "06-Sessions", "_bundles");
	try {
		const contents = readdirSync(dir, { withFileTypes: true })
			.filter((e) => e.isFile() && e.name.startsWith("bundle-") && e.name.endsWith(".md"))
			.map((e) => readFileSync(join(dir, e.name), "utf-8"))
			.filter(isClosedBundle);
		return parseClosedJournalKeys(contents);
	} catch {
		return new Set();
	}
}
