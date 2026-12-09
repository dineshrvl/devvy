// Run functions of reconcile.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { toCsv, type Table } from './_csv';
import { readSideTable, workbook } from './_sheets';
import { runMatchJob } from './_match';
import { PRESETS, type PresetId, type Sheet } from './_reconcile';

async function bothSides(ctx: RunContext): Promise<{ a: Table; b: Table }> {
  const a = await readSideTable(ctx, 'a', 'fileA', String(ctx.opt.sheetA ?? ''), Number(ctx.opt.skipA ?? 0));
  const b = await readSideTable(ctx, 'b', 'fileB', String(ctx.opt.sheetB ?? ''), Number(ctx.opt.skipB ?? 0));
  if (!a || !b) throw new Idle(!a && !b ? '' : 'Add both files');
  return { a, b };
}

// ---- results -------------------------------------------------------------------------------------

const PREVIEW = 1000;
/** A sheet as a table tab. The count in the title is the sheet's rows unless `count` is given (a group spans several rows). */
const preview = (s: Sheet, title = s.name, count = s.rows.length): { title: string; output: Output } => ({
  title: s.rows.length > PREVIEW ? `${title} (${fmt(count)}, first ${fmt(PREVIEW)} rows shown)` : `${title} (${fmt(count)})`,
  output: { kind: 'table', columns: s.columns, rows: s.rows.slice(0, PREVIEW), filename: `${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv` },
});

const kv = (rows: { label: string; value: string; hint?: string }[]): Output => ({ kind: 'kv', hero: true, rows: rows.map((r) => (r.hint ? r : { label: r.label, value: r.value })) });

export async function runReconcile(ctx: RunContext, p: PresetId): Promise<Output> {
  const { a, b } = await bothSides(ctx);
  const o = ctx.opt;
  const s = (v: unknown) => String(v ?? '');
  const out = await runMatchJob({ kind: 'reconcile', job: {
    a, b, preset: p, keyMode: o.keyMode === 'exact' ? 'exact' : 'document', sumByKey: !!o.sumByKey,
    decimal: o.decimal ?? 'auto', dateOrder: o.dateOrder ?? 'auto',
    sideA: { key: s(o.keyA), amount: s(o.amountA), date: s(o.dateA), text: s(o.textA), skip: Number(o.skipA ?? 0) },
    sideB: { key: s(o.keyB), amount: s(o.amountB), date: s(o.dateB), text: s(o.textB), skip: Number(o.skipB ?? 0) },
    match: {
      tolerance: Number(o.tolerance ?? 0), tolerancePct: Number(o.tolerancePct ?? 0), window: o.useDates ? Number(o.window ?? 0) : -1, sign: o.sign ?? 'auto',
      amountDate: !!o.amountDate, manyToOne: Number(o.manyToOne ?? 0), fuzzy: Number(o.fuzzy ?? 0), suggestTolerance: Number(o.suggestTolerance ?? 0),
      accept: s(o.accept), reject: s(o.reject),
    },
    openingA: s(o.openingA), openingB: s(o.openingB),
  } }, ctx.signal);
  const sh = out.sheets;
  const ordered = [sh.matched, sh.differences, sh.suggested, sh.unmatchedA, sh.unmatchedB, ...(sh.skipped.rows.length ? [sh.skipped] : [])];
  const xlsx = await workbook(ordered, out.summary);
  const base = { bank: 'bank-reconciliation', vendor: 'statement-reconciliation', gstr2b: 'gstr-2b-reconciliation', stock: 'stock-count-reconciliation', marketplace: 'settlement-reconciliation', generic: 'reconciliation' }[p];
  const parts: { title: string; output: Output }[] = [
    { title: 'Summary', output: kv(out.summary) },
    preview(sh.matched, 'Matched', out.counts.matched),
    ...(sh.differences.rows.length || PRESETS[p].key.length ? [preview(sh.differences, p === 'stock' ? 'Variances' : 'Differences', out.counts.differences)] : []),
    preview(sh.suggested, 'Suggested to review', out.counts.pending),
    preview(sh.unmatchedA),
    preview(sh.unmatchedB),
    ...(sh.skipped.rows.length ? [preview(sh.skipped)] : []),
    { title: 'Download', output: { kind: 'files', files: [{ blob: xlsx, filename: `${base}.xlsx` }] } },
  ];
  return { kind: 'multi', parts };
}

export async function runFuzzyMatch(ctx: RunContext): Promise<Output> {
  const { a, b } = await bothSides(ctx);
  const o = ctx.opt;
  const out = await runMatchJob({ kind: 'fuzzy', job: {
    a, b, keyA: String(o.keyA ?? ''), keyB: String(o.keyB ?? ''), threshold: Number(o.threshold ?? 85), legal: o.legal !== false,
    oneToOne: o.oneToOne !== false, acceptAbove: o.acceptAbove === 100 || o.acceptAbove == null ? 101 : Number(o.acceptAbove), accept: String(o.accept ?? ''), reject: String(o.reject ?? ''),
  } }, ctx.signal);
  const sh = out.sheets;
  const xlsx = await workbook([sh.matched, sh.suggested, sh.unmatchedA, sh.unmatchedB, sh.joined], out.summary);
  return { kind: 'multi', parts: [
    { title: 'Summary', output: kv(out.summary) },
    preview(sh.suggested, 'Suggested to review', out.counts.pending),
    preview(sh.matched),
    preview(sh.unmatchedA), preview(sh.unmatchedB),
    { title: 'Download', output: { kind: 'files', files: [
      { blob: xlsx, filename: 'fuzzy-match.xlsx' },
      { blob: new Blob([toCsv(sh.joined)], { type: 'text/csv;charset=utf-8' }), filename: 'list-a-with-matches.csv' },
    ] } },
  ] };
}

export async function runFuzzyDedupe(ctx: RunContext): Promise<Output> {
  const t = await readSideTable(ctx, 'src', 'file', String(ctx.opt.sheet ?? ''));
  if (!t) throw new Idle();
  const out = await runMatchJob({ kind: 'dedupe', job: { t, column: String(ctx.opt.column ?? ''), method: ctx.opt.method ?? 'similarity', threshold: Number(ctx.opt.threshold ?? 85), legal: ctx.opt.legal !== false, reject: String(ctx.opt.reject ?? ''), replace: !!ctx.opt.replace } }, ctx.signal);
  const { clusters, rows } = out.sheets;
  const xlsx = await workbook([clusters, rows], out.summary);
  return { kind: 'multi', parts: [
    { title: 'Summary', output: kv(out.summary) },
    preview(clusters, 'Clusters', out.counts.clusters),
    preview(rows),
    { title: 'Download', output: { kind: 'files', files: [
      { blob: xlsx, filename: 'dedupe-clusters.xlsx' },
      { blob: new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), filename: 'rows-with-clusters.csv' },
    ] } },
  ] };
}
