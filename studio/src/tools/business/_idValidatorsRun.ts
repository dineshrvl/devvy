// Run functions of id-validators.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import * as IDS from './_ids';
import { lookupHsn, type Check } from './_ids';

/** One identifier per line in, a table of results out (and a headline for a single one). */
export function checkLines(src: string, checker: string, what: string): Output {
  const fn = (IDS as unknown as Record<string, (s: string) => Check>)[checker];
  const lines = String(src ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Idle(`Enter ${what}`);
  if (lines.length > 50000) throw new Error('Check up to 50,000 lines at a time.');
  const results = lines.map((l) => ({ input: l, ...fn(l) }));
  const valid = results.filter((r) => r.valid).length;
  if (results.length === 1) {
    const r = results[0];
    return { kind: 'kv', hero: true, rows: [{ label: r.valid ? 'Valid' : 'Not valid', value: r.normalised || r.input, hint: r.detail }, { label: 'Checked', value: 'On this device: structure and check digits only. Nothing is looked up online.' }] };
  }
  return { kind: 'multi', parts: [
    { title: `Results (${valid} of ${results.length} valid)`, output: { kind: 'table', columns: ['Input', 'Valid', 'Normalised', 'Details'], rows: results.map((r) => [r.input, r.valid ? 'yes' : 'no', r.normalised, r.detail]), filename: 'checked.csv' } },
    { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Valid', value: String(valid) }, { label: 'Not valid', value: String(results.length - valid) }, { label: 'Lines checked', value: String(results.length) }] } },
  ] };
}

export function runHsnSacLookup({ input }: RunContext): Output | Promise<Output> {
  const lines = String(input.src ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Idle('Enter an HSN or SAC code, or a word');
  const rows: string[][] = [];
  for (const l of lines) {
    const hits = lookupHsn(l);
    if (!hits.length) rows.push([l, '', '', 'No match in the chapter and heading list']);
    for (const h of hits) rows.push([l, h.code, h.kind, h.name]);
  }
  return { kind: 'table', columns: ['Query', 'Code', 'Level', 'Description'], rows, filename: 'hsn-sac.csv' };
}
