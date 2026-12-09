import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { openFile, saveFileAs, type FileType } from '~/platform/files';
import { screenStart, useScreenState } from '~/state/screenState';
import { cn } from '~/lib/util';
import { fillRow, readTable, type Row } from '~/tools/_shared/rows';
import {
  buildCertificates, certificateZip, cleanFields, CSS_FONT, fitSize, FONT_CHOICES, newField, readBackground, SAMPLE_CERT_CSV, sampleBackground, starterFields,
  type Align, type Background, type CertField,
} from './_certificate';

const BG_TYPE: FileType = { description: 'Picture or PDF', extensions: ['png', 'jpg', 'jpeg', 'webp', 'pdf'], mime: 'image/png' };
const DATA_TYPE: FileType = { description: 'Data file', extensions: ['csv', 'tsv', 'txt', 'xlsx', 'xlsm', 'xls', 'ods', 'json'], mime: 'text/csv' };
const ZIP_TYPE: FileType = { description: 'Zip archive', extensions: ['zip'], mime: 'application/zip' };
const PDF_TYPE: FileType = { description: 'PDF', extensions: ['pdf'], mime: 'application/pdf' };
/** Backgrounds up to this size are kept when the tab is saved to a collection. */
const KEEP_BG = 1.5 * 1024 * 1024;
const KEEP_ROWS = 2000;

const toB64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** The size the PDF will use for this text (shrunk to its longest line), measured with the browser's fonts. */
function previewSize(text: string, f: CertField, pageWidth: number): number {
  if (measureCtx === undefined) { try { measureCtx = document.createElement('canvas').getContext('2d'); } catch { measureCtx = null; } }
  const ctx = measureCtx;
  if (!ctx || !text) return f.size;
  const css = CSS_FONT[f.font] ?? CSS_FONT.helvetica;
  return fitSize((s) => { ctx.font = `${css.style} ${css.weight} ${s}px ${css.family}`; return ctx.measureText(text).width; }, f.size, f.maxWidth * pageWidth);
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border-b border-line p-3">
      <div className="mb-2 flex items-center gap-2"><span className="text-xs font-medium text-fg">{title}</span><span className="ml-auto flex items-center gap-1">{right}</span></div>
      {children}
    </section>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block min-w-0"><div className="mb-1 text-2xs text-fg-muted">{label}</div>{children}</label>;
}

interface Start { fields: CertField[]; pattern: string; rows: Row[]; columns: string[]; dataName: string; bg: Background | null; selected: string }
function startState(tabId: string): Start {
  const s = screenStart(tabId);
  const base: Start = { fields: [], pattern: 'Certificate {n}', rows: [], columns: [], dataName: '', bg: null, selected: '' };
  if (!s) return base;
  const bgIn = s.bg as Record<string, unknown> | undefined;
  let bg: Background | null = null;
  if (bgIn && typeof bgIn.data === 'string' && (bgIn.kind === 'pdf' || bgIn.kind === 'image')) {
    try { bg = { kind: bgIn.kind, name: String(bgIn.name ?? 'background'), type: String(bgIn.type ?? ''), width: Number(bgIn.width) || 842, height: Number(bgIn.height) || 595, bytes: fromB64(bgIn.data) }; } catch { bg = null; }
  }
  const rows = Array.isArray(s.rows) ? (s.rows as Row[]).filter((r) => r && typeof r === 'object') : [];
  const fields = cleanFields(s.fields);
  return { fields, pattern: typeof s.pattern === 'string' ? s.pattern : base.pattern, rows, columns: Array.isArray(s.columns) ? (s.columns as unknown[]).map(String) : [],
    dataName: typeof s.dataName === 'string' ? s.dataName : '', bg, selected: fields[0]?.id ?? '' };
}

export default function CertificateView({ tabId }: ToolViewProps) {
  const [init] = useState(() => startState(tabId));
  const [bg, setBg] = useState<Background | null>(init.bg);
  const [bgUrl, setBgUrl] = useState('');
  const [bgError, setBgError] = useState('');
  const [rows, setRows] = useState<Row[]>(init.rows);
  const [columns, setColumns] = useState<string[]>(init.columns);
  const [dataName, setDataName] = useState(init.dataName);
  const [dataError, setDataError] = useState('');
  const [fields, setFields] = useState<CertField[]>(init.fields);
  const [selected, setSelected] = useState(init.selected);
  const [pattern, setPattern] = useState(init.pattern);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [width, setWidth] = useState(800);
  const [over, setOver] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);

  useScreenState(tabId, {
    fields, pattern, dataName, columns, rows: rows.length <= KEEP_ROWS ? rows : [],
    bg: bg && bg.bytes.length <= KEEP_BG ? { kind: bg.kind, name: bg.name, type: bg.type, width: bg.width, height: bg.height, data: toB64(bg.bytes) } : null,
  });

  // The background as a picture for the preview: the image itself, or the PDF's first page drawn by pdf.js.
  useEffect(() => {
    setBgUrl('');
    if (!bg) return;
    if (bg.kind === 'image') {
      const url = URL.createObjectURL(new Blob([bg.bytes as BlobPart], { type: bg.type }));
      setBgUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    let stale = false;
    void (async () => {
      try {
        const J = await import('~/tools/pdf/_pdfjs');
        const pdf = await J.openPdf(bg.bytes);
        try {
          const canvas = await J.renderPage(await pdf.getPage(1), Math.min(2, 1600 / bg.width));
          if (!stale) setBgUrl(canvas.toDataURL('image/png'));
        } finally { await J.closePdf(pdf); }
      } catch { /* the preview stays a blank page; the PDF output still uses the real background */ }
    })();
    return () => { stale = true; };
  }, [bg]);

  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (el.clientWidth) setWidth(el.clientWidth); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [bg]);

  const loadBackground = useCallback(async (file: File) => {
    setBgError('');
    try { setBg(await readBackground(file)); } catch (e) { setBgError((e as Error).message); }
  }, []);
  const loadData = useCallback(async (file: File | string, name: string) => {
    setDataError(''); setIndex(0);
    try {
      const t = await readTable(file);
      if (!t.rows.length) throw new Error('The list has no rows below the header row.');
      setRows(t.rows); setColumns(t.columns); setDataName(name);
      setFields((f) => { if (f.length) return f; const s = starterFields(t.columns); setSelected(s[0]?.id ?? ''); return s; });
    } catch (e) { setDataError((e as Error).message); }
  }, []);
  const take = useCallback((file: File) => {
    if (/\.(csv|tsv|txt|xlsx|xlsm|xls|ods|json)$/i.test(file.name)) void loadData(file, file.name);
    else void loadBackground(file);
  }, [loadData, loadBackground]);
  const sample = async () => {
    await loadBackground(await sampleBackground());
    setFields([]);
    await loadData(SAMPLE_CERT_CSV, 'sample-attendees.csv');
    setPattern('Certificate {name}');
  };

  const row = rows[Math.min(index, Math.max(0, rows.length - 1))];
  const shown = useMemo(() => fields.map((f) => {
    if (!row) return { text: f.text, error: '' };
    try { return { text: fillRow(f.text, row, index + 1), error: '' }; } catch (e) { return { text: f.text, error: (e as Error).message }; }
  }), [fields, row, index]);
  const firstError = shown.find((s) => s.error)?.error ?? '';
  const sel = fields.find((f) => f.id === selected);
  const update = (id: string, p: Partial<CertField>) => setFields((list) => list.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const scale = bg ? width / bg.width : 1;

  const drag = (e: React.PointerEvent, f: CertField) => {
    e.preventDefault();
    setSelected(f.id);
    const box = stage.current?.getBoundingClientRect();
    if (!box || !box.width) return;
    const sx = e.clientX, sy = e.clientY, ox = f.x, oy = f.y;
    const move = (ev: PointerEvent) => update(f.id, { x: Math.max(0, Math.min(1, ox + (ev.clientX - sx) / box.width)), y: Math.max(0, Math.min(1, oy + (ev.clientY - sy) / box.height)) });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const nudge = (e: React.KeyboardEvent, f: CertField) => {
    const step = e.shiftKey ? 0.02 : 0.002;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    update(f.id, { x: Math.max(0, Math.min(1, f.x + d[0])), y: Math.max(0, Math.min(1, f.y + d[1])) });
  };

  const produce = async (what: 'zip' | 'combined') => {
    if (!bg || !rows.length || !fields.length) return;
    const ctl = new AbortController();
    job.current = ctl;
    try {
      setBusy({ done: 0, total: rows.length });
      const r = await buildCertificates(bg, fields, rows, pattern, (done, total) => setBusy({ done, total }), ctl.signal);
      const base = bg.name.replace(/\.[^.]+$/, '') || 'certificates';
      const saved = what === 'zip'
        ? await saveFileAs(`${base}-certificates.zip`, await certificateZip(r), [ZIP_TYPE])
        : await saveFileAs(`${base}-all.pdf`, new Blob([r.combined as BlobPart], { type: 'application/pdf' }), [PDF_TYPE]);
      if (saved) toast.success(`${rows.length} certificate${rows.length === 1 ? '' : 's'} written to ${saved.name}`);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast.error((e as Error).message);
    } finally { setBusy(null); job.current = null; }
  };

  const insert = (col: string) => { if (sel) update(sel.id, { text: `${sel.text}${sel.text && !/\s$/.test(sel.text) ? ' ' : ''}{${col}}` }); };
  const ready = !!bg && rows.length > 0 && fields.length > 0 && !busy && !firstError;

  return (
    <div className={cn('flex h-full min-h-0 flex-col md:flex-row', over && 'ring-2 ring-inset ring-accent')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); Array.from(e.dataTransfer.files).forEach(take); }}>
      <div className="scroll-thin flex max-h-[48%] shrink-0 flex-col overflow-y-auto border-b border-line bg-panel md:max-h-none md:w-[340px] md:border-b-0 md:border-r">
        <Section title="1. Background" right={<Button variant="ghost" onClick={() => void sample()}>Sample</Button>}>
          <div className="flex items-center gap-2">
            <Button onClick={async () => { const f = await openFile([BG_TYPE]); if (f) await loadBackground(f.file); }}><Icon name="Image" size={13} />Open picture or PDF</Button>
            {bg && <span className="min-w-0 truncate text-xs text-fg-muted" title={bg.name}>{bg.name}</span>}
          </div>
          {bgError && <p className="mt-2 text-xs text-danger" role="alert">{bgError}</p>}
          <p className="mt-2 text-2xs text-fg-subtle">{bg ? `Page ${Math.round(bg.width / 72 * 25.4)} x ${Math.round(bg.height / 72 * 25.4)} mm${bg.kind === 'pdf' ? ', from the first page of the PDF' : ''}.` : 'Your certificate design without the names: a PNG or JPEG, or a PDF exported from Canva, Word or PowerPoint.'}</p>
        </Section>

        <Section title="2. List">
          <div className="flex items-center gap-2">
            <Button onClick={async () => { const f = await openFile([DATA_TYPE]); if (f) await loadData(f.file, f.file.name); }}><Icon name="Table2" size={13} />Open list (CSV, Excel)</Button>
            {dataName && <span className="min-w-0 truncate text-xs text-fg-muted" title={dataName}>{dataName}</span>}
          </div>
          {dataError && <p className="mt-2 text-xs text-danger" role="alert">{dataError}</p>}
          {columns.length > 0 && <>
            <p className="mt-2 text-2xs text-fg-subtle">{rows.length} row{rows.length === 1 ? '' : 's'}. Click a column to add it to the selected text.</p>
            <div className="mt-1.5 flex flex-wrap gap-1">{columns.map((c) => <button key={c} type="button" disabled={!sel} onClick={() => insert(c)} className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-2xs text-fg-muted hover:text-fg disabled:opacity-50">{`{${c}}`}</button>)}</div>
          </>}
        </Section>

        <Section title="3. Text on the certificate" right={<Button variant="ghost" onClick={() => { const f = newField({ text: columns[0] ? `{${columns[0]}}` : 'Text', y: 0.3, size: 20, font: 'helvetica' }); setFields((l) => [...l, f]); setSelected(f.id); }}><Icon name="Plus" size={13} />Add text</Button>}>
          {!fields.length && <p className="text-2xs text-fg-subtle">Open a list to start with its name column, or add a text.</p>}
          <div className="space-y-1">
            {fields.map((f, i) => (
              <button key={f.id} type="button" onClick={() => setSelected(f.id)} className={cn('flex w-full items-center gap-2 rounded-md border px-2 py-1 text-left text-xs', f.id === selected ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted hover:text-fg')}>
                <span className="font-mono text-2xs text-fg-subtle">{i + 1}</span><span className="min-w-0 flex-1 truncate">{f.text || '(empty)'}</span>
              </button>
            ))}
          </div>
          {sel && (
            <div className="mt-3 space-y-2" data-testid="field-editor">
              <Field label="Text ({column} is filled from the list)"><TextInput aria-label="Text" value={sel.text} onChange={(e) => update(sel.id, { text: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Font"><Select value={sel.font} onChange={(v) => update(sel.id, { font: v })} choices={FONT_CHOICES} /></Field>
                <Field label="Size (pt)"><TextInput aria-label="Size" type="number" min={4} max={300} value={sel.size} onChange={(e) => update(sel.id, { size: Math.max(4, Math.min(300, Number(e.target.value) || 4)) })} /></Field>
                <Field label="Colour"><input aria-label="Colour" type="color" value={sel.color} onChange={(e) => update(sel.id, { color: e.target.value })} className="h-7 w-full cursor-pointer rounded-md border border-line bg-raised" /></Field>
                <Field label="Longest line (% of width)"><TextInput aria-label="Longest line" type="number" min={5} max={100} value={Math.round(sel.maxWidth * 100)} onChange={(e) => update(sel.id, { maxWidth: Math.max(0.05, Math.min(1, (Number(e.target.value) || 5) / 100)) })} /></Field>
                <Field label="From left (%)"><TextInput aria-label="From left" type="number" step={0.5} value={+(sel.x * 100).toFixed(1)} onChange={(e) => update(sel.id, { x: Math.max(0, Math.min(1, (Number(e.target.value) || 0) / 100)) })} /></Field>
                <Field label="From top (%)"><TextInput aria-label="From top" type="number" step={0.5} value={+(sel.y * 100).toFixed(1)} onChange={(e) => update(sel.id, { y: Math.max(0, Math.min(1, (Number(e.target.value) || 0) / 100)) })} /></Field>
              </div>
              <div className="flex items-center gap-2">
                <Segmented aria-label="Alignment" value={sel.align} onChange={(v: Align) => update(sel.id, { align: v })} items={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
                <Button variant="ghost" className="ml-auto" onClick={() => update(sel.id, { x: 0.5, align: 'center' })}>Centre on page</Button>
                <IconButton label="Remove this text" icon="Trash2" onClick={() => { setFields((l) => l.filter((f) => f.id !== sel.id)); setSelected(fields.find((f) => f.id !== sel.id)?.id ?? ''); }} />
              </div>
              <p className="text-2xs text-fg-subtle">Drag the text on the preview, or select it and use the arrow keys (Shift for bigger steps). Text longer than its line is made smaller to fit.</p>
            </div>
          )}
        </Section>

        <Section title="4. Make the certificates">
          <div className="space-y-2">
            <Field label="File name for each certificate ({column}, {n} for the row number)"><TextInput aria-label="File name pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} /></Field>
            {firstError && <p className="text-xs text-danger" role="alert">{firstError}</p>}
            <div className="grid grid-cols-2 gap-1.5">
              <Button variant="primary" disabled={!ready} onClick={() => void produce('zip')}>ZIP: one PDF each + all</Button>
              <Button disabled={!ready} onClick={() => void produce('combined')}>One PDF with all</Button>
            </div>
            {busy && <div className="flex items-center gap-2 text-xs text-fg-muted" role="status"><div className="h-1 flex-1 overflow-hidden rounded bg-raised"><div className="h-full bg-accent transition-all" style={{ width: `${(busy.done / Math.max(1, busy.total)) * 100}%` }} /></div>{busy.done}/{busy.total}<Button variant="ghost" onClick={() => job.current?.abort()}>Cancel</Button></div>}
            <p className="text-2xs text-fg-subtle">Made on this device. The ZIP holds one PDF per row in a certificates folder and one PDF with every certificate, ready to print.</p>
          </div>
        </Section>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title="Preview" right={<>
          {rows.length > 0 && <Badge>{dataName || 'list'}</Badge>}
          <IconButton label="Previous row" icon="ChevronLeft" disabled={index <= 0} onClick={() => setIndex((i) => Math.max(0, i - 1))} />
          <span className="px-1 text-xs tabular-nums text-fg-muted">{rows.length ? `${Math.min(index, rows.length - 1) + 1} of ${rows.length}` : '0 of 0'}</span>
          <IconButton label="Next row" icon="ChevronRight" disabled={index >= rows.length - 1} onClick={() => setIndex((i) => Math.min(rows.length - 1, i + 1))} />
        </>} />
        <div className="scroll-thin relative min-h-0 flex-1 overflow-auto bg-canvas p-4">
          {!bg ? (
            <div className="absolute inset-0"><Empty icon="Award" title="Certificate generator" hint="Open your certificate design (a picture or PDF) and a list of names, then drag the text into place. Each row makes one certificate."><Button onClick={() => void sample()}>Try the sample</Button></Empty></div>
          ) : (
            <div ref={stage} data-testid="stage" className="relative mx-auto w-full max-w-[1100px] select-none overflow-hidden bg-white shadow-sm ring-1 ring-line" style={{ aspectRatio: `${bg.width} / ${bg.height}` }}
              onPointerDown={(e) => { if (e.target === e.currentTarget) setSelected(''); }}>
              {bgUrl && <img src={bgUrl} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />}
              {fields.map((f, i) => {
                const css = CSS_FONT[f.font] ?? CSS_FONT.helvetica;
                const tx = f.align === 'center' ? '-50%' : f.align === 'right' ? '-100%' : '0';
                return (
                  <div key={f.id} role="button" tabIndex={0} aria-label={`Text ${i + 1}: ${shown[i]?.text}`} data-field={f.id}
                    onPointerDown={(e) => drag(e, f)} onKeyDown={(e) => nudge(e, f)} onFocus={() => setSelected(f.id)}
                    className={cn('absolute cursor-move whitespace-nowrap leading-none outline-none', f.id === selected ? 'ring-1 ring-accent ring-offset-1' : 'hover:ring-1 hover:ring-accent/50')}
                    style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, transform: `translate(${tx}, -80%)`, fontFamily: css.family, fontWeight: css.weight, fontStyle: css.style,
                      fontSize: `${previewSize(shown[i]?.text ?? '', f, bg.width) * scale}px`, color: f.color }}>
                    {shown[i]?.text || ' '}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
