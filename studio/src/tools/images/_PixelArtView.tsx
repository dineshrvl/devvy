import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, Select, Switch } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { oneOf, str, useScreenStart } from '~/tools/_shared/screenSave';
import { cn } from '~/lib/util';
import { makeCanvas } from '~/tools/_shared/image';
import { cellToHex, deserialize, floodFill, gridToRgba, hexToCell, linePoints, PALETTE, resizeGrid, serialize, type Grid } from './_pixelart';
import { ColorInput, copyCanvas, ExportButtons, Group, Row, saveCanvas, useFit } from './_ViewBits';

const KEY = 'devvy:pixel-art:drawing';
type Tool = 'pencil' | 'eraser' | 'fill' | 'picker';
const TOOLS: { id: Tool; label: string; icon: string; key: string }[] = [
  { id: 'pencil', label: 'Pencil', icon: 'Pencil', key: 'B' }, { id: 'eraser', label: 'Eraser', icon: 'Eraser', key: 'E' },
  { id: 'fill', label: 'Fill', icon: 'PaintBucket', key: 'G' }, { id: 'picker', label: 'Pick colour', icon: 'Pipette', key: 'I' },
];
const SIZES = [8, 16, 24, 32, 48, 64];

function exportCanvas(grid: Grid, n: number, scale: number): HTMLCanvasElement {
  const small = makeCanvas(n, n);
  small.ctx.putImageData(new ImageData(gridToRgba(grid, n) as any, n, n), 0, 0);
  const out = makeCanvas(n * scale, n * scale);
  out.ctx.imageSmoothingEnabled = false;
  out.ctx.drawImage(small.canvas, 0, 0, n * scale, n * scale);
  return out.canvas;
}

export default function PixelArtView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const saved = useRef((s0 && deserialize(str(s0.drawing, '', 2_000_000))) || deserialize(typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null));
  const [n, setN] = useState(saved.current?.n ?? 16);
  const [grid, setGrid] = useState<Grid>(() => saved.current?.grid ?? new Uint32Array(16 * 16));
  const [undoStack, setUndo] = useState<{ n: number; grid: Grid }[]>([]);
  const [redoStack, setRedo] = useState<{ n: number; grid: Grid }[]>([]);
  const [tool, setTool] = useState<Tool>(() => oneOf(s0?.tool, TOOLS.map((t) => t.id), 'pencil'));
  const [color, setColor] = useState(() => (/^#[0-9a-f]{6}$/i.test(str(s0?.color)) ? str(s0?.color) : '#ed1c24'));
  const [recent, setRecent] = useState<string[]>([]);
  const [lines, setLines] = useState(() => (typeof s0?.lines === 'boolean' ? s0.lines : true));
  const [scale, setScale] = useState(() => oneOf(s0?.scale, ['1', '2', '4', '8', '16', '32'], '16'));
  const drawing = useMemo(() => serialize(grid, n), [grid, n]);
  useScreenState(tabId, { drawing, tool, color, lines, scale });
  const wrap = useRef<HTMLDivElement>(null), el = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ last: [number, number]; work: Grid } | null>(null);
  const fit = useFit(wrap, 1, 1, 20);

  useEffect(() => { try { localStorage.setItem(KEY, serialize(grid, n)); } catch { /* storage unavailable */ } }, [grid, n]);

  // Draw at a whole number of device pixels per cell so cell edges stay sharp.
  useEffect(() => {
    const c = el.current;
    if (!c || !fit.width) return;
    const cell = Math.max(2, Math.floor((fit.width * (window.devicePixelRatio || 1)) / n)), size = cell * n;
    if (c.width !== size) { c.width = size; c.height = size; }
    const ctx = c.getContext('2d')!;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = grid[y * n + x];
      ctx.fillStyle = v ? cellToHex(v) : (x + y) % 2 ? '#d4d4d8' : '#f4f4f5';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
    if (lines && cell >= 6) {
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 1; i < n; i++) { ctx.moveTo(i * cell + 0.5, 0); ctx.lineTo(i * cell + 0.5, size); ctx.moveTo(0, i * cell + 0.5); ctx.lineTo(size, i * cell + 0.5); }
      ctx.stroke();
    }
  }, [grid, n, lines, fit.width]);

  const remember = () => { setUndo((u) => [...u.slice(-59), { n, grid }]); setRedo([]); };
  const undo = () => { const u = undoStack[undoStack.length - 1]; if (!u) return; setRedo((r) => [...r, { n, grid }]); setUndo((s) => s.slice(0, -1)); setN(u.n); setGrid(u.grid); };
  const redo = () => { const r = redoStack[redoStack.length - 1]; if (!r) return; setUndo((u) => [...u, { n, grid }]); setRedo((s) => s.slice(0, -1)); setN(r.n); setGrid(r.grid); };
  const pickColor = (c: string) => { setColor(c); if (!PALETTE.includes(c.toLowerCase())) setRecent((r) => [c, ...r.filter((x) => x !== c)].slice(0, 8)); };

  const cellAt = (e: React.PointerEvent): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))), Math.min(n - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * n)))];
  };
  const onDown = (e: React.PointerEvent) => {
    const [x, y] = cellAt(e), erase = tool === 'eraser' || e.button === 2;
    if (tool === 'picker') { const v = grid[y * n + x]; if (v) { pickColor(cellToHex(v)); setTool('pencil'); } return; }
    remember();
    if (tool === 'fill' && !erase) { setGrid(floodFill(grid, n, x, y, hexToCell(color))); return; }
    const work = new Uint32Array(grid);
    work[y * n + x] = erase ? 0 : hexToCell(color);
    stroke.current = { last: [x, y], work };
    e.currentTarget.setPointerCapture(e.pointerId);
    setGrid(new Uint32Array(work));
  };
  const onMove = (e: React.PointerEvent) => {
    const s = stroke.current;
    if (!s) return;
    const [x, y] = cellAt(e);
    if (x === s.last[0] && y === s.last[1]) return;
    const v = tool === 'eraser' || (e.buttons & 2) ? 0 : hexToCell(color);
    for (const [px, py] of linePoints(s.last[0], s.last[1], x, y)) s.work[py * n + px] = v;
    s.last = [x, y];
    setGrid(new Uint32Array(s.work));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, [role=combobox]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (t) setTool(t.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const resize = (to: number) => { if (to === n) return; remember(); setGrid(resizeGrid(grid, n, to)); setN(to); };
  const empty = !grid.some((v) => v !== 0), px = n * Number(scale);
  const swatch = (c: string) => (
    <button key={c} type="button" aria-label={`Colour ${c}`} title={c} onClick={() => { pickColor(c); if (tool === 'eraser' || tool === 'picker') setTool('pencil'); }}
      className={cn('h-6 rounded border', color.toLowerCase() === c.toLowerCase() ? 'border-accent ring-2 ring-accent' : 'border-line-strong')} style={{ background: c }} />
  );

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Canvas" right={<>
          <IconButton label="Undo" keys="⌘Z" icon="Undo2" disabled={!undoStack.length} onClick={undo} />
          <IconButton label="Redo" keys="⌘⇧Z" icon="Redo2" disabled={!redoStack.length} onClick={redo} />
          <IconButton label="Clear the canvas" icon="Trash" disabled={empty} onClick={() => { remember(); setGrid(new Uint32Array(n * n)); }} />
        </>}>
          <div className="flex items-center gap-0.5">
            {TOOLS.map((t) => <IconButton key={t.id} label={t.label} keys={t.key} icon={t.icon} active={tool === t.id} onClick={() => setTool(t.id)} />)}
          </div>
          <span className="font-mono text-2xs text-fg-subtle">{n} x {n}</span>
        </PaneHead>
        <div ref={wrap} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-canvas">
          <canvas ref={el} style={{ width: fit.width, height: fit.height, imageRendering: 'pixelated' }} className="touch-none cursor-crosshair shadow-lg"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (stroke.current = null)} onPointerCancel={() => (stroke.current = null)} onContextMenu={(e) => e.preventDefault()} />
        </div>
      </div>
      <aside className="flex w-64 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title="Colours" />
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          <Group title="Palette">
            <div className="grid grid-cols-8 gap-1">{PALETTE.map(swatch)}</div>
            {recent.length > 0 && <><div className="eyebrow pt-1">Recent</div><div className="grid grid-cols-8 gap-1">{recent.map(swatch)}</div></>}
            <Row label="Custom colour"><div className="flex items-center justify-end gap-2"><span className="font-mono text-2xs text-fg-muted">{color}</span><ColorInput label="Custom colour" value={color} onChange={pickColor} /></div></Row>
            <p className="text-2xs text-fg-subtle">Right-click or use the eraser to clear a cell.</p>
          </Group>
          <Group title="Grid">
            <Row label="Size"><Select value={String(n)} onChange={(v) => resize(Number(v))} choices={SIZES.map((s) => ({ value: String(s), label: `${s} x ${s}` }))} /></Row>
            <Row label="Show grid lines"><div className="flex justify-end"><Switch checked={lines} onChange={setLines} /></div></Row>
            <p className="text-2xs text-fg-subtle">A smaller grid keeps the top-left part of the drawing.</p>
          </Group>
          <Group title="Export">
            <Row label="Scale"><Select value={scale} onChange={setScale} choices={[1, 2, 4, 8, 16, 32].map((s) => ({ value: String(s), label: `${s}x` }))} /></Row>
            <div className="text-2xs text-fg-subtle">PNG, {px} x {px} px, transparent where empty.</div>
          </Group>
        </div>
        <div className="border-t border-line p-3">
          <ExportButtons disabled={empty} onDownload={() => saveCanvas(exportCanvas(grid, n, Number(scale)), `pixel-art-${n}x${n}@${scale}x.png`)} onCopy={() => copyCanvas(exportCanvas(grid, n, Number(scale)))} />
          <Button variant="ghost" className="mt-1.5 w-full" disabled={empty} onClick={() => saveCanvas(exportCanvas(grid, n, 1), `pixel-art-${n}x${n}.png`)}><Icon name="Download" size={13} />Original size ({n} px)</Button>
        </div>
      </aside>
    </div>
  );
}
