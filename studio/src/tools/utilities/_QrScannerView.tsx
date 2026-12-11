import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { oneOf, seedOver } from '~/state/screenSeed';
import { Button, Empty, Icon, IconButton, Segmented, Select, Switch } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText } from '~/lib/util';
import { describeQr } from './codes';
import { READABLE, cameraError, loadJsQr, loadZxing, scanFrame, scanImage, scanPixels, type ScanHit } from './_qrscan';

type Source = 'camera' | 'picture';
interface Found extends ScanHit { at: number; from: string }
const KEY = 'devvy:qr-scanner:';
const saved = (k: string, fallback: string) => { try { return localStorage.getItem(KEY + k) ?? fallback; } catch { return fallback; } };
const save = (k: string, v: string) => { try { localStorage.setItem(KEY + k, v); } catch { /* storage blocked */ } };
const isLink = (t: string) => /^https?:\/\/\S+$/i.test(t);

const isFound = (v: unknown) => Array.isArray(v) && v.every((r) => r && typeof r.text === 'string' && typeof r.format === 'string' && Number.isFinite(r.at) && typeof r.from === 'string');

export default function QrScannerView({ tabId }: ToolViewProps) {
  // Saved with the tab: the source, the continuous setting and the codes read (their text, not the pictures). The camera is never started by itself.
  const [seed] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ source: 'camera' as Source, keepGoing: false, results: [] as Found[] }, st, { source: oneOf(['camera', 'picture']), results: isFound }) : undefined; });
  const [source, setSource] = useState<Source>(() => seed?.source ?? (saved('source', 'camera') === 'picture' ? 'picture' : 'camera'));
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [cameras, setCameras] = useState<{ value: string; label: string }[]>([]);
  const [cameraId, setCameraId] = useState(() => saved('camera', ''));
  const [torch, setTorch] = useState<boolean | null>(null); // null: not supported
  const [keepGoing, setKeepGoing] = useState(() => seed?.keepGoing ?? saved('continuous', '0') === '1');
  const [results, setResults] = useState<Found[]>(() => (seed?.results ?? []).slice(0, 50).map(({ text, format, version, ecLevel, content, at, from }) => ({ text, format, version, ecLevel, content, at, from })));
  useScreenState(tabId, { source, keepGoing, results: results.map(({ corners: _c, ...r }) => ({ ...r, text: r.text.slice(0, 8192) })) });
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState('');
  const [formats, setFormats] = useState(READABLE);
  const [dragging, setDragging] = useState(false);
  const [found, setFound] = useState(0);

  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const raf = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const keepRef = useRef(keepGoing);
  keepRef.current = keepGoing;
  const recent = useRef(new Map<string, number>());

  useEffect(() => { save('source', source); }, [source]);
  useEffect(() => { save('continuous', keepGoing ? '1' : '0'); }, [keepGoing]);
  useEffect(() => { loadZxing().then((zx) => { if (!zx) setFormats('QR codes only (the full reader could not start on this device)'); }).catch(() => {}); }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const add = useCallback((hit: ScanHit, from: string) => {
    setResults((list) => {
      const again = list.findIndex((r) => r.text === hit.text && r.format === hit.format);
      const next = again >= 0 ? [{ ...list[again], at: Date.now(), from }, ...list.filter((_x, i) => i !== again)] : [{ ...hit, at: Date.now(), from }, ...list].slice(0, 50);
      return next;
    });
    setSelected(0);
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setRunning(false); setTorch(null);
  }, []);
  useEffect(() => stop, [stop]);
  useEffect(() => { if (source !== 'camera') stop(); }, [source, stop]);

  const outline = (hits: ScanHit[], w: number, h: number) => {
    const c = overlay.current, g = c?.getContext('2d');
    if (!c || !g) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    g.clearRect(0, 0, w, h);
    g.lineWidth = Math.max(3, w / 160); g.strokeStyle = '#10b981'; g.lineJoin = 'round';
    for (const { corners } of hits) {
      if (!corners?.length) continue;
      g.beginPath(); corners.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.stroke();
    }
  };

  const start = useCallback(async (deviceId = cameraId) => {
    stop(); setError(''); setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NoCameraApi' });
      const wanted: MediaTrackConstraints = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } };
      let s: MediaStream;
      try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...wanted, width: { ideal: 1280 }, height: { ideal: 720 } } }); }
      catch (e) {
        // A remembered camera that has since been unplugged: fall back to any camera.
        if (deviceId && (e as Error)?.name === 'OverconstrainedError') s = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        else throw e;
      }
      stream.current = s;
      const track = s.getVideoTracks()[0];
      const v = video.current!;
      v.srcObject = s;
      await v.play().catch(() => {});
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      setCameras(list.map((d, i) => ({ value: d.deviceId, label: d.label || `Camera ${i + 1}` })));
      const active = track.getSettings?.().deviceId ?? '';
      if (active) { setCameraId(active); save('camera', active); }
      const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
      setTorch(caps.torch ? false : null);
      setRunning(true);

      const zx = await loadZxing();
      const read = zx ? null : await loadJsQr();
      const { canvas, ctx } = (() => { const c = document.createElement('canvas'); return { canvas: c, ctx: c.getContext('2d', { willReadFrequently: true }) }; })();
      let last = 0, pending = false, frame = 0;
      const tick = async (now: number) => {
        raf.current = requestAnimationFrame(tick);
        if (pending || now - last < 80 || v.readyState < 2 || !v.videoWidth || !ctx) return; // about 12 reads a second
        last = now; pending = true;
        try {
          const scale = Math.min(1, 1000 / Math.max(v.videoWidth, v.videoHeight));
          canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          // The slower, more thorough pass (rotated, inverted and tiny codes) runs on every third frame.
          const thorough = frame++ % 3 === 0;
          let hits: ScanHit[];
          if (zx) hits = await scanFrame(zx, img, thorough);
          else { const one = scanPixels(read!, img, thorough); hits = one ? [one] : []; }
          outline(hits, canvas.width, canvas.height);
          let fresh = false;
          for (const hit of hits) {
            if (!hit.text) continue;
            const id = `${hit.format}\n${hit.text}`;
            const seen = recent.current.get(id);
            recent.current.set(id, Date.now());
            if (seen && Date.now() - seen < 3000) continue;
            add(hit, 'Camera'); fresh = true;
          }
          if (fresh) {
            try { navigator.vibrate?.(60); } catch { /* not allowed */ }
            if (!keepRef.current) { cancelAnimationFrame(raf.current); v.pause(); setRunning(false); s.getTracks().forEach((t) => t.stop()); stream.current = null; setTorch(null); }
          }
        } finally { pending = false; }
      };
      raf.current = requestAnimationFrame(tick);
    } catch (e) {
      stop();
      setError(cameraError(e));
    } finally { setStarting(false); }
  }, [add, cameraId, stop]);

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); }
    catch { setError('The light could not be switched on this camera.'); }
  };

  const readPicture = useCallback(async (blob: Blob, from: string) => {
    setError(''); setBusy(true);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
    try {
      const { hits, width, height } = await scanImage(blob);
      setFound(hits.length);
      // Added last to first, so the first code found ends up selected at the top of the list.
      for (const hit of [...hits].reverse()) add(hit, from);
      if (!hits.length) setError(`No code was found in this picture (${width} x ${height} px). Try a sharper, straighter picture with the whole code and its white border visible.`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, [add]);

  const pasteFromClipboard = async () => {
    setError('');
    try {
      if (!navigator.clipboard?.read) throw new Error('unsupported');
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) { setSource('picture'); await readPicture(await item.getType(type), 'Clipboard'); return; }
      }
      setError('There is no picture on the clipboard. Copy an image or take a screenshot of the code first.');
    } catch (e) {
      setError((e as Error)?.message === 'unsupported' || (e as Error)?.name === 'TypeError'
        ? 'This browser does not let a button read pictures from the clipboard. Press Ctrl+V (or ⌘V) on this screen instead.'
        : 'The clipboard could not be read. Allow clipboard access when asked, or press Ctrl+V (or ⌘V) on this screen.');
    }
  };

  // Ctrl+V anywhere on the screen reads a pasted picture.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
      if (!file) return;
      e.preventDefault(); setSource('picture'); void readPicture(file, 'Clipboard');
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [readPicture]);

  const current = results[selected];
  const details = current ? describeQr(current.text) : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="">
        <Segmented value={source} onChange={setSource} items={[{ value: 'camera', label: 'Camera' }, { value: 'picture', label: 'Picture' }]} />
        <Button variant="ghost" onClick={pasteFromClipboard}><Icon name="ClipboardPaste" size={14} />Paste picture</Button>
        <span className="ml-auto hidden min-w-0 truncate text-2xs text-fg-subtle sm:block" title={`Reads: ${formats}`}>Reads: {formats}</span>
      </PaneHead>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1.2fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:grid-rows-1">
        <div className="flex min-h-0 flex-col border-b border-line lg:border-b-0 lg:border-r">
          {source === 'camera' ? (
            <>
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
                {running ? <Button onClick={stop}><Icon name="Square" size={13} />Stop</Button>
                  : <Button variant="primary" disabled={starting} onClick={() => start()}><Icon name="Camera" size={14} />{starting ? 'Starting…' : results.length ? 'Scan again' : 'Start camera'}</Button>}
                {cameras.length > 1 && <Select value={cameraId} onChange={(id) => { setCameraId(id); save('camera', id); void start(id); }} choices={cameras} className="max-w-[220px]" />}
                {torch !== null && <IconButton label={torch ? 'Turn the light off' : 'Turn the light on'} icon={torch ? 'FlashlightOff' : 'Flashlight'} active={torch} onClick={toggleTorch} />}
                <label className="ml-auto flex items-center gap-2 text-xs text-fg-muted"><Switch checked={keepGoing} onChange={setKeepGoing} />Keep scanning after a code is found</label>
              </div>
              <div className="relative min-h-0 flex-1 bg-canvas">
                <video ref={video} playsInline muted className={cn('absolute inset-0 h-full w-full object-contain', !running && !results.length && 'hidden')} />
                <canvas ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
                {!running && !starting && !results.length && !error && (
                  <Empty icon="ScanLine" title="Point the camera at a code" hint="The video is read on this device and is never recorded or sent anywhere.">
                    <Button variant="primary" onClick={() => start()}><Icon name="Camera" size={14} />Start camera</Button>
                  </Empty>
                )}
              </div>
            </>
          ) : (
            <div className={cn('relative m-3 flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-lg border border-dashed border-line-strong p-4', dragging && 'border-accent bg-accent/5')}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith('image/')); if (f) void readPicture(f, f.name); else setError('Drop a picture file, such as a PNG or JPEG.'); }}>
              {preview && <img src={preview} alt="The picture being read" className="min-h-0 max-w-full flex-1 rounded object-contain" />}
              {!preview && <Icon name="ImageUp" size={28} className="text-fg-subtle" />}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="primary" disabled={busy} onClick={() => fileInput.current?.click()}><Icon name="Upload" size={14} />{busy ? 'Reading…' : preview ? 'Choose another picture' : 'Choose a picture'}</Button>
                <Button onClick={pasteFromClipboard}><Icon name="ClipboardPaste" size={14} />Paste</Button>
              </div>
              {preview && found > 1 && <p className="text-center text-xs text-fg-muted">{found} codes were found in this picture. They are listed on the right.</p>}
              {!preview && <p className="text-center text-xs text-fg-muted">Drop a photo or screenshot here, or press Ctrl+V (⌘V) to paste one. The picture stays on this device.</p>}
              <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void readPicture(f, f.name); e.target.value = ''; }} />
            </div>
          )}
          {error && <div role="alert" className="shrink-0 border-t border-line bg-danger/5 px-3 py-2 text-xs text-danger">{error}</div>}
        </div>

        <div className="flex min-h-0 flex-col">
          <PaneHead title="Result" right={current ? <>
            {isLink(current.text) && <IconButton label="Open the link" icon="ExternalLink" onClick={() => window.open(current.text, '_blank', 'noopener,noreferrer')} />}
            <IconButton label="Copy the content" icon="Copy" onClick={() => copyText(current.text)} />
          </> : undefined} />
          <div className="min-h-0 flex-1 overflow-auto scroll-thin">
            {!current ? <Empty icon="QrCode" title="Nothing read yet" hint="The content of each code appears here, with its type (QR, Data Matrix, EAN-13 and so on) and what kind of content it is." /> : (
              <div className="flex flex-col gap-3 p-3">
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-raised p-3 font-mono text-[13px] text-fg scroll-thin">{current.text || '(empty)'}</pre>
                {isLink(current.text) && <p className="text-2xs text-fg-muted">Check the address before you open it. A code can point anywhere.</p>}
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                  {[...details, { label: 'Code type', value: [current.format, current.version ? `version ${current.version}` : '', current.ecLevel ? `error correction ${current.ecLevel}` : '', current.content ? `${current.content} content` : ''].filter(Boolean).join(', ') }, { label: 'Length', value: `${[...current.text].length} characters` }, { label: 'Read from', value: current.from }].map((r, i) => (
                    <div key={i} className="contents">
                      <dt className="text-fg-muted">{r.label}</dt>
                      <dd className="flex min-w-0 items-center gap-1 break-all text-fg">{r.value}
                        {i > 0 && i < details.length && <button type="button" aria-label={`Copy ${r.label}`} className="shrink-0 text-fg-subtle hover:text-fg" onClick={() => copyText(r.value)}><Icon name="Copy" size={12} /></button>}
                      </dd>
                    </div>
                  ))}
                </dl>
                {results.length > 1 && (
                  <div className="mt-1">
                    <div className="mb-1 flex items-center justify-between"><span className="eyebrow">This session ({results.length})</span>
                      <span className="flex gap-1">
                        <Button variant="ghost" onClick={() => copyText(results.map((r) => r.text).join('\n'), 'All results copied')}>Copy all</Button>
                        <Button variant="ghost" onClick={() => { setResults([]); setSelected(0); }}>Clear</Button>
                      </span>
                    </div>
                    <ul className="flex flex-col gap-1">
                      {results.map((r, i) => (
                        <li key={`${r.format}:${r.text}`}>
                          <button type="button" onClick={() => setSelected(i)} className={cn('w-full truncate rounded-md border border-line px-2 py-1.5 text-left font-mono text-xs', i === selected ? 'bg-accent/10 text-fg' : 'bg-raised text-fg-muted hover:text-fg')}><span className="mr-2 rounded bg-canvas px-1 py-0.5 font-sans text-2xs text-fg-subtle">{r.format}</span>{r.text.replace(/\s+/g, ' ')}</button>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-2xs text-fg-subtle">Results are kept until you close this tab and are not saved.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
