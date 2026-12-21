import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

function fingerprint(dir) {
	const hash = createHash("sha256");
	hash.update(readFileSync(join(dir, "package-lock.json")));
	for (const f of readdirSync(join(dir, "src")).sort()) hash.update(f).update(readFileSync(join(dir, "src", f)));
	return hash.digest("hex");
}

function installedHome() {
	if (existsSync(join(HERE, "node_modules"))) return HERE;
	const data = process.env.CLAUDE_PLUGIN_DATA;
	if (!data) throw new Error("search: no CLAUDE_PLUGIN_DATA and no node_modules beside the server");
	const home = join(data, "search");
	const stamp = join(home, ".installed");
	const want = fingerprint(HERE);
	if (existsSync(stamp) && readFileSync(stamp, "utf-8") === want) return home;
	mkdirSync(home, { recursive: true });
	rmSync(join(home, "src"), { recursive: true, force: true });
	cpSync(join(HERE, "src"), join(home, "src"), { recursive: true });
	for (const f of ["package.json", "package-lock.json"]) cpSync(join(HERE, f), join(home, f));
	const npm = process.platform === "win32" ? "npm.cmd" : "npm";
	const r = spawnSync(npm, ["ci", "--omit=dev", "--no-audit", "--no-fund"], {
		cwd: home,
		stdio: ["ignore", process.stderr, process.stderr],
		shell: process.platform === "win32",
	});
	if (r.status !== 0) throw new Error(`search: npm ci failed in ${home}`);
	writeFileSync(stamp, want);
	return home;
}

function sharedServer() {
	const vault = process.env.SMART_VAULT_PATH;
	if (!vault || vault.includes("${")) return null;
	try {
		return JSON.parse(readFileSync(join(vault, "deep-thought.json"), "utf-8")).search_url ?? null;
	} catch {
		return null;
	}
}

async function bridge(home, url) {
	const sdk = createRequire(join(home, "package.json"));
	const load = (p) => import(pathToFileURL(sdk.resolve(`@modelcontextprotocol/sdk/${p}`)).href);
	const { StdioServerTransport } = await load("server/stdio.js");
	const { StreamableHTTPClientTransport } = await load("client/streamableHttp.js");
	const local = new StdioServerTransport();
	const remote = new StreamableHTTPClientTransport(new URL(url));
	let queue = Promise.resolve();
	local.onmessage = (m) => {
		queue = queue.then(() => remote.send(m)).catch((e) => process.stderr.write(`search bridge: ${e.message}\n`));
	};
	remote.onmessage = (m) => local.send(m);
	remote.onerror = (e) => process.stderr.write(`search bridge: ${e.message}\n`);
	local.onclose = () => remote.close();
	await remote.start();
	await local.start();
}

const home = installedHome();
const shared = sharedServer();
if (process.argv.includes("--install-only")) console.log(`search installed in ${home}`);
else if (shared) await bridge(home, shared);
else await import(pathToFileURL(join(home, "src", "index.ts")).href);
