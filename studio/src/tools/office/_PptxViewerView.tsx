import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText, download, formatBytes } from '~/lib/util';
import { openFile } from '~/platform/files';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { api } from '~/platform/api';
import { useScreenState } from '~/state/screenState';
import { fileNames, numIn, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { zipFiles } from './_ooxml';
import { PPTX_TYPE, SlideFrame, droppedDeck, isPptx, useDeck, useSize, type DeckView } from './_pptxView';

const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

/** Full-screen slide show. Arrow keys, space and Page Up/Down move; N shows notes, next slide and a timer; Esc leaves. */
function Presenter({ deck, start, onClose }: { deck: DeckView; start: number; onClose: (at: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(start);
  const [panel, setPanel] = useState(false);
  const [blank, setBlank] = useState(false);
  const [win, setWin] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [began] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const last = deck.slides.length - 1;
  const atRef = useRef(at);
  atRef.current = at;

  useEffect(() => {
    const el = root.current;
    el?.focus();
    el?.requestFullscreen?.().catch(() => { /* stays as an overlay inside the window */ });
    const onResize = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    let entered = false;
    const onFs = () => { if (document.fullscreenElement) entered = true; else if (entered) onClose(atRef.current); onResize(); };
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFs);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { window.removeEventListener('resize', onResize); document.removeEventListener('fullscreenchange', onFs); clearInterval(tick); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
  }, [onClose]);

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) setAt((i) => Math.min(last, i + 1));
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) setAt((i) => Math.max(0, i - 1));
    else if (k === 'Home') setAt(0);
    else if (k === 'End') setAt(last);
    else if (k === 'n' || k === 'N') setPanel((v) => !v);
    else if (k === 'b' || k === 'B' || k === '.') setBlank((v) => !v);
    else if (k === 'Escape') onClose(at);
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  const ratio = deck.px.w / deck.px.h;
  const side = panel ? Math.min(420, win.w * 0.32) : 0;
  const width = Math.max(120, Math.min(win.w - side, (win.h - (panel ? 0 : 0)) * ratio));
  const notes = deck.slides[at]?.notes ?? '';
  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKey} role="dialog" aria-label="Slide show" className="fixed inset-0 z-[200] flex bg-black text-white outline-none">
      <div className="flex min-w-0 flex-1 items-center justify-center" onClick={() => setAt((i) => Math.min(last, i + 1))}>
        {blank ? null : <SlideFrame deck={deck} index={at} width={width} />}
      </div>
      {panel && (
        <div className="flex shrink-0 flex-col gap-3 border-l border-white/15 bg-neutral-900 p-4" style={{ width: side }}>
          <div className="flex items-baseline justify-between font-mono text-2xl tabular-nums"><span>{clock(now - began)}</span><span className="text-sm text-white/60">{new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
          <div className="text-xs uppercase tracking-wide text-white/50">Next</div>
          {at < last ? <SlideFrame deck={deck} index={at + 1} width={side - 32} /> : <div className="rounded border border-white/15 p-3 text-sm text-white/60">End of the slide show</div>}
          <div className="text-xs uppercase tracking-wide text-white/50">Notes</div>
          <div className="scroll-thin min-h-0 flex-1 overflow-auto whitespace-pre-wrap text-lg leading-snug">{notes || <span className="text-white/40">No notes for this slide</span>}</div>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-2 left-3 rounded bg-black/50 px-2 py-0.5 text-xs text-white/70">{at + 1} / {deck.slides.length} · arrows to move · N notes · B blank · Esc to leave</div>
    </div>
  );
}

export default function PptxViewerView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The deck is not saved: opening the same file again goes back to the same slide.
  const resume = useRef(s0 && fileNames(s0.file)[0] ? { name: fileNames(s0.file)[0], at: numIn(s0.slide, 1, 1e5, 1) - 1 } : null);
  const [file, setFile] = useState<File | null>(null);
  const [at, setAt] = useState(0);
  const [showNotes, setShowNotes] = useState(() => s0?.notes !== false);
  const [presenting, setPresenting] = useState(false);
  const [busy, setBusy] = useState('');
  const [over, setOver] = useState(false);
  const deck = useDeck(file);
  const [stage, size] = useSize<HTMLDivElement>();
  const strip = useRef<HTMLDivElement>(null);
  const count = deck.slides.length;
  const r0 = resume.current;
  useScreenState(tabId, { notes: showNotes, ...(file ? { file: file.name, slide: at + 1 } : r0 ? { file: r0.name, slide: r0.at + 1 } : {}) });
  useEffect(() => { if (deck.status === 'ready' && at >= count) setAt(0); }, [deck.status, count]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback((f: File) => {
    if (!isPptx(f)) { toast.error('Choose a .pptx file. Save older .ppt files as .pptx first.'); return; }
    const back = resume.current?.name === f.name ? resume.current.at : 0;
    resume.current = null;
    setFile(f); setAt(back);
  }, []);
  // A presentation the editor opened (VS Code extension).
  useLaunchFile(tabId, (f) => load(hostFileToFile(f)));
  const open = async () => { try { const o = await openFile([PPTX_TYPE]); if (o) load(o.file); } catch (e) { toast.error((e as Error).message); } };
  useEffect(() => { strip.current?.querySelector(`[data-slide="${at}"]`)?.scrollIntoView?.({ block: 'nearest' }); }, [at]);
  const closeShow = useCallback((i: number) => { setPresenting(false); setAt(i); }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (!count || (e.target as HTMLElement).closest('input, textarea')) return;
    if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) setAt((i) => Math.min(count - 1, i + 1));
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) setAt((i) => Math.max(0, i - 1));
    else if (e.key === 'Home') setAt(0);
    else if (e.key === 'End') setAt(count - 1);
    else if (e.key === 'F5') setPresenting(true);
    else return;
    e.preventDefault();
  };

  const base = file?.name.replace(/\.[^.]+$/, '') ?? 'slides';
  const noPictures = count > 0 && !deck.rendered;
  const noPicturesWhy = `The slides could not be drawn on this device${deck.renderError ? ` (${deck.renderError})` : ''}, so they cannot be saved as pictures. PDF still works.`;
  const exportImages = async (type: 'png' | 'jpg', only?: number) => {
    if (!deck.rendered) { if (count) toast.error(noPicturesWhy); return; }
    setBusy(type);
    try {
      const R = await import('./_pptxPdf');
      const digits = String(count).length;
      const files: { blob: Blob; filename: string }[] = [];
      for (const i of only != null ? [only] : deck.slides.map((_, k) => k)) {
        const canvas = await R.slideCanvas(deck.rendered, i, 1920);
        files.push({ blob: await R.canvasBlob(canvas, type === 'png' ? 'image/png' : 'image/jpeg', 0.92), filename: `${base}-slide-${String(i + 1).padStart(digits, '0')}.${type}` });
      }
      if (files.length === 1) download(files[0].blob, files[0].filename); else download(await zipFiles(files), `${base}-slides-${type}.zip`);
      toast.success(files.length === 1 ? 'Slide saved as a picture' : `${files.length} slides saved in one zip file`);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };
  const exportPdf = async () => {
    if (!file) return;
    setBusy('pdf');
    try {
      const { pptxToPdfBlob } = await import('./_pptxPdf');
      const r = await pptxToPdfBlob(file, api, new AbortController().signal);
      download(r.blob, `${base}.pdf`);
      toast.success('PDF saved', { description: r.engine });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };

  const drop = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); const f = droppedDeck(e); if (f) load(f); else toast.error('Drop a .pptx file.'); } };
  const ratio = deck.px.w / deck.px.h;
  const width = Math.max(80, Math.min(size.w - 32, (size.h - 32) * ratio));
  const cur = deck.slides[at];

  return (
    <div className={cn('flex h-full min-h-0 flex-col bg-canvas outline-none', over && 'ring-2 ring-inset ring-accent')} tabIndex={0} onKeyDown={onKey} {...drop}>
      <PaneHead title="PowerPoint viewer" right={<>
        <IconButton label="Previous slide" icon="ChevronLeft" disabled={!count || at === 0} onClick={() => setAt(at - 1)} />
        <span className="min-w-14 text-center text-xs tabular-nums text-fg-muted">{count ? `${at + 1} / ${count}` : '0 / 0'}</span>
        <IconButton label="Next slide" icon="ChevronRight" disabled={!count || at >= count - 1} onClick={() => setAt(at + 1)} />
        <IconButton label="Speaker notes" icon="NotebookText" active={showNotes} onClick={() => setShowNotes(!showNotes)} />
        <Button size="sm" disabled={!count || !!busy || noPictures} title={noPictures ? noPicturesWhy : undefined} onClick={() => exportImages('png')}>{busy === 'png' ? 'Saving…' : 'PNG'}</Button>
        <Button size="sm" disabled={!count || !!busy || noPictures} title={noPictures ? noPicturesWhy : undefined} onClick={() => exportImages('jpg')}>{busy === 'jpg' ? 'Saving…' : 'JPG'}</Button>
        <Button size="sm" disabled={!count || !!busy} onClick={exportPdf}>{busy === 'pdf' ? 'Converting…' : 'PDF'}</Button>
        <Button size="sm" variant="primary" disabled={!count} onClick={() => setPresenting(true)}><Icon name="Play" size={13} />Present</Button>
      </>}>
        <Button size="sm" onClick={open}><Icon name="FolderOpen" size={13} />Open</Button>
        {file && <span className="truncate text-xs text-fg-muted">{file.name} · {formatBytes(file.size)}{count ? ` · ${deck.inches.w.toFixed(2)} x ${deck.inches.h.toFixed(2)} in` : ''}</span>}
      </PaneHead>
      {deck.status === 'idle' && <Empty icon="Presentation" title="Open a presentation" hint="Choose Open or drop a .pptx file here. It is read on this device and not uploaded.">{r0 && <ReopenNote names={[r0.name]} />}<Button variant="primary" onClick={open}>Open a .pptx file</Button></Empty>}
      {deck.status === 'loading' && <Empty icon="Loader" title="Reading the slides" hint="Large decks take a few seconds." />}
      {deck.status === 'error' && <Empty icon="TriangleAlert" title="This file could not be opened" hint={deck.error}><Button onClick={open}>Open another file</Button></Empty>}
      {deck.status === 'ready' && !count && <Empty icon="Presentation" title="This presentation has no slides"><Button onClick={open}>Open another file</Button></Empty>}
      {deck.status === 'ready' && count > 0 && (
        <div className="flex min-h-0 flex-1">
          <div ref={strip} className="scroll-thin w-44 shrink-0 space-y-2 overflow-y-auto border-r border-line bg-panel p-2" role="listbox" aria-label="Slides">
            {deck.slides.map((s, i) => (
              <button key={i} type="button" data-slide={i} role="option" aria-selected={i === at} aria-label={`Slide ${i + 1}${s.title ? `: ${s.title}` : ''}`} onClick={() => setAt(i)}
                className={cn('block w-full rounded-lg border p-1 text-left', i === at ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover')}>
                <SlideFrame deck={deck} index={i} width={150} className="rounded" />
                <div className="mt-1 flex items-center gap-1 px-0.5 text-2xs text-fg-muted"><span className="tabular-nums">{i + 1}</span><span className="truncate">{s.title}</span>{s.hidden && <span className="ml-auto text-warn">hidden</span>}{s.notes && <Icon name="NotebookText" size={10} className="ml-auto shrink-0" />}</div>
              </button>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            {noPictures && <div className="border-b border-line bg-warn/10 px-3 py-1 text-xs text-warn">The slides could not be drawn{deck.renderError ? ` (${deck.renderError})` : ''}. Titles, text and notes are still shown; PNG and JPG are not available, PDF is.</div>}
            <div ref={stage} className="checker flex min-h-0 flex-1 items-center justify-center overflow-hidden" onDoubleClick={() => setPresenting(true)}>
              {size.w > 0 && <SlideFrame deck={deck} index={at} width={width} className="shadow-lg" />}
            </div>
            {showNotes && (
              <div className="h-36 shrink-0 border-t border-line bg-panel">
                <PaneHead title={`Notes · slide ${at + 1}`} right={<><IconButton label="Save this slide as PNG" icon="ImageDown" disabled={!deck.rendered || !!busy} onClick={() => exportImages('png', at)} /><IconButton label="Copy notes" icon="Copy" disabled={!cur?.notes} onClick={() => copyText(cur?.notes ?? '', 'Notes copied')} /></>} />
                <div className="scroll-thin h-[calc(100%-2rem)] overflow-auto whitespace-pre-wrap px-3 py-2 text-[13px] text-fg">{cur?.notes || <span className="text-fg-subtle">This slide has no speaker notes.</span>}</div>
              </div>
            )}
          </div>
        </div>
      )}
      {presenting && count > 0 && <Presenter deck={deck} start={at} onClose={closeShow} />}
    </div>
  );
}
