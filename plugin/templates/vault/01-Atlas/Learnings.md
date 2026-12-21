# Learnings

The lessons that proved themselves, in any project, and the connections that tie two of them together.

```dataview
TABLE WITHOUT ID file.link AS "Learning", project AS "Project", file.mtime AS "Updated"
FROM "04-Knowledge"
WHERE type = "learning"
SORT file.mtime DESC
LIMIT 50
```

```dataview
LIST
FROM "05-Connections"
SORT file.cday DESC
```
