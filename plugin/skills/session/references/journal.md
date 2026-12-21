# The session journal

A journal turns a session into something a later session can read cold. The session ends. The journal and the notes stay.

## Steps
1. Look back over the session. Find the decisions (with reasons), things learned, open questions, measured numbers, patterns and experiments with results.
2. Each item that matters should already be a note in `04-Knowledge/projects/<project>/`. Write any that are missing. Do not pad.
3. Write `06-Sessions/YYYY-MM-DD-<slug>.md`.

## Shape
```yaml
---
date: YYYY-MM-DD
project: <project or cross-cutting>
type: session
atomic_notes_written: <count>
consulted_wisdom:
  - <playbook title, plain text>
---
```
Body, in the voice set in `00-Home/Voice.md`:
- `# <a short claim about what the session achieved>`
- `## What happened`: two to four short paragraphs. What you worked on, what changed, what you tried.
- `## Notes from this session`: each note title in backticks. No wikilinks.
- `## Open threads`: questions and things to return to.
- `## Source`: the working folder and key paths, if useful.

## consulted_wisdom
List each `00-Wisdom/` playbook you read and used. Use plain titles. The deep job copies them into each playbook's `last_consulted:`. If you used none, leave the key out. Never invent one.

## Quality
- A reader with no memory of today can follow it.
- It is an interpretation, not a transcript.
- Only what happened. No typos fixed, no side trips, no ideas the user rejected.
- Do not edit a project's `_Plans/` files. If the session made a plan, write a note and use `deep-thought:synthesize` (plan mode).
- Report at the end: the journal path, how many notes you wrote and where, and what you chose not to capture.
