/** Download, Resize and Bulk create dialogs. */
import * as React from 'react';
import { toast } from 'sonner';
import { Button, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { download, formatBytes } from '~/lib/util';
import { FORMATS, formatById, magicResize } from './formats';
import type { Asset, Design } from './model';
import { Field, Modal, Num } from './ui';
import { designFile, FILE_EXT } from './storage';

type Fmt = 'png' | 'jpg' | 'svg' | 'pdf' | 'gif' | 'mp4' | 'file';
const FMTS: { value: Fmt; label: string; hint: string }[] = [
  { value: 'png', label: 'PNG', hint: 'Sharp picture, best for text and graphics; can be transparent.' },
  { value: 'jpg', label: 'JPG', hint: 'Smaller picture, best for photos.' },
  { value: 'pdf', label: 'PDF', hint: 'For printing and sharing; every page; real text in the built-in fonts.' },
  { value: 'svg', label: 'SVG', hint: 'Vector file for the web or other design tools.' },
  { value: 'gif', label: 'GIF', hint: 'The pages as an animated slideshow.' },
  { value: 'mp4', label: 'MP4', hint: 'The pages as a video slideshow with fades.' },
  { value: 'file', label: 'Design file', hint: `An editable ${FILE_EXT} file to keep or share.` },
];

export function ExportDialog({ open, onOpenChange, design, pageIndex }: { open: boolean; onOpenChange: (v: boolean) => void; design: Design; pageIndex: number }) {
  const [fmt, setFmt] = React.useState<Fmt>('png');
  const [scale, setScale] = React.useState('2');
  const [transparent, setTransparent] = React.useState(false);
  const [pages, setPages] = React.useState<'current' | 'all'>('all');
  const [bleed, setBleed] = React.useState(false);
  const [marks, setMarks] = React.useState(false);
  const fmtLimit = formatById(design.format)?.maxBytes;
  const [limit, setLimit] = React.useState(!!fmtLimit);
  const [limitMb, setLimitMb] = React.useState(fmtLimit ? fmtLimit / 1_000_000 : 2);
  const [busy, setBusy] = React.useState('');
  const [note, setNote] = React.useState('');
  const [video, setVideo] = React.useState<boolean | null>(null);
  React.useEffect(() => { if (fmt === 'mp4' && video === null) import('./export').then((m) => m.canMakeVideo()).then(setVideo); }, [fmt, video]);
  const multi = design.pages.length > 1;
  const print = !!formatById(design.format)?.print;

  const run = async () => {
    setBusy('Working…'); setNote('');
    try {
      const x = await import('./export');
      const idx = pages === 'all' || fmt === 'gif' || fmt === 'mp4' ? design.pages.map((_, i) => i) : [pageIndex];
      const base = x.fileBase(design);
      if (fmt === 'file') { download(designFile(design), `${base}${FILE_EXT}`); onOpenChange(false); return; }
      if (fmt === 'pdf') {
        const blob = await x.designPdf(design, { bleed, marks, pages: idx });
        download(blob, `${base}.pdf`);
        const fn = x.fontNote(design);
        setNote(`PDF, ${idx.length} page${idx.length > 1 ? 's' : ''}, ${formatBytes(blob.size)}.${fn ? ` ${fn}` : ''}`);
        return;
      }
      if (fmt === 'gif' || fmt === 'mp4') {
        const prog = (a: number, b: number) => setBusy(`Page ${a} of ${b}…`);
        const blob = fmt === 'gif' ? await x.slideshowGif(design, 800, prog) : await x.slideshowMp4(design, 1920, prog);
        download(blob, `${base}.${fmt}`);
        setNote(`${fmt.toUpperCase()}, ${formatBytes(blob.size)}.`);
        return;
      }
      const files: { name: string; blob: Blob }[] = [], notes: string[] = [];
      for (const i of idx) {
        setBusy(`Page ${i + 1}…`);
        const page = design.pages[i];
        if (fmt === 'svg') files.push({ name: `${x.fileBase(design, i)}.svg`, blob: new Blob([await x.pageSvg(design, page, { transparent })], { type: 'image/svg+xml' }) });
        else {
          const r = await x.pageImage(design, page, fmt, Number(scale), { transparent, maxBytes: limit ? limitMb * 1_000_000 : undefined });
          const ext = r.blob.type === 'image/jpeg' ? 'jpg' : 'png';
          files.push({ name: `${x.fileBase(design, i)}.${ext}`, blob: r.blob });
          if (r.note) notes.push(r.note);
        }
      }
      if (files.length === 1) download(files[0].blob, files[0].name);
      else download(await x.zipFiles(files), `${base}.zip`);
      setNote(`${files.length} file${files.length > 1 ? 's' : ''}${files.length > 1 ? ' in a ZIP' : ''}, ${formatBytes(files.reduce((n, f) => n + f.blob.size, 0))}.${notes.length ? ` ${[...new Set(notes)].join(' ')}` : ''}`);
    } catch (e) { toast.error((e as Error).message || 'The download failed.'); } finally { setBusy(''); }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Download" testId="ds-export">
      <div className="space-y-3">
        <div className="grid grid-cols-4 gap-1.5">
          {FMTS.map((f) => <button key={f.value} type="button" onClick={() => setFmt(f.value)} aria-pressed={fmt === f.value}
            className={`h-8 rounded-md border text-xs ${fmt === f.value ? 'border-accent bg-accent/10 font-medium text-accent' : 'border-line text-fg-muted hover:text-fg'}`}>{f.label}</button>)}
        </div>
        <p className="text-[11px] text-fg-subtle">{FMTS.find((f) => f.value === fmt)?.hint}</p>
        {multi && (fmt === 'png' || fmt === 'jpg' || fmt === 'svg' || fmt === 'pdf') && <Field label="Pages"><Segmented as="radio" aria-label="Pages" value={pages} onChange={setPages} items={[{ value: 'all', label: `All ${design.pages.length} (ZIP for pictures)` }, { value: 'current', label: 'This page' }]} /></Field>}
        {(fmt === 'png' || fmt === 'jpg') && <Field label="Size"><Segmented as="radio" aria-label="Size" value={scale} onChange={setScale} items={['1', '2', '3'].map((s) => ({ value: s, label: `${s}× (${design.w * Number(s)} × ${design.h * Number(s)})` }))} /></Field>}
        {(fmt === 'png' || fmt === 'svg') && <Field label="Transparent"><Switch checked={transparent} onChange={setTransparent} /></Field>}
        {(fmt === 'png' || fmt === 'jpg') && <>
          <Field label="Size limit"><Switch checked={limit} onChange={setLimit} /></Field>
          {limit && <Field label="Under"><Num label="Largest file size" value={limitMb} min={0.05} max={100} step={0.1} onChange={setLimitMb} unit="MB" /></Field>}
          {fmtLimit && <p className="text-[11px] text-fg-subtle">{formatById(design.format)?.name} uploads must be under {fmtLimit / 1_000_000} MB.</p>}
        </>}
        {fmt === 'pdf' && <>
          <Field label="Bleed 3 mm"><Switch checked={bleed} onChange={setBleed} /></Field>
          <Field label="Crop marks"><Switch checked={marks} onChange={setMarks} /></Field>
          <p className="text-[11px] text-fg-subtle">{print ? 'Printers usually ask for bleed and crop marks. Let background colours and pictures run off the page edge so nothing white shows after cutting.' : 'The page is the design size at 96 px per inch.'}</p>
        </>}
        {fmt === 'mp4' && video === false && <p className="text-xs text-warn">This browser cannot make MP4 video (it needs WebCodecs with H.264). Use GIF, or open Devvy in a recent Chrome, Edge or Safari.</p>}
        {(fmt === 'gif' || fmt === 'mp4') && <p className="text-[11px] text-fg-subtle">Each page shows for its own time (set on the page panel; 2 s by default).</p>}
        <div className="flex items-center gap-2 pt-1">
          <Button variant="primary" size="md" disabled={!!busy || (fmt === 'mp4' && video === false)} onClick={run} data-testid="ds-export-go">{busy || 'Download'}</Button>
          {note && <span className="text-[11px] text-fg-muted" data-testid="ds-export-note">{note}</span>}
        </div>
      </div>
    </Modal>
  );
}

export function ResizeDialog({ open, onOpenChange, design, onResized }: { open: boolean; onOpenChange: (v: boolean) => void; design: Design; onResized: (d: Design, copy: boolean) => void }) {
  const [id, setId] = React.useState(FORMATS.find((f) => f.id !== design.format)?.id ?? 'custom');
  const [w, setW] = React.useState(design.w), [h, setH] = React.useState(design.h);
  const f = formatById(id);
  const go = (copy: boolean) => {
    const to = f ? { w: f.w, h: f.h, format: f.id, name: `${design.name} (${f.name})` } : { w: Math.round(w), h: Math.round(h), name: `${design.name} (${Math.round(w)} × ${Math.round(h)})` };
    if (!(to.w >= 16 && to.h >= 16 && to.w <= 10000 && to.h <= 10000)) { toast.error('Sizes go from 16 to 10,000 px.'); return; }
    const out = magicResize(design, to);
    onResized(copy ? out : { ...out, id: design.id, name: design.name }, copy);
    onOpenChange(false);
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Resize (Magic resize)" testId="ds-resize">
      <div className="space-y-3">
        <p className="text-xs text-fg-muted">Now {design.w} × {design.h}. Elements keep their proportions and their place on the page; backgrounds stretch to fill. Check the result: long text may need a smaller size.</p>
        <Select aria-label="New size" value={id} onChange={setId} choices={[...FORMATS.map((x) => ({ value: x.id, label: `${x.group} · ${x.name} · ${x.w} × ${x.h}` })), { value: 'custom', label: 'Custom size' }]} />
        {!f && <div className="grid grid-cols-2 gap-2"><Field label="Width"><Num label="Width" value={w} min={16} max={10000} onChange={setW} unit="px" /></Field><Field label="Height"><Num label="Height" value={h} min={16} max={10000} onChange={setH} unit="px" /></Field></div>}
        <div className="flex gap-2"><Button variant="primary" size="md" onClick={() => go(true)}>Resize a copy</Button><Button size="md" onClick={() => go(false)}>Resize this design</Button></div>
      </div>
    </Modal>
  );
}

export function BulkDialog({ open, onOpenChange, design }: { open: boolean; onOpenChange: (v: boolean) => void; design: Design }) {
  const [table, setTable] = React.useState<{ columns: string[]; rows: Record<string, unknown>[]; note: string } | null>(null);
  const [pasted, setPasted] = React.useState('');
  const [nameCol, setNameCol] = React.useState('');
  const [out, setOut] = React.useState<'png' | 'jpg' | 'pdf'>('pdf');
  const [pics, setPics] = React.useState<Map<string, Asset>>(new Map());
  const [busy, setBusy] = React.useState('');
  const [fields, setFields] = React.useState<string[]>([]);
  const needsPics = design.pages.some((p) => p.els.some((e) => e.type === 'image' && e.bind));
  React.useEffect(() => { if (open) import('./bulk').then((m) => setFields(m.designFields(design))); }, [open, design]);
  const load = async (src: File | string) => {
    try {
      const { readTable } = await import('~/tools/_shared/rows');
      const t = await readTable(src);
      if (!t.rows.length) throw new Error('The sheet has no rows.');
      setTable(t);
      setNameCol(t.columns.find((c) => fields.some((f) => f.toLowerCase() === c.toLowerCase())) ?? t.columns[0] ?? '');
    } catch (e) { toast.error((e as Error).message); }
  };
  const missing = table ? fields.filter((f) => !table.columns.some((c) => c.toLowerCase().replace(/[^a-z0-9]/g, '') === f.toLowerCase().replace(/[^a-z0-9]/g, ''))) : [];

  const run = async () => {
    if (!table) return;
    const [{ mergeRow, rowNames, combine, MAX_ROWS }, x, { codeMarkup }] = await Promise.all([import('./bulk'), import('./export'), import('./elements')]);
    const rows = table.rows.slice(0, MAX_ROWS);
    setBusy('Starting…');
    try {
      const merged: Design[] = [];
      for (const [i, r] of rows.entries()) { setBusy(`Row ${i + 1} of ${rows.length}…`); merged.push(await mergeRow(design, r, i + 1, { images: pics, code: codeMarkup })); }
      const base = x.fileBase(design);
      if (out === 'pdf') {
        setBusy('Making the PDF…');
        download(await x.designPdf(combine(merged)), `${base}-bulk.pdf`);
      } else {
        const names = rowNames(rows, nameCol || undefined, base, out);
        const files: { name: string; blob: Blob }[] = [];
        for (const [i, m] of merged.entries()) {
          setBusy(`Picture ${i + 1} of ${merged.length}…`);
          for (const [k, page] of m.pages.entries()) {
            const r = await x.pageImage(m, page, out, 2);
            files.push({ name: m.pages.length > 1 ? names[i].replace(/(\.\w+)$/, `-page-${k + 1}$1`) : names[i], blob: r.blob });
          }
        }
        download(await x.zipFiles(files), `${base}-bulk.zip`);
      }
      toast.success(`${rows.length} design${rows.length > 1 ? 's' : ''} made${table.rows.length > MAX_ROWS ? ` (the first ${MAX_ROWS} rows)` : ''}.`);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Bulk create" wide testId="ds-bulk">
      <div className="space-y-3 text-xs">
        <p className="text-fg-muted">One design per row of a sheet: certificates, badges, name cards, social posts. Write <code className="rounded bg-raised px-1">{'{{Name}}'}</code> in a text box, or set a column under Bulk create in the panel of a text box, picture frame or QR code.</p>
        <div className="rounded-md border border-line p-2">
          <div className="mb-1 font-medium">Fields in this design</div>
          {fields.length ? <div className="flex flex-wrap gap-1">{fields.map((f) => <span key={f} className={`rounded px-1.5 py-0.5 ${missing.includes(f) ? 'bg-danger/10 text-danger' : table ? 'bg-accent/10 text-accent' : 'bg-raised'}`}>{f}</span>)}</div>
            : <p className="text-warn">None yet. Add {'{{Column}}'} to a text box first.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-7 cursor-pointer items-center rounded-md border border-line bg-raised px-2.5 hover:bg-hover">Choose CSV or Excel…
            <input type="file" className="sr-only" accept=".csv,.tsv,.txt,.xlsx,.xls,.ods,.json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) load(f); }} />
          </label>
          <span className="text-fg-subtle">or paste rows:</span>
        </div>
        <textarea aria-label="Pasted rows" value={pasted} onChange={(e) => setPasted(e.target.value)} onBlur={() => pasted.trim() && load(pasted)} rows={3} placeholder={'Name,Course\nAda Lovelace,Mathematics\nAlan Turing,Computing'}
          className="w-full rounded-md border border-line bg-raised p-2 font-mono text-[11px]" />
        {table && <div className="space-y-2">
          <p className="text-fg-muted">{table.rows.length} rows · columns: {table.columns.join(', ')}{table.note ? ` · ${table.note}` : ''}</p>
          {missing.length > 0 && <p className="text-danger">No column for: {missing.join(', ')}. Rename the column or the field so they match.</p>}
          {needsPics && <div className="flex items-center gap-2">
            <label className="inline-flex h-7 cursor-pointer items-center rounded-md border border-line bg-raised px-2.5 hover:bg-hover">Choose pictures…
              <input type="file" multiple accept="image/*" className="sr-only" onChange={async (e) => {
                const list = [...(e.target.files ?? [])]; e.target.value = '';
                const { readPicture } = await import('./images');
                const m = new Map(pics);
                for (const f of list) { const a = await readPicture(f); m.set(f.name.toLowerCase(), a); m.set(f.name.toLowerCase().replace(/\.[a-z0-9]+$/, ''), a); }
                setPics(m);
              }} />
            </label>
            <span className="text-fg-subtle">{pics.size ? `${pics.size / 2} pictures; each row's cell names one.` : 'The bound frame\'s column holds picture file names.'}</span>
          </div>}
          <div className="grid grid-cols-2 gap-2">
            <Field label="Output"><Select aria-label="Output" value={out} onChange={(v) => setOut(v as 'pdf')} choices={[{ value: 'pdf', label: 'One PDF, a page per row' }, { value: 'png', label: 'ZIP of PNG pictures' }, { value: 'jpg', label: 'ZIP of JPG pictures' }]} /></Field>
            {out !== 'pdf' && <Field label="File names"><Select aria-label="File names from" value={nameCol} onChange={setNameCol} choices={[{ value: '', label: 'Numbered' }, ...table.columns.map((c) => ({ value: c, label: `From ${c}` }))]} /></Field>}
          </div>
          <Button variant="primary" size="md" disabled={!!busy || missing.length > 0 || !fields.length} onClick={run} data-testid="ds-bulk-go">{busy || `Make ${table.rows.length} designs`}</Button>
        </div>}
      </div>
    </Modal>
  );
}

export function RenameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => setV(value), [value]);
  return <TextInput aria-label="Design name" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() && v !== value && onChange(v.trim())} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className="h-7 w-44 border-transparent bg-transparent font-medium hover:border-line" />;
}
