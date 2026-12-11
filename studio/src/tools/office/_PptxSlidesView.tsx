import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, formatBytes } from '~/lib/util';
import { openFile, refForDropped, saveFile, saveFileAs, saveSupport, type FileRef } from '~/platform/files';
import { PPTX_TYPE, SlideFrame, droppedDeck, isPptx, useDeck } from './_pptxView';
import { askConfirm } from '~/components/ask';
import { useScreenState } from '~/state/screenState';
import { fileNames, numIn, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';

interface Item { key: number; src: number }

/** Build the rearranged deck: `order` lists original slide positions; repeats are duplicates, missing ones are deleted. */
export async function buildArranged(file: Blob, order: number[]): Promise<Blob> {
  const P = await import('./_pptx');
  const deck = await P.openDeck(file);
  await P.arrangeSlides(deck, order);
  return P.saveDeck(deck);
}

export default function PptxSlidesView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The deck is not saved: the new slide order comes back when the same file is opened again.
  const resume = useRef(s0 && fileNames(s0.file)[0] ? { name: fileNames(s0.file)[0], slides: numIn(s0.slides, 0, 1e5, 0), order: Array.isArray(s0.order) ? s0.order.filter((n): n is number => Number.isInteger(n) && n >= 0) : [] } : null);
  const [file, setFile] = useState<File | null>(null);
  const [ref, setRef] = useState<FileRef | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [dragTo, setDragTo] = useState<number | null>(null);
  const nextKey = useRef(0);
  const anchor = useRef<number | null>(null);
  const dragging = useRef(false);
  const deck = useDeck(file);
  const total = deck.slides.length;

  const reset = useCallback((n: number) => { nextKey.current = n; setItems(Array.from({ length: n }, (_, i) => ({ key: i, src: i }))); setSel(new Set()); }, []);
  // The list follows the file: when a deck finishes loading, start from its own order (or the order saved for it).
  useEffect(() => {
    if (deck.status !== 'ready') return;
    const n = deck.slides.length, back = resume.current;
    if (back && file?.name === back.name && back.slides === n && back.order.length && back.order.every((i) => i < n)) {
      resume.current = null;
      nextKey.current = back.order.length; setItems(back.order.map((src, key) => ({ key, src }))); setSel(new Set());
    } else { if (file) resume.current = null; reset(n); }
  }, [deck, reset]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback((f: File, r: FileRef) => {
    if (!isPptx(f)) { toast.error('Choose a .pptx file. Save older .ppt files as .pptx first.'); return; }
    setFile(f); setRef(r);
  }, []);
  const r0 = resume.current;
  useScreenState(tabId, file && deck.status === 'ready' ? { file: file.name, slides: total, order: items.map((it) => it.src) } : r0 ? { file: r0.name, slides: r0.slides, order: r0.order } : {});
  const dirty = useMemo(() => items.length !== total || items.some((it, i) => it.src !== i), [items, total]);
  const open = async () => {
    if (dirty && !(await askConfirm({ title: 'The slide changes have not been saved. Open another file and lose them?', confirmLabel: 'Open another file', danger: true }))) return;
    try { const o = await openFile([PPTX_TYPE]); if (o) load(o.file, o.ref); } catch (e) { toast.error((e as Error).message); }
  };

  const picked = () => items.map((it, i) => (sel.has(it.key) ? i : -1)).filter((i) => i >= 0);
  const click = (i: number, e: React.MouseEvent) => {
    const key = items[i].key;
    if (e.shiftKey && anchor.current != null) {
      const a = items.findIndex((it) => it.key === anchor.current), lo = Math.min(a < 0 ? i : a, i), hi = Math.max(a < 0 ? i : a, i);
      setSel(new Set(items.slice(lo, hi + 1).map((it) => it.key)));
    } else if (e.metaKey || e.ctrlKey) { const s = new Set(sel); if (s.has(key)) s.delete(key); else s.add(key); setSel(s); anchor.current = key; }
    else { setSel(new Set([key])); anchor.current = key; }
  };
  const remove = () => {
    if (!sel.size) return;
    if (sel.size >= items.length) { toast.error('A presentation needs at least one slide.'); return; }
    setItems(items.filter((it) => !sel.has(it.key))); setSel(new Set());
  };
  const duplicate = () => {
    if (!sel.size) return;
    const out: Item[] = [], fresh = new Set<number>();
    for (const it of items) { out.push(it); if (sel.has(it.key)) { const key = nextKey.current++; out.push({ key, src: it.src }); fresh.add(key); } }
    setItems(out); setSel(fresh);
  };
  const move = (by: -1 | 1) => {
    const idx = picked();
    if (!idx.length) return;
    const out = items.slice();
    for (const i of by < 0 ? idx : idx.reverse()) {
      const j = i + by;
      if (j < 0 || j >= out.length || sel.has(out[j].key)) continue;
      [out[i], out[j]] = [out[j], out[i]];
    }
    setItems(out);
  };
  const moveTo = (to: number) => {
    const moving = items.filter((it) => sel.has(it.key));
    if (!moving.length) return;
    const before = items.slice(0, to).filter((it) => !sel.has(it.key)).length;
    const rest = items.filter((it) => !sel.has(it.key));
    setItems([...rest.slice(0, before), ...moving, ...rest.slice(before)]);
  };
  const reverse = () => setItems(items.slice().reverse());

  const save = async (as: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const blob = await buildArranged(file, items.map((it) => it.src));
      const name = ref?.name ?? file.name;
      const done = as ? await saveFileAs(name.replace(/(\.pptx|\.pptm)?$/i, '-arranged.pptx'), blob, [PPTX_TYPE]) : await saveFile(ref, blob, [PPTX_TYPE], name);
      if (!done) return;
      toast.success(done.writable ? `Saved ${done.name}` : `Downloaded ${done.name}`, { description: `${items.length} slides, ${formatBytes(blob.size)}` });
      // Continue from what was saved, so further edits apply to the new arrangement.
      setRef(done); setFile(new File([blob], done.name, { type: PPTX_TYPE.mime }));
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!items.length) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Delete' || e.key === 'Backspace') remove();
    else if (mod && e.key.toLowerCase() === 'd') duplicate();
    else if (mod && e.key.toLowerCase() === 'a') setSel(new Set(items.map((it) => it.key)));
    else if (mod && e.key.toLowerCase() === 's') void save(e.shiftKey);
    else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) move(-1);
    else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) move(1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const idx = picked();
      const i = Math.min(items.length - 1, Math.max(0, (idx.length ? idx[e.key === 'ArrowLeft' ? 0 : idx.length - 1] : -1) + (e.key === 'ArrowLeft' ? -1 : 1)));
      setSel(new Set([items[i].key])); anchor.current = items[i].key;
    } else return;
    e.preventDefault();
  };

  const fileDrop = {
    onDragOver: (e: React.DragEvent) => { if (dragging.current) return; e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { if (dragging.current) return; e.preventDefault(); setOver(false); const f = droppedDeck(e); if (f) load(f, refForDropped(f)); else toast.error('Drop a .pptx file.'); },
  };
  const inPlace = !!ref?.writable && saveSupport() === 'in-place';
  const changes = total ? [items.length !== total ? `${items.length} slides (was ${total})` : '', dirty ? 'not saved' : ''].filter(Boolean).join(' · ') : '';

  return (
    <div className={cn('flex h-full min-h-0 flex-col bg-canvas outline-none', over && 'ring-2 ring-inset ring-accent')} tabIndex={0} onKeyDown={onKey} {...fileDrop}>
      <PaneHead title="Slide organiser" right={<>
        <IconButton label="Move earlier" keys="Alt+←" icon="ArrowLeft" disabled={!sel.size} onClick={() => move(-1)} />
        <IconButton label="Move later" keys="Alt+→" icon="ArrowRight" disabled={!sel.size} onClick={() => move(1)} />
        <IconButton label="Duplicate" keys="Ctrl+D" icon="CopyPlus" disabled={!sel.size} onClick={duplicate} />
        <IconButton label="Delete" keys="Del" icon="Trash2" disabled={!sel.size} onClick={remove} />
        <IconButton label="Reverse the order" icon="ArrowLeftRight" disabled={items.length < 2} onClick={reverse} />
        <IconButton label="Undo all changes" icon="RotateCcw" disabled={!dirty} onClick={() => reset(total)} />
        <Button size="sm" variant="primary" disabled={!items.length || busy || (!dirty && inPlace)} onClick={() => save(false)}>{busy ? 'Saving…' : inPlace ? 'Save' : 'Download'}</Button>
        <Button size="sm" disabled={!items.length || busy} onClick={() => save(true)}>Save As</Button>
      </>}>
        <Button size="sm" onClick={open}><Icon name="FolderOpen" size={13} />Open</Button>
        {file && <span className="truncate text-xs text-fg-muted">{ref?.name ?? file.name}{changes ? ` · ${changes}` : ''}</span>}
      </PaneHead>
      {deck.status === 'idle' && <Empty icon="GalleryHorizontalEnd" title="Open a presentation to rearrange" hint="Choose Open or drop a .pptx file here. Drag slides to reorder them, then save.">{r0 && <ReopenNote names={[r0.name]} />}<Button variant="primary" onClick={open}>Open a .pptx file</Button></Empty>}
      {deck.status === 'loading' && <Empty icon="Loader" title="Reading the slides" hint="Large decks take a few seconds." />}
      {deck.status === 'error' && <Empty icon="TriangleAlert" title="This file could not be opened" hint={deck.error}><Button onClick={open}>Open another file</Button></Empty>}
      {deck.status === 'ready' && !total && <Empty icon="GalleryHorizontalEnd" title="This presentation has no slides"><Button onClick={open}>Open another file</Button></Empty>}
      {deck.status === 'ready' && total > 0 && (
        <div className="scroll-thin min-h-0 flex-1 overflow-auto p-3" onClick={(e) => { if (e.target === e.currentTarget) setSel(new Set()); }}>
          {deck.renderError && <div className="mb-2 rounded border border-line bg-warn/10 px-3 py-1 text-xs text-warn">The slides could not be drawn ({deck.renderError}). Slide titles are shown instead; reordering still works.</div>}
          <div className="flex flex-wrap gap-3" role="listbox" aria-label="Slides" aria-multiselectable>
            {items.map((it, i) => {
              const s = deck.slides[it.src];
              const copy = items.findIndex((x) => x.src === it.src) !== i;
              return (
                <div key={it.key} role="option" aria-selected={sel.has(it.key)} aria-label={`Slide ${i + 1}${s?.title ? `: ${s.title}` : ''}`} draggable
                  onClick={(e) => click(i, e)}
                  onDragStart={(e) => { dragging.current = true; if (!sel.has(it.key)) setSel(new Set([it.key])); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
                  onDragEnd={() => { dragging.current = false; setDragTo(null); }}
                  onDragOver={(e) => { if (!dragging.current) return; e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setDragTo(e.clientX > r.left + r.width / 2 ? i + 1 : i); }}
                  onDrop={(e) => { if (!dragging.current) return; e.preventDefault(); e.stopPropagation(); if (dragTo != null) moveTo(dragTo); dragging.current = false; setDragTo(null); }}
                  className={cn('relative cursor-grab rounded-lg border p-1.5', sel.has(it.key) ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:bg-hover',
                    dragTo === i && 'before:absolute before:-left-2 before:inset-y-0 before:w-0.5 before:bg-accent', dragTo === i + 1 && i === items.length - 1 && 'after:absolute after:-right-2 after:inset-y-0 after:w-0.5 after:bg-accent')}>
                  <SlideFrame deck={deck} index={it.src} width={200} className="rounded" />
                  <div className="mt-1 flex w-[200px] items-center gap-1.5 text-2xs text-fg-muted">
                    <span className="tabular-nums text-fg">{i + 1}</span><span className="truncate">{s?.title}</span>
                    {copy && <span className="ml-auto shrink-0 text-accent">copy</span>}{it.src !== i && !copy && <span className="ml-auto shrink-0 text-fg-subtle">was {it.src + 1}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
