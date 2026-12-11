import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Segmented } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, numIn, oneOf, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, formatBytes } from '~/lib/util';
import { makeCanvas } from '~/tools/_shared/image';
import { bitmapOf } from './_canvas';
import { difference } from './_pixels';
import { CanvasStage, copyCanvas, ImageDrop, pickImage, saveCanvas, Slider, useFit } from './_ViewBits';

type Side = { file: File; url: string; w: number; h: number };
type Mode = 'slider' | 'side' | 'diff';

function useSide(): [Side | null, (f: File | null) => void] {
  const [side, setSide] = useState<Side | null>(null);
  const load = (f: File | null) => {
    if (!f) return setSide((s) => { if (s) URL.revokeObjectURL(s.url); return null; });
    bitmapOf(f).then((b) => setSide((s) => { if (s) URL.revokeObjectURL(s.url); return { file: f, url: URL.createObjectURL(f), w: b.width, h: b.height }; }))
      .catch(() => import('sonner').then(({ toast }) => toast.error('That file could not be read as an image.')));
  };
  return [side, load];
}

/**
 * The slider stage is its own component so that it is measured when it first appears: it is only shown once both
 * images are in, after the view's first render (measuring from the view itself left it at 0 x 0, a blank stage).
 */
function SliderStage({ a, b, pos, setPos }: { a: Side; b: Side; pos: number; setPos: (v: number) => void }) {
  const stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null);
  const fit = useFit(stage, a.w, a.h, 16);
  const drag = (e: React.PointerEvent) => {
    const r = frame.current?.getBoundingClientRect();
    if (r) setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div ref={stage} className="checker flex h-full items-center justify-center overflow-hidden">
      <div ref={frame} style={{ width: fit.width, height: fit.height }} className="relative cursor-ew-resize touch-none select-none overflow-hidden shadow-lg"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => e.buttons === 1 && drag(e)}>
        <img src={b.url} alt="After" draggable={false} className="absolute inset-0 h-full w-full" />
        <img src={a.url} alt="Before" draggable={false} className="absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
        <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]" style={{ left: `${pos}%` }}>
          <div className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-black shadow-md"><Icon name="ChevronsLeftRight" size={14} /></div>
        </div>
        <span className={cn('absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-2xs text-white', pos < 12 && 'opacity-0')}>Before</span>
        <span className={cn('absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-2xs text-white', pos > 88 && 'opacity-0')}>After</span>
      </div>
    </div>
  );
}

export default function CompareView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [a, setA] = useSide(), [b, setB] = useSide();
  const [mode, setMode] = useState<Mode>(() => oneOf(s0?.mode, ['slider', 'side', 'diff'] as const, 'slider'));
  const [pos, setPos] = useState(() => numIn(s0?.pos, 0, 100, 50));
  const [boost, setBoost] = useState(() => numIn(s0?.boost, 1, 20, 4));
  const [tol, setTol] = useState(() => numIn(s0?.tol, 0, 64, 0));
  const [was] = useState(() => [fileNames(s0?.before)[0] ?? '', fileNames(s0?.after)[0] ?? '']);
  useScreenState(tabId, { mode, pos, boost, tol, before: a?.file.name ?? was[0], after: b?.file.name ?? was[1] });
  const reopen = [!a && was[0], !b && was[1]].filter((x): x is string => !!x);
  const [diff, setDiff] = useState<{ canvas: HTMLCanvasElement; share: number } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (mode !== 'diff' || !a || !b) return;
    let stale = false;
    (async () => {
      const [ba, bb] = await Promise.all([bitmapOf(a.file), bitmapOf(b.file)]);
      const ca = makeCanvas(a.w, a.h), cb = makeCanvas(a.w, a.h);
      ca.ctx.drawImage(ba, 0, 0); cb.ctx.drawImage(bb, 0, 0, a.w, a.h);
      const da = ca.ctx.getImageData(0, 0, a.w, a.h), db = cb.ctx.getImageData(0, 0, a.w, a.h), out = ca.ctx.createImageData(a.w, a.h);
      const share = difference(da.data, db.data, out.data, boost, tol);
      ca.ctx.putImageData(out, 0, 0);
      if (!stale) { setDiff({ canvas: ca.canvas, share }); setVersion((v) => v + 1); }
    })();
    return () => { stale = true; };
  }, [mode, a, b, boost, tol]);

  const sameSize = a && b && a.w === b.w && a.h === b.h;
  const info = useMemo(() => (s: Side | null) => (s ? `${s.w} x ${s.h} px, ${formatBytes(s.file.size)}` : ''), []);
  const swap = () => { const fa = a?.file ?? null, fb = b?.file ?? null; setA(fb); setB(fa); };

  const slot = (label: string, side: Side | null, set: (f: File | null) => void) => (
    <ImageDrop onFile={set} has={!!side} pasteTarget={false} title={`Add the ${label.toLowerCase()} image`} hint="Drop it here or click to choose." className="h-full flex-1">
      <div className="flex h-full flex-col">
        <div className="checker flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">{side && <img src={side.url} alt={label} className="max-h-full max-w-full object-contain shadow-lg" />}</div>
      </div>
    </ImageDrop>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Compare" right={<>
        <IconButton label="Swap before and after" icon="ArrowLeftRight" onClick={swap} disabled={!a && !b} />
        <IconButton label="Clear both" icon="Trash" onClick={() => { setA(null); setB(null); setDiff(null); }} disabled={!a && !b} />
      </>}>
        <Segmented value={mode} onChange={setMode} items={[{ value: 'slider', label: 'Slider' }, { value: 'side', label: 'Side by side' }, { value: 'diff', label: 'Difference' }]} />
        {a && b && !sameSize && <span className="truncate text-2xs text-warn">Sizes differ. The second image is scaled to match the first.</span>}
      </PaneHead>
      <div className="flex h-7 shrink-0 items-center gap-3 border-b border-line px-3 text-2xs text-fg-subtle">
        {(['Before', 'After'] as const).map((label, i) => { const s = i ? b : a, set = i ? setB : setA; return (
          <div key={label} className="flex min-w-0 flex-1 items-center gap-2">
            <span className="eyebrow">{label}</span>
            <span className="truncate font-mono text-fg-muted">{s ? s.file.name : 'No image'}</span><span className="shrink-0">{info(s)}</span>
            <button type="button" className="ml-auto shrink-0 text-accent hover:underline" onClick={() => pickImage(set)}>{s ? 'Replace' : 'Choose'}</button>
          </div>); })}
      </div>
      <ReopenNote names={reopen} className="m-2" />
      <div className="min-h-0 flex-1">
        {!a || !b || mode === 'side' ? (
          <div className="flex h-full divide-x divide-line">{slot('Before', a, setA)}{slot('After', b, setB)}</div>
        ) : mode === 'slider' ? (
          <SliderStage a={a} b={b} pos={pos} setPos={setPos} />
        ) : (
          <CanvasStage source={diff?.canvas ?? null} version={version} checker={false} className="bg-black" />
        )}
      </div>
      {a && b && mode === 'slider' && (
        <div className="flex h-9 shrink-0 items-center gap-3 border-t border-line px-3">
          <span className="text-xs text-fg-muted">Position</span>
          <input type="range" aria-label="Slider position" min={0} max={100} step={0.5} value={pos} onChange={(e) => setPos(Number(e.target.value))} className="h-6 flex-1 accent-[rgb(var(--accent))]" />
          <span className="w-10 text-right font-mono text-2xs text-fg">{Math.round(pos)}%</span>
        </div>
      )}
      {a && b && mode === 'diff' && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-line px-3 py-2">
          <div className="text-xs text-fg-muted">Pixels that differ: <b className="font-mono text-fg">{diff ? `${(diff.share * 100).toFixed(2)}%` : '...'}</b>{diff && diff.share === 0 && <span className="ml-2 text-accent">Identical</span>}</div>
          <div className="w-44"><Slider label="Brightness of differences" value={boost} onChange={setBoost} min={1} max={20} unit="x" /></div>
          <div className="w-44"><Slider label="Ignore differences up to" value={tol} onChange={setTol} min={0} max={64} /></div>
          <div className="ml-auto flex gap-1.5">
            <Button disabled={!diff} onClick={() => diff && copyCanvas(diff.canvas)}><Icon name="Copy" size={13} />Copy</Button>
            <Button variant="primary" disabled={!diff} onClick={() => diff && saveCanvas(diff.canvas, 'difference.png')}><Icon name="Download" size={13} />Download</Button>
          </div>
        </div>
      )}
    </div>
  );
}
