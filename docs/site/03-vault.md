# The vault

The vault is a folder of plain markdown. Claude writes it; you can read and edit every file.

![The vault's folders](img/diagram-vault.svg)

## A note

A note holds one claim, and its title is the claim:

```
04-Knowledge/projects/shop/the checkout button must debounce because a quick second click charges twice.md
```

```
---
project: shop
type: observation
---

The checkout button must debounce submits: the payment server charges a quick second click as a new order, and refunds take days. See [[payment server treats every POST as a new order]].
```

The capture holds only `project:` and the claim. The healer adds `type:` and the link later.

## Types

| Type | What it holds |
|---|---|
| observation | something noticed |
| pattern | one principle seen in two places |
| question | something not yet known |
| number | a measured value |
| decision | a commitment and its reason |
| experiment | a test and what would count as success |
| learning | a lesson that proved itself |
| tool-note | a fact or recipe for a tool |

A playbook in `00-Wisdom/` has type `wisdom`.

## Journals and bundles

At the end of real work, the `deep-thought:session` skill writes a journal to `06-Sessions/`: what happened, the notes it made, what is still open. A journal holds no links. Every seven journals, the healer closes a bundle in `06-Sessions/_bundles/` with one paragraph that tells the week.

## Your pages

`00-Home/About me.md` and `00-Home/Voice.md` are yours. Claude reads them before it writes anything someone else will read. Change them whenever you change.

Next: [The healer](04-healer.md).
