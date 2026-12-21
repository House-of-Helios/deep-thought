# Recall and search

A note is only worth writing if the next session reads it. Deep Thought hands it over in two ways.

![What a session is handed at start](img/diagram-recall.svg)

## At the start of every session

When a session starts in a folder under your projects, Deep Thought tells it:

- where to capture, with this project's folder already named;
- the playbooks that fit this project, then the general ones it has consulted least;
- this project's recent notes (all of them while the project is small);
- the notes that hold across projects;
- a warning, if the healer has not run for three days.

## On demand

The plugin brings a search server that finds notes by meaning, not by word. Ask Claude what the vault knows about a problem, and it uses `search_notes`. The server embeds each new or changed note with a small model on your machine (17 MB, downloaded once), every 30 minutes.

## Gates

A few notes are gates: a setup fact that the next session would get wrong without it. For those, Claude also writes a one-line pointer in Claude Code's own auto-memory, the one store that loads word for word into the next session.

Next: [Updates and thanks](06-updates.md).
