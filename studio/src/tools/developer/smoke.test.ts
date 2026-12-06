import { describe, expect, it } from 'vitest';
import { allTools } from '~/core/registry';
import { withDefaults } from '~/core/runner';
import partition from '../../../catalogue/partition.json';
import type { Output } from '~/core/types';

const slugs = new Set((partition as Record<string, string[]>)['developer-a']);
const modes = allTools().flatMap((t) => (t.modes ?? []).filter((m) => slugs.has(m.id)).map((m) => ({ tool: t, mode: m })));

const check = (o: Output): void => {
  if (o.kind === 'code') expect(o.value.length).toBeGreaterThan(0);
  else if (o.kind === 'kv') expect(o.rows.length).toBeGreaterThan(0);
  else if (o.kind === 'table') { expect(o.rows.length).toBeGreaterThan(0); for (const r of o.rows) expect(r.length).toBe(o.columns.length); }
  else if (o.kind === 'multi') { expect(o.parts.length).toBeGreaterThan(0); check(o.parts[0].output); }
};

describe('every mode gives a result from its sample and default options', () => {
  for (const { mode } of modes) {
    const inputs = mode.inputs ?? [];
    if (inputs.some((i) => i.kind === 'file' && !inputs.some((c) => c.kind === 'code'))) continue;
    it(mode.id, async () => {
      const input = Object.fromEntries(inputs.filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample?: string }).sample ?? '']));
      const out = await mode.run({ input, opt: withDefaults(mode), files: {}, api: {} as any, signal: new AbortController().signal });
      check(out);
    });
  }
  it('has unique option ids and a sample on every first code input', () => {
    for (const { mode } of modes) {
      const ids = (mode.options ?? []).map((o) => o.id);
      expect(new Set(ids).size, mode.id).toBe(ids.length);
      const first = (mode.inputs ?? []).find((i) => i.kind === 'code') as { sample?: string } | undefined;
      if (first) expect(first.sample, mode.id).toBeTruthy();
    }
  });
});
