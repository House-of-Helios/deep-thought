---
name: synthesize
description: Make new higher-order knowledge from the vault's notes. Promote a ready cluster of notes into a Wisdom playbook, bridge a surprising link between two areas, scan several bundles for a pattern that runs over weeks, or turn a note into a project plan. Use for "promote this to wisdom", "synthesize a playbook", "bridge to another project", "find lessons that apply to X", "run a connection session", "scan bundles for patterns", "turn this note into a plan". To reorganize existing knowledge use deep-thought:curate. The synthesize job does routine promotion by itself. Use this skill for directed or urgent work.
---

# synthesize: notes into Wisdom, connections, patterns and plans

Notes are the raw material. This skill lifts them into larger artifacts. Detail for each mode is in [references/promote-to-wisdom.md](references/promote-to-wisdom.md) and [references/connections.md](references/connections.md).

## When not to use it
- To reorganize existing Wisdom (de-bloat, merge, tombstone): `deep-thought:curate`. Synthesize makes. Curate reorganizes.
- For routine promotion. The synthesize job already does it on its own clock. Use this skill for a directed promotion, a pattern that is hot now, or the connection, plan and cross-bundle modes.
- Never invent. A playbook traces to 3 or more real notes. A bridge traces to two real notes. A pattern traces to real bundle narratives. An empty scaffold is fine. An invented body is not.

## Mode A: promote to Wisdom
Use it when a pattern has earned its place: 3 or more notes, 2 or more sessions, a method you can follow.
- Apply the gnosis test. The playbook must teach something the notes alone do not.
- Set `scope:` on purpose. `meta` is a principle that helps any project. `project` with `projects: [slug]` is a handbook for one project. A missing scope counts as `meta`.
- For a pattern that is hot now, write the draft at once with `status: draft`. Keep to about 3 drafts per session. The draft check in the tend job promotes a passing draft.
- Full format and steps: [references/promote-to-wisdom.md](references/promote-to-wisdom.md).

## Mode B: bridge a connection
Take one note. Search the other projects' notes in `04-Knowledge/projects/<other>/` and the root of `04-Knowledge/` for a lesson that applies. Use the deep-thought search server's `search_notes` tool, and `get_similar_notes` for neighbors.
- Write to `05-Connections/` only when the link surprises you.
- One strong bridge beats three weak ones. Never pad.
- A broad periodic scan uses the same method over a wider set. See [references/connections.md](references/connections.md).

## Mode C: cross-bundle scan
Some patterns span weeks. Read the last 10 or so bundle narratives in `06-Sessions/_bundles/`. Look for a thread no single bundle names: a repeated failure, a strategy that converges across projects, a question that keeps returning. A real find becomes a Wisdom draft (mode A) or a connection (mode B). Run it about every 10 bundles, or when asked.

## Mode D: plan from a note
Turn a note, or a small cluster, into an operational plan in the project's own `_Plans/YYYY-MM-DD-<slug>.md`. This is the one allowed route from the vault into a project's `_Plans/`. Steps: [references/connections.md](references/connections.md).

## Tools
- The `wisdom-synthesizer` agent drafts a named cluster.
- The deep-thought search server finds related notes.
- `00-Wisdom/`, `05-Connections/` and `06-Sessions/_bundles/` hold the artifacts.

## Checks
1. 4 notes from 2 sessions that form a method: a `00-Wisdom/` draft that passes the gnosis test, with the right `scope:` and at least 3 linked branches.
2. A note from one project that echoes a note in another area: a bridge in `05-Connections/`, or the report "no strong bridge". Do not pad.
3. A request to scan bundles: you read about 10 narratives, name one thread that spans weeks and draft it to Wisdom or Connections.
