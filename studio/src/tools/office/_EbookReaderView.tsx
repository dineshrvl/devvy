import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Segmented, Select } from '~/components/ui';
import { openFile, type FileType } from '~/platform/files';
import { hostFileToFile, useLaunchFile } from '~/platform/host';
import { cn } from '~/lib/util';
import { useScreenState } from '~/state/screenState';
import { fileNames, numIn, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import type { EpubBook, TocEntry } from './_epub';

const BOOK_TYPE: FileType = { description: 'E-book', extensions: ['epub', 'mobi', 'azw', 'azw3', 'prc'], mime: 'application/epub+zip' };
const PREFS = 'devvy:epub-reader:prefs';
type Theme = 'light' | 'sepia' | 'dark';
interface Prefs { theme: Theme; size: number; font: 'serif' | 'sans'; width: 'narrow' | 'wide' }
const DEFAULTS: Prefs = { theme: 'light', size: 100, font: 'serif', width: 'narrow' };
const COLORS: Record<Theme, [string, string, string]> = { light: ['#ffffff', '#1d1d1f', '#0b57d0'], sepia: ['#f6efe0', '#3b2f1e', '#7a4b12'], dark: ['#16171a', '#d8d8dc', '#8ab4f8'] };

function loadPrefs(): Prefs { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS) ?? '{}') }; } catch { return DEFAULTS; } }

/** The reading style inside the frame. */
export function readerCss(p: Prefs): string {
  const [bg, fg, link] = COLORS[p.theme];
  const face = p.font === 'sans' ? 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif' : 'Georgia,"Iowan Old Style","Times New Roman",serif';
  return `html{background:${bg}}body{background:${bg};color:${fg};font:${(p.size / 100) * 18}px/1.65 ${face};max-width:${p.width === 'wide' ? '60em' : '36em'};margin:0 auto;padding:2em 1.5em 40vh}
a{color:${link}}img,svg{max-width:100%;height:auto}section{border-bottom:1px solid ${fg}22;padding-bottom:2em;margin-bottom:2em}h1,h2,h3{line-height:1.25}
pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{border:1px solid ${fg}55;padding:.2em .4em}blockquote{margin-left:1.2em;font-style:italic}
${p.theme === 'dark' ? 'img{filter:brightness(.9)}' : ''}`;
}

/** Where a contents entry points inside the one-page book. */
export function tocTarget(book: Pick<EpubBook, 'spine'>, t: TocEntry): string {
  const [path, frag] = t.href.split('#');
  if (frag) return frag;
  const i = book.spine.findIndex((s) => s.href === path);
  return i >= 0 ? `ch-${i + 1}` : '';
}

export default function EbookReaderView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The book is not saved: opening the same file again continues where it was.
  const resume = useRef(s0 ? { name: fileNames(s0.file)[0] ?? '', at: numIn(s0.at, 0, 100, 0) } : null);
  const [name, setName] = useState('');
  const [book, setBook] = useState<EpubBook | null>(null);
  const [doc, setDoc] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(() => (s0 ? pickOpts(DEFAULTS, s0.prefs, { theme: ['light', 'sepia', 'dark'], font: ['serif', 'sans'], width: ['narrow', 'wide'] }) : loadPrefs()));
  const [chapter, setChapter] = useState(1);
  const [progress, setProgress] = useState(0);
  const [side, setSide] = useState(() => s0?.contents !== false);
  const [over, setOver] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const r0 = resume.current;
  useScreenState(tabId, { prefs, contents: side, ...(book ? { file: name, at: progress } : r0?.name ? { file: r0.name, at: r0.at } : {}) });

  const open = useCallback(async (f: File) => {
    setName(f.name); setError(''); setBook(null); setDoc(''); setLoading(true); setProgress(0); setChapter(1);
    try {
      const E = await import('./_epub');
      let data: Uint8Array = new Uint8Array(await f.arrayBuffer());
      // Kindle books are turned into EPUB first, on this device.
      if (/\.(mobi|azw3?|prc)$/i.test(f.name) || String.fromCharCode(...data.subarray(60, 68)) === 'BOOKMOBI') {
        const { readMobi } = await import('./_mobi');
        const m = readMobi(data);
        data = await E.buildEpub({ meta: { title: m.title, creators: m.creators, language: m.language || 'en' }, chapters: m.chapters, resources: m.resources, cover: m.cover });
      }
      const b = await E.readEpub(data);
      const { html } = await E.bookHtml(b, 'inline');
      setBook(b);
      setDoc(`<!doctype html><html lang="${E.esc(b.meta.language || 'en')}"><head><meta charset="utf-8"><style id="reader-style"></style></head><body>${html}</body></html>`);
    } catch (e) { setError((e as Error).message || 'This file could not be opened as an e-book.'); }
    finally { setLoading(false); }
  }, []);
  useLaunchFile(tabId, (f) => { void open(hostFileToFile(f)); });

  useEffect(() => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* storage full or off */ } }, [prefs]);
  const restyle = useCallback(() => {
    const d = frame.current?.contentDocument;
    const el = d?.getElementById('reader-style');
    if (el) el.textContent = readerCss(prefs);
  }, [prefs]);
  useEffect(restyle, [restyle]);

  const jump = (id: string) => {
    const d = frame.current?.contentDocument;
    const el = id ? d?.getElementById(id) : null;
    el?.scrollIntoView?.({ block: 'start' });
  };
  const sectionCount = book?.spine.length ?? 0;
  const go = (d: number) => { const n = Math.min(sectionCount, Math.max(1, chapter + d)); jump(`ch-${n}`); };

  // Links inside the book scroll the frame; links out of it open in a new tab. Nothing in the book runs.
  const onLoad = () => {
    restyle();
    const w = frame.current?.contentWindow, d = frame.current?.contentDocument;
    if (!w || !d) return;
    d.addEventListener('click', (e) => {
      const a = (e.target as Element)?.closest?.('a[href]');
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href') ?? '';
      if (href.startsWith('#')) jump(decodeURIComponent(href.slice(1)));
      else if (/^(https?|mailto):/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
    });
    const back = resume.current;
    resume.current = null;
    if (back?.name === name && back.at > 0) {
      const se = d.scrollingElement ?? d.documentElement;
      se.scrollTop = ((se.scrollHeight - se.clientHeight) * back.at) / 100;
    }
    w.addEventListener('scroll', () => {
      const se = d.scrollingElement ?? d.documentElement;
      setProgress(se.scrollHeight > se.clientHeight ? Math.round((se.scrollTop / (se.scrollHeight - se.clientHeight)) * 100) : 100);
      const secs = Array.from(d.querySelectorAll('body > section'));
      let cur = 1;
      for (const [i, s] of secs.entries()) if ((s as HTMLElement).getBoundingClientRect().top <= 40) cur = i + 1;
      setChapter(cur);
    }, { passive: true });
  };

  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs((p) => ({ ...p, [k]: v }));
  const choose = async () => { const f = await openFile([BOOK_TYPE]); if (f) await open(f.file); };
  const toc = book ? (book.toc.length ? book.toc : book.spine.map((s, i) => ({ label: `Section ${i + 1}`, href: s.href, depth: 0 }))) : [];

  return (
    <div className={cn('flex h-full min-h-0 flex-col', over && 'ring-2 ring-inset ring-accent')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void open(f); }}>
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-2 py-1">
        <Button onClick={() => void choose()}><Icon name="FolderOpen" size={13} />Open</Button>
        <IconButton label="Contents" icon="PanelLeft" active={side} disabled={!book} onClick={() => setSide((v) => !v)} />
        {book && <span className="mx-1 min-w-0 max-w-[30ch] truncate text-xs text-fg-muted" title={name}>{book.meta.title || name}{book.meta.creators.length ? ` · ${book.meta.creators.join(', ')}` : ''}</span>}
        <div className="flex-1" />
        <IconButton label="Previous chapter" icon="ChevronLeft" disabled={!book || chapter <= 1} onClick={() => go(-1)} />
        <span className="w-[9ch] text-center text-2xs tabular-nums text-fg-subtle" role="status">{book ? `${chapter} / ${sectionCount} · ${progress}%` : ''}</span>
        <IconButton label="Next chapter" icon="ChevronRight" disabled={!book || chapter >= sectionCount} onClick={() => go(1)} />
        <div className="mx-1 h-4 w-px bg-line" />
        <IconButton label="Smaller text" icon="AArrowDown" onClick={() => set('size', Math.max(70, prefs.size - 10))} />
        <span className="w-[5ch] text-center text-2xs tabular-nums text-fg-subtle">{prefs.size}%</span>
        <IconButton label="Larger text" icon="AArrowUp" onClick={() => set('size', Math.min(220, prefs.size + 10))} />
        <Select aria-label="Typeface" className="w-[86px]" value={prefs.font} onChange={(v) => set('font', v === 'sans' ? 'sans' : 'serif')} choices={[{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans' }]} />
        <Select aria-label="Line width" className="w-[96px]" value={prefs.width} onChange={(v) => set('width', v === 'wide' ? 'wide' : 'narrow')} choices={[{ value: 'narrow', label: 'Narrow' }, { value: 'wide', label: 'Wide' }]} />
        <Segmented aria-label="Colours" as="radio" value={prefs.theme} onChange={(v) => set('theme', v)} items={[{ value: 'light', label: 'Light' }, { value: 'sepia', label: 'Sepia' }, { value: 'dark', label: 'Dark' }]} />
      </div>
      <div className="flex min-h-0 flex-1">
        {book && side && (
          <nav aria-label="Contents" className="scroll-thin flex w-[260px] shrink-0 flex-col overflow-y-auto border-r border-line bg-panel py-1">
            {toc.map((t, i) => {
              const id = tocTarget(book, t);
              const current = id === `ch-${chapter}`;
              return (
                <button key={i} type="button" title={t.label} disabled={!id} onClick={() => jump(id)}
                  className={cn('block w-full truncate py-1 pr-2 text-left text-xs hover:bg-hover hover:text-fg disabled:opacity-50', current ? 'font-medium text-fg' : 'text-fg-muted')}
                  style={{ paddingLeft: 12 + t.depth * 12 }}>{t.label}</button>
              );
            })}
          </nav>
        )}
        <div className="relative min-w-0 flex-1 bg-canvas">
          {!book && !loading && !error && <div className="absolute inset-0"><Empty icon="BookOpen" title="Open an e-book" hint="Choose an EPUB, MOBI or AZW3 file, or drop one here. It is read on this device; books with DRM cannot be opened.">{r0?.name && <ReopenNote names={[r0.name]} />}<Button onClick={() => void choose()}><Icon name="FolderOpen" size={13} />Open</Button></Empty></div>}
          {error && <div className="p-6 text-sm text-danger" role="alert">{error}</div>}
          {loading && <div className="p-6 text-xs text-fg-muted" role="status">Opening {name}...</div>}
          {doc && <iframe ref={frame} title={book?.meta.title || 'Book'} sandbox="allow-same-origin" srcDoc={doc} onLoad={onLoad} className="absolute inset-0 h-full w-full border-0" />}
        </div>
      </div>
    </div>
  );
}
