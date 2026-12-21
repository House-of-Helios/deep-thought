# Connections and plans

## Bridge from one note
1. Read the source note. State its claim in one sentence.
2. Search for notes that relate: other projects in `04-Knowledge/projects/`, the root of `04-Knowledge/`, and `05-Connections/`. Use the deep-thought search server's `search_notes` tool.
3. A match counts if it:
   - applies the same principle in another field;
   - contradicts in a way that creates useful tension;
   - is a special case of the source claim;
   - answers a question the source raised.
4. For the best 1 to 3 matches, write a note to `05-Connections/`:
   - Title: the claim of the bridge, as a sentence.
   - Body: the bridge sentence, then `## Sources` with wikilinks to every source note.
   - Frontmatter: `type: bridge`, `created: YYYY-MM-DD`, `from:`, `to:`.
5. Report the matches, how many you rejected as too weak or too obvious, and the notes written.

A bridge must surprise. If a person on either project would say "of course", skip it. Do not restate one note in another project's words. Do not write a bridge both notes do not support.

## Periodic connection scan
Same engine, wider net.
1. Read notes created or changed in `04-Knowledge/` in the last 14 days, and journals from the last 7 days.
2. Search across projects at once. Strong links often join an observation from one project to a pattern from another.
3. Keep a link only if it is one of: **A** the same principle in two fields; **B** a contradiction that creates tension; **C** a pattern across 3 or more notes that has no name yet; **D** a question that another note answers by accident.
4. Write 3 to 5 strong connections, one note each, as above, with `type: A|B|C|D` and at most 3 tags. If fewer than 3 are strong, write fewer and say so.
5. Link each connection from the Atlas hub that fits (`01-Atlas/`).
6. Do not edit source notes. If a connection exists, add a `## Reinforced` section to it with the new sources. Do not overwrite it.

## Plan from a note
Turn a note or a bridge into an operational plan in the project's repository (not the vault).
1. Read the note. Find the claim that can be acted on. If it is too abstract, say what concrete decision is missing. Do not make the decision up.
2. Find the project: the note's `project:` field, or the user's words. If neither, ask.
3. Write `<project folder>/_Plans/YYYY-MM-DD-<slug>.md` (today's date, a slug of 2 to 6 words):
   - `# Title`: what the plan achieves.
   - `## Context`: why, and the path of the source note.
   - `## Goal`: one sentence that tests success.
   - `## Approach`: steps, each ending with `verify: <check>`.
   - `## Verification`: how to know it worked end to end.
   - `## Out of scope`: the limits.
4. Add one back-link line to the source note's `## Related` section. Change nothing else in it.
5. Report the plan path and any open questions the user should answer before work starts.

The plan must stand alone. Do not invent scope the note did not support. Never skip Verification.
