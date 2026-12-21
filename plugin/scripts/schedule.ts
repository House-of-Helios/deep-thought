import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { PLUGIN_ROOT } from "./lib/config.ts";
import { claudeBin } from "./jobs/lib/claude.ts";

const LABEL = "xyz.househelios.deep-thought.heal";
const UNIT = "deep-thought-heal";
const TASK = "Deep Thought heal";
const CRON_MARK = "# deep-thought-heal";

const [cmd = "status", ...rest] = process.argv.slice(2);
const flag = (name: string): string | undefined => {
	const i = rest.indexOf(name);
	return i >= 0 ? rest[i + 1] : undefined;
};
const dry = rest.includes("--dry-run");
const platform = flag("--platform") ?? process.platform;

function need(name: string): string {
	const v = flag(name);
	if (!v) {
		console.error(`missing ${name}`);
		process.exit(2);
	}
	return v;
}

const run = (bin: string, args: string[], input?: string) => {
	if (dry) {
		console.log(`would run: ${bin} ${args.join(" ")}`);
		return { status: 0, stdout: "", stderr: "" };
	}
	const r = spawnSync(bin, args, { encoding: "utf-8", input });
	return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};

const put = (path: string, text: string) => {
	if (dry) {
		console.log(`would write ${path}:\n${text}`);
		return;
	}
	writeFileSync(path, text);
};

function onPath(bin: string): string | null {
	const r = spawnSync(process.platform === "win32" ? "where" : "which", [bin], { encoding: "utf-8" });
	return r.status === 0 ? (r.stdout.split(/\r?\n/)[0] ?? "").trim() || null : null;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

const LAUNCHER = `import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const root = readFileSync(join(here, "plugin-root"), "utf-8").trim();
const [vault, claude] = process.argv.slice(2);
const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", join(root, "scripts", "jobs", "all.ts"), "--gated"], {
	cwd: vault,
	encoding: "utf-8",
	env: { ...process.env, DT_VAULT_ROOT: vault, ...(claude ? { DT_CLAUDE_BIN: claude } : {}) },
});
writeFileSync(join(here, "last-heal.txt"), \`\${new Date().toISOString()} exit \${r.status}\\n\${(r.stdout ?? "").slice(-4000)}\${(r.stderr ?? "").slice(-4000)}\`);
process.exit(r.status ?? 1);
`;

function install(): void {
	const vault = need("--vault");
	const data = need("--data");
	const every = Math.max(15, Number(flag("--every") ?? 60));
	const claude = claudeBin() ?? "";
	if (!dry) mkdirSync(data, { recursive: true });
	const launcher = join(data, "heal.mjs");
	put(launcher, LAUNCHER);
	put(join(data, "plugin-root"), `${PLUGIN_ROOT}\n`);
	const node = onPath("node") ?? process.execPath;
	const argv = [node, launcher, vault, claude].filter(Boolean);

	if (platform === "darwin") {
		const dir = join(homedir(), "Library", "LaunchAgents");
		const plist = join(dir, `${LABEL}.plist`);
		if (!dry) mkdirSync(dir, { recursive: true });
		put(
			plist,
			`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key><string>${LABEL}</string>
	<key>ProgramArguments</key>
	<array>
${argv.map((a) => `		<string>${xml(a)}</string>`).join("\n")}
	</array>
	<key>StartInterval</key><integer>${every * 60}</integer>
	<key>RunAtLoad</key><false/>
	<key>StandardOutPath</key><string>/dev/null</string>
	<key>StandardErrorPath</key><string>/dev/null</string>
</dict>
</plist>
`,
		);
		const uid = String(process.getuid?.() ?? "");
		run("launchctl", ["bootout", `gui/${uid}/${LABEL}`]);
		const r = run("launchctl", ["bootstrap", `gui/${uid}`, plist]);
		if (r.status !== 0) throw new Error(`launchctl bootstrap failed: ${r.stderr.trim()}`);
	} else if (platform === "win32") {
		const tr = argv.map((a) => `"${a}"`).join(" ");
		const r = run("schtasks", ["/Create", "/F", "/SC", "MINUTE", "/MO", String(every), "/TN", TASK, "/TR", tr]);
		if (r.status !== 0) throw new Error(`schtasks failed: ${r.stderr.trim() || r.stdout.trim()}`);
	} else if (!rest.includes("--cron") && run("systemctl", ["--user", "--version"]).status === 0) {
		const dir = join(homedir(), ".config", "systemd", "user");
		if (!dry) mkdirSync(dir, { recursive: true });
		put(
			join(dir, `${UNIT}.service`),
			`[Unit]\nDescription=Deep Thought healer\n\n[Service]\nType=oneshot\nExecStart=${argv.map((a) => `"${a}"`).join(" ")}\n`,
		);
		put(
			join(dir, `${UNIT}.timer`),
			`[Unit]\nDescription=Deep Thought healer, every ${every} minutes\n\n[Timer]\nOnBootSec=10min\nOnUnitActiveSec=${every}min\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`,
		);
		run("systemctl", ["--user", "daemon-reload"]);
		const r = run("systemctl", ["--user", "enable", "--now", `${UNIT}.timer`]);
		if (r.status !== 0) throw new Error(`systemctl failed: ${r.stderr.trim()}`);
	} else {
		const line = `*/${Math.min(every, 59)} * * * * ${argv.map(shq).join(" ")} >/dev/null 2>&1 ${CRON_MARK}`;
		const current = run("crontab", ["-l"]).stdout.split("\n").filter((l) => l && !l.includes(CRON_MARK));
		const r = run("crontab", ["-"], [...current, line, ""].join("\n"));
		if (r.status !== 0) throw new Error(`crontab failed: ${r.stderr.trim()}`);
	}
	console.log(`healer scheduled every ${every} minutes (${platform}); vault ${vault}`);
}

function remove(): void {
	if (platform === "darwin") {
		run("launchctl", ["bootout", `gui/${process.getuid?.() ?? ""}/${LABEL}`]);
		const plist = join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
		if (!dry && existsSync(plist)) rmSync(plist);
	} else if (platform === "win32") {
		run("schtasks", ["/Delete", "/F", "/TN", TASK]);
	} else {
		run("systemctl", ["--user", "disable", "--now", `${UNIT}.timer`]);
		for (const ext of ["service", "timer"]) {
			const p = join(homedir(), ".config", "systemd", "user", `${UNIT}.${ext}`);
			if (!dry && existsSync(p)) rmSync(p);
		}
		const cron = run("crontab", ["-l"]);
		if (cron.status === 0 && cron.stdout.includes(CRON_MARK)) {
			run("crontab", ["-"], cron.stdout.split("\n").filter((l) => !l.includes(CRON_MARK)).join("\n"));
		}
	}
	console.log("healer schedule removed");
}

function status(): void {
	const data = flag("--data");
	const last = data && existsSync(join(data, "last-heal.txt")) ? readFileSync(join(data, "last-heal.txt"), "utf-8").split("\n")[0] : "never";
	const r =
		platform === "darwin"
			? run("launchctl", ["print", `gui/${process.getuid?.() ?? ""}/${LABEL}`])
			: platform === "win32"
				? run("schtasks", ["/Query", "/TN", TASK])
				: run("systemctl", ["--user", "is-active", `${UNIT}.timer`]);
	console.log(`scheduled: ${r.status === 0 ? "yes" : "no"} · last run: ${last}`);
}

if (cmd === "install") install();
else if (cmd === "remove") remove();
else status();
