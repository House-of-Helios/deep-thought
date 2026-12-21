# The healer

The healer keeps the vault in shape. It is five small jobs, and each job decides for itself whether there is work.

![The healer's five jobs](img/diagram-healer.svg)

## The jobs

| Job | What it does | Calls Claude |
|---|---|---|
| tend | Files stray notes, keeps the state, registers new projects, collapses broken-up links, saves the vault to git. | no |
| enrich | Gives each bare note a type and one true link. Up to eight notes a run. | yes |
| bundle | Closes seven journals into a bundle with a paragraph about the week. | yes, when one is due |
| synthesize | Finds the project with the most notes and the fewest playbooks, and drafts up to two playbooks. | yes |
| deep | Links lone notes, counts broken links, and retires a note that another note says better. | yes |

tend, enrich and bundle work while a Claude session is open under your projects folder. synthesize and deep work once a day, in an hour when no session is busy, or after three days regardless.

## When it runs

Setup can schedule it with your system's own scheduler: launchd on macOS, a systemd user timer on Linux (cron where there is no systemd), Task Scheduler on Windows. The scheduler wakes it every hour; a job with nothing to do says so in one line and spends nothing.

To see it, run it by hand, or read its log, use the `deep-thought:heal` skill. Every run leaves one line in `_Claude/jobs.log`.

## What it costs

The jobs that call Claude spend your own Claude usage. On a large, busy vault, expect from a few hundred thousand to about one and a half million tokens a day, most of them cache reads. A small vault spends far less. If you would rather not, leave it unscheduled and run it by hand when you like.

Next: [Recall and search](05-recall.md).
