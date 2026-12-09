// Run functions of id-checker.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { checkCard, checkId, ID_TYPES, maskKeep } from '~/tools/_shared/ids';
import { Redactor } from '~/tools/text/_redact';

const lines = (ctx: RunContext) => {
  const list = (ctx.input.src ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!list.length) throw new Idle();
  return list;
};
const yes = (b: boolean) => (b ? 'Yes' : 'No');

export function runCardNumberChecker(ctx: RunContext): Output | Promise<Output> {
  const rows = lines(ctx).map((l) => {
    const c = checkCard(l);
    return [ctx.opt.full ? l : c.masked, c.network, c.digits.length, yes(c.luhn), yes(c.valid), c.problem ?? ''];
  });
  const valid = rows.filter((r) => r[4] === 'Yes').length;
  return { kind: 'multi', parts: [
    { title: `Cards (${fmt(valid)} of ${fmt(rows.length)} valid)`, output: { kind: 'table', columns: ['Number', 'Network', 'Digits', 'Luhn', 'Valid', 'Problem'], rows, filename: 'cards-checked.csv' } },
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'Valid', value: `${fmt(valid)} of ${fmt(rows.length)}` }] } },
  ] };
}

export function runNationalIdChecker(ctx: RunContext): Output | Promise<Output> {
  const want = String(ctx.opt.type || 'auto');
  const rows: (string | number)[][] = [];
  let valid = 0;
  for (const l of lines(ctx)) {
    const found = checkId(l, want);
    const shown = (keep: [number, number]) => (ctx.opt.full ? l : maskKeep(l, keep[0], keep[1]));
    if (found.some((m) => m.valid)) valid++;
    if (!found.length) { rows.push([ctx.opt.full ? l : maskKeep(l, 0, 2), '', '', 'No', 'Not a valid number in any supported format.']); continue; }
    for (const m of found) rows.push([shown(m.type.keep), m.type.country, m.type.name, yes(m.valid), m.valid ? (m.type.checksum ? 'Check digit verified' : 'Format only: no published check digit') : m.problem ?? '']);
  }
  return { kind: 'multi', parts: [
    { title: `Results (${fmt(valid)} valid)`, output: { kind: 'table', columns: ['Number', 'Country', 'ID type', 'Valid', 'Detail'], rows, filename: 'ids-checked.csv' } },
    { title: 'Formats', output: { kind: 'table', columns: ['Country', 'ID type', 'Check digit', 'Example', 'Rule and source'], rows: ID_TYPES.map((t) => [t.country, t.name, t.checksum ? 'Yes' : 'Format only', t.example, t.source]) } },
  ] };
}

export async function runMaskAccountNumbers(ctx: RunContext): Promise<Output> {
  const o = ctx.opt;
  const [keepFirst, keepLast] = o.preset === 'pci' ? [6, 4] : o.preset === 'last2' ? [0, 2] : o.preset === 'none' ? [0, 0] : o.preset === 'custom' ? [Number(o.keepFirst ?? 0), Number(o.keepLast ?? 4)] : [0, 4];
  const opts = { cards: o.cards !== false, ibans: o.ibans !== false, ids: o.ids ?? 'all', numbers: !!o.numbers, style: 'keep' as const, keepFirst, keepLast, maskChar: o.maskChar || 'X' };
  const f = ctx.files.file?.[0];
  let r: Redactor, out: Output;
  if (f) {
    const { redactFile } = await import('~/tools/text/_redact');
    const res = await redactFile(f, opts, { signal: ctx.signal });
    r = res.redactor;
    out = { kind: 'files', files: [{ blob: new Blob(res.parts, { type: 'text/plain;charset=utf-8' }), filename: f.name.replace(/(\.[^.]+)?$/, '-masked$1') }] };
  } else {
    const s = ctx.input.src ?? '';
    if (!s.trim()) throw new Idle();
    r = new Redactor(opts);
    out = { kind: 'code', value: r.run(s), filename: 'masked.txt' };
  }
  return { kind: 'multi', parts: [
    { title: `Masked (${fmt(r.total)})`, output: out },
    { title: 'Found', output: { kind: 'table', columns: ['Line', 'What', 'Masked as'], rows: r.findings.map((x) => [x.line, x.name, x.replacement]) } },
  ] };
}
