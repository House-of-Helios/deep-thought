# Tools

Facts and recipes for the tools you use: the notes typed `tool-note` and the notes in `04-Knowledge/tools/`.

```dataview
TABLE WITHOUT ID file.link AS "Tool note", project AS "Project", file.mtime AS "Updated"
FROM "04-Knowledge"
WHERE type = "tool-note" OR contains(file.folder, "tools")
SORT file.mtime DESC
```
