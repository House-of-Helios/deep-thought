---
name: curate
description: Reorganize the vault's shelves. A directed pass over one tier (Wisdom, Atlas or a project's notes) to remove bloat, merge overlap and re-tier. It audits for overlap, staleness, wrong scope and sprawl, merges redundant playbooks into one, demotes over-synthesized playbooks back to notes, tombstones the losers with a redirect so nothing is left lone, then checks for broken links. Use for "curate the Wisdom tier", "de-bloat X", "consolidate these playbooks", "second-pass review of X", "audit the tier for redundancy", "reorganize the shelves". To make new knowledge use deep-thought:synthesize. Routine pairwise duplicates belong to the deep job.
---

# curate: audit, consolidate, tombstone, verify

The vault is Claude's own memory. Curation keeps it fast to search. The deep job's `contradiction-archivist` removes routine duplicate pairs. This skill is the directed pass over a whole tier.

## When not to use it
- To make new Wisdom, connections or plans: `deep-thought:synthesize`. For routine upkeep: `deep-thought:heal`.
- For one contradictory pair. The deep job handles it.
- Use it when a whole tier has drifted: sprawl, overlap, an over-synthesized middle layer or wrong `scope:` values.
- Never delete depth. Curation moves depth down to notes or into a merged playbook. It never destroys a real claim.

## The pass
1. **Scope the tier.** Name it (`00-Wisdom`, `projects/<slug>/` or an Atlas hub) and the question: bloat, overlap or wrong scope.
2. **Audit.** Read the tier. For a large tier, use Explore subagents as readers. For each document, record:
   - its class: `umbrella`, `chapter of an umbrella`, `distinct`, or `over-synthesized` (demote to notes);
   - its overlap with neighbors;
   - the unique depth that a merge would lose;
   - a recommendation.
   Check each recommendation against the files before you act.
3. **Decide the end state.** Keep the fewest documents that hold all the depth. Split by question when one document answers two (for example, "how to write a recipe" and "what to source"). Do not build one mega-document. Check that each demotion target already has its claims in notes. The depth must survive below.
4. **Execute, depth first.**
   - **Fold** a chapter into its umbrella. Shorten it to a section and carry its wikilinks.
   - **Demote** an over-synthesized playbook. Its claims already live in notes, so tombstone the wrapper.
   - **Tombstone the loser** (this collapses it to a one-line redirect, keeps the link to the winner so nothing is left lone, and removes it from recall):
     ```
     cd "${user_config.vault_path}" && DT_VAULT_ROOT="${user_config.vault_path}" DT_TOMBSTONE_SCOPE="04-Knowledge/,00-Wisdom/" node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/tombstone-note.ts" "<loser path>" "<winner title>" "<reason>" --verdict refinement
     ```
     The verdict can be `duplicate`, `refinement` or `contradiction`.
   - For Wisdom, set or repair `scope:` (meta or project; see [references/scope.md](references/scope.md)). Raise `version`, set `last_revised` and add a Revisions row.
5. **Verify.** From the vault root, run each as `cd "${user_config.vault_path}" && DT_VAULT_ROOT="${user_config.vault_path}" node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/<file>"`:
   - `fix-multiline-links.ts "${user_config.vault_path}/04-Knowledge" --apply`
   - `ghost-scan.ts`: broken links. Your own links must resolve.
   - `orphan-scan.ts`: lone notes, if you moved notes.
   Then confirm the tier's recall now shows the shorter set. Report counts before and after. Name anything you left for later.

## Rules to keep
- Do not touch the capture path. Capture stays cheap.
- Read the tier from disk. Keep no ledger.
- Do not invent. Every tombstone points to where the depth went. Say so if anything was lost.

## Tools
`${CLAUDE_PLUGIN_ROOT}/scripts/{tombstone-note,ghost-scan,fix-multiline-links,orphan-scan}.ts` · Explore subagents (audit readers) · the `contradiction-archivist` agent (the automatic version of this pass) · `00-Wisdom/` · `01-Atlas/`.

## Checks
1. `00-Wisdom` holds many overlapping playbooks about one project: the audit classifies them, merges the chapters into a few handbooks split by question, demotes the thin ones to notes and tombstones the rest. No link breaks, recall shows the short set, and no depth is lost.
2. A new project playbook has no `scope:`: curate sets it so recall stops showing it in the wrong place.
3. A tier looks bloated but the audit finds its documents are distinct: report "no consolidation warranted" and change nothing. Do not merge to reach a number.
