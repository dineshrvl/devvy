/**
 * The results of a query: one tab per result set, a paged grid with sorting (the CSV Studio grid helpers
 * in _grid.ts: type detection, sort and export), copy of a cell or a row, export to CSV, JSON or Excel,
 * and "Copy as INSERT". Errors are shown in plain words, with the statement they came from.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Empty, Icon, IconButton } from '~/components/ui';
import { cn, copyText, download, downloadText } from '~/lib/util';
import { computeView, detectTypes, exportTable, isNumeric, toggleSort, type SortKey } from './_grid';
import { asTable, cellShown, cellText, guessTable, resultJson, toInserts, type DbKind, type QueryError, type ResultSet } from './_dbModel';

export const PAGE = 100;

const fmtMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`);

function summary(r: ResultSet): string {
  if (r.kind === 'status') return r.affected != null && r.affected >= 0 ? `${r.affected.toLocaleString()} row${r.affected === 1 ? '' : 's'} affected` : 'Done';
  if (r.kind === 'text') return 'Text';
  return `${r.rowCount.toLocaleString()}${r.truncated ? '+' : ''} row${r.rowCount === 1 ? '' : 's'}`;
}

export function DbResults({ results, error, ms, notice, kind, running, fileBase }: {
  results: ResultSet[]; error?: QueryError | null; ms?: number; notice?: string; kind: DbKind; running: boolean; fileBase: string;
}) {
  const [pick, setPick] = useState(0);
  useEffect(() => { setPick(error && results.length ? results.length : 0); }, [results, error]);
  const showError = !!error && (pick >= results.length || !results.length);
  const r = results[Math.min(pick, results.length - 1)];

  if (running && !results.length) return <Empty icon="Loader" title="Running..." hint="Cancel stops the query on the server." />;
  if (!results.length && !error) return <Empty icon="Table" title="No results yet" hint="Write a query and press Run (Ctrl+Enter). Select part of the text to run only that part." />;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="db-results">
      {(results.length > 1 || (error && results.length > 0)) && (
        <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-2 [scrollbar-width:thin]" role="tablist" aria-label="Result sets">
          {results.map((x, i) => (
            <button key={i} type="button" role="tab" aria-selected={!showError && i === pick} onClick={() => setPick(i)}
              className={cn('h-6 shrink-0 rounded px-2 text-xs', !showError && i === pick ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover')}>
              {`Result ${i + 1}`} <span className="text-fg-subtle">· {summary(x)}</span>
            </button>
          ))}
          {error && <button type="button" role="tab" aria-selected={showError} onClick={() => setPick(results.length)}
            className={cn('h-6 shrink-0 rounded px-2 text-xs', showError ? 'bg-danger/10 text-danger' : 'text-danger/80 hover:bg-hover')}>Error</button>}
        </div>
      )}
      {notice && <div className="shrink-0 border-b border-line bg-info/10 px-3 py-1.5 text-xs text-fg">{notice}</div>}
      {showError ? <ErrorBox error={error!} total={ms} /> : r && <ResultView key={`${pick}:${r.statement}:${r.rowCount}`} r={r} kind={kind} fileBase={fileBase} />}
    </div>
  );
}

function ErrorBox({ error, total }: { error: QueryError; total?: number }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin" role="alert">
      <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-xs leading-relaxed">
        <div className="mb-1 flex items-center gap-2 font-medium text-danger"><Icon name="CircleAlert" size={14} />
          {error.status === 408 ? 'Time limit reached' : error.status === 499 ? 'Cancelled' : error.status === 403 ? 'Not allowed' : `Statement ${error.index + 1} failed`}
          {total != null && <span className="font-normal text-fg-subtle">after {fmtMs(total)}</span>}
        </div>
        <div className="whitespace-pre-wrap break-words text-fg">{error.message}</div>
        {error.statement && <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-canvas/60 p-2 font-mono text-[11px] text-fg-muted">{error.statement}</pre>}
        {error.index > 0 && <div className="mt-2 text-fg-muted">The {error.index} statement{error.index === 1 ? '' : 's'} before it ran; their results are in the other tabs.</div>}
      </div>
    </div>
  );
}

function ResultView({ r, kind, fileBase }: { r: ResultSet; kind: DbKind; fileBase: string }) {
  const table = useMemo(() => asTable(r), [r]);
  const infos = useMemo(() => detectTypes(table, 500), [table]);
  const [sort, setSort] = useState<SortKey[]>([]);
  const [page, setPage] = useState(0);
  const [cell, setCell] = useState<{ row: number; col: number } | null>(null);
  const [menu, setMenu] = useState(false);
  const order = useMemo(() => computeView(table, { sort, infos }), [table, sort, infos]);
  const pages = Math.max(1, Math.ceil(order.length / PAGE));
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [menu]);

  if (r.kind === 'status') {
    return (
      <div className="flex flex-1 flex-col gap-2 p-4 text-xs">
        <div className="flex items-center gap-2 text-[13px] font-medium"><Icon name="CircleCheck" size={15} className="text-accent" />{summary(r)}<span className="font-normal text-fg-subtle">{fmtMs(r.ms)}</span></div>
        {r.notice && <div className="text-fg-muted">{r.notice}</div>}
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-raised p-2 font-mono text-[11px] text-fg-muted">{r.statement}</pre>
      </div>
    );
  }
  if (r.kind === 'text') {
    const text = r.rows.map((row) => row.map(cellText).join('\t')).join('\n');
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-2 text-xs text-fg-muted">
          <span>{fmtMs(r.ms)}</span>{r.notice && <span className="min-w-0 truncate">{r.notice}</span>}
          <div className="ml-auto"><IconButton label="Copy" icon="Copy" onClick={() => copyText(text)} /></div>
        </div>
        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[11.5px] scroll-thin">{text}</pre>
      </div>
    );
  }

  const start = page * PAGE;
  const shown = Array.from(order.slice(start, start + PAGE));
  const rowAt = (pos: number) => r.rows[order[pos]];
  const doExport = async (fmt: 'csv' | 'json' | 'xlsx') => {
    setMenu(false);
    if (fmt === 'json') { downloadText(resultJson({ ...r, rows: Array.from(order, (i) => r.rows[i]) }), `${fileBase}.json`, 'application/json'); return; }
    download(await exportTable(fmt, table, order, { infos }), `${fileBase}.${fmt}`);
  };
  const inserts = (rows: unknown[][]) => copyText(toInserts(r, guessTable(r.statement), kind, rows), `${rows.length.toLocaleString()} INSERT statement${rows.length === 1 ? '' : 's'} copied`);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line px-2 text-xs">
        <span className="shrink-0 font-medium" data-testid="db-rowcount">{summary(r)}</span>
        <span className="shrink-0 text-fg-subtle">{fmtMs(r.ms)}</span>
        {r.truncated && <Badge tone="warn">limited</Badge>}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {cell && <>
            <IconButton label="Copy cell" icon="Copy" onClick={() => copyText(cellText(rowAt(cell.row)?.[cell.col]), 'Cell copied')} />
            <IconButton label="Copy row" icon="Rows3" onClick={() => copyText(table.columns.map((c, i) => `${c}\t${cellText(rowAt(cell.row)?.[i])}`).join('\n'), 'Row copied')} />
            <IconButton label="Copy row as INSERT" icon="FileCode" onClick={() => inserts([rowAt(cell.row)])} />
          </>}
          <div className="relative" ref={menuRef}>
            <Button aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)} disabled={!r.rows.length}><Icon name="Download" size={13} />Export</Button>
            {menu && (
              <div role="menu" className="absolute right-0 top-8 z-40 w-48 rounded-lg border border-line bg-raised p-1 shadow-pop">
                {([['csv', 'CSV file'], ['json', 'JSON file'], ['xlsx', 'Excel workbook']] as const).map(([f, label]) => (
                  <button key={f} type="button" role="menuitem" onClick={() => void doExport(f)} className="flex h-7 w-full items-center rounded-md px-2 text-left text-xs hover:bg-hover">{label}</button>
                ))}
                <button type="button" role="menuitem" onClick={() => { setMenu(false); copyText(table.columns.join('\t') + '\n' + Array.from(order, (i) => table.rows[i].join('\t')).join('\n'), 'Rows copied; paste into a spreadsheet'); }}
                  className="flex h-7 w-full items-center rounded-md px-2 text-left text-xs hover:bg-hover">Copy as tab-separated</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(false); void inserts(Array.from(order, (i) => r.rows[i])); }}
                  className="flex h-7 w-full items-center rounded-md px-2 text-left text-xs hover:bg-hover">Copy as INSERT statements</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {r.notice && <div className="shrink-0 border-b border-line bg-warn/10 px-3 py-1 text-[11.5px] text-fg">{r.notice}</div>}
      {!r.columns.length ? <Empty icon="Table" title="No columns" /> : (
        <div className="min-h-0 flex-1 overflow-auto scroll-thin">
          <table className="w-max min-w-full border-collapse font-mono text-[11.5px]" aria-label="Result rows">
            <thead className="sticky top-0 z-10 bg-panel">
              <tr>
                <th className="w-10 border-b border-r border-line px-1.5 text-right font-normal text-fg-subtle">#</th>
                {r.columns.map((c, i) => {
                  const s = sort.findIndex((k) => k.col === i);
                  return (
                    <th key={i} className="max-w-[320px] border-b border-r border-line p-0 text-left font-medium">
                      <button type="button" title={`${c.name}${c.type ? ` (${c.type})` : ''}. Click to sort, Shift+click to add.`} onClick={(e) => { setSort((v) => toggleSort(v, i, e.shiftKey)); setPage(0); }}
                        className="flex h-7 w-full items-center gap-1 px-2 hover:bg-hover">
                        <span className="truncate">{c.name}</span>
                        {c.type && <span className="shrink-0 font-sans text-[10px] font-normal text-fg-subtle">{c.type.toLowerCase().slice(0, 18)}</span>}
                        {s >= 0 && <Icon name={sort[s].desc ? 'ArrowDown' : 'ArrowUp'} size={12} className="shrink-0 text-accent" />}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((ri, k) => {
                const pos = start + k;
                return (
                  <tr key={ri} className="hover:bg-hover/50">
                    <td className="border-b border-r border-line px-1.5 text-right text-fg-subtle">{pos + 1}</td>
                    {r.rows[ri].map((v, ci) => {
                      const on = cell?.row === pos && cell.col === ci;
                      return (
                        <td key={ci} onClick={() => setCell({ row: pos, col: ci })} onDoubleClick={() => copyText(cellText(v), 'Cell copied')}
                          className={cn('max-w-[320px] cursor-default truncate border-b border-r border-line px-2 py-[3px]', isNumeric(infos[ci]) && 'text-right',
                            v === null && 'italic text-fg-subtle', on && 'outline outline-1 -outline-offset-1 outline-accent bg-accent/5')}
                          title={typeof v === 'string' && v.length > 40 ? v.slice(0, 2000) : undefined}>{cellShown(v)}</td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!r.rows.length && <div className="p-4 text-xs text-fg-muted">The query returned no rows.</div>}
        </div>
      )}
      {pages > 1 && (
        <div className="flex h-8 shrink-0 items-center justify-end gap-1 border-t border-line px-2 text-xs text-fg-muted">
          <span className="mr-1">Rows {(start + 1).toLocaleString()}–{Math.min(start + PAGE, order.length).toLocaleString()} of {order.length.toLocaleString()}</span>
          <IconButton label="First page" icon="ChevronsLeft" disabled={page === 0} onClick={() => setPage(0)} />
          <IconButton label="Previous page" icon="ChevronLeft" disabled={page === 0} onClick={() => setPage(page - 1)} />
          <span>{page + 1} / {pages}</span>
          <IconButton label="Next page" icon="ChevronRight" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} />
          <IconButton label="Last page" icon="ChevronsRight" disabled={page >= pages - 1} onClick={() => setPage(pages - 1)} />
        </div>
      )}
    </div>
  );
}
