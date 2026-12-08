/** Pieces shared by the PowerPoint viewer and the slide organiser: rendering a deck and showing a slide at any size. */
import { useEffect, useRef, useState } from 'react';
import type { Rendered } from '~/tools/pdf/_office';
import { MIME } from './_ooxml';
import type { SlideContent } from './_pptx';

export const PPTX_TYPE = { description: 'PowerPoint presentation', extensions: ['pptx', 'pptm'], mime: MIME.pptx };
export const isPptx = (f: File) => /\.(pptx|pptm)$/i.test(f.name);

export interface DeckView {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error?: string;
  /** Slides drawn off screen; absent when drawing failed but the text could still be read. */
  rendered?: Rendered;
  slides: SlideContent[];
  /** Size of one drawn slide in CSS pixels. */
  px: { w: number; h: number };
  /** Slide size in inches. */
  inches: { w: number; h: number };
  renderError?: string;
}
const IDLE: DeckView = { status: 'idle', slides: [], px: { w: 960, h: 540 }, inches: { w: 13.333, h: 7.5 } };

/** Read a deck's text and notes and draw its slides. Everything is released when the file changes or the view closes. */
export function useDeck(file: Blob | null): DeckView {
  const [state, setState] = useState<DeckView>(IDLE);
  useEffect(() => {
    if (!file) { setState(IDLE); return; }
    let dead = false, held: Rendered | null = null;
    setState({ ...IDLE, status: 'loading' });
    (async () => {
      const P = await import('./_pptx');
      const deck = await P.openDeck(file);
      const slides = await P.readSlides(deck);
      const inches = { w: deck.width / P.EMU_IN, h: deck.height / P.EMU_IN };
      let rendered: Rendered | undefined, renderError: string | undefined;
      if (slides.length) {
        try { rendered = await (await import('./_pptxPdf')).renderSlides(file); } catch (e) { renderError = (e as Error).message; }
      }
      if (dead) { rendered?.dispose(); return; }
      held = rendered ?? null;
      const el = rendered?.pages[0];
      const w = (el && (parseFloat(el.style.width) || el.offsetWidth)) || 960;
      setState({ status: 'ready', rendered, slides, inches, px: { w, h: (w * inches.h) / inches.w }, renderError });
    })().catch((e) => { if (!dead) setState({ ...IDLE, status: 'error', error: (e as Error).message }); });
    return () => { dead = true; held?.dispose(); };
  }, [file]);
  return state;
}

/** One slide scaled to `width` CSS pixels. Falls back to the slide's title when it could not be drawn. */
export function SlideFrame({ deck, index, width, className }: { deck: DeckView; index: number; width: number; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const el = deck.rendered?.pages[index];
  const height = (width * deck.px.h) / deck.px.w;
  // A slide is copied into the page only once it scrolls near the view, so a deck of hundreds of slides
  // does not hold a copy of every slide in every thumbnail at once.
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const h = host.current;
    if (seen || !h || !el) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '600px' });
    io.observe(h);
    return () => io.disconnect();
  }, [seen, el]);
  useEffect(() => {
    const h = host.current;
    if (!h || !el || !seen) return;
    const copy = el.cloneNode(true) as HTMLElement;
    copy.style.margin = '0'; copy.style.position = 'absolute'; copy.style.left = '0'; copy.style.top = '0'; copy.style.transformOrigin = '0 0';
    h.replaceChildren(copy);
    return () => { h.replaceChildren(); };
  }, [el, seen]);
  useEffect(() => {
    const copy = host.current?.firstElementChild as HTMLElement | null;
    if (copy) copy.style.transform = `scale(${width / deck.px.w})`;
  }, [el, seen, width, deck.px.w]);
  if (!el) {
    const s = deck.slides[index];
    return (
      <div className={className} style={{ width, height, background: '#fff', color: '#333', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: width * 0.06, textAlign: 'center', fontSize: Math.max(9, width / 22) }}>
        {s?.title || s?.paras[0]?.text || `Slide ${index + 1}`}
      </div>
    );
  }
  return <div ref={host} className={className} style={{ width, height, position: 'relative', overflow: 'hidden', background: '#fff', pointerEvents: 'none' }} />;
}

/** Width and height of an element, kept current. Works for an element that is mounted later. */
export function useSize<T extends HTMLElement>(): [(el: T | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size];
}

/** The first .pptx among dropped files, or null. */
export function droppedDeck(e: React.DragEvent): File | null {
  return Array.from(e.dataTransfer?.files ?? []).find(isPptx) ?? null;
}
