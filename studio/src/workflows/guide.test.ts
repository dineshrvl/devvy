/** What a first-time user is shown (#28): the starters run here, every kind of step is explained, and a run reads step by step. */
import { describe, expect, it } from 'vitest';
import { resolveIcon } from '~/components/ui';
import { runWorkflow, validate, type StepState } from './engine';
import { BLOCKS, preview, runProgress, STARTERS } from './guide';
import { fromTemplate, TEMPLATES } from './templates';
import { GROUPS } from './steps';
import { appCatalog } from './host';
import { testHost } from './test-host';
import { makeTable } from './values';

const state = (status: StepState['status'], startedAt = 0, outputs?: Record<string, unknown>): StepState => ({ status, logs: [], startedAt, outputs });

describe('first-run guide', () => {
  it('offers three starters that run on this device with their own sample data', async () => {
    expect(STARTERS).toHaveLength(3);
    for (const s of STARTERS) {
      const t = TEMPLATES.find((x) => x.id === s.id);
      expect(t, s.id).toBeTruthy();
      expect(t!.needs, `${s.id} needs nothing beyond the device`).toBeUndefined();
      const wf = fromTemplate(t!);
      expect(validate(wf, appCatalog, { env: [] }).filter((i) => i.level === 'error'), s.id).toEqual([]);
      const r = await runWorkflow(wf, { host: testHost() });
      expect(r.status, `${s.id}: ${r.error ?? ''}`).toBe('done');
      expect(Object.keys(r.outputs).length, s.id).toBeGreaterThan(0);
    }
  });

  it('explains every kind of step in one line, with an icon', () => {
    for (const g of GROUPS) {
      const b = BLOCKS[g.id];
      expect(b, g.id).toBeTruthy();
      expect(b.line.split('\n')).toHaveLength(1);
      expect(resolveIcon(b.icon), `${g.id}: ${b.icon}`).not.toBe(resolveIcon('Box'));
    }
    expect(Object.keys(BLOCKS).sort()).toEqual(GROUPS.map((g) => g.id).sort());
  });

  it('says how far a run has got, step by step', () => {
    const graph = fromTemplate(TEMPLATES.find((t) => t.id === 'emails-unique')!);
    const [a, b, c] = graph.steps;
    expect(runProgress(graph, {}, false)).toBe('');
    expect(runProgress(graph, { [a.id]: state('done'), [b.id]: state('running', 1) }, true)).toBe(`Running step 2 of 5: ${b.name}`);
    expect(runProgress(graph, { [a.id]: state('done'), [b.id]: state('done'), [c.id]: state('failed') }, false)).toBe(`Stopped at ${c.name} after 2 of 5 steps`);
    const all = Object.fromEntries(graph.steps.map((s) => [s.id, state('done')]));
    expect(runProgress(graph, all, false)).toBe('5 of 5 steps done');
  });

  it('shows a short look at each result', () => {
    expect(preview(undefined)).toBe('');
    expect(preview({ output: 'a\nb\nc' })).toBe('a b c');
    expect(preview({ output: 'x'.repeat(300) }, 20)).toHaveLength(20);
    expect(preview({ output: makeTable(['name', 'salary'], [['Ada', 1]]) })).toBe('table, 1 row: name, salary');
    expect(preview({ output: [1, 2] })).toMatch(/^2 items: /);
    expect(preview({ value: { a: 1 } })).toBe('{ "a": 1 }');
  });
});
