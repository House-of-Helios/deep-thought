# Projects

What you are building. Each project keeps its notes in `04-Knowledge/projects/<project>/`, and the healer adds an overview for each new project to `01-Atlas/projects/`.

```dataview
TABLE WITHOUT ID file.link AS "Project", status AS "Status", file.mtime AS "Updated"
FROM "01-Atlas/projects"
SORT file.mtime DESC
```
