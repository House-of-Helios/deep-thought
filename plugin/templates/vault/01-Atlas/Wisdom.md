# Wisdom

Playbooks in `00-Wisdom/`: a method distilled from three or more notes. Each names when it applies (`trigger:`), and each new session sees the ones that fit its project.

```dataview
TABLE WITHOUT ID file.link AS "Playbook", trigger AS "When", last_revised AS "Revised"
FROM "00-Wisdom"
WHERE status = "active"
SORT last_revised DESC
```
