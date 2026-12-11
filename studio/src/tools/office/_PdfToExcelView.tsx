import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, download, formatBytes } from '~/lib/util';
import { openFile, FILE_TYPES } from '~/platform/files';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, ReopenNote, str, useScreenStart } from '~/tools/_shared/screenSave';
import { zipFiles } from './_ooxml';
import { baseName } from './_excel';
import { pageList, pageTable, tablesToCsv, tablesToXlsx, type Piece } from './_pdfTables';

type Pdf = import('~/tools/pdf/_pdfjs').PDFDocumentProxy;
interface PageData { items: Piece[]; width: number; height: number }
interface Loaded { name: string; size: number; pdf: Pdf; pages: number }
const SCALE = 1.4;

const guidesOf = (v: unknown): Record<number, number[]> => (isRec(v) ? Object.fromEntries(Object.entries(v).filter(([k, g]) => /^\d+$/.test(k) && Array.isArray(g) && g.every((n) => typeof n === 'number'))) as Record<number, number[]> : {});

export default function PdfToExcelView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The PDF is not saved: the page and the column guides drawn by hand come back when the same file is opened again.
  const resume = useRef(s0 && fileNames(s0.file)[0] ? { name: fileNames(s0.file)[0], page: numIn(s0.page, 1, 1e5, 1), manual: guidesOf(s0.manual), range: str(s0.range, '', 500) } : null);
  const [doc, setDoc] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Record<number, PageData>>({});
  const [manual, setManual] = useState<Record<number, number[]>>({});
  const [sameForAll, setSameForAll] = useState(() => s0?.sameForAll === true);
  const [tableOnly, setTableOnly] = useState(() => s0?.tableOnly !== false);
  const [joinWrapped, setJoinWrapped] = useState(() => s0?.joinWrapped === true);
  const [detectTypes, setDetectTypes] = useState(() => s0?.detectTypes !== false);
  const [combine, setCombine] = useState(() => s0?.combine === true);
  const [range, setRange] = useState('');
  const [over, setOver] = useState(false);
  const [image, setImage] = useState<{ page: number; url: string } | null>(null);
  const cache = useRef<Record<number, PageData>>({});
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number } | null>(null);
  const r0 = resume.current;
  useScreenState(tabId, { sameForAll, tableOnly, joinWrapped, detectTypes, combine,
    ...(doc ? { file: doc.name, page, manual, range } : r0 ? { file: r0.name, page: r0.page, manual: r0.manual, range: r0.range } : {}) });

  const load = useCallback(async (file: File) => {
    setBusy('Opening...'); setProblem('');
    try {
      const P = await import('~/tools/pdf/_pdfjs');
      const pdf = await P.openPdf(file);
      cache.current = {};
      const back = resume.current?.name === file.name ? resume.current : null;
      resume.current = null;
      setData({}); setManual(back?.manual ?? {}); setPage(back ? Math.min(back.page, pdf.numPages) : 1); setImage(null); setRange(back?.range ?? '');
      setDoc((old) => { if (old) void P.closePdf(old.pdf); return { name: file.name, size: file.size, pdf, pages: pdf.numPages }; });
    } catch (e) { setProblem((e as Error).message); }
    finally { setBusy(''); }
  }, []);
  const open = async () => { const f = await openFile([FILE_TYPES.pdf]); if (f) await load(f.file); };
  useEffect(() => () => { if (doc) void import('~/tools/pdf/_pdfjs').then((P) => P.closePdf(doc.pdf)); }, [doc]);

  const readPage = useCallback(async (n: number): Promise<PageData> => {
    if (cache.current[n]) return cache.current[n];
    const P = await import('~/tools/pdf/_pdfjs');
    const r = await P.pageItems(await doc!.pdf.getPage(n));
    const d: PageData = { items: r.items.filter((i) => !i.angle).map((i) => ({ str: i.str, x: i.x, y: i.y, width: i.width, height: i.height })), width: r.width, height: r.height };
    cache.current[n] = d;
    return d;
  }, [doc]);

  // Text positions and a picture of the current page.
  useEffect(() => {
    if (!doc) return;
    let stale = false;
    void (async () => {
      try {
        const d = await readPage(page);
        if (!stale) setData((all) => ({ ...all, [page]: d }));
      } catch (e) { if (!stale) setProblem((e as Error).message); }
      try {
        const P = await import('~/tools/pdf/_pdfjs');
        const canvas = await P.renderPage(await doc.pdf.getPage(page), SCALE);
        if (!stale) setImage({ page, url: canvas.toDataURL('image/png') });
      } catch { if (!stale) setImage(null); /* no canvas here: the guides are still drawn over a blank page */ }
    })();
    return () => { stale = true; };
  }, [doc, page, readPage]);

  const current = data[page];
  const guidesFor = useCallback((n: number): number[] | undefined => manual[n] ?? (sameForAll ? manual[page] ?? undefined : undefined), [manual, sameForAll, page]);
  const table = useMemo(() => (current ? pageTable(current.items, { guides: guidesFor(page), tableRowsOnly: tableOnly, joinWrapped }) : null), [current, guidesFor, page, tableOnly, joinWrapped]);
  const guides = table?.guides ?? [];
  const setGuides = (g: number[]) => setManual((m) => ({ ...m, [page]: [...g].sort((a, b) => a - b) }));

  const xOf = (e: { clientX: number }) => { const el = stage.current!; const r = el.getBoundingClientRect(); return Math.max(0, Math.min(current!.width, ((e.clientX - r.left) / (r.width || 1)) * current!.width)); };
  const onStageClick = (e: React.MouseEvent) => { if (!current || drag.current || (e.target as HTMLElement).dataset.guide) return; setGuides([...guides, Math.round(xOf(e) * 10) / 10]); };
  const onMove = (e: React.PointerEvent) => { if (!drag.current || !current) return; const g = [...guides]; g[drag.current.index] = Math.round(xOf(e) * 10) / 10; setManual((m) => ({ ...m, [page]: g })); };
  const endDrag = () => { if (drag.current) { drag.current = null; setGuides(guides); } };
  const nudge = (i: number, d: number) => { const g = [...guides]; g[i] = Math.max(0, Math.min(current!.width, g[i] + d)); setGuides(g); };

  const collect = async () => {
    const list = pageList(range, doc!.pages);
    const out: { page: number; rows: string[][] }[] = [];
    for (const n of list) {
      setBusy(`Reading page ${n} of ${doc!.pages}...`);
      const d = await readPage(n);
      out.push({ page: n, rows: pageTable(d.items, { guides: guidesFor(n), tableRowsOnly: tableOnly, joinWrapped }).rows });
    }
    return out;
  };
  const exportAs = async (kind: 'xlsx' | 'csv') => {
    if (!doc) return;
    try {
      const pages = await collect();
      setBusy('Writing...');
      const base = baseName(doc.name);
      if (kind === 'xlsx') download(await tablesToXlsx(pages, { combine, detectTypes, pageColumn: combine && pages.length > 1 }), `${base}.xlsx`);
      else {
        const files = await tablesToCsv(pages, { combine, pageColumn: combine && pages.length > 1 });
        if (files.length === 1) download(files[0].blob, `${base}.csv`);
        else download(await zipFiles(files.map((f) => ({ blob: f.blob, filename: `${base}-${f.filename}` }))), `${base}-csv.zip`);
      }
      const rows = pages.reduce((a, p) => a + p.rows.length, 0);
      toast.success(`${rows.toLocaleString()} rows from ${pages.length} ${pages.length === 1 ? 'page' : 'pages'} exported`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(''); }
  };

  const drop = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) void load(f); } };

  if (!doc) {
    return (
      <div className={cn('flex h-full flex-col items-center justify-center', over && 'bg-accent/5')} {...drop}>
        <Empty icon="Table" title={busy || 'Open a PDF to pull its tables into Excel'} hint="Works on PDFs that contain real text. Columns are detected from the white space between them and can be adjusted by hand. The file stays on this device.">
          {r0 && <ReopenNote names={[r0.name]} />}
          <Button variant="primary" onClick={open} disabled={!!busy}><Icon name="FolderOpen" size={14} />Open a PDF</Button>
        </Empty>
        {problem && <div role="alert" className="mt-3 max-w-md rounded-lg border border-danger/40 bg-danger/5 px-3 py-2 text-xs text-danger">{problem}</div>}
      </div>
    );
  }
  const isManual = !!guidesFor(page);
  const toggle = (label: string, checked: boolean, onChange: (v: boolean) => void, title?: string) => <label title={title} className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-fg-muted">{label}<Switch checked={checked} onChange={onChange} /></label>;

  return (
    <div className={cn('flex h-full min-h-0 flex-col text-xs', over && 'ring-2 ring-inset ring-accent')} {...drop}>
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-2 py-1">
        <Button onClick={open} disabled={!!busy}><Icon name="FolderOpen" size={13} />Open</Button>
        <span className="min-w-0 max-w-[16rem] truncate font-medium text-fg" title={doc.name}>{doc.name}</span>
        <span className="text-fg-subtle">{formatBytes(doc.size)}</span>
        <div className="flex items-center gap-1">
          <IconButton label="Previous page" icon="ChevronLeft" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} />
          <span className="tabular-nums text-fg" aria-live="polite">Page {page} of {doc.pages}</span>
          <IconButton label="Next page" icon="ChevronRight" disabled={page >= doc.pages} onClick={() => setPage((p) => p + 1)} />
        </div>
        {toggle('Table rows only', tableOnly, setTableOnly, 'Leave out lines that fill only one column, such as titles and paragraphs')}
        {toggle('Join wrapped lines', joinWrapped, setJoinWrapped, 'A line whose first column is empty is added to the row above')}
        {toggle('Detect numbers and dates', detectTypes, setDetectTypes)}
        {toggle('All pages on one sheet', combine, setCombine)}
        <label className="flex items-center gap-1.5 text-fg-muted">Pages<TextInput aria-label="Pages to export" placeholder="all" value={range} onChange={(e) => setRange(e.target.value)} className="h-7 w-24" /></label>
        <div className="ml-auto flex items-center gap-1.5">
          {busy && <span className="text-fg-subtle" aria-live="polite">{busy}</span>}
          <Button variant="primary" disabled={!!busy} onClick={() => exportAs('xlsx')}><Icon name="Download" size={13} />Export XLSX</Button>
          <Button disabled={!!busy} onClick={() => exportAs('csv')}>Export CSV</Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col border-r border-line">
          <PaneHead title="Page and column guides" right={<>
            <span className="mr-2 text-fg-subtle">{guides.length + 1} columns · {isManual ? 'set by hand' : 'detected'}</span>
            {toggle('Use on every page', sameForAll, (v) => { setSameForAll(v); if (v && !manual[page]) setGuides(guides); })}
            <Button variant="ghost" disabled={!manual[page]} onClick={() => setManual((m) => { const n = { ...m }; delete n[page]; return n; })}>Reset to detected</Button>
            <Button variant="ghost" disabled={!guides.length} onClick={() => setGuides([])}>Remove all</Button>
          </>} />
          <div className="scroll-thin min-h-0 flex-1 overflow-auto bg-canvas p-3">
            {current && (
              <div ref={stage} data-testid="guide-stage" onClick={onStageClick} onPointerMove={onMove} onPointerUp={endDrag} onPointerLeave={endDrag}
                className="relative mx-auto cursor-crosshair select-none bg-white shadow" style={{ width: current.width * SCALE, height: current.height * SCALE }}>
                {image?.page === page && <img src={image.url} alt={`Page ${page}`} draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />}
                {guides.map((g, i) => (
                  <div key={i} data-guide="1" role="slider" tabIndex={0} aria-label={`Column guide ${i + 1}`} aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={Math.round(current.width)} aria-valuenow={Math.round(g)}
                    title="Drag to move. Double-click or press Delete to remove. Arrow keys nudge."
                    onPointerDown={(e) => { drag.current = { index: i }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); e.stopPropagation(); }}
                    onDoubleClick={(e) => { e.stopPropagation(); setGuides(guides.filter((_, k) => k !== i)); }}
                    onKeyDown={(e) => { if (e.key === 'ArrowLeft') { nudge(i, e.shiftKey ? -10 : -1); e.preventDefault(); } else if (e.key === 'ArrowRight') { nudge(i, e.shiftKey ? 10 : 1); e.preventDefault(); } else if (e.key === 'Delete' || e.key === 'Backspace') { setGuides(guides.filter((_, k) => k !== i)); e.preventDefault(); } }}
                    className="absolute top-0 z-10 h-full w-[9px] -translate-x-1/2 cursor-col-resize outline-none after:absolute after:left-1/2 after:top-0 after:h-full after:w-px after:bg-accent focus:after:w-[3px] hover:after:w-[3px]"
                    style={{ left: g * SCALE }} />
                ))}
              </div>
            )}
          </div>
          <div className="shrink-0 border-t border-line px-2 py-1 text-fg-subtle">Click the page to add a column guide. Drag a guide to move it; double-click it to remove it.</div>
        </div>
        <div className="flex w-[44%] min-w-[280px] flex-col">
          <PaneHead title={`Table on page ${page}`} right={<span className="text-fg-subtle">{table ? `${table.rows.length} rows · ${table.rows[0]?.length ?? 0} columns` : ''}</span>} />
          <div className="scroll-thin min-h-0 flex-1 overflow-auto">
            {table && table.rows.length ? (
              <table className="w-max min-w-full border-collapse" aria-label="Detected table">
                <tbody>
                  {table.rows.slice(0, 300).map((r, i) => (<tr key={i} className={i === 0 ? 'bg-raised font-medium' : ''}>{r.map((c, k) => <td key={k} className="max-w-[18rem] truncate border-b border-r border-line px-1.5 py-0.5 text-fg" title={c}>{c}</td>)}</tr>))}
                </tbody>
              </table>
            ) : <Empty icon="Table" title={current ? 'No table rows on this page' : 'Reading the page...'} hint={current ? (current.items.length ? 'Turn off "Table rows only" to keep every line, or add column guides on the page.' : 'This page has no text. A scanned page needs OCR first (PDF tools, OCR).') : undefined} />}
          </div>
          {table && table.rows.length > 300 && <div className="shrink-0 border-t border-line px-2 py-1 text-fg-subtle">Showing the first 300 rows. The export has all {table.rows.length}.</div>}
        </div>
      </div>
    </div>
  );
}
