import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import type { Output, Tool } from '~/core/types';
import css from './css-generators';
import colour from './colour';
import type_ from './typography';
import svg from './svg';

it('covers every slug in the pack', () => {
  const missing = (partition as Record<string, string[]>)['design'].filter((s) => !findEntry(s));
  expect(missing).toEqual([]);
});

// Modes that draw on a canvas or need a file cannot run under jsdom.
const SKIP = new Set(['image-palette', 'color-extractor', 'font-inspector', 'text-favicon', 'svg-to-png', 'image-to-svg']);
const flat = (o: Output): Output[] => (o.kind === 'multi' ? o.parts.flatMap((p) => flat(p.output)) : [o]);

for (const tool of [css, colour, type_, svg] as Tool[]) for (const mode of tool.modes ?? []) {
  if (SKIP.has(mode.id)) continue;
  it(`${mode.id} gives a result from its defaults`, async () => {
    const input: Record<string, string> = {};
    for (const i of mode.inputs ?? []) if (i.kind === 'code') input[i.id] = i.sample ?? '';
    const r = await runMode(mode, { input, opt: {}, files: {} }, [], {} as any, new AbortController().signal);
    expect(r.error).toBeUndefined();
    expect(r.idle).toBeUndefined();
    for (const o of flat(r.output!)) {
      if (o.kind === 'code') expect(o.value.length).toBeGreaterThan(0);
      if (o.kind === 'html') { expect(o.html).toContain('<!doctype html>'); expect(o.html).not.toContain('undefined'); }
      if (o.kind === 'kv') expect(o.rows.length).toBeGreaterThan(0);
      if (o.kind === 'table') expect(o.rows.length).toBeGreaterThan(0);
    }
  });
}
