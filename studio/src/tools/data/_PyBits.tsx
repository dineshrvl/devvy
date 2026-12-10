/**
 * Pieces shared by DataFrame Studio and SQL on Files: the one-time download prompt for Python and its
 * packages, a result shown as Database Studio's grid (paging, sorting, copy, export) or as a chart
 * (CSV Chart's option builder), and stdout, stderr and errors.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { Button, Icon, Select } from '~/components/ui';
import { useStore } from '~/state/store';
import { formatBytes } from '~/lib/util';
import { buildChartOption, guessColumns, type ChartType } from './_chart';
import { cellText, type ResultSet } from './_dbModel';
import { DbResults } from './_DbResults';
import type { Offer, PyAnswer, PyValue } from './_pyRuntime';

export function asResultSet(v: Extract<PyValue, { kind: 'table' }>, statement: string, ms = 0): ResultSet {
  return {
    kind: 'rows', columns: v.columns.map((name, i) => ({ name, type: v.dtypes[i] ?? '' })), rows: v.rows, rowCount: v.rows.length,
    truncated: v.truncated, affected: null, statement, ms,
    notice: v.truncated ? `Showing the first ${v.rows.length.toLocaleString()} of ${v.total.toLocaleString()} rows. Export the DataFrame to get every row.` : '',
  };
}

export function DownloadPrompt({ offer, progress, onDownload, onCancel }: {
  offer: Offer; progress: { done: number; total: number } | null; onDownload: () => void; onCancel?: () => void;
}) {
  const share = progress && progress.total ? Math.min(1, progress.done / progress.total) : 0;
  return (
    <div className="rounded-lg border border-accent/40 bg-accent/5 p-3 text-xs" role="region" aria-label="Download needed" data-testid="py-download">
      <div className="mb-1 flex items-center gap-2 text-[13px] font-medium"><Icon name="Download" size={14} className="text-accent" />
        {offer.runtime === 'web' ? `Download ${offer.title} once (about ${formatBytes(offer.bytes)})` : `Download ${offer.title} for the engine (about ${formatBytes(offer.bytes)})`}
      </div>
      {offer.unavailable ? <p className="text-danger">{offer.unavailable}</p> : <p className="text-fg-muted">{offer.detail}</p>}
      {progress ? (
        <div className="mt-2">
          <div className="h-1.5 rounded bg-hover" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-label="Download progress"><div className="h-1.5 rounded bg-accent transition-all" style={{ width: `${Math.max(2, share * 100)}%` }} /></div>
          <div className="mt-1 text-fg-muted">{progress.total ? `${formatBytes(progress.done)} of ${formatBytes(progress.total)}` : 'Starting...'}{share >= 1 ? ', starting Python...' : ''}</div>
        </div>
      ) : !offer.unavailable && (
        <div className="mt-2 flex gap-2"><Button onClick={onDownload}><Icon name="Download" size={13} />Download</Button>{onCancel && <Button onClick={onCancel}>Not now</Button>}</div>
      )}
    </div>
  );
}

const CHARTS: { value: ChartType; label: string }[] = [
  { value: 'bar', label: 'Bar' }, { value: 'line', label: 'Line' }, { value: 'area', label: 'Area' }, { value: 'scatter', label: 'Scatter' },
  { value: 'pie', label: 'Pie' }, { value: 'histogram', label: 'Histogram' },
];

export function ResultChart({ r }: { r: ResultSet }) {
  const theme = useStore((s) => s.theme);
  const table = useMemo(() => ({ columns: r.columns.map((c) => c.name), rows: r.rows.map((row) => row.map(cellText)) }), [r]);
  const guess = useMemo(() => guessColumns(table), [table]);
  const [type, setType] = useState<ChartType>('bar');
  const [x, setX] = useState(guess.x);
  const [y, setY] = useState(guess.ys[0] ?? -1);
  const host = useRef<HTMLDivElement>(null);
  const option = useMemo(() => {
    try { return buildChartOption(table, { type, x, ys: y >= 0 ? [y] : [], aggregate: 'sum', dark: theme === 'dark', limit: type === 'pie' ? 12 : undefined }); } catch { return null; }
  }, [table, type, x, y, theme]);
  useEffect(() => {
    if (!host.current) return undefined;
    const c = echarts.init(host.current, undefined, { renderer: 'canvas' });
    if (option) c.setOption(option, true);
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(host.current);
    return () => { ro.disconnect(); c.dispose(); };
  }, [option]);
  const cols = r.columns.map((c, i) => ({ value: String(i), label: c.name }));
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-2 text-xs">
        <Select aria-label="Chart type" value={type} onChange={(v) => setType(v as ChartType)} choices={CHARTS} />
        <span className="text-fg-muted">X</span><Select aria-label="X column" value={String(x)} onChange={(v) => setX(Number(v))} choices={cols} />
        <span className="text-fg-muted">Y</span><Select aria-label="Y column" value={String(y)} onChange={(v) => setY(Number(v))} choices={[{ value: '-1', label: 'Count rows' }, ...cols]} />
        {r.truncated && <span className="text-fg-subtle">first {r.rows.length.toLocaleString()} rows</span>}
      </div>
      <div ref={host} className="min-h-[240px] flex-1" role="img" aria-label="Chart of the result" />
    </div>
  );
}

/** A cell's or a query's answer: printed output, the error, and the result as a grid, a chart or text. */
export function AnswerView({ answer, statement, fileBase, height = 320 }: { answer: PyAnswer; statement: string; fileBase: string; height?: number }) {
  const [view, setView] = useState<'table' | 'chart'>('table');
  const r = answer.result;
  const rs = useMemo(() => (r.kind === 'table' ? asResultSet(r, statement, answer.durationMs ?? 0) : null), [r, statement, answer.durationMs]);
  return (
    <div className="flex flex-col gap-1" data-testid="py-answer">
      {answer.stdout && <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-raised px-2 py-1 font-mono text-[11.5px] scroll-thin" aria-label="Printed output">{answer.stdout}</pre>}
      {answer.stderr && <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-warn/10 px-2 py-1 font-mono text-[11.5px] scroll-thin" aria-label="Warnings">{answer.stderr}</pre>}
      {!answer.ok && answer.error && <pre role="alert" className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border border-danger/30 bg-danger/10 px-2 py-1 font-mono text-[11.5px] text-fg scroll-thin">{answer.error}</pre>}
      {r.kind === 'text' && <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-raised px-2 py-1 font-mono text-[11.5px] scroll-thin" aria-label="Result">{r.text}</pre>}
      {rs && (
        <div className="overflow-hidden rounded border border-line">
          <div className="flex h-7 items-center gap-1 border-b border-line bg-panel px-1.5 text-xs">
            {(['table', 'chart'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`h-5 rounded px-2 ${view === v ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover'}`}>{v === 'table' ? 'Table' : 'Chart'}</button>
            ))}
            <span className="ml-auto text-fg-subtle">{(answer.result as { total: number }).total.toLocaleString()} rows × {rs.columns.length} columns</span>
          </div>
          <div style={{ height }} className="flex min-h-0 flex-col">
            {view === 'table' ? <DbResults results={[rs]} kind="duckdb" running={false} fileBase={fileBase} /> : <ResultChart r={rs} />}
          </div>
        </div>
      )}
    </div>
  );
}
