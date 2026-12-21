#!/usr/bin/env node

import { basename } from "node:path";
import { debug, readStdinJson, writeHookOutput } from "./lib/hook-io.ts";
import { classifyPath, detectPhantomVaultPath, shouldSkipFile, validateFile, type Warning } from "./lib/frontmatter.ts";
import { acquireLock, releaseLock, readState, writeState, applyJournalTick } from "./lib/dt-state.ts";

type HookInput = {
	readonly tool_input?: unknown;
	readonly hook_event_name?: unknown;
	readonly cwd?: unknown;
};

import { VAULT_ROOT } from "./lib/config.ts";

const input = await readStdinJson<HookInput>();
if (!input) {
	debug("validate: null input");
	process.exit(0);
}

const toolInput = input.tool_input;
if (!toolInput || typeof toolInput !== "object") {
	debug("validate: missing tool_input");
	process.exit(0);
}

const filePath = (toolInput as Record<string, unknown>).file_path;
if (typeof filePath !== "string" || !filePath) {
	debug("validate: missing file_path");
	process.exit(0);
}

const phantom = detectPhantomVaultPath(filePath, VAULT_ROOT);
if (phantom) {
	const base = basename(filePath.replaceAll("\\", "/"));
	const eventName =
		typeof input.hook_event_name === "string"
			? input.hook_event_name
			: "PostToolUse";
	writeHookOutput(
		eventName,
		`Deep Thought vault — ⚠️ PHANTOM VAULT PATH for \`${base}\`:\n  - ${phantom}\n\nThis write may have fabricated a parallel tree (Write creates parent dirs silently). Re-write the note using the ABSOLUTE canonical path \`${VAULT_ROOT}/…\`, then delete the stray tree. NEVER build a vault path by ../-traversal from a project cwd. (Warn-only; the write was not blocked.)`,
	);
	debug(`validate: phantom vault path — ${filePath}`);
	process.exit(0);
}

if (!filePath.startsWith(VAULT_ROOT)) {
	debug(`validate: ${filePath} outside vault — skipping`);
	process.exit(0);
}

const relPath = filePath.slice(VAULT_ROOT.length).replace(/^\/+/, "");

if (shouldSkipFile(relPath)) {
	debug(`validate: skipped ${relPath}`);
	process.exit(0);
}

if (classifyPath(relPath) === "session-journal") {
	const lockOk = await acquireLock(2000);
	if (lockOk) {
		try {
			const state = readState();
			if (state && state.audit_in_progress == null) {
				const { state: next, ticked } = applyJournalTick(state, relPath);
				if (ticked) writeState(next);
			}
		} finally {
			releaseLock();
		}
	} else {
		debug(`validate: journal tick skipped (lock contention) for ${relPath}`);
	}
}

const warnings = validateFile(filePath, VAULT_ROOT);
if (warnings === null) {
	debug(`validate: could not read ${filePath}`);
	process.exit(0);
}

debug(`validate: ${relPath} — ${warnings.length} warning(s)`);

const highWarnings = warnings.filter((w) => w.severity === "high");
const lowWarnings = warnings.filter((w) => w.severity === "low");

if (highWarnings.length > 0 || (lowWarnings.length > 0 && process.env["HOOK_DEBUG"] === "1")) {
	const surfaced: Warning[] = highWarnings.concat(
		process.env["HOOK_DEBUG"] === "1" ? lowWarnings : [],
	);
	const hintList = surfaced
		.map((w) => `  - ${w.severity === "high" ? "" : "[low] "}${w.message}`)
		.join("\n");
	const base = basename(filePath.replaceAll("\\", "/"));
	const additionalContext = `Deep Thought vault validation — \`${base}\`:\n${hintList}\n\nFix before moving on. (Warn-only; write was not blocked.)`;

	const eventName =
		typeof input.hook_event_name === "string"
			? input.hook_event_name
			: "PostToolUse";

	writeHookOutput(eventName, additionalContext);
}

process.exit(0);
