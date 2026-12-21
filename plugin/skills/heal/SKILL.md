---
name: heal
description: Operate the Deep Thought healer, the five jobs (tend, enrich, bundle, synthesize, deep) that keep the vault in shape. Use to check whether the healer is alive, read its log, run one job or all five by hand, install or check the schedule, recover a stalled bundle audit, force an early bundle close, or check graph health. Triggers: "heal the vault", "run the healer", "is the healer alive", "run tend/enrich by hand", "recover the audit", "force bundle close", "audit graph health". Do not run it from a busy project session. Capture there and let the jobs shape the notes.
---

# heal: the healer is five small jobs

Upkeep happens in periodic runs, not in a session that stays open. Five plain scripts run on a schedule from your own operating system. Details and log words: [references/healer.md](references/healer.md).

## When not to use it
- In a project session. Capture a bare note to `04-Knowledge/projects/<project>/` and move on.
- To make Wisdom or connections: `deep-thought:synthesize`. To restructure a tier: `deep-thought:curate`.

## The jobs
They live in `${CLAUDE_PLUGIN_ROOT}/scripts/jobs/`.

| Job | What it does | Claude model | Class |
|---|---|---|---|
| `tend` | Repairs state, keeps the open bundle, files flat notes, normalizes types, syncs Atlas, joins wrapped links, promotes passing Wisdom drafts, ages out old tombstones, stamps the health light, commits a `vault backup:` commit. | none | building |
| `enrich` | Gives each bare note a `type:` and one real link. One call per note, 8 notes per run. | sonnet | building |
| `bundle` | Closes a full bundle. One `bundle-auditor` call writes the bundle doc. Does nothing until a bundle is full. | sonnet | building |
| `synthesize` | Picks the project that was swept longest ago, finds clusters, drafts up to two Wisdom playbooks as `status: draft`. | opus | quiet |
| `deep` | Joins wrapped links, counts broken links, links lone notes, tombstones duplicates, records consulted playbooks, stamps the deep time. | sonnet and opus | quiet |

`all.ts` runs the five in order. With `--gated`, each job's gate decides. Without it, they run now.

## The gate
A building job works while a Claude session is open under the projects folder. With none, it prints `waiting · nobody building`. A quiet job works once in 20 hours, in an hour with no busy session. An idle open session does not stop it. After 3 days it works anyway. A `waiting · …` line is not written to the log.

## Install the schedule
The user's own operating system starts the healer. It uses launchd on macOS, a systemd timer or cron on Linux, and Task Scheduler on Windows.
```
node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/schedule.ts" status --vault "${user_config.vault_path}" --data "${CLAUDE_PLUGIN_DATA}"
```
Use `install` or `remove` in place of `status`. Add `--every 60` to set the minutes between starts. First setup belongs to `deep-thought:setup`. Every job calls `claude -p`, so the machine needs the `claude` command.

## Run one job by hand
```
cd "${user_config.vault_path}" && DT_VAULT_ROOT="${user_config.vault_path}" node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/jobs/tend.ts"
```
Swap `tend.ts` for `enrich.ts`, `bundle.ts`, `synthesize.ts`, `deep.ts` or `all.ts`. Run all five in the order tend, enrich, bundle, synthesize, deep. A job prints one line and appends it to `_Claude/jobs.log`. A single job still obeys its gate, so it may print a `waiting · …` line. To skip the gate, set `DT_FORCE=1` in the command, or run `all.ts` without `--gated`.

If it prints `busy · <job>`, another job holds the lock. Wait. Do not force it. A lock whose process has died is cleared on the next run, or after 6 hours.

## Read the line
- `enriched 3/4 · stuck 1 · conflict 1`: **stuck** means the note has a fault the enricher cannot fix (a body under 40 characters, a broken link), so it is skipped without a call. **conflict** means someone edited the note during the call. The copy is dropped and the note waits for the next run.
- `stray 2` (deep): files changed during the archivist call that the job does not own. They are left alone and listed on stderr.
- `collision 1` (synthesize): a draft name already exists in `00-Wisdom/`. It is refused, not overwritten.
- `no bundle due`, `nothing to synthesize · …`: skipped on purpose.
- `<job> failed · claude failed · <reason>`: a Claude call failed (usage limit, timeout, no JSON). Nothing is stamped. The next run tries again.
- The end of a Claude line shows tokens used.

## Rules the jobs keep
- Claude is called only through `runClaude` in `jobs/lib/claude.ts`: `claude -p` with no settings, no MCP servers, no slash commands, `dontAsk` permissions and an explicit tool list.
- Claude writes only to `_Claude/scratch/<job>/<runid>/`, or edits a working copy of one note. Code checks the result and moves it into place. If the target changed meanwhile, the move is refused.
- A Claude job commits only the paths it owns. `tend` makes the one whole-vault commit.
- Never edit `.dt-state.json` by hand. Use `reconcile-state.ts`, `bundle-state.ts` or `heal-stamp.ts`.

## Is it alive?
`.dt-state.json` holds `last_light_pass`, written by `tend`. Under 1 day is ok. 1 to 3 days is amber. Over 3 days is red, and the session-start hook warns that the healer has not run. Fix it: check the schedule, or run `tend.ts` by hand. Notes wait unshaped meanwhile. Nothing is lost.

## Recovery and graph health
- **Stalled bundle audit** (`audit_in_progress` set for over 2 hours): the next `bundle.ts` run rolls it back and starts again. To roll back alone, run `bundle-state.ts abort` (see [references/healer.md](references/healer.md)).
- **Early bundle close**: run `reconcile-state.ts`, then `bundle.ts`.
- **Graph health**: `ghost-scan.ts` lists broken links and `orphan-scan.ts` lists lone notes. Both only report. `deep.ts` links lone notes. No job repairs broken links, so fix them by hand.

## Logs
`_Claude/jobs.log` has one line per run. It trims itself past 2 MB. The scheduler's own log holds each run's output and stderr.
