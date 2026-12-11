import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Segmented, Select } from '~/components/ui';
import { cn, download } from '~/lib/util';
import { useScreenState } from '~/state/screenState';
import { oneOf, str, useScreenStart } from '~/tools/_shared/screenSave';
import { FILTERS, detectQuad, enhance, insetQuad, outputSize, pagesToPdf, rotate, scaleQuad, warp, type Img, type PageSize, type Quad, type ScanFilter } from './_scan';

/** Photos larger than this (long side) are scaled down first: plenty for a page at 300 dpi, and kind to phone memory. */
const MAX_SRC = 3000;
const DETECT = 360;

interface Page {
  id: string;
  /** The photo, scaled to at most MAX_SRC. */
  src: HTMLCanvasElement;
  quad: Quad;
  filter: ScanFilter;
  turns: number;
  out?: { url: string; jpeg: Uint8Array; width: number; height: number };
}

const rid = () => Math.random().toString(36).slice(2, 9);

async function loadPhoto(file: File): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions).catch(() => createImageBitmap(file));
  const k = Math.min(1, MAX_SRC / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

function autoQuad(src: HTMLCanvasElement): Quad {
  const k = Math.min(1, DETECT / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const small = ctx.getImageData(0, 0, c.width, c.height);
  const q = detectQuad(small);
  return q ? scaleQuad(q, src.width / c.width, src.height / c.height) : insetQuad(src.width, src.height);
}

async function render(p: Page): Promise<NonNullable<Page['out']>> {
  const ctx = p.src.getContext('2d', { willReadFrequently: true })!;
  const src: Img = ctx.getImageData(0, 0, p.src.width, p.src.height);
  const { w, h } = outputSize(p.quad);
  let img = enhance(warp(src, p.quad, w, h), p.filter);
  img = rotate(img, p.turns);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the page'))), 'image/jpeg', p.filter === 'bw' ? 0.8 : 0.86));
  return { url: URL.createObjectURL(blob), jpeg: new Uint8Array(await blob.arrayBuffer()), width: img.width, height: img.height };
}

export default function ScannerView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [pages, setPages] = useState<Page[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The photos are not saved, only the page size and the name of the PDF.
  const [size, setSize] = useState<PageSize>(() => oneOf(s0?.size, ['a4', 'letter', 'fit'] as PageSize[], 'a4'));
  const [name, setName] = useState(() => str(s0?.name, '', 200) || `Scan ${new Date().toISOString().slice(0, 10)}`);
  useScreenState(tabId, { size, name });
  const cam = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => () => { pages.forEach((p) => p.out && URL.revokeObjectURL(p.out.url)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (list: FileList | null) => {
    const files = [...(list ?? [])].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
    if (!files.length) return;
    setBusy(true);
    try {
      const made: Page[] = [];
      for (const f of files) {
        const src = await loadPhoto(f);
        const p: Page = { id: rid(), src, quad: autoQuad(src), filter: 'colour', turns: 0 };
        p.out = await render(p);
        made.push(p);
      }
      setPages((ps) => [...ps, ...made]);
      // One photo from the camera: check its corners straight away.
      if (made.length === 1) setEdit(made[0].id);
    } catch (e) {
      toast.error(`Could not open the photo: ${(e as Error).message}`);
    } finally { setBusy(false); }
  };

  const update = async (id: string, patch: Partial<Page>) => {
    const p = pages.find((x) => x.id === id);
    if (!p) return;
    const next = { ...p, ...patch };
    setBusy(true);
    try {
      const out = await render(next);
      if (p.out) URL.revokeObjectURL(p.out.url);
      setPages((ps) => ps.map((x) => (x.id === id ? { ...next, out } : x)));
    } finally { setBusy(false); }
  };
  const remove = (id: string) => setPages((ps) => { const p = ps.find((x) => x.id === id); if (p?.out) URL.revokeObjectURL(p.out.url); return ps.filter((x) => x.id !== id); });
  const move = (i: number, d: number) => setPages((ps) => { const j = i + d; if (j < 0 || j >= ps.length) return ps; const a = [...ps]; [a[i], a[j]] = [a[j], a[i]]; return a; });

  const makePdf = async () => {
    const ready = pages.filter((p) => p.out);
    if (!ready.length) return;
    setBusy(true);
    try {
      const bytes = await pagesToPdf(ready.map((p) => p.out!), size, name.trim() || 'Scan');
      download(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${(name.trim() || 'Scan').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`);
    } catch (e) { toast.error(`Could not make the PDF: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };

  const inputs = (<>
    <input ref={cam} type="file" accept="image/*" capture="environment" hidden data-testid="scan-camera" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
    <input ref={pick} type="file" accept="image/*" multiple hidden data-testid="scan-photos" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
  </>);
  const editing = pages.find((p) => p.id === edit);
  if (editing) return <>{inputs}<Adjust page={editing} busy={busy} onDone={() => setEdit(null)} onChange={(patch) => void update(editing.id, patch)} /></>;

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas" data-testid="doc-scanner">
      {inputs}
      {!pages.length ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/10 text-accent"><Icon name="ScanLine" size={30} /></div>
          <div>
            <div className="text-base font-semibold text-fg">Scan paper into a PDF</div>
            <p className="mt-1 max-w-sm text-sm text-fg-muted">Take a photo of each page on a darker surface. Devvy finds the edges, straightens and cleans each page, and makes one PDF. Photos never leave this device.</p>
          </div>
          <div className="grid w-full max-w-sm grid-cols-2 gap-2">
            <button type="button" onClick={() => cam.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-accent-fg"><Icon name="Camera" size={18} />Camera</button>
            <button type="button" onClick={() => pick.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-line-strong bg-panel text-sm font-semibold text-fg"><Icon name="Images" size={18} />Photos</button>
          </div>
          {busy && <div className="flex items-center gap-2 text-sm text-fg-muted"><Icon name="LoaderCircle" size={16} className="animate-spin" />Reading the photo…</div>}
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {pages.map((p, i) => (
                <div key={p.id} className="overflow-hidden rounded-xl border border-line bg-panel">
                  <button type="button" onClick={() => setEdit(p.id)} className="block w-full bg-raised" aria-label={`Adjust page ${i + 1}`}>
                    {p.out && <img src={p.out.url} alt={`Page ${i + 1}`} className="mx-auto max-h-56 w-auto object-contain" />}
                  </button>
                  <div className="flex items-center gap-0.5 px-1.5 py-1">
                    <span className="flex-1 pl-1 text-xs font-medium text-fg-muted">{i + 1}</span>
                    <IconButton label="Move earlier" icon="ArrowLeft" disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton label="Move later" icon="ArrowRight" disabled={i === pages.length - 1} onClick={() => move(i, 1)} />
                    <IconButton label="Delete page" icon="Trash" onClick={() => remove(p.id)} />
                  </div>
                </div>
              ))}
              <div className="flex min-h-[150px] flex-col items-stretch justify-center gap-2 rounded-xl border border-dashed border-line-strong p-3">
                <Button onClick={() => cam.current?.click()}><Icon name="Camera" size={14} />Add with camera</Button>
                <Button variant="ghost" onClick={() => pick.current?.click()}><Icon name="Images" size={14} />Add photos</Button>
              </div>
            </div>
          </div>
          <div className="shrink-0 space-y-2 border-t border-line bg-panel p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="flex flex-wrap items-center gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} aria-label="File name"
                className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-raised px-3 text-base text-fg sm:text-sm" />
              <div className="w-36"><Select aria-label="Page size" value={size} onChange={(v) => setSize(v as PageSize)} choices={[{ value: 'a4', label: 'A4 pages' }, { value: 'letter', label: 'Letter pages' }, { value: 'fit', label: 'Photo size' }]} /></div>
            </div>
            <button type="button" onClick={() => void makePdf()} disabled={busy} data-testid="scan-make-pdf"
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-accent-fg disabled:opacity-50">
              <Icon name={busy ? 'LoaderCircle' : 'FileDown'} size={18} className={busy ? 'animate-spin' : ''} />Make PDF ({pages.length} page{pages.length > 1 ? 's' : ''})
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** One page: drag its four corners onto the paper's corners, pick a look, turn it. */
function Adjust({ page, busy, onDone, onChange }: { page: Page; busy: boolean; onDone: () => void; onChange: (p: Partial<Page>) => void }) {
  const [quad, setQuad] = useState<Quad>(page.quad);
  useEffect(() => setQuad(page.quad), [page.quad]);
  const box = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const url = useRef('');
  const [src, setSrc] = useState('');
  useEffect(() => {
    page.src.toBlob((b) => { if (b) { url.current = URL.createObjectURL(b); setSrc(url.current); } }, 'image/jpeg', 0.8);
    return () => { if (url.current) URL.revokeObjectURL(url.current); };
  }, [page.src]);
  const W = page.src.width, H = page.src.height;
  const toImg = (e: RPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)), y: Math.max(0, Math.min(H, ((e.clientY - r.top) / r.height) * H)) };
  };
  const handle = Math.max(W, H) * 0.035;
  return (
    <div className="flex h-full min-h-0 flex-col bg-black" data-testid="scan-adjust">
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
        {src && (
          <div className="relative max-h-full max-w-full" style={{ aspectRatio: `${W} / ${H}`, height: '100%' }}>
            <img src={src} alt="Photo of the page" className="h-full w-full object-contain" draggable={false} />
            <svg ref={box} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full touch-none"
              onPointerMove={(e) => { if (drag.current === null) return; const p = toImg(e); setQuad((q) => q.map((c, i) => (i === drag.current ? p : c)) as Quad); }}
              onPointerUp={() => { if (drag.current !== null) { drag.current = null; onChange({ quad }); } }}>
              <polygon points={quad.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(34,211,238,0.15)" stroke="#22d3ee" strokeWidth={Math.max(W, H) * 0.004} />
              {quad.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={handle} fill="rgba(255,255,255,0.9)" stroke="#0891b2" strokeWidth={handle * 0.18}
                  className="cursor-grab" role="slider" aria-label={['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'][i] + ' corner'}
                  onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = i; }} />
              ))}
            </svg>
          </div>
        )}
        {busy && <div className="absolute right-3 top-3 rounded-full bg-black/60 p-2 text-white"><Icon name="LoaderCircle" size={18} className="animate-spin" /></div>}
      </div>
      <div className="shrink-0 space-y-3 bg-panel p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Segmented value={page.filter} onChange={(v) => onChange({ filter: v })} aria-label="Look" items={FILTERS.map((f) => ({ value: f.id, label: f.name }))} />
        </div>
        <div className="grid grid-cols-4 gap-2">
          <ToolBtn icon="ScanSearch" label="Auto" onClick={() => onChange({ quad: autoQuad(page.src) })} />
          <ToolBtn icon="Maximize" label="Whole" onClick={() => onChange({ quad: insetQuad(W, H, 0) })} />
          <ToolBtn icon="RotateCw" label="Rotate" onClick={() => onChange({ turns: page.turns + 1 })} />
          <button type="button" onClick={onDone} disabled={busy} className={cn('flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-accent text-xs font-semibold text-accent-fg disabled:opacity-60')}>
            <Icon name="Check" size={20} />Done
          </button>
        </div>
      </div>
    </div>
  );
}

function ToolBtn({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-line bg-raised text-xs font-medium text-fg active:bg-hover">
      <Icon name={icon} size={20} />{label}
    </button>
  );
}
