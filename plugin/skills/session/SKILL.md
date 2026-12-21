---
name: session
description: The memory habit for a work session. Recall what the vault already knows before you build, capture each lesson as a bare note the moment it appears, and write a session journal at the end. Use at the start of real work ("what do we know about X", "recall the playbook for this", "before I build"), while working (a gotcha, number or decision comes up), and at close ("distill this session", "wrap up", "end session", "journal", "session log").
---

# session: recall, capture, distill

The vault is for taking out as well as putting in. This skill makes both reflexes of a work session.

Vault: `${user_config.vault_path}`. Every relative path below starts there.

## When not to use it
- Vault upkeep (shape notes, close bundles, check graph health): `deep-thought:heal`.
- Making Wisdom, connections or plans: `deep-thought:synthesize`.
- Restructuring a tier: `deep-thought:curate`.
- Do not add steps to capture. A capture is one write.

## 1. Recall: before you build
Look up what the vault holds before you decide or write anything. Do not learn the same thing twice.
- The session-start hook already shows the Wisdom playbooks for this project and the latest notes. Read them.
- For more depth, use the deep-thought search server's `search_notes` tool, or grep `04-Knowledge/projects/<project>/`. Each playbook's `trigger:` line says when it applies.
- Keep a list of the playbooks you read and use. They go in `consulted_wisdom:` at close.

## 2. Capture: the moment it appears
When a claim, decision, number, gotcha, pattern, question or experiment comes up, write it at once to `04-Knowledge/projects/<project>/<claim as a plain sentence>.md`.
- Set `project: <project>` in the frontmatter. The body is the claim.
- A `type:` is optional. A link is not needed. The enrich job adds both later.
- One claim per note. If a note holds two claims, split it.
- Capture too much rather than too little. Skip routine moves (an install, a listing).
- A claim that belongs to no project goes to the root of `04-Knowledge/`.

## 3. Distill: at the close of real work
Write one journal to `06-Sessions/YYYY-MM-DD-<slug>.md`. The shape and quality rules are in [references/journal.md](references/journal.md).
- Write a short narrative, a list of the notes from this session (by title), and the open threads.
- Frontmatter has `date`, `project`, `type: session` and `consulted_wisdom:`.
- A journal never holds a `[[wikilink]]`. Write note titles in backticks. Only a bundle doc links to its journals.
- Writing a journal moves the bundle counter by one. That is automatic.
- If no note was worth writing, still write a one-paragraph journal.

## Hand-off to the healer
Do not do healer work from a project session. Do not promote Wisdom, add links, close a bundle or edit `.dt-state.json`. The healer jobs do that, and `deep-thought:heal` explains them. Raise a deliberate promotion or a restructure with `deep-thought:synthesize` or `deep-thought:curate` in their own pass.

## Checks
1. You open a task the vault has a playbook for: recall shows it, you read it and you list it in `consulted_wisdom:`.
2. A gotcha appears mid-work: one write to `projects/<project>/`, `project:` set, a bare body. You do not wait for the end.
3. Real work ends: a journal exists with narrative, note list and `consulted_wisdom:`, with no wikilinks.
