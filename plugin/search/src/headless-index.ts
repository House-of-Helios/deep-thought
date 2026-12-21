import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { SmartSource } from './types.ts';

export type HeadlessEntry = { mtime: number; vec: number[] };
export type Headless = Record<string, HeadlessEntry>;
type HeadlessFile = { model: string; notes: Headless };

export type Exclusions = { files: string[]; folders: string[] };

export function parseExclusions(cfg: { smart_sources?: { file_exclusions?: string; folder_exclusions?: string } } | null): Exclusions {
  const list = (s?: string) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return { files: list(cfg?.smart_sources?.file_exclusions), folders: list(cfg?.smart_sources?.folder_exclusions).map((f) => f.replace(/\/+$/, '')) };
}

const MAX_CHARS = 2000;

export function listNotes(vault: string, ex: Exclusions = { files: [], folders: [] }): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (dir: string, rel: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const abs = join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!ex.folders.some((f) => r === f || r.startsWith(`${f}/`))) walk(abs, r);
      } else if (e.isFile() && e.name.endsWith('.md') && !ex.files.some((f) => e.name.startsWith(f))) {
        try {
          out.set(r, Math.floor(statSync(abs).mtimeMs));
        } catch {
        }
      }
    }
  };
  walk(vault, '');
  return out;
}

export function staleNotes(notes: Map<string, number>, headless: Headless, base: Map<string, SmartSource>, modelKey: string): string[] {
  const out: string[] = [];
  for (const [rel, mtime] of notes) {
    const h = headless[rel];
    if (h) {
      if (h.mtime !== mtime) out.push(rel);
      continue;
    }
    const b = base.get(rel);
    const read = b?.last_import?.mtime ?? 0;
    if (!(b?.embeddings?.[modelKey]?.vec?.length && read >= mtime)) out.push(rel);
  }
  return out;
}

export function noteText(rel: string, content: string): string {
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
  return `${basename(rel, '.md')}\n\n${body.trim()}`.slice(0, MAX_CHARS);
}

export function loadHeadless(file: string, modelKey: string): Headless {
  if (!existsSync(file)) return {};
  try {
    const f = JSON.parse(readFileSync(file, 'utf-8')) as Partial<HeadlessFile>;
    if (f.model === modelKey && f.notes) return f.notes;
    console.error(`headless: ${file} holds another model's vectors (or an old layout); rebuilding`);
  } catch {
    console.error(`headless: ${file} unreadable; rebuilding`);
  }
  return {};
}

export function saveHeadless(file: string, h: Headless, modelKey: string): void {
  const tmp = `${file}.tmp`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(tmp, JSON.stringify({ model: modelKey, notes: h } satisfies HeadlessFile));
  renameSync(tmp, file);
}

export function mergeSources(base: Map<string, SmartSource>, headless: Headless, alive: Map<string, number>, modelKey: string): Map<string, SmartSource> {
  const out = new Map<string, SmartSource>();
  for (const [rel, src] of base) if (alive.has(rel) && !headless[rel]) out.set(rel, src);
  for (const [rel, h] of Object.entries(headless)) {
    if (!alive.has(rel)) continue;
    const prior = base.get(rel);
    out.set(rel, {
      ...(prior ?? ({ class_name: 'SmartSource', blocks: {} } as unknown as SmartSource)),
      path: rel,
      embeddings: { [modelKey]: { vec: h.vec, last_embed: { hash: 'headless', tokens: 0 } } },
    } as SmartSource);
  }
  return out;
}
