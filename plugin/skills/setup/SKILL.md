---
name: setup
description: Makes Deep Thought yours. A short conversation about who you are, what you work on and how you like things written, then it builds the vault, writes its instructions, readies meaning-search and, only if you say yes, schedules the healer. Use once after installing the plugin, and again to change the profile, the projects folder or the healer schedule. Triggers "set up deep thought", "deep thought setup", "make my vault", "onboard me", "change my profile", "schedule the healer", "stop the healer".
---

# Setup: make the vault yours

The vault is `${user_config.vault_path}`. The plugin is `${CLAUDE_PLUGIN_ROOT}`. Its data folder is `${CLAUDE_PLUGIN_DATA}`. Commands run from Bash do not see these as variables, so every command below has them written in.

Talk like a host, not a form. Ask one thing at a time. Use the question tool where the answer is a choice. Say what each step made in one line, then move on. Never write a fact about the user that they did not give.

## 0. Check the ground

1. If the vault path above is empty, ask where the vault should live (a new or empty folder, or an existing Deep Thought vault), then ask the user to run `/plugin configure deep-thought@deep-thought` and set **Vault folder** to it, and to start this skill again. Stop here until then.
2. `node --version` must be 22.6 or newer. If it is older, say so plainly with the fix (install a current Node from nodejs.org or the system's package manager) and stop.
3. Note whether `git` and Obsidian are present. Neither is required. Git gives the vault a history (the healer saves after each upkeep). Obsidian is the window to read the vault in; its Dataview plugin draws the hub tables.
4. If `${user_config.vault_path}/.dt-state.json` exists, this is a return visit: ask what to change (profile, voice, projects, healer) and do only those steps.

## 1. The conversation

Ask, in this order, one at a time:

1. **Name.** What should Claude call you?
2. **The work.** What do you make, and for whom? Two or three sentences is plenty.
3. **Projects.** Where do your projects live? Offer the folder that holds the vault as the default. List its subfolders and ask which are projects. A project's notes go to `04-Knowledge/projects/<slug>/`, where the slug is the folder name in lower case with spaces as dashes. If a folder name should map to another slug, or a slug should show with another title, note it.
4. **Voice.** How should the work sound: the copy, the notes, the plans? Ask for a few writers, artists, musicians or makers they love, and why, and for words they never want to see. These become anchors, not templates.
5. **Walls.** Anything Claude must always or never do in their work?
6. **Healer.** Explain in two lines: the healer is five jobs that type, link, file and distill the notes; it calls Claude in the background, so it spends the user's own Claude usage (a light day costs little, a day with many new notes more); it runs only while they work, plus one quiet pass a day. Ask: schedule it every hour, or not now? (They can run it by hand any time with `deep-thought:heal`.)

## 2. Build the vault

```
DT_VAULT_ROOT="${user_config.vault_path}" node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/init-vault.ts" --projects "<projects folder>"
```

It makes the folders, the starter pages, `.dt-state.json`, `.gitignore`, `deep-thought.json` and a git repository when git is present. It never overwrites a file. If the answers held slug or title changes, add them to `project_map` (folder name → slug) and `project_titles` (slug → title) in `${user_config.vault_path}/deep-thought.json`.

## 3. Write what makes it theirs

- `00-Home/About me.md`: fill each section from answers 1, 2 and 5 in their own words. Leave a section out rather than invent it.
- `00-Home/Voice.md`: the anchors from answer 4, each with one line on what it brings; the words to avoid; one closing test sentence in the spirit of their answers.
- `CLAUDE.md` in the vault: copy `${CLAUDE_PLUGIN_ROOT}/templates/vault-instructions.md` and replace `{{NAME}}` with the name.
- Offer one more step and do it only on a yes: add the line `@${user_config.vault_path}/00-Home/About me.md` to `~/.claude/CLAUDE.md`, so that every session in every project knows who it works for. Show the line before writing it.

## 4. Meaning-search

```
CLAUDE_PLUGIN_DATA="${CLAUDE_PLUGIN_DATA}" node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/search/launch.mjs" --install-only
```

This installs the search server's parts into the data folder once (a minute at most). The model (17 MB) comes down on the first search. Tell the user to run `/mcp` or restart Claude Code so the server starts.

## 5. The healer (only on a yes)

```
node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/schedule.ts" install --vault "${user_config.vault_path}" --data "${CLAUDE_PLUGIN_DATA}" --every 60
```

It writes the entry the system uses: launchd on macOS, a systemd user timer on Linux (cron when there is no systemd), Task Scheduler on Windows. Each hour the healer wakes, and each job's own gate decides whether there is work. `schedule.ts status --data "${CLAUDE_PLUGIN_DATA}"` shows the state and the last run; `schedule.ts remove` takes it away.

## 6. Prove it

1. Run the start hook against the vault, as a session in their first project would see it:
   ```
   DT_VAULT_ROOT="${user_config.vault_path}" CLAUDE_PROJECT_DIR="<a project folder>" node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/session-start.ts" < /dev/null
   ```
   It must print the capture block with that project's name.
2. Write their first note together: ask for one thing they learned this week, and capture it to `04-Knowledge/projects/<project>/<the claim as its title>.md` with `project: <project>`.
3. Run tend once: `cd "${user_config.vault_path}" && DT_VAULT_ROOT="${user_config.vault_path}" DT_FORCE=1 node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/jobs/tend.ts"`. Its one line must start with `tended`.

## 7. Close

Say what now exists in four lines or fewer: the vault and where it is, the pages that are theirs to edit, whether the healer is scheduled, and how a session uses it from now on (it captures on its own; `deep-thought:session` for the journal at the end of real work). If Obsidian is present, offer the vault folder to open as a vault.
