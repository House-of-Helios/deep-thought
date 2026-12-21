# Setting `scope:` on a Wisdom playbook

Recall filters on `scope:`, so a wrong value shows the playbook in the wrong place for good.

- `scope: meta`: a principle that holds for any project. It shows in every project session. Test: strip the examples. If the claim still teaches a different project, it is meta.
- `scope: project` with `projects: [slug, …]`: a handbook tied to one project's stack or field. It shows only for those projects. Test: is the value inseparable from that project?
- If unsure, use `meta`. A missing scope counts as `meta`, because showing too much is better than the playbook vanishing.

After you change a playbook, raise `version`, set `last_revised` to today and add a row to `## Revisions`.
