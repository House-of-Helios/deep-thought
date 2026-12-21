
import { basename, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { fmHas as hasField, fmGet as getField, splitFrontmatter as extractFrontmatter } from "./archivist.ts";
import { stripCode } from "./wikilinks.ts";

export type Severity = "high" | "low";

export type Warning = {
	severity: Severity;
	message: string;
};

const EXEMPT_PREFIXES: readonly string[] = [
	".claude/",
	".git/",
	".obsidian/",
	"_References/",
	"_Past/",
	"_Plans/",
	"_Claude/",
	"00-Home/",
	"01-Atlas/",
	"node_modules/",
];

const ROOT_EXEMPT_FILES: ReadonlySet<string> = new Set([
	"README.md",
	"CLAUDE.md",
	"AGENTS.md",
	"GEMINI.md",
	"CHANGELOG.md",
	"CONTRIBUTING.md",
	"ARCHITECTURE.md",
]);

export const ATOMIC_TYPES: ReadonlySet<string> = new Set([
	"observation",
	"pattern",
	"question",
	"number",
	"decision",
	"experiment",
	"learning",
	"tool-note",
]);

const VALID_CONNECTION_TYPES: ReadonlySet<string> = new Set(["A", "B", "C", "D"]);

const SCRATCH_DIRS: ReadonlySet<string> = new Set(["_Staging", "_archive"]);

function isScratch(normalized: string): boolean {
	return normalized.split("/").some((seg) => SCRATCH_DIRS.has(seg));
}

export function detectPhantomVaultPath(
	absPath: string,
	vaultRoot: string,
): string | null {
	const norm = resolve(absPath).replaceAll("\\", "/");
	const root = resolve(vaultRoot).replaceAll("\\", "/");
	if (norm === root || norm.startsWith(root + "/")) return null;

	const doubled = norm.match(/\/([^/]+)\/\1(?:\/|$)/);
	if (doubled) {
		return `resolves to ${norm} — outside canonical vault root ${root}, and doubles the segment "${doubled[1]}". Almost certainly a ../-traversal path bug.`;
	}

	const vaultName = basename(root).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const tierUnderVault = new RegExp(
		`/${vaultName}/(04-Knowledge|00-Wisdom|05-Connections|06-Sessions|01-Atlas)/`,
	);
	if (tierUnderVault.test(norm)) {
		return `resolves to ${norm} — targets a vault tier but lives outside the canonical root ${root}. Likely a misbuilt (relative-traversal) vault path.`;
	}
	return null;
}

export function shouldSkipFile(relPath: string): boolean {
	if (!relPath || !relPath.endsWith(".md")) return true;
	const normalized = relPath.replaceAll("\\", "/").replace(/^\.\//, "");
	const base = basename(normalized);
	if (basename(base).startsWith("_") && !isScratch(normalized)) return true;
	if (ROOT_EXEMPT_FILES.has(base) && !normalized.includes("/")) return true;
	for (const prefix of EXEMPT_PREFIXES) {
		if (normalized.startsWith(prefix)) return true;
	}
	return false;
}

export { splitFrontmatter as extractFrontmatter, fmHas as hasField, fmGet as getField } from "./archivist.ts";

const SESSION_LINK = /\[\[\s*\d{4}-\d{2}-\d{2}-/;

const SESSIONS_INCLUDED_BLOCK = /## Sessions Included in Bundle\n(?:\[\[.*\]\]\n?)*/;
const BUNDLE_CHAIN_LINK = /[←→]\s*\[\[bundle-\d+\]\]/g;

type Tier =
	| "atomic-derivative"
	| "atomic-regular"
	| "wisdom"
	| "session-journal"
	| "bundle"
	| "connection"
	| "scratch"
	| "exempt"
	| "unknown";

export function classifyPath(relPath: string): Tier {
	if (shouldSkipFile(relPath)) return "exempt";
	const p = relPath.replaceAll("\\", "/").replace(/^\.\//, "");
	if (isScratch(p)) return "scratch";
	if (p.startsWith("00-Wisdom/")) return "wisdom";
	if (p.startsWith("06-Sessions/_bundles/") && basename(p).startsWith("bundle-")) {
		return "bundle";
	}
	if (
		p.startsWith("06-Sessions/") &&
		!p.startsWith("06-Sessions/_") &&
		p.split("/").length === 2
	) {
		return "session-journal";
	}
	if (p.startsWith("05-Connections/") && !p.startsWith("05-Connections/_drafts/")) {
		return "connection";
	}
	if (p.startsWith("04-Knowledge/projects/")) return "atomic-derivative";
	if (p.startsWith("04-Knowledge/")) return "atomic-regular";
	return "unknown";
}

function validateWisdom(fm: string, body: string): Warning[] {
	const warnings: Warning[] = [];
	const t = getField(fm, "type");
	if (t !== "wisdom") {
		warnings.push({
			severity: "high",
			message: "Wisdom doc must have `type: wisdom` frontmatter.",
		});
	}
	if (!hasField(fm, "version")) {
		warnings.push({ severity: "high", message: "Missing `version: 1` frontmatter." });
	}
	if (!hasField(fm, "last_revised")) {
		warnings.push({
			severity: "high",
			message: "Wisdom doc missing `last_revised:` — required for decay surface.",
		});
	}
	if (!hasField(fm, "trigger")) {
		warnings.push({
			severity: "high",
			message: "Wisdom doc missing `trigger:` — SessionStart matches against this to surface relevant Wisdom.",
		});
	}
	if (SESSION_LINK.test(stripCode(body))) {
		warnings.push({
			severity: "high",
			message: "Links a session journal (`[[YYYY-MM-DD-…]]`). Sessions aren't graph-citable — backtick the reference. Only bundle docs may wikilink sessions.",
		});
	}
	return warnings;
}

function validateSessionJournal(fm: string, body: string): Warning[] {
	const warnings: Warning[] = [];
	if (stripCode(body).includes("[[")) {
		warnings.push({
			severity: "high",
			message:
				"Session journal contains a `[[wikilink]]`. Sessions must not wikilink knowledge/atomic notes — backtick internal references instead. The bundle's `## Sessions Included` owns the session's only wikilink.",
		});
	}
	return warnings;
}

function validateBundle(fm: string, body: string): Warning[] {
	const warnings: Warning[] = [];
	const t = getField(fm, "type");
	if (t !== "bundle") {
		warnings.push({ severity: "high", message: "Bundle doc must have `type: bundle`." });
	}
	if (!hasField(fm, "bundle_number")) {
		warnings.push({ severity: "high", message: "Bundle doc missing `bundle_number:`." });
	}
	if (!hasField(fm, "version")) {
		warnings.push({ severity: "high", message: "Missing `version: 1`." });
	}
	if (!hasField(fm, "prev_bundle")) {
		warnings.push({ severity: "high", message: "Bundle doc missing `prev_bundle:` chain field (use plain string, not wikilink)." });
	}
	if (!hasField(fm, "next_bundle")) {
		warnings.push({ severity: "high", message: "Bundle doc missing `next_bundle:` chain field (use plain string, not wikilink). May be `null` for most recent bundle." });
	}
	const strippedBody = stripCode(body).replace(SESSIONS_INCLUDED_BLOCK, "").replace(BUNDLE_CHAIN_LINK, "");
	if (strippedBody.includes("[[")) {
		warnings.push({
			severity: "high",
			message:
				"Bundle doc contains a `[[wikilink]]` outside `## Sessions Included` and the bundle-chain arrows. Backtick atomic/Wisdom-note citations in body prose instead (bundle docs do not wikilink).",
		});
	}
	return warnings;
}

function validateConnection(fm: string, body: string): Warning[] {
	const warnings: Warning[] = [];
	const t = getField(fm, "type");
	if (!t) {
		warnings.push({
			severity: "high",
			message: "Connection note missing `type:` — must be one of A / B / C / D per connection convention.",
		});
	} else if (!VALID_CONNECTION_TYPES.has(t)) {
		warnings.push({
			severity: "high",
			message: `Connection \`type: ${t}\` is not A/B/C/D.`,
		});
	}
	if (!hasField(fm, "version")) {
		warnings.push({ severity: "high", message: "Missing `version: 1`." });
	}
	if (!body.includes("[[")) {
		warnings.push({
			severity: "high",
			message: "Connection note has no wikilinks — connections ARE wikilinks; must reference the linked notes.",
		});
	}
	if (SESSION_LINK.test(stripCode(body))) {
		warnings.push({
			severity: "high",
			message: "Links a session journal (`[[YYYY-MM-DD-…]]`). Sessions aren't graph-citable — backtick the reference. Only bundle docs may wikilink sessions.",
		});
	}
	return warnings;
}

export function validateContent(relPath: string, content: string): Warning[] {
	const tier = classifyPath(relPath);
	if (tier === "exempt" || tier === "unknown") return [];

	if (tier === "scratch") {
		if (stripCode(content).includes("[[")) {
			return [{
				severity: "high",
				message:
					"Scratch file (archive/draft) contains a live `[[wikilink]]` — it pollutes the Obsidian graph as a phantom node. Backtick references (`` `note title` ``) instead; scratch is not part of the knowledge graph.",
			}];
		}
		return [];
	}

	if (tier === "atomic-regular" || tier === "atomic-derivative") return [];

	const extracted = extractFrontmatter(content);
	if (!extracted) {
		return [{
			severity: "high",
			message: "Missing or malformed YAML frontmatter (expected file to start with `---`).",
		}];
	}
	const { fm, body } = extracted;

	switch (tier) {
		case "wisdom":
			return validateWisdom(fm, body);
		case "session-journal":
			return validateSessionJournal(fm, body);
		case "bundle":
			return validateBundle(fm, body);
		case "connection":
			return validateConnection(fm, body);
	}
}

export function validateFile(absPath: string, vaultRoot: string): Warning[] | null {
	try {
		const content = readFileSync(absPath, { encoding: "utf-8" });
		const rel = absPath.startsWith(vaultRoot)
			? absPath.slice(vaultRoot.length).replace(/^\/+/, "")
			: absPath;
		return validateContent(rel, content);
	} catch {
		return null;
	}
}
