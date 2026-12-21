import { execFileSync } from "node:child_process";
import { closeSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { VAULT_ROOT } from "../../lib/config.ts";
import { callsThisRun } from "./claude.ts";
import { addSpend } from "./spend.ts";

const STALE_MS = 6 * 3600 * 1000;
const LOG_MAX = 2 * 1024 * 1024;

const lockPath = (): string => join(VAULT_ROOT, "_Claude", ".jobs.lock");
const logPath = (): string => join(VAULT_ROOT, "_Claude", "jobs.log");

function holderDead(token: string): boolean {
	const pid = Number(token.trim().split(" ")[1]);
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return false;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === "ESRCH";
	}
}

function reap(path: string, judged: string): void {
	const grave = `${path}.stale.${process.pid}.${Date.now()}`;
	renameSync(path, grave);
	try {
		if (readFileSync(grave, "utf-8") !== judged) linkSync(grave, path);
	} catch {}
	try { unlinkSync(grave); } catch {}
}

function takeLock(name: string): { token: string } | { busy: string } {
	const path = lockPath();
	mkdirSync(dirname(path), { recursive: true });
	const token = `${name} ${process.pid} ${Date.now()} ${Math.random().toString(36).slice(2)}`;
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			const fd = openSync(path, "wx");
			writeFileSync(fd, token);
			closeSync(fd);
			return { token };
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
			try {
				const held = readFileSync(path, "utf-8");
				if (holderDead(held) || Date.now() - statSync(path).mtimeMs > STALE_MS) {
					reap(path, held);
					continue;
				}
				return { busy: holderName(held) };
			} catch {
				continue;
			}
		}
	}
	return { busy: "unknown" };
}

const holderName = (token: string): string => token.trim().split(" ")[0] || "unknown";

function releaseLock(token: string): void {
	try {
		if (readFileSync(lockPath(), "utf-8") === token) unlinkSync(lockPath());
	} catch {}
}

function appendLog(entry: string): void {
	const path = logPath();
	appendFileSync(path, entry + "\n");
	if (statSync(path).size > LOG_MAX) {
		const buf = readFileSync(path);
		const tail = buf.subarray(buf.length >> 1);
		const nl = tail.indexOf(10);
		writeFileSync(path, nl >= 0 ? tail.subarray(nl + 1) : tail);
	}
}

export function withJob(name: string, body: () => { line: string; quiet?: boolean }): never {
	const lock = takeLock(name);
	if ("busy" in lock) {
		console.log(`busy · ${lock.busy}`);
		process.exit(0);
	}
	let code = 0;
	let line: string;
	let quiet = false;
	try {
		const r = body();
		line = r.line;
		quiet = r.quiet === true;
	} catch (e) {
		line = `${name} failed · ${(e as Error).message}`;
		code = 1;
	}
	line = line.replace(/\s*\n\s*/g, " ");
	const spent = callsThisRun;
	if (!quiet) try {
		const turns = spent.reduce((n, s) => n + s.turns, 0);
		const tokens = spent.reduce((n, s) => n + s.tokens, 0);
		const usd = spent.reduce((n, s) => n + s.usd, 0);
		appendLog(`${new Date().toISOString()} ${name} · ${line} · ${turns}t ${tokens}tok $${usd.toFixed(2)}`);
		addSpend(name, tokens);
	} catch {}
	releaseLock(lock.token);
	console.log(line);
	if (code !== 0) console.error(line);
	process.exit(code);
}

const sleepMs = (ms: number): void => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function commitOwned(paths: string[], message: string): void {
	const env = { ...process.env, GIT_LITERAL_PATHSPECS: "1" };
	const git = (args: string[]): string => execFileSync("git", args, { cwd: VAULT_ROOT, encoding: "utf-8", env, stdio: ["ignore", "pipe", "pipe"] });
	const attempt = (): void => {
		git(["add", "--", ...paths]);
		if (git(["diff", "--cached", "--name-only", "--", ...paths]).trim() === "") return;
		git(["commit", "-m", message, "--", ...paths]);
	};
	withIndexRetry(attempt);
}

export function withIndexRetry(attempt: () => void): void {
	try {
		attempt();
	} catch (e) {
		const text = `${(e as Error).message} ${String((e as { stderr?: unknown }).stderr ?? "")}`;
		if (!text.includes("index.lock")) throw e;
		sleepMs(2000);
		attempt();
	}
}
