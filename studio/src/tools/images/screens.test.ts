import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import type { Tool } from '~/core/types';
import { RETIRED_IDS } from '~/core/legacyIds';

// Loads only this folder, so it holds whatever state the other tool folders are in.
const modules = import.meta.glob<{ default: Tool }>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true });
const tools = Object.values(modules).map((m) => m.default).filter(Boolean);
const slugs = (partition as Record<string, string[]>)['images'];
const ids = tools.flatMap((t) => [...(t.modes ?? []).map((m) => m.id), ...(t.aliases ?? []).map((a) => a.id)]);

it('covers all 78 slugs, each exactly once, and nothing else', () => {
  expect(slugs).toHaveLength(78);
  // Retired slugs were folded into other screens; they still open them (see legacyIds).
  expect(slugs.filter((s) => !ids.includes(s) && !RETIRED_IDS.includes(s))).toEqual([]);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  // Aliases of screens added after the catalogue was partitioned.
  expect(ids.filter((id) => !slugs.includes(id)).sort()).toEqual(['caption-meme', 'freeform-collage', 'gif-meme-maker', 'id-photo', 'photo-collage', 'photo-grid', 'photo-mosaic', 'visa-photo']);
});

it('keeps screen ids apart from every catalogue slug', () => {
  const all = Object.values(partition as Record<string, string[]>).flat();
  expect(tools.map((t) => t.id).filter((id) => all.includes(id))).toEqual([]);
  expect(tools.every((t) => t.category === 'images')).toBe(true);
});

it('gives every mode a name, a description, an input and valid option defaults', () => {
  for (const t of tools) for (const m of t.modes ?? []) {
    expect(m.name, m.id).toBeTruthy();
    expect(m.description, m.id).toBeTruthy();
    expect(m.inputs?.length, m.id).toBeGreaterThan(0);
    const optIds = (m.options ?? []).map((o) => o.id);
    expect(optIds.filter((id, i) => optIds.indexOf(id) !== i), m.id).toEqual([]);
    for (const o of m.options ?? []) {
      if (o.kind === 'select') expect(o.choices.map((c) => c.value), `${m.id}.${o.id}`).toContain(o.default ?? o.choices[0].value);
      if (o.kind === 'range') { expect(o.default, `${m.id}.${o.id}`).toBeGreaterThanOrEqual(o.min); expect(o.default, `${m.id}.${o.id}`).toBeLessThanOrEqual(o.max); }
    }
  }
});

it('every custom screen has a view and at least one alias', () => {
  for (const t of tools.filter((x) => !x.modes)) { expect(typeof t.view, t.id).toBe('function'); expect(t.aliases?.length, t.id).toBeGreaterThan(0); }
});

it('modes with nothing chosen go idle instead of failing', async () => {
  const { Idle } = await import('~/core/types');
  for (const t of tools) for (const m of t.modes ?? []) {
    const opt = Object.fromEntries((m.options ?? []).map((o) => [o.id, (o as any).default]));
    let thrown: unknown;
    try { await m.run({ input: {}, files: {}, opt, api: {} as any, signal: new AbortController().signal }); } catch (e) { thrown = e; }
    expect(thrown, m.id).toBeInstanceOf(Idle);
  }
});
