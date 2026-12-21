# Deep Thought

**A memory for Claude Code that grows while you work.**

Claude forgets every session. Deep Thought gives it a place to remember: an Obsidian vault where each lesson is one note, written the moment it is learned, shaped while you sleep, and handed back to the next session before it builds.

![The loop: capture, shape, gather, distill, recall](docs/site/img/diagram-loop.svg)

## What it does

- **Captures as you go.** In every session under your projects folder, Claude writes each decision, gotcha, number or pattern to the vault the moment it comes up. One claim, one file, the claim as its title.
- **Recalls before you build.** Each session opens with the playbooks and recent notes that fit its project, and can search the whole vault by meaning.
- **Heals in the background.** Five small jobs give each bare note a type and a true link, file strays, close a week of journals into a bundle, distill repeated lessons into playbooks, and retire duplicates. You choose whether and how often they run.
- **Stays yours.** Plain markdown files on your disk. Read them in Obsidian, edit them by hand, keep them in git.

## Quick start

Needs [Claude Code](https://code.claude.com), Node.js 22.6 or newer, and optionally git and [Obsidian](https://obsidian.md).

In Claude Code:

```
/plugin marketplace add House-of-Helios/deep-thought
/plugin install deep-thought@deep-thought
```

Choose a folder for the vault when asked. Then:

```
/deep-thought:setup
```

Setup is a short conversation: your name, your work, where your projects live, how you like things written, and whether to schedule the healer. It builds the vault and writes its instructions in your words.

## How it works

| Part | What it is |
|---|---|
| **Vault** | Your Obsidian folder: `04-Knowledge/` (one-claim notes, by project), `06-Sessions/` (journals and bundles), `00-Wisdom/` (playbooks), `01-Atlas/` (hubs), `00-Home/` (about you, your voice). |
| **Hooks** | At session start, the capture call and what to recall. After a note is written, a check of its shape. |
| **Skills** | `setup` · `session` (recall, capture, journal) · `heal` (run and read the healer) · `synthesize` (playbooks on purpose) · `curate` (reshape a part of the vault). |
| **Healer** | Five jobs: `tend` (plain code: filing, state, backup), `enrich` (type and link each bare note), `bundle` (close seven journals into a week), `synthesize` (draft playbooks), `deep` (link lone notes, retire duplicates). Your system's scheduler wakes them; each job's gate decides if there is work. |
| **Search** | A local MCP server that embeds your notes with a small model on your machine and finds them by meaning. |

More in the [docs](https://househelios.xyz/docs/deep-thought/).

## What it costs, and what leaves your machine

- The notes, the index and the search model stay on your disk.
- The healer calls Claude through your own `claude` command, so it spends your own Claude usage. On a large, busy vault, expect from a few hundred thousand to about one and a half million tokens a day, most of them cache reads; a small vault spends far less. It works only while you work, plus one quiet pass a day. Leave it off and run it by hand if you prefer.
- The search model (17 MB) downloads once from Hugging Face; the server's parts install once from npm.

## Update and remove

```
/plugin update deep-thought@deep-thought
```

To remove: `/deep-thought:setup` can take the healer's schedule away first, then `/plugin uninstall deep-thought@deep-thought`. The vault stays where it is.

## Thanks

Deep Thought grew from other people's work: Nyk's *The Memory Stack That Compounds*, Cyril's *How to Build a JARVIS Inside Obsidian*, obsidian-mind, agentmemory, smart-connections-mcp and Smart Connections, among others. The full list, and the licenses of code that came in, are in [CREDITS.md](CREDITS.md).

## License

[GPL-3.0-or-later](LICENSE).
