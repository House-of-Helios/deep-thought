# Decisions

What was decided, with the reason. A reversed decision is never deleted: its note links to the one that replaced it.

```dataview
TABLE WITHOUT ID file.link AS "Decision", project AS "Project", file.mtime AS "Updated"
FROM "04-Knowledge"
WHERE type = "decision"
SORT file.mtime DESC
```
