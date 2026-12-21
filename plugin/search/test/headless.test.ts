import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listNotes, loadHeadless, mergeSources, noteText, parseExclusions, saveHeadless, staleNotes } from '../src/headless-index.ts';
import type { SmartSource } from '../src/types.ts';

const M = 'TaylorAI/bge-micro-v2';
const src = (path: string, importedMtime: number): SmartSource =>
  ({ path, last_import: { mtime: importedMtime }, embeddings: { [M]: { vec: [1, 0] } }, blocks: { '#h': [1, 2] } }) as unknown as SmartSource;

test('listNotes_skips_dot_folders_and_node_modules', () => {
  const v = mkdtempSync(join(tmpdir(), 'dt-headless-'));
  for (const d of ['04-Knowledge/p', '.smart-env', '.claude/mcp/node_modules/x', 'node_modules']) mkdirSync(join(v, d), { recursive: true });
  for (const f of ['04-Knowledge/p/a.md', 'top.md', '.smart-env/x.md', '.claude/mcp/node_modules/x/r.md', 'node_modules/n.md', '04-Knowledge/p/data.txt']) writeFileSync(join(v, f), 'x');
  assert.deepEqual([...listNotes(v).keys()].sort(), ['04-Knowledge/p/a.md', 'top.md']);
});

test('a_note_is_stale_when_new_or_changed_since_its_vector', () => {
  const notes = new Map([['fresh.md', 100], ['edited.md', 300], ['new.md', 50], ['mine.md', 70], ['mine-edited.md', 90]]);
  const base = new Map([['fresh.md', src('fresh.md', 100)], ['edited.md', src('edited.md', 200)]]);
  const headless = { 'mine.md': { mtime: 70, vec: [0, 1] }, 'mine-edited.md': { mtime: 80, vec: [0, 1] } };
  assert.deepEqual(staleNotes(notes, headless, base, M).sort(), ['edited.md', 'mine-edited.md', 'new.md']);
});

test('noteText_is_title_then_body_without_frontmatter', () => {
  assert.equal(noteText('04-Knowledge/p/A claim.md', '---\ntype: learning\n---\nThe body.\n'), 'A claim\n\nThe body.');
  assert.equal(noteText('x.md', 'no frontmatter'), 'x\n\nno frontmatter');
  assert.equal(noteText('x.md', '---\ntype: learning\n---'), 'x\n\n', 'closing fence at end of file');
  assert.equal(noteText('x.md', '----\nnot fm\n---\nrest'), 'x\n\n----\nnot fm\n---\nrest', 'a rule is not frontmatter');
});

test('listNotes_gives_whole_ms_mtimes_and_honours_the_plugin_exclusions', () => {
  const v = mkdtempSync(join(tmpdir(), 'dt-headless-'));
  mkdirSync(join(v, 'skip/deep'), { recursive: true });
  for (const f of ['a.md', 'Untitled 2.md', 'skip/deep/b.md', 'an untitled idea.md']) writeFileSync(join(v, f), 'x');
  const ex = parseExclusions({ smart_sources: { file_exclusions: 'Untitled', folder_exclusions: 'skip/' } });
  const notes = listNotes(v, ex);
  assert.deepEqual([...notes.keys()].sort(), ['a.md', 'an untitled idea.md']);
  for (const m of notes.values()) assert.equal(m, Math.floor(m));
});

test('headless_vectors_of_another_model_are_thrown_away', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'dt-headless-')), 'headless.json');
  saveHeadless(f, { 'a.md': { mtime: 1, vec: [1] } }, M);
  assert.deepEqual(Object.keys(loadHeadless(f, M)), ['a.md']);
  assert.deepEqual(loadHeadless(f, 'other/model'), {});
});

test('merge_lays_headless_over_base_and_drops_notes_that_are_gone', () => {
  const base = new Map([['kept.md', src('kept.md', 1)], ['replaced.md', src('replaced.md', 1)], ['deleted.md', src('deleted.md', 1)]]);
  const alive = new Map([['kept.md', 1], ['replaced.md', 2], ['new.md', 3]]);
  const m = mergeSources(base, { 'replaced.md': { mtime: 2, vec: [0, 1] }, 'new.md': { mtime: 3, vec: [1, 1] } }, alive, M);
  assert.deepEqual([...m.keys()].sort(), ['kept.md', 'new.md', 'replaced.md']);
  assert.deepEqual(m.get('replaced.md')!.embeddings[M].vec, [0, 1]);
  assert.deepEqual(m.get('replaced.md')!.blocks, { '#h': [1, 2] }, 'keeps the plugin blocks it had');
  assert.deepEqual(m.get('new.md')!.blocks, {});
});

test('readNoteContent_reads_only_md_notes_inside_the_vault', async () => {
  const { SmartConnectionsLoader } = await import('../src/smart-connections-loader.ts');
  const root = mkdtempSync(join(tmpdir(), 'dt-read-'));
  const v = join(root, 'vault');
  mkdirSync(join(v, 'n'), { recursive: true });
  writeFileSync(join(v, 'n', 'a.md'), 'note');
  writeFileSync(join(root, 'secret.md'), 'outside');
  writeFileSync(join(v, 'n', 'data.json'), '{}');
  const l = new SmartConnectionsLoader(v);
  assert.equal(l.readNoteContent('n/a.md'), 'note');
  assert.throws(() => l.readNoteContent('../secret.md'), /Not a note in the vault/);
  assert.throws(() => l.readNoteContent(join(root, 'secret.md')), /Not a note in the vault/);
  assert.throws(() => l.readNoteContent('n/data.json'), /Not a note in the vault/);
});
