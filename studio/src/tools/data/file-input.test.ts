/** Every CSV mode gives the same result for a dropped file as for the same text, and waits quietly with no input. */
import { describe, expect, it } from 'vitest';
import type { Output, RunContext } from '~/core/types';
import { Idle } from '~/core/types';
import csvTools from './csv';
import statistics from './statistics';
import { CSV_SAMPLE } from './_csv';

const defaults = (mode: NonNullable<typeof csvTools.modes>[number]) => Object.fromEntries((mode.options ?? []).map((o) => [o.id, (o as { default?: unknown }).default]));
const ctx = (mode: NonNullable<typeof csvTools.modes>[number], input: Record<string, string>, files: Record<string, File[]>): RunContext =>
  ({ input, files, opt: defaults(mode), api: {} as any, signal: new AbortController().signal });
const blobText = async (o: Output): Promise<unknown> => (o.kind === 'files' ? Promise.all(o.files.map((f) => f.blob.text())) : o.kind === 'multi' ? Promise.all(o.parts.map((p) => blobText(p.output))) : o);

describe('csv modes with a file', () => {
  for (const mode of csvTools.modes!) {
    const code = mode.inputs!.find((i) => i.kind === 'code') as { id: string; sample?: string };
    if (!mode.inputs!.some((i) => i.kind === 'file')) continue;
    // csv-join reads two files (fileA, fileB), not one: join.test.ts covers its file inputs.
    if (mode.id === 'csv-join') continue;
    it(mode.id, async () => {
      const sample = code.sample ?? CSV_SAMPLE;
      const fromText = await mode.run(ctx(mode, { [code.id]: sample }, {}));
      const fromFile = await mode.run(ctx(mode, {}, { file: [new File([sample], 'data.csv', { type: 'text/csv' })] }));
      expect(await blobText(fromFile)).toEqual(await blobText(fromText));
      await expect(Promise.resolve().then(() => mode.run(ctx(mode, {}, {})))).rejects.toBeInstanceOf(Idle);
    });
  }
  it('covers the modes that read CSV', () => {
    expect(csvTools.modes!.filter((m) => m.inputs!.some((i) => i.kind === 'file')).map((m) => m.id).sort()).toEqual(
      csvTools.modes!.map((m) => m.id).filter((id) => id !== 'json-to-csv').sort());
  });
  it('reports present and missing cells, and counts what a fill run filled', async () => {
    const mode = csvTools.modes!.find((m) => m.id === 'csv-missing')!;
    const table = (o: Output, title: string) => { if (o.kind !== 'multi') throw new Error('expected tabs'); const p = o.parts.find((x) => x.title === title)!.output; if (p.kind !== 'table' && p.kind !== 'kv') throw new Error('expected a table'); return p as any; };
    const report = table(await mode.run(ctx(mode, { src: CSV_SAMPLE }, {})), 'By column');
    expect(report.columns).toEqual(['Column', 'Missing', 'Share', 'Present']);
    expect(report.rows.find((r: unknown[]) => r[0] === 'salary')).toEqual(['salary', 1, '12.5%', 7]);
    const c = ctx(mode, { src: CSV_SAMPLE }, {});
    c.opt.action = 'fill'; c.opt.cols = 'salary';
    const out = await mode.run(c);
    const filled = table(out, 'By column');
    expect(filled.columns).toEqual(['Column', 'Missing', 'Share', 'Present', 'Filled by this run']);
    expect(filled.rows.find((r: unknown[]) => r[0] === 'salary')).toEqual(['salary', 1, '12.5%', 7, 1]);
    expect(filled.rows.find((r: unknown[]) => r[0] === 'email')).toEqual(['email', 1, '12.5%', 7, 0]);
    expect(table(out, 'Summary').rows[0]).toMatchObject({ label: 'Cells filled by this run', value: '1' });
  });
  it('offers very large results as a file', async () => {
    // CSV to TSV is the delimiter converter set to tabs.
    const mode = csvTools.modes!.find((m) => m.id === 'csv-delimiter-converter')!;
    const big = `a,b\n${'some text,1234567890\n'.repeat(90_000)}`;
    const c = ctx(mode, { src: big }, {});
    const out = await mode.run({ ...c, opt: { ...c.opt, to: 'tab' } });
    expect(out.kind).toBe('files');
    if (out.kind === 'files') { expect(out.files[0].filename).toBe('data.tsv'); expect(out.files[0].blob.size).toBeGreaterThan(1_500_000); }
  });
});

describe('statistics modes', () => {
  for (const mode of statistics.modes!) {
    it(mode.id, async () => {
      const out = await mode.run(ctx(mode, { src: '12, 15, 11, 18, 22, 15, 19, 25, 15, 30, 14, 17' }, {}));
      expect(out.kind).toBe('multi');
    });
  }
  it('reports a confidence interval and a frequency table', async () => {
    const mode = statistics.modes![0];
    const out = await mode.run(ctx(mode, { src: '2 4 4 4 5 5 7 9' }, {}));
    if (out.kind !== 'multi') throw new Error('expected tabs');
    const summary = out.parts[0].output;
    if (summary.kind !== 'kv') throw new Error('expected rows');
    expect(summary.rows.find((r) => /confidence interval/.test(r.label))!.value).toBe('3.2125 to 6.7875');
    expect(out.parts.map((p) => p.title)).toEqual(['Summary', 'Sorted values', 'Frequency']);
  });
});
