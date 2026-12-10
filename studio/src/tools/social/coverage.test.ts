import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import text from './social-text';
import images from './social-images';
import { ENTRY_STARTS, PRESETS, presetForEntry } from './_compose';

const slugs = (partition as Record<string, string[]>)['social'];

it('covers every slug in the pack', () => {
  expect(slugs.filter((s) => !findEntry(s))).toEqual([]);
});

it('opens each image alias on its own size', () => {
  const aliases = images.aliases!.map((a) => a.id);
  for (const id of aliases) if (id !== 'social-image-resizer') expect(presetForEntry(id).id).toBe(ENTRY_STARTS[id]?.preset ?? id);
  expect(presetForEntry('youtube-banner-image')).toMatchObject({ w: 2560, h: 1440 });
  expect(presetForEntry('instagram-story-image')).toMatchObject({ w: 1080, h: 1920 });
  expect(presetForEntry('x-header-image')).toMatchObject({ w: 1500, h: 500 });
  expect(presetForEntry('linkedin-banner-image')).toMatchObject({ w: 1584, h: 396 });
  expect(presetForEntry('profile-picture-maker').circle).toBe(true);
  expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
});

for (const mode of text.modes!) it(`${mode.id} gives a result from its sample`, async () => {
  const input: Record<string, string> = {};
  for (const i of mode.inputs ?? []) if (i.kind === 'code') input[i.id] = i.sample ?? '';
  const r = await runMode(mode, { input, opt: {}, files: {} }, [], {} as any, new AbortController().signal);
  expect(r.error).toBeUndefined();
  expect(r.output?.kind).toBe('multi');
  const idle = await runMode(mode, { input: { src: '  ' }, opt: {}, files: {} }, [], {} as any, new AbortController().signal);
  expect(idle.idle).toBeDefined();
});
