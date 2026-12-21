# The healer in detail

Command prefix for every script below (run from the vault root):
`DT_VAULT_ROOT="${user_config.vault_path}" node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/<file>.ts"`

## Principle
A hook is a sense, not an actor. The actor is the scheduler plus code that checks. Claude is called only for the moments that need judgment. A project session captures a bare note and moves on. It needs none of this.

## What each job runs
- `tend` (no Claude): `reconcile-state`, `ensure-open-bundle --apply`, `file-project-notes`, `normalize-types`, `sync-atlas --apply`, `fix-multiline-links --apply`, the Wisdom draft check, tombstone age-out, `unlink-journals --apply`, `heal-stamp light`, then the backup commit.
- `enrich`: the `enricher` agent, one working copy per note, 8 notes per run.
- `bundle`: the `bundle-auditor` agent. `bundle-state.ts` opens, closes or aborts a bundle.
- `synthesize`: `starved-project-scan` picks one project. `pattern-watcher` reads its notes, oldest first, 40 at most. Code keeps clusters of 3 or more real notes, 2 at most. `wisdom-synthesizer` drafts each one into scratch. Code checks it (`status: draft`, well formed, linked) and files it in `00-Wisdom/`.
- `deep`: `fix-multiline-links`, `ghost-scan`, `orphan-scan`, the `enricher` for each lone note (8 at most per run), the `contradiction-archivist`, `record-consultation`, `heal-stamp deep`. The archivist sweeps 60 recent notes at most. It tombstones only through `tombstone-note.ts`. When unsure, it lets both notes stand.

## Derive from disk
No job keeps a queue file that can drift. Each run computes its queue from the vault.
- **Enrich queue**: notes under `04-Knowledge/` with no valid `type:` or no `[[wikilink]]` in the body. A note leaves the queue when both exist.
- **Lone notes** (deep): from `orphan-scan.ts` since the last deep time, minus notes enrich cannot fix.
- **Clocks**: `last_light_pass` and `last_deep_pass` in `.dt-state.json`, written by `heal-stamp.ts`.
- **Audit trail**: `_Claude/jobs.log` and the vault's git history.

## Wisdom drafts
`synthesize` writes drafts as `status: draft`. The draft check in `tend` makes a draft `active` when it has `trigger`, `last_revised`, `version`, `scope`, `type: wisdom`, at least one wikilink and at least 3 linked branches. A draft that fails stays a draft.

## Bundles
A bundle is a set of journals closed together. Writing a journal moves the counter. `reconcile-state.ts` repairs any missed count. The bundle doc's `## Sessions Included` section holds the only wikilinks to journals.

## Held notes
When enrich tries a note and cannot improve it, the note is held in `_Claude/enrich-held.json`. It leaves the hold when the note changes or after a week.

## Locks and logs
The lock is `_Claude/.jobs.lock`. A failed Claude call ends the run after it commits what already passed. A usage limit would fail the next call the same way.
The binary is `DT_CLAUDE_BIN`, else `claude` on the path, else `~/.local/bin/claude`.

## Manual tools
These jobs do not call them. Use them in a directed pass: the `cross-linker` and `vault-librarian` agents (read-only audits), the `connection-drafter` agent, and the scripts `phantom-tree-scan.ts` and `starved-project-scan.ts`.
