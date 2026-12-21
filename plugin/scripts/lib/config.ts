import { fileURLToPath } from "node:url";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, basename, resolve } from "node:path";
import { homedir } from "node:os";

type DTConfig = {
	projects_root?: string;
	l1_memory_root?: string;
	project_map?: Record<string, string>;
	project_titles?: Record<string, string>;
};

const env = (...names: string[]): string | undefined => {
	for (const n of names) {
		const v = process.env[n];
		if (v && !v.includes("${")) return v;
	}
	return undefined;
};

const stripSlash = (p: string): string => p.replace(/[\\/]+$/, "");

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const VAULT_ROOT = stripSlash(resolve(env("DT_VAULT_ROOT", "CLAUDE_PLUGIN_OPTION_VAULT_PATH") ?? process.cwd()));

function loadConfigFile(): DTConfig {
	const path = env("DT_CONFIG") ?? join(VAULT_ROOT, "deep-thought.json");
	if (!existsSync(path)) return {};
	try {
		return JSON.parse(readFileSync(path, "utf-8")) as DTConfig;
	} catch {
		return {};
	}
}

const cfg = loadConfigFile();

export const PROJECTS_ROOT = stripSlash(
	resolve(env("DT_PROJECTS_ROOT", "CLAUDE_PLUGIN_OPTION_PROJECTS_PATH") ?? cfg.projects_root ?? dirname(VAULT_ROOT)),
);

export const CLAUDE_HOME = env("CLAUDE_CONFIG_DIR") ?? join(homedir(), ".claude");

export const L1_MEMORY_ROOT = env("DT_L1_MEMORY_ROOT") ?? cfg.l1_memory_root ?? join(CLAUDE_HOME, "projects");

export const PROJECT_MAP: Record<string, string> = cfg.project_map ?? {};

export const PROJECT_TITLES: Record<string, string> = cfg.project_titles ?? {};

export const VAULT_NAME = basename(VAULT_ROOT);

export const PROJECTS_NAME = basename(PROJECTS_ROOT);

export const SCRIPTS = join(PLUGIN_ROOT, "scripts");

export const scriptCommand = (file: string): string => `node --experimental-strip-types ${join(SCRIPTS, file)}`;

export function isVault(dir: string): boolean {
	return existsSync(join(dir, "04-Knowledge")) && existsSync(join(dir, "06-Sessions"));
}

export function detectProject(sessionCwd: string): string | null {
	const cwd = stripSlash(resolve(sessionCwd));
	if (cwd !== PROJECTS_ROOT && !cwd.startsWith(PROJECTS_ROOT + "/")) return null;
	const rest = cwd.slice(PROJECTS_ROOT.length).replace(/^\/+/, "");
	const first = rest.split("/")[0] ?? "";
	if (!first) return null;
	const raw = first.toLowerCase().replace(/\s+/g, "-");
	return PROJECT_MAP[raw] ?? raw;
}
