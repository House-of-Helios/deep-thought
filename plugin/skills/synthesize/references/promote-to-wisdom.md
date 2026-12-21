# Promote notes to a Wisdom playbook

## When
- 3 or more notes converge on one method, or a method ran end to end twice.
- A cluster from the `pattern-watcher` agent is confirmed.
- The user asks.

Do not promote when:
- The cluster has 2 notes. Wait.
- The "pattern" is only a repeated phrase, not a method.
- All notes come from one session. Wisdom needs proof over time.

## Steps
1. **Name the cluster.** Give the playbook a title and list the 3 or more notes behind it.
2. **Run the gnosis test.** A playbook earns its place only if it gives insight a one-second search would not. If it reads like the notes in a row, do not write it.
3. **Write the file** to `00-Wisdom/<title>.md`. The filename matches the title. If the name is taken, stop. Do not overwrite.

```yaml
---
type: wisdom
scope: <meta or project>
projects: [<slug>]
version: 1
last_revised: YYYY-MM-DD
linked_branches: <count>
trigger: "<one line: when should Claude read this?>"
last_consulted: []
contradicts: []
status: <active, or draft for a fast draft>
---
```
`projects:` only when `scope:` is `project`.

Sections: `# Title`, `## When to apply`, `## When NOT to apply`, `## Method`, `## Linked branches`, `## Revisions`.

4. **Set `scope:` on purpose.** Recall filters on it. A wrong scope shows the playbook in the wrong place for good.
   - `meta`: strip the examples. If the claim still teaches a different project, it is meta. It shows in every project session.
   - `project`: the value cannot be separated from one project's stack or field. It shows only for that project.
   - If unsure, choose `meta`. A missing scope counts as `meta`.
5. **Write the method as prose** in the voice set in `00-Home/Voice.md`. Use numbers only where the order matters. Give real examples, not abstract claims.
6. **Link the branches.** Every source note appears in `## Linked branches` with one line of context. Weave links into the Method with inline wikilinks.
7. **Write `trigger:` as a situation, not a project name.** Recall does not match on it. Claude reads it to decide whether to consult the playbook, and the search tool matches it. "validate saved output against ground truth; silent regression after a rename" matches more than a project name.
8. **Check for contradictions.** If it conflicts with another playbook, fill `contradicts:` on both.
9. **Update `00-Wisdom/_wisdom index.md`** if it has a fixed list.
10. **Link back.** Add a line to each source note: `Now part of [[Playbook title]].`

## Fast draft
When a pattern is hot in the current session, write the same file with `status: draft`.
- Do not over-research. Use the cluster you have. If the playbook needs more notes, end it with a `## Open` section that says so.
- The draft check in the tend job makes it `active` when it has `trigger`, `last_revised`, `version`, `scope`, `type: wisdom`, a wikilink and 3 or more linked branches. Until then it stays a draft.
- If the `pattern-watcher` agent supplied the cluster, use its notes and trigger. Add a Revisions row: `Initial draft from cluster <name>.`
- Do not fast-draft more than about 3 per session.
- Do not ask for review. The goal is less friction between noticing and drafting.

## Report
The playbook path, how many notes it links, `scope:` and any contradiction found. If the cluster is only 2 notes, say so and suggest waiting.
