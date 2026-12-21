import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { PLUGIN_ROOT, VAULT_ROOT } from "./lib/config.ts";
import { STATE_DEFAULTS, readState, writeState } from "./lib/dt-state.ts";
import { script } from "./jobs/lib/script.ts";

const FOLDERS = [
	"00-Home",
	"00-Wisdom",
	"01-Atlas/projects",
	"04-Knowledge/projects",
	"05-Connections/_drafts",
	"06-Sessions/_bundles",
	"_Claude",
	"_Past",
];

const TEMPLATES = join(PLUGIN_ROOT, "templates", "vault");
const RENAMED: Record<string, string> = { gitignore: ".gitignore" };

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(name);
	return i >= 0 ? process.argv[i + 1] : undefined;
}

function filesUnder(dir: string): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? filesUnder(p) : [p];
	});
}

const made: string[] = [];
const kept: string[] = [];

for (const f of FOLDERS) {
	const p = join(VAULT_ROOT, f);
	if (!existsSync(p)) {
		mkdirSync(p, { recursive: true });
		made.push(`${f}/`);
	}
}

for (const src of filesUnder(TEMPLATES)) {
	const rel = relative(TEMPLATES, src);
	const dest = join(VAULT_ROOT, RENAMED[rel] ?? rel);
	if (existsSync(dest)) {
		kept.push(RENAMED[rel] ?? rel);
		continue;
	}
	cpSync(src, dest);
	made.push(RENAMED[rel] ?? rel);
}

if (!readState()) {
	writeState({ ...STATE_DEFAULTS });
	made.push(".dt-state.json");
}

const projects = arg("--projects");
const configPath = join(VAULT_ROOT, "deep-thought.json");
if (projects && !existsSync(configPath)) {
	writeFileSync(configPath, `${JSON.stringify({ projects_root: projects, project_map: {}, project_titles: {} }, null, 2)}\n`);
	made.push("deep-thought.json");
}

script("ensure-open-bundle.ts", ["--apply"]);

if (!existsSync(join(VAULT_ROOT, ".git"))) {
	const r = spawnSync("git", ["init", "-q", "-b", "main"], { cwd: VAULT_ROOT, encoding: "utf-8" });
	if (r.status === 0) made.push(".git (history: the healer saves the vault after each upkeep)");
}

console.log(`vault: ${VAULT_ROOT}`);
console.log(`made: ${made.length ? made.join(", ") : "nothing new"}`);
if (kept.length) console.log(`kept as they were: ${kept.join(", ")}`);
