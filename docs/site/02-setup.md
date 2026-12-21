# Install and setup

![Setup: install, talk, build, prove](img/diagram-setup.svg)

## What you need

- Claude Code.
- Node.js 22.6 or newer (`node --version`).
- Optional: git, so the vault keeps a history. Obsidian, to read it.

It runs on macOS, Linux and Windows.

## Install

In Claude Code:

```
/plugin marketplace add House-of-Helios/deep-thought
/plugin install deep-thought@deep-thought
```

Claude Code asks for two folders:

- **Vault folder**: where the vault lives. A new or empty folder is fine; setup fills it.
- **Projects folder** (optional): the folder that holds your projects, one subfolder each. Deep Thought speaks up only in sessions under it. Left empty, it is the folder that holds the vault.

To change them later: `/plugin configure deep-thought@deep-thought`.

## Setup

```
/deep-thought:setup
```

Setup is a conversation, one question at a time:

1. What to call you.
2. What you make, and for whom.
3. Which folders are your projects.
4. How the work should sound: a few writers, artists or makers you love, and words you never want to see.
5. Anything Claude must always or never do.
6. Whether to schedule the healer.

Then it builds the vault, writes `About me` and `Voice` in your words, writes the vault's instructions with your name in them, installs the search server, and, on a yes, schedules the healer. It ends by writing your first note with you and running one upkeep, so you see it work.

Run it again any time to change your profile, your projects or the schedule.

Next: [The vault](03-vault.md).
