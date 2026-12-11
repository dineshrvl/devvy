import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Switch, TextInput } from '~/components/ui';
import { cn, copyText, formatBytes } from '~/lib/util';
import { openFile, FILE_TYPES } from '~/platform/files';
import { useStore } from '~/state/store';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, ReopenNote, str, useScreenStart } from '~/tools/_shared/screenSave';
import { formatCell, loadXlsx, readBook, type WorkBook, type XLSXT } from './_excel';
import { colLetter } from './_excelData';
import { arrangeRows, findCells, inspectCell, MAX_COLS, sheetView, type SheetView } from './_excelView';

const ROW_H = 24, GUTTER = 52;
const TYPES = [{ ...FILE_TYPES.excelAny, extensions: ['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'csv', 'tsv', 'tab', 'txt'] }];
interface Loaded { name: string; size: number; wb: WorkBook; X: XLSXT }

interface Place { sheet: string; filters: Record<number, string>; sort: { col: number; dir: 'asc' | 'desc' } | null; sel: { r: number; c: number } | null; query: string; top: number }
function savedPlace(s: Record<string, unknown>): Place {
  const filters = isRec(s.filters) ? Object.fromEntries(Object.entries(s.filters).filter(([k, v]) => /^\d+$/.test(k) && typeof v === 'string')) as Record<number, string> : {};
  const so = isRec(s.sort) && typeof s.sort.col === 'number' && (s.sort.dir === 'asc' || s.sort.dir === 'desc') ? { col: s.sort.col, dir: s.sort.dir as 'asc' | 'desc' } : null;
  const sel = isRec(s.sel) && typeof s.sel.r === 'number' && typeof s.sel.c === 'number' ? { r: s.sel.r, c: s.sel.c } : null;
  return { sheet: str(s.sheet, '', 300), filters, sort: so, sel, query: str(s.query, '', 500), top: numIn(s.top, 0, 1e9, 0) };
}

export default function ExcelViewerView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The workbook is not saved: opening the same file again goes back to the same sheet, filters and place.
  const resume = useRef(s0 && fileNames(s0.file)[0] ? { name: fileNames(s0.file)[0], ...savedPlace(s0) } : null);
  const [doc, setDoc] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sheet, setSheet] = useState('');
  const [header, setHeader] = useState(() => s0?.header !== false);
  const [filters, setFilters] = useState<Record<number, string>>({});
  const [showFilters, setShowFilters] = useState(() => s0?.showFilters === true);
  const [sort, setSort] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [sel, setSel] = useState<{ r: number; c: number } | null>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 600 });
  const [over, setOver] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const r0 = resume.current;
  useScreenState(tabId, { header, showFilters, ...(doc ? { file: doc.name, sheet, filters, sort, sel, query, top: scroll.top } : r0 ? { file: r0.name, sheet: r0.sheet, filters: r0.filters, sort: r0.sort, sel: r0.sel, query: r0.query, top: r0.top } : {}) });
  const [scrollTo, setScrollTo] = useState(0);
  useEffect(() => { if (scrollTo && box.current) { box.current.scrollTop = scrollTo; setScrollTo(0); } }, [scrollTo, doc]);

  const load = useCallback(async (file: File) => {
    setBusy(true); setProblem('');
    try {
      const X = await loadXlsx();
      const wb = await readBook(X, file);
      if (!wb.SheetNames.length) throw new Error('This workbook has no sheets.');
      setDoc({ name: file.name, size: file.size, wb, X });
      const first = wb.SheetNames.find((_, i) => !wb.Workbook?.Sheets?.[i]?.Hidden) ?? wb.SheetNames[0];
      const back = resume.current?.name === file.name && wb.SheetNames.includes(resume.current.sheet) ? resume.current : null;
      resume.current = null;
      if (back) { setSheet(back.sheet); setFilters(back.filters); setSort(back.sort); setSel(back.sel); setQuery(back.query); setHit(0); setScrollTo(back.top); }
      else { setSheet(first); setFilters({}); setSort(null); setSel(null); setQuery(''); setHit(0); }
    } catch (e) { setProblem((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  const open = async () => { const f = await openFile(TYPES); if (f) await load(f.file); };

  const view: SheetView | null = useMemo(() => (doc && sheet ? sheetView(doc.X, doc.wb, sheet) : null), [doc, sheet]);
  const rows = useMemo(() => (doc && view ? arrangeRows(doc.X, view, { header, filters, sort }) : []), [doc, view, header, filters, sort]);
  const hits = useMemo(() => (doc && view ? findCells(doc.X, view, rows, query) : []), [doc, view, rows, query]);
  const hitSet = useMemo(() => new Set(hits.map((h) => `${h.r}:${h.c}`)), [hits]);

  const pick = (name: string) => { setSheet(name); setFilters({}); setSort(null); setSel(null); setHit(0); if (box.current) { box.current.scrollTop = 0; box.current.scrollLeft = 0; } };
  const reveal = useCallback((r: number, c: number) => {
    setSel({ r, c });
    const el = box.current;
    if (!el || !view) return;
    const at = rows.indexOf(r);
    if (at < 0) return;
    const top = at * ROW_H, head = ROW_H * (1 + (header ? 1 : 0) + (showFilters ? 1 : 0));
    if (top < el.scrollTop || top + ROW_H > el.scrollTop + el.clientHeight - head) el.scrollTop = Math.max(0, top - el.clientHeight / 3);
    const left = view.widths.slice(0, c).reduce((a, b) => a + b, 0);
    if (left < el.scrollLeft || left + view.widths[c] > el.scrollLeft + el.clientWidth - GUTTER) el.scrollLeft = Math.max(0, left - 80);
  }, [rows, view, header, showFilters]);
  const step = (d: number) => { if (!hits.length) return; const n = (hit + d + hits.length) % hits.length; setHit(n); reveal(hits[n].r, hits[n].c); };
  useEffect(() => { setHit(0); if (hits.length) reveal(hits[0].r, hits[0].c); }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScroll({ top: el.scrollTop, height: el.clientHeight || 600 });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!view || !sel || (e.target as HTMLElement).tagName === 'INPUT') return;
    const at = rows.indexOf(sel.r);
    const move = (dr: number, dc: number) => { const nr = rows[Math.max(0, Math.min(rows.length - 1, at + dr))]; if (nr != null) reveal(nr, Math.max(0, Math.min(view.cols - 1, sel.c + dc))); e.preventDefault(); };
    if (e.key === 'ArrowDown') move(1, 0); else if (e.key === 'ArrowUp') move(-1, 0); else if (e.key === 'ArrowRight') move(0, 1); else if (e.key === 'ArrowLeft') move(0, -1);
    else if (e.key === 'PageDown') move(20, 0); else if (e.key === 'PageUp') move(-20, 0);
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') { void copyText(formatCell(doc!.X, view.cells[sel.r]?.[sel.c]), 'Cell copied'); e.preventDefault(); }
  };

  const drop = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) void load(f); } };

  if (!doc || !view) {
    return (
      <div className={cn('flex h-full flex-col items-center justify-center', over && 'bg-accent/5')} {...drop}>
        <Empty icon="FileSpreadsheet" title={busy ? 'Opening...' : 'Open a spreadsheet to view it'} hint="Reads .xlsx, .xlsm, .xlsb, .xls, .ods, .csv and .tsv. The file is opened read-only and stays on this device.">
          {r0 && <ReopenNote names={[r0.name]} />}
          <Button variant="primary" onClick={open} disabled={busy}><Icon name="FolderOpen" size={14} />Open a file</Button>
        </Empty>
        {problem && <div role="alert" className="mt-3 max-w-md rounded-lg border border-danger/40 bg-danger/5 px-3 py-2 text-xs text-danger">{problem}</div>}
      </div>
    );
  }

  const X = doc.X;
  const first = Math.max(0, Math.floor(scroll.top / ROW_H) - 8);
  const count = Math.ceil(scroll.height / ROW_H) + 16;
  const slice = rows.slice(first, first + count);
  const total = view.widths.reduce((a, b) => a + b, 0) + GUTTER;
  const names = Array.from({ length: view.cols }, (_, c) => (header ? formatCell(X, view.cells[0]?.[c]) : ''));
  const activeFilters = Object.values(filters).filter((v) => v.trim()).length;
  const inspected = sel ? inspectCell(X, view, sel.r, sel.c) : null;
  const allCols = view.cells.reduce((m, r) => Math.max(m, r.length), 0);
  const cellCls = 'shrink-0 truncate border-b border-r border-line px-1.5 leading-[23px]';
  const sortBy = (c: number) => setSort((s) => (!s || s.col !== c ? { col: c, dir: 'asc' } : s.dir === 'asc' ? { col: c, dir: 'desc' } : null));

  return (
    <div className={cn('flex h-full min-h-0 flex-col text-xs', over && 'ring-2 ring-inset ring-accent')} {...drop} onKeyDown={onKey}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-2">
        <Button onClick={open} disabled={busy}><Icon name="FolderOpen" size={13} />Open</Button>
        <span className="min-w-0 truncate font-medium text-fg" title={doc.name}>{doc.name}</span>
        <span className="shrink-0 text-fg-subtle">{formatBytes(doc.size)} · {doc.wb.SheetNames.length} {doc.wb.SheetNames.length === 1 ? 'sheet' : 'sheets'}</span>
        <Badge>Read-only</Badge>
        <div className="ml-auto flex items-center gap-1.5">
          <div className="relative">
            <TextInput aria-label="Search this sheet" placeholder="Search this sheet" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); }} className="h-7 w-48 pr-16" />
            {query && <span className="pointer-events-none absolute right-2 top-1.5 text-2xs text-fg-subtle" aria-live="polite">{hits.length ? `${hit + 1} of ${hits.length}${hits.length >= 5000 ? '+' : ''}` : 'no match'}</span>}
          </div>
          <IconButton label="Previous match" icon="ChevronUp" disabled={!hits.length} onClick={() => step(-1)} />
          <IconButton label="Next match" icon="ChevronDown" disabled={!hits.length} onClick={() => step(1)} />
          <IconButton label={showFilters ? 'Hide column filters' : 'Show column filters'} icon="Filter" active={showFilters || activeFilters > 0} onClick={() => setShowFilters((v) => !v)} />
          {(activeFilters > 0 || sort) && <Button variant="ghost" onClick={() => { setFilters({}); setSort(null); }}>Clear filters and sort</Button>}
          <label className="flex cursor-pointer items-center gap-1.5 text-fg-muted">Header row<Switch checked={header} onChange={setHeader} /></label>
          <Button onClick={() => { useStore.getState().openEntry('sheet-vue'); toast.message('SheetVue opened. Use Open there to choose this file for editing.'); }}><Icon name="PencilLine" size={13} />Open in SheetVue to edit</Button>
        </div>
      </div>

      <div className="flex shrink-0 items-start gap-3 border-b border-line bg-panel px-2 py-1.5" aria-label="Cell inspector">
        {inspected ? (
          <>
            <span className="mt-0.5 w-14 shrink-0 rounded bg-raised px-1.5 py-0.5 text-center font-mono text-fg">{inspected[0].value}</span>
            <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
              {inspected.slice(1).map((row) => (<div key={row.label} className="contents"><dt className="text-fg-subtle">{row.label}</dt><dd className="min-w-0 truncate font-mono text-fg" title={row.value}>{row.value}</dd></div>))}
            </dl>
            <IconButton label="Copy the value shown" icon="Copy" onClick={() => copyText(inspected[1].value, 'Cell copied')} />
          </>
        ) : <span className="py-0.5 text-fg-subtle">Click a cell to see its value, formula and number format.</span>}
      </div>

      <div ref={box} tabIndex={0} role="grid" aria-label={`Sheet ${view.name}`} aria-rowcount={view.rows} aria-colcount={view.cols}
        className="scroll-thin relative min-h-0 flex-1 overflow-auto bg-canvas font-mono outline-none" onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight || 600 })}>
        <div style={{ width: total }}>
          <div className="sticky top-0 z-20 bg-panel">
            <div className="flex" role="row">
              <div className={cn(cellCls, 'sticky left-0 z-10 bg-panel text-center text-fg-subtle')} style={{ width: GUTTER }} />
              {view.widths.map((w, c) => (
                <button key={c} type="button" role="columnheader" aria-label={`Sort by column ${colLetter(c)}`} aria-sort={sort?.col === c ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} onClick={() => sortBy(c)}
                  className={cn(cellCls, 'flex items-center justify-center gap-1 text-fg-subtle hover:bg-hover hover:text-fg', sel?.c === c && 'text-accent')} style={{ width: w }}>
                  {colLetter(c)}{sort?.col === c && <Icon name={sort.dir === 'asc' ? 'ArrowUp' : 'ArrowDown'} size={11} />}
                </button>
              ))}
            </div>
            {header && (
              <div className="flex font-sans font-semibold text-fg" role="row">
                <div className={cn(cellCls, 'sticky left-0 z-10 bg-panel text-center font-mono font-normal text-fg-subtle')} style={{ width: GUTTER }}>1</div>
                {view.widths.map((w, c) => (<div key={c} role="gridcell" title={names[c]} onClick={() => setSel({ r: 0, c })} className={cn(cellCls, 'cursor-default bg-raised', sel?.r === 0 && sel.c === c && 'outline outline-2 -outline-offset-2 outline-accent')} style={{ width: w }}>{names[c]}</div>))}
              </div>
            )}
            {showFilters && (
              <div className="flex" role="row">
                <div className={cn(cellCls, 'sticky left-0 z-10 flex items-center justify-center bg-panel text-fg-subtle')} style={{ width: GUTTER }}><Icon name="Filter" size={11} /></div>
                {view.widths.map((w, c) => (
                  <input key={c} aria-label={`Filter column ${names[c] || colLetter(c)}`} placeholder="contains" value={filters[c] ?? ''} onChange={(e) => setFilters((f) => ({ ...f, [c]: e.target.value }))}
                    className="h-6 shrink-0 border-b border-r border-line bg-canvas px-1.5 font-sans text-xs text-fg outline-none placeholder:text-fg-subtle focus:bg-raised" style={{ width: w }} />
                ))}
              </div>
            )}
          </div>
          <div style={{ height: first * ROW_H }} />
          {slice.map((r) => (
            <div key={r} className="flex" role="row" aria-rowindex={r + 1} style={{ height: ROW_H }}>
              <div className={cn(cellCls, 'sticky left-0 z-10 bg-panel text-center text-fg-subtle', sel?.r === r && 'text-accent')} style={{ width: GUTTER }}>{r + 1}</div>
              {view.widths.map((w, c) => {
                const cell = view.cells[r][c];
                const selected = sel?.r === r && sel.c === c;
                return (
                  <div key={c} role="gridcell" aria-selected={selected} onMouseDown={() => setSel({ r, c })}
                    className={cn(cellCls, 'cursor-default text-fg', cell && (cell.t === 'n' || cell.t === 'b') && 'text-right', cell?.t === 'e' && 'text-danger', cell?.f && 'italic', hitSet.has(`${r}:${c}`) && 'bg-warn/20', selected && 'outline outline-2 -outline-offset-2 outline-accent')}
                    style={{ width: w }}>{cell ? formatCell(X, cell) : ''}</div>
                );
              })}
            </div>
          ))}
          <div style={{ height: Math.max(0, rows.length - first - slice.length) * ROW_H }} />
        </div>
      </div>

      <div className="flex h-8 shrink-0 items-center gap-1 border-t border-line bg-panel px-2">
        <div className="scroll-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" role="tablist" aria-label="Sheets">
          {doc.wb.SheetNames.map((n, i) => {
            const hidden = doc.wb.Workbook?.Sheets?.[i]?.Hidden;
            return (
              <button key={n} type="button" role="tab" aria-selected={n === sheet} onClick={() => pick(n)}
                className={cn('h-6 shrink-0 rounded px-2.5 text-xs', n === sheet ? 'bg-accent/15 font-medium text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg', hidden && 'italic')}>
                {n}{hidden ? ' (hidden)' : ''}
              </button>
            );
          })}
        </div>
        <span className="shrink-0 text-fg-subtle" aria-live="polite">
          {rows.length.toLocaleString()} of {Math.max(0, view.rows - (header ? 1 : 0)).toLocaleString()} rows · {view.cols} columns{allCols > MAX_COLS ? ` (first ${MAX_COLS} of ${allCols} shown)` : ''} · {view.formulas.toLocaleString()} formulas{view.merges ? ` · ${view.merges} merged ranges` : ''}
        </span>
      </div>
    </div>
  );
}
