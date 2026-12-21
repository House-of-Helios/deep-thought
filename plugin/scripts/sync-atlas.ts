#!/usr/bin/env node

import { readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PROJECT_TITLES, VAULT_ROOT } from "./lib/config.ts";
const apply = process.argv.includes("--apply");

const PROJECTS_KNOWLEDGE = join(VAULT_ROOT, "04-Knowledge", "projects");
const PROJECTS_ATLAS = join(VAULT_ROOT, "01-Atlas", "projects");


function titleFor(slug: string): string {
	return (
		PROJECT_TITLES[slug] ??
		slug.split("-").map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(" ")
	);
}

function overviewStub(slug: string, title: string): string {
	return `---
project: ${slug}
type: project-overview
status: active
---

# ${title}

Project overview. Atomic notes live in \`04-Knowledge/projects/${slug}/\` and surface in the table below; the healer made this overview from the folder so the project shows in the [[Projects]] hub. Write what ${title} is here.

## Atomic notes

\`\`\`dataview
TABLE WITHOUT ID file.link AS "Note", type AS "Type", distilled AS "Distilled"
FROM "04-Knowledge/projects/${slug}"
SORT distilled DESC
\`\`\`
`;
}

const slugs = existsSync(PROJECTS_KNOWLEDGE)
	? readdirSync(PROJECTS_KNOWLEDGE, { withFileTypes: true })
			.filter((e) => e.isDirectory())
			.map((e) => e.name)
	: [];

const created: string[] = [];
const present: string[] = [];

for (const slug of slugs) {
	const dir = join(PROJECTS_KNOWLEDGE, slug);
	const hasNotes = readdirSync(dir).some((f) => f.endsWith(".md") && !f.startsWith("_"));
	if (!hasNotes) continue;

	const title = titleFor(slug);
	const overviewPath = join(PROJECTS_ATLAS, `${title}.md`);
	if (existsSync(overviewPath)) {
		present.push(title);
		continue;
	}
	created.push(title);
	if (apply) writeFileSync(overviewPath, overviewStub(slug, title));
}

const tag = apply ? "" : "[dry-run] ";
if (created.length === 0) {
	console.log(`all ${present.length} project folders already have an Atlas overview — nothing to register`);
} else {
	for (const t of created) console.log(`${tag}registered: 01-Atlas/projects/${t}.md`);
	console.log(`${tag}summary: ${created.length} overviews created, ${present.length} already present`);
	if (!apply) console.log("re-run with --apply to write.");
}
