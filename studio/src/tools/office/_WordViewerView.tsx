import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import { api } from '~/platform/api';
import { usePlace } from '~/core/useLocality';
import { openFile, saveFileAs, type FileType } from '~/platform/files';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { cn, copyText, formatBytes } from '~/lib/util';
import { MIME } from './_ooxml';
import { useScreenState } from '~/state/screenState';
import { fileNames, numIn, oneOf, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { clearHighlights, docFacts, highlight, outlineTargets, type DocFacts } from './_wordView';

const DOCX_TYPE: FileType = { description: 'Word document', extensions: ['docx', 'docm'], mime: MIME.docx };
const PDF_TYPE: FileType = { description: 'PDF', extensions: ['pdf'], mime: MIME.pdf };
const ZOOMS = [50, 75, 90, 100, 125, 150, 200, 300];
type Side = 'outline' | 'properties';

function Row({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="group flex items-start gap-2 border-b border-line/60 px-3 py-1.5 text-xs">
      <span className="w-[42%] shrink-0 text-fg-muted">{label}</span>
      <span className="min-w-0 flex-1 break-words text-fg">{value}</span>
      <button type="button" aria-label={`Copy ${label}`} className="opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100" onClick={() => void copyText(value)}><Icon name="Copy" size={12} /></button>
    </div>
  );
}
const date = (s: string) => { const d = new Date(s); return s && !isNaN(d.getTime()) ? d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : s; };

export default function WordViewerView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The document is not saved: opening the same file again goes back to the same place.
  const resume = useRef(s0 && fileNames(s0.file)[0] ? { name: fileNames(s0.file)[0], at: numIn(s0.at, 0, 1, 0) } : null);
  const [file, setFile] = useState<File | null>(null);
  const [facts, setFacts] = useState<DocFacts | null>(null);
  const [pages, setPages] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [zoom, setZoom] = useState<number | 'fit'>(() => (s0?.zoom === 'fit' ? 'fit' : ZOOMS.includes(s0?.zoom as number) ? s0!.zoom as number : 100));
  const [fitScale, setFitScale] = useState(1);
  const [side, setSide] = useState<Side>(() => oneOf(s0?.side, ['outline', 'properties'] as const, entry === 'docx-properties' || entry === 'docx-word-count' ? 'properties' : 'outline'));
  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(() => s0?.matchCase === true);
  const [hits, setHits] = useState<HTMLElement[]>([]);
  const [hit, setHit] = useState(0);
  const [busy, setBusy] = useState('');
  // Export PDF stays on this device unless the user picks the engine (or, on the web app, Devvy's server).
  const [pdfWith, setPdfWith] = useState<'device' | 'engine'>(() => oneOf(s0?.pdfWith, ['device', 'engine'] as const, 'device'));
  const place = usePlace();
  const serverName = place.hosted && !place.paired ? 'Devvy\'s server' : 'Devvy engine';
  const [over, setOver] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const targets = useRef<(HTMLElement | null)[]>([]);
  const search = useRef<HTMLInputElement>(null);
  // How far down the document is scrolled (0 to 1), noted a moment after scrolling stops.
  const [at, setAt] = useState(0);
  const settle = useRef(0);
  const onScroll = () => { clearTimeout(settle.current); settle.current = window.setTimeout(() => { const sc = scroller.current; if (sc) setAt(sc.scrollHeight > sc.clientHeight ? +(sc.scrollTop / (sc.scrollHeight - sc.clientHeight)).toFixed(4) : 0); }, 250); };
  useEffect(() => () => clearTimeout(settle.current), []);
  const r0 = resume.current;
  useScreenState(tabId, { zoom, side, matchCase, pdfWith, ...(file ? { file: file.name, at } : r0 ? { file: r0.name, at: r0.at } : {}) });

  const open = useCallback(async (f: File) => {
    if (!/\.(docx|docm|dotx)$/i.test(f.name)) { setError('Choose a .docx file. Older .doc files need to be saved as .docx first.'); return; }
    setFile(f); setError(''); setFacts(null); setPages(0); setHits([]); setLoading(true);
    const el = host.current;
    if (el) el.innerHTML = '';
    try {
      const info = await docFacts(f);
      const D = await import('docx-preview');
      const body = document.createElement('div'), styles = document.createElement('div');
      await D.renderAsync(f, body, styles, { className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false, useBase64URL: true, renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, renderComments: false, experimental: true });
      if (el) { el.innerHTML = ''; el.append(styles, body); }
      const wrapper = body.querySelector<HTMLElement>('.docx-wrapper');
      if (wrapper) { wrapper.style.background = 'transparent'; wrapper.style.padding = '16px'; }
      setPages(body.querySelectorAll('section.docx').length);
      targets.current = outlineTargets(body, info.outline);
      setFacts(info);
      const back = resume.current?.name === f.name ? resume.current.at : 0;
      resume.current = null;
      setAt(back);
      if (back) requestAnimationFrame(() => { const sc = scroller.current; if (sc) sc.scrollTop = back * (sc.scrollHeight - sc.clientHeight); });
    } catch (e) { setError((e as Error).message || 'This file could not be read as a Word document.'); }
    finally { setLoading(false); }
  }, []);

  // A document the editor opened (VS Code extension).
  useLaunchFile(tabId, (f) => { void open(hostFileToFile(f)); });

  // Fit to width follows the size of the pane.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc || zoom !== 'fit') return;
    const measure = () => {
      const page = host.current?.querySelector<HTMLElement>('section.docx');
      const w = page ? page.offsetWidth : 0;
      if (w) setFitScale(Math.max(0.2, Math.min(4, (sc.clientWidth - 48) / w)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(sc);
    return () => ro.disconnect();
  }, [zoom, pages]);
  const scale = zoom === 'fit' ? fitScale : zoom / 100;

  // Search runs a moment after typing stops.
  useEffect(() => {
    const el = host.current;
    if (!el || !facts) return;
    const t = setTimeout(() => { const found = highlight(el, query.trim().length ? query : '', { matchCase }); setHits(found); setHit(0); }, 180);
    return () => clearTimeout(t);
  }, [query, matchCase, facts]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    el.querySelectorAll('mark[data-current]').forEach((m) => m.removeAttribute('data-current'));
    const cur = hits[hit];
    if (!cur) return;
    el.querySelectorAll(`mark[data-hit="${cur.getAttribute('data-hit')}"]`).forEach((m) => m.setAttribute('data-current', ''));
    cur.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [hits, hit]);
  const step = (d: number) => { if (hits.length) setHit((h) => (h + d + hits.length) % hits.length); };

  const print = async () => {
    if (!file) return;
    setBusy('Preparing to print');
    try {
      const { renderDocx } = await import('~/tools/pdf/_office');
      const r = await renderDocx(file);
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      frame.srcdoc = r.html;
      r.dispose();
      frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 60_000); };
      document.body.appendChild(frame);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };
  const exportPdf = async () => {
    if (!file) return;
    setBusy('Converting to PDF');
    try {
      const { docxToPdfBlob } = await import('./_wordPdf');
      const r = await docxToPdfBlob(file, api, new AbortController().signal, pdfWith === 'engine' ? 'auto' : 'device');
      const saved = await saveFileAs(file.name.replace(/\.[^.]+$/, '.pdf'), r.blob, [PDF_TYPE]);
      if (saved) toast.success(`Saved ${saved.name}`, { description: r.engine });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && host.current?.offsetParent) { e.preventDefault(); search.current?.focus(); search.current?.select(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => () => { if (host.current) clearHighlights(host.current); }, []);

  const p = facts?.props;
  const stats = useMemo(() => (facts ? [
    ['Pages shown', String(pages)], ['Pages recorded by Word', facts.props.pages], ['Words', facts.words.toLocaleString('en-GB')], ['Characters', facts.characters.toLocaleString('en-GB')],
    ['Characters without spaces', facts.charactersNoSpaces.toLocaleString('en-GB')], ['Paragraphs', facts.paragraphs.toLocaleString('en-GB')], ['Tables', String(facts.tables)], ['Pictures', String(facts.images)],
    ['Sections', String(facts.sections)], ['Page size', facts.pageSize], ['Comments', String(facts.comments)], ['Tracked changes', String(facts.revisions)],
  ] : []), [facts, pages]);

  return (
    <div className={cn('flex h-full min-h-0 flex-col', over && 'ring-2 ring-inset ring-accent')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void open(f); }}>
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-2 py-1">
        <Button onClick={async () => { const f = await openFile([DOCX_TYPE]); if (f) await open(f.file); }}><Icon name="FolderOpen" size={13} />Open</Button>
        {file && <span className="mx-1 min-w-0 max-w-[24ch] truncate text-xs text-fg-muted" title={file.name}>{file.name}</span>}
        <div className="mx-1 h-4 w-px bg-line" />
        <IconButton label="Zoom out" icon="ZoomOut" disabled={!facts} onClick={() => setZoom(Math.max(25, Math.round((scale * 100) / 1.2)))} />
        <Select className="w-[104px]" value={String(zoom)} onChange={(v) => setZoom(v === 'fit' ? 'fit' : Number(v))}
          choices={[{ value: 'fit', label: 'Fit width' }, ...[...new Set([...ZOOMS, ...(typeof zoom === 'number' ? [zoom] : [])])].sort((a, b) => a - b).map((z) => ({ value: String(z), label: `${z}%` }))]} />
        <IconButton label="Zoom in" icon="ZoomIn" disabled={!facts} onClick={() => setZoom(Math.min(400, Math.round(scale * 100 * 1.2)))} />
        <div className="mx-1 h-4 w-px bg-line" />
        <div className="relative flex items-center">
          <TextInput ref={search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in document" aria-label="Find in document" className="h-7 w-[200px] pr-16" disabled={!facts}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') setQuery(''); }} />
          <span className="pointer-events-none absolute right-2 text-2xs tabular-nums text-fg-subtle">{query ? (hits.length ? `${hit + 1} of ${hits.length}` : 'none') : ''}</span>
        </div>
        <IconButton label="Previous match" icon="ChevronUp" keys="Shift+Enter" disabled={!hits.length} onClick={() => step(-1)} />
        <IconButton label="Next match" icon="ChevronDown" keys="Enter" disabled={!hits.length} onClick={() => step(1)} />
        <IconButton label="Match case" icon="CaseSensitive" active={matchCase} disabled={!facts} onClick={() => setMatchCase((v) => !v)} />
        <div className="flex-1" />
        {busy && <span className="text-xs text-fg-muted" role="status">{busy}...</span>}
        <Button disabled={!facts || !!busy} onClick={() => void print()}><Icon name="Printer" size={13} />Print</Button>
        <label htmlFor="word-viewer-pdf-with" className="sr-only">Make the PDF</label>
        <Select id="word-viewer-pdf-with" className="w-[170px]" value={pdfWith} onChange={(v) => setPdfWith(v === 'engine' ? 'engine' : 'device')}
          choices={[{ value: 'device', label: 'PDF on this device' }, { value: 'engine', label: `PDF with ${serverName}` }]} />
        <Button disabled={!facts || !!busy} onClick={() => void exportPdf()}
          title={pdfWith === 'engine' ? `Sends the document to ${serverName} for a PDF with selectable text${place.hosted && !place.paired ? ': it is processed there and not kept' : ''}` : 'Made on this device: nothing is uploaded'}>
          <Icon name="FileDown" size={13} />Export PDF</Button>
      </div>
      <div className="flex min-h-0 flex-1">
        {facts && (
          <aside className="flex w-[260px] shrink-0 flex-col border-r border-line bg-panel">
            <div className="border-b border-line p-1.5"><Segmented value={side} onChange={setSide} items={[{ value: 'outline', label: 'Outline' }, { value: 'properties', label: 'Properties' }]} className="w-full" /></div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
              {side === 'outline' ? (facts.outline.length ? facts.outline.map((o, i) => (
                <button key={i} type="button" title={o.text} className="block w-full truncate py-1 pr-2 text-left text-xs text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-50"
                  style={{ paddingLeft: 12 + (o.level - 1) * 12 }} disabled={!targets.current[i]} onClick={() => targets.current[i]?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })}>
                  <span className={o.level === 1 ? 'font-medium text-fg' : ''}>{o.text}</span>
                </button>
              )) : <p className="p-3 text-xs text-fg-subtle">This document has no headings. An outline is built from paragraphs in Word's Heading styles.</p>) : (
                <>
                  <div className="eyebrow px-3 pb-1 pt-2">Counts</div>
                  {stats.map(([l, v]) => <Row key={l} label={l} value={v} />)}
                  <div className="eyebrow px-3 pb-1 pt-3">Properties</div>
                  <Row label="File" value={file?.name ?? ''} /><Row label="Size" value={file ? formatBytes(file.size) : ''} />
                  <Row label="Title" value={p!.title} /><Row label="Subject" value={p!.subject} /><Row label="Author" value={p!.creator} /><Row label="Last modified by" value={p!.lastModifiedBy} />
                  <Row label="Created" value={date(p!.created)} /><Row label="Modified" value={date(p!.modified)} /><Row label="Revision" value={p!.revision} /><Row label="Keywords" value={p!.keywords} />
                  <Row label="Comments" value={p!.description} /><Row label="Category" value={p!.category} /><Row label="Company" value={p!.company} /><Row label="Manager" value={p!.manager} />
                  <Row label="Template" value={p!.template} /><Row label="Application" value={[p!.application, p!.appVersion].filter(Boolean).join(' ')} /><Row label="Editing time" value={p!.totalTime ? `${p!.totalTime} min` : ''} />
                </>
              )}
            </div>
          </aside>
        )}
        <div ref={scroller} onScroll={onScroll} className="scroll-thin relative min-w-0 flex-1 overflow-auto bg-canvas">
          {!file && !error && <div className="absolute inset-0"><Empty icon="FileText" title="Open a Word document" hint="Choose a .docx file or drop one here. It is shown as pages, read-only, on this device.">{r0 && <ReopenNote names={[r0.name]} />}<Button onClick={async () => { const f = await openFile([DOCX_TYPE]); if (f) await open(f.file); }}>Open a file</Button></Empty></div>}
          {error && <div className="p-6 text-sm text-danger" role="alert">{error}</div>}
          {loading && <div className="p-6 text-xs text-fg-muted" role="status">Opening {file?.name}...</div>}
          <style>{'.word-viewer-host mark[data-hit]{background:#ffe066;color:inherit;padding:0}.word-viewer-host mark[data-current]{background:#ff9632}.word-viewer-host section.docx{box-shadow:0 1px 4px rgba(0,0,0,.35)!important;margin-bottom:16px!important;color:#000}'}</style>
          <div ref={host} className="word-viewer-host mx-auto w-max" style={{ zoom: scale } as React.CSSProperties} />
        </div>
      </div>
    </div>
  );
}
