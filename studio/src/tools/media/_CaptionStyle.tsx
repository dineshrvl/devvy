/**
 * Caption style (presets and settings) and a live preview of the captions over a video, shared by Auto captions
 * and Auto clips. The preview follows the engine's drawing (captions.py to_ass): sizes and margins are a share of
 * the picture's height, the box and the word highlight match; the letter shapes come from the browser's font.
 */
import { useEffect, useRef, useState } from 'react';
import { Segmented, Select, Switch } from '~/components/ui';
import { cn } from '~/lib/util';
import { cueAt, PRESETS, presetOf, type CaptionStyle, type Cue } from './_captions';

const Row = ({ label, children, htmlFor }: { label: string; children: React.ReactNode; htmlFor?: string }) => (
  <div className="flex items-center justify-between gap-2"><label htmlFor={htmlFor} className="text-xs text-fg-muted">{label}</label>{children}</div>
);

export function CaptionStyleEditor({ style, onChange, compact = false }: { style: CaptionStyle; onChange: (s: CaptionStyle) => void; compact?: boolean }) {
  const set = <K extends keyof CaptionStyle>(k: K, v: CaptionStyle[K]) => onChange({ ...style, [k]: v });
  const preset = presetOf(style);
  const range = (k: 'size' | 'margin' | 'max_chars' | 'box_opacity', label: string, min: number, max: number, step: number, unit: string) => (
    <Row label={label} htmlFor={`cap-${k}`}>
      <div className="flex items-center gap-2">
        <input id={`cap-${k}`} type="range" aria-label={label} min={min} max={max} step={step} value={style[k]} onChange={(e) => set(k, Number(e.target.value))} className="w-28 accent-[rgb(var(--accent))]" />
        <span className="w-12 text-right font-mono text-2xs text-fg-subtle">{style[k]}{unit}</span>
      </div>
    </Row>
  );
  return (
    <div className="space-y-2">
      <div>
        <div className="mb-1 text-xs text-fg-muted">Style</div>
        <Select value={preset} onChange={(v) => { const p = PRESETS.find((x) => x.id === v); if (p) onChange({ ...p.style }); }}
          choices={[...PRESETS.map((p) => ({ value: p.id, label: p.name })), ...(preset === 'custom' ? [{ value: 'custom', label: 'Custom' }] : [])]} />
        <div className="mt-1 text-2xs text-fg-subtle">{PRESETS.find((p) => p.id === preset)?.hint ?? 'Your own settings.'}</div>
      </div>
      {range('size', 'Text size', 2, 15, 0.5, '%')}
      <Row label="Position"><Segmented value={style.position} onChange={(v) => set('position', v)} aria-label="Position" items={[{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }]} /></Row>
      {style.position !== 'middle' && range('margin', 'Distance from the edge', 0, 30, 1, '%')}
      <Row label="Word highlight">
        <Segmented value={style.mode} onChange={(v) => set('mode', v)} aria-label="Word highlight" items={[{ value: 'none', label: 'Off' }, { value: 'word', label: 'Word' }, { value: 'karaoke', label: 'Karaoke' }]} />
      </Row>
      {range('max_chars', 'Characters per line', 8, 60, 1, '')}
      <Row label="Lines"><Segmented value={String(style.lines) as '1' | '2' | '3'} onChange={(v) => set('lines', Number(v))} aria-label="Lines" items={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]} /></Row>
      <Row label="Box behind the text" htmlFor="cap-box"><Switch id="cap-box" checked={style.box} onChange={(v) => set('box', v)} /></Row>
      {style.box && range('box_opacity', 'Box opacity', 0, 100, 5, '%')}
      {!compact && <>
        <Row label="Bold" htmlFor="cap-bold"><Switch id="cap-bold" checked={style.bold} onChange={(v) => set('bold', v)} /></Row>
        <Row label="Capital letters" htmlFor="cap-upper"><Switch id="cap-upper" checked={style.uppercase} onChange={(v) => set('uppercase', v)} /></Row>
      </>}
      <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
        {([['color', 'Text'], ['highlight', 'Highlight'], ['outline', style.box ? 'Box' : 'Outline']] as const).map(([k, label]) => (
          <label key={k} className="flex items-center gap-1.5">
            <input type="color" aria-label={`${label} colour`} value={style[k]} onChange={(e) => set(k, e.target.value)} className="h-6 w-7 cursor-pointer rounded border border-line bg-transparent p-0" />
            <span className="text-2xs">{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/** The caption on screen at `time`, drawn over a picture `height` pixels tall. */
export function CaptionOverlay({ cues, style, time, height }: { cues: Cue[]; style: CaptionStyle; time: number; height: number }) {
  const at = cueAt(cues, time);
  if (!at || height <= 0) return null;
  const size = Math.max(8, (height * style.size) / 100);
  const margin = (height * style.margin) / 100;
  const outline = Math.max(1, size * 0.08);
  const shadow = style.box ? undefined
    : [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]].map(([x, y]) => `${x * outline}px ${y * outline}px 0 ${style.outline}`).join(',');
  let k = 0;
  return (
    <div className={cn('pointer-events-none absolute inset-x-[5%] flex flex-col items-center text-center leading-tight', style.position === 'middle' && 'top-1/2 -translate-y-1/2')}
      style={style.position === 'top' ? { top: margin } : style.position === 'bottom' ? { bottom: margin } : undefined} data-testid="caption-overlay">
      {at.cue.lines.map((line, li) => (
        <div key={li} className="whitespace-pre-wrap" style={{
          fontFamily: 'Arial, Helvetica, sans-serif', fontSize: size, fontWeight: style.bold ? 700 : 400, color: style.color, textShadow: shadow,
          textTransform: style.uppercase ? 'uppercase' : undefined,
          ...(style.box ? { background: rgba(style.outline, style.box_opacity / 100), padding: `0 ${size * 0.18}px` } : {}),
        }}>
          {line.map((w, wi) => {
            const i = k++;
            const lit = (style.mode === 'word' && i === at.word) || (style.mode === 'karaoke' && i <= at.word);
            return <span key={wi}>{wi > 0 && !w.glue ? ' ' : ''}<span style={lit ? { color: style.highlight } : undefined}>{w.text}</span></span>;
          })}
        </div>
      ))}
    </div>
  );
}

/** The height a media element is drawn at, kept up to date as the layout changes. */
export function useDrawnHeight<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const v = el as unknown as HTMLVideoElement;
      // A video is letterboxed inside its box: the picture's height is what the captions are sized from.
      if (v.videoWidth && v.videoHeight && el.clientWidth && el.clientHeight) {
        const scale = Math.min(el.clientWidth / v.videoWidth, el.clientHeight / v.videoHeight);
        setH(v.videoHeight * scale);
      } else setH(el.clientHeight);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    el.addEventListener('loadedmetadata', measure);
    return () => { ro?.disconnect(); el.removeEventListener('loadedmetadata', measure); };
  });
  return [ref, h] as const;
}
