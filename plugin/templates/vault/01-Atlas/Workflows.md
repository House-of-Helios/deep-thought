# Workflows

How you build: the notes typed `pattern` and the notes in `04-Knowledge/workflows/`.

```dataview
TABLE WITHOUT ID file.link AS "Pattern", project AS "Project", file.mtime AS "Updated"
FROM "04-Knowledge"
WHERE type = "pattern" OR contains(file.folder, "workflows")
SORT file.mtime DESC
```
