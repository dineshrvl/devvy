import { useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { cn } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { bitmapOf, composeShot, drawFrame } from './_canvas';
import { CanvasStage, ColorInput, copyCanvas, ExportButtons, Group, ImageDrop, pickImage, Row, saveCanvas, Slider } from './_ViewBits';

const KEY = 'devvy:screenshot-studio:settings';
const PRESETS: [string, string][] = [
  ['#6366f1', '#ec4899'], ['#0ea5e9', '#6366f1'], ['#f97316', '#db2777'], ['#14b8a6', '#3b82f6'], ['#22c55e', '#eab308'],
  ['#f43f5e', '#fb923c'], ['#a855f7', '#3b82f6'], ['#111827', '#374151'], ['#fde68a', '#fca5a5'], ['#e2e8f0', '#94a3b8'],
];
const FRAMES = [
  { value: 'none', label: 'No frame' }, { value: 'macos', label: 'macOS window' }, { value: 'browser', label: 'Browser window' },
  { value: 'windows', label: 'Windows window' }, { value: 'phone', label: 'Phone' }, { value: 'laptop', label: 'Laptop' },
];
const RATIOS = [{ value: 'auto', label: 'Fit the screenshot' }, { value: '16:9', label: '16:9' }, { value: '4:3', label: '4:3' }, { value: '1:1', label: '1:1 square' }, { value: '4:5', label: '4:5 portrait' }, { value: '9:16', label: '9:16 story' }];
const DEFAULTS = { frame: 'macos', dark: false, title: '', url: 'example.com', bgKind: 'gradient', c1: '#6366f1', c2: '#ec4899', angle: 135, padding: 8, radius: 12, shadow: 60, ratio: 'auto' };
type Settings = typeof DEFAULTS;

function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; }
}

export default function ScreenshotStudioView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const [file, setFile] = useState<File | null>(null);
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [s, setS] = useState<Settings>(() => (s0 ? pickOpts(DEFAULTS, s0.settings, { frame: FRAMES.map((f) => f.value), ratio: RATIOS.map((r) => r.value) }) : loadSettings()));
  const [reopen] = useState(() => fileNames(s0?.file));
  useScreenState(tabId, { settings: s, file: file?.name ?? reopen[0] });
  const [out, setOut] = useState<HTMLCanvasElement | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const raf = useRef(0);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }));

  const load = (f: File) => bitmapOf(f).then((b) => { setFile(f); setBmp(b); setError(''); }).catch((e: Error) => setError(e.message));
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } }, [s]);

  useEffect(() => {
    if (!bmp) return;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      try {
        const framed = drawFrame(bmp, { kind: s.frame, dark: s.dark, title: s.title, url: s.url, radius: (Math.min(bmp.width, bmp.height) * s.radius) / 100 / 2 });
        const pad = (framed.width * s.padding) / 100;
        let width: number | undefined, height: number | undefined;
        if (s.ratio !== 'auto') {
          const [rw, rh] = s.ratio.split(':').map(Number), ratio = rw / rh, w = framed.width + pad * 2, h = framed.height + pad * 2;
          if (w / h > ratio) { width = w; height = Math.round(w / ratio); } else { height = h; width = Math.round(h * ratio); }
        }
        setOut(composeShot(framed, { padding: pad, shadow: s.shadow, bg: { kind: s.bgKind, color: s.c1, color2: s.c2, angle: s.angle }, width, height }));
        setVersion((v) => v + 1); setError('');
      } catch (e) { setError((e as Error).message); }
    });
    return () => cancelAnimationFrame(raf.current);
  }, [bmp, s]);

  const name = rename(file?.name ?? 'screenshot.png', '-studio', 'png');
  const windowed = s.frame === 'macos' || s.frame === 'browser' || s.frame === 'windows';
  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Preview" right={bmp && <Button variant="ghost" onClick={() => pickImage(load)}><Icon name="ImagePlus" size={13} />Replace</Button>}>
          {out && <span className="font-mono text-2xs text-fg-subtle">{out.width} x {out.height} px</span>}
          {error && <span className="truncate text-2xs text-danger">{error}</span>}
        </PaneHead>
        {!bmp && <ReopenNote names={reopen} className="m-2" />}
        <ImageDrop onFile={load} has={!!bmp} className="flex-1" title="Drop a screenshot here" hint="or click to choose. Pasting a screenshot from the clipboard works too.">
          <CanvasStage source={out} version={version} />
        </ImageDrop>
      </div>
      <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title="Style" right={<Button variant="ghost" onClick={() => setS(DEFAULTS)}>Reset</Button>} />
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          <Group title="Frame">
            <Select value={s.frame} onChange={(v) => set('frame', v)} choices={FRAMES} />
            {s.frame !== 'none' && <Row label={windowed ? 'Dark window' : 'Black device'}><div className="flex justify-end"><Switch checked={s.dark} onChange={(v) => set('dark', v)} /></div></Row>}
            {s.frame === 'browser' && <Row label="Address"><TextInput value={s.url} onChange={(e) => set('url', e.target.value)} /></Row>}
            {(s.frame === 'macos' || s.frame === 'windows') && <Row label="Title"><TextInput value={s.title} placeholder="Optional" onChange={(e) => set('title', e.target.value)} /></Row>}
            {s.frame === 'none' && <Slider label="Corner radius" value={s.radius} onChange={(v) => set('radius', v)} min={0} max={50} unit="%" reset={12} />}
          </Group>
          <Group title="Background">
            <Segmented className="w-full [&>button]:flex-1" value={s.bgKind} onChange={(v) => set('bgKind', v)} items={[{ value: 'gradient', label: 'Gradient' }, { value: 'solid', label: 'Solid' }, { value: 'transparent', label: 'None' }]} />
            {s.bgKind === 'gradient' && (
              <div className="grid grid-cols-5 gap-1.5">
                {PRESETS.map(([c1, c2]) => (
                  <button key={c1 + c2} type="button" aria-label={`Gradient ${c1} to ${c2}`} onClick={() => setS((p) => ({ ...p, c1, c2 }))}
                    className={cn('h-7 rounded-md border', s.c1 === c1 && s.c2 === c2 ? 'border-accent ring-1 ring-accent' : 'border-line')} style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }} />
                ))}
              </div>
            )}
            {s.bgKind !== 'transparent' && <Row label={s.bgKind === 'gradient' ? 'Colours' : 'Colour'}><div className="flex justify-end gap-1.5">
              <ColorInput label="First colour" value={s.c1} onChange={(v) => set('c1', v)} />{s.bgKind === 'gradient' && <ColorInput label="Second colour" value={s.c2} onChange={(v) => set('c2', v)} />}</div></Row>}
            {s.bgKind === 'gradient' && <Slider label="Angle" value={s.angle} onChange={(v) => set('angle', v)} min={0} max={360} unit="°" reset={135} />}
          </Group>
          <Group title="Layout">
            <Slider label="Padding" value={s.padding} onChange={(v) => set('padding', v)} min={0} max={30} unit="%" reset={8} />
            <Slider label="Shadow" value={s.shadow} onChange={(v) => set('shadow', v)} min={0} max={100} unit="%" reset={60} />
            <Row label="Canvas shape"><Select value={s.ratio} onChange={(v) => set('ratio', v)} choices={RATIOS} /></Row>
          </Group>
          {!bmp && <Empty icon="Presentation" title="No screenshot yet" hint="Add one on the left to see it styled." />}
        </div>
        <div className="border-t border-line p-3"><ExportButtons disabled={!out} onDownload={() => out && saveCanvas(out, name)} onCopy={() => out && copyCanvas(out)} /></div>
      </aside>
    </div>
  );
}
