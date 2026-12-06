import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Segmented, Select, Switch } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyBlob, download, formatBytes } from '~/lib/util';
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { cameraError, shotName } from './_webcam';

interface Shot { id: number; blob: Blob; url: string; name: string; w: number; h: number }
type Status = 'idle' | 'starting' | 'live' | 'error';

export default function WebcamView(_: ToolViewProps) {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), nextId = useRef(1);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<{ title: string; hint: string } | null>(null);
  const [devices, setDevices] = useState<{ value: string; label: string }[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [mirror, setMirror] = useState(true);
  const [format, setFormat] = useState<'jpg' | 'png'>('jpg');
  const [timer, setTimer] = useState('0');
  const [count, setCount] = useState(0);
  const [shots, setShots] = useState<Shot[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [size, setSize] = useState('');

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  const start = useCallback(async (id?: string) => {
    stop(); setError(null); setStatus('starting');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { name: 'Unsupported' });
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } } });
      stream.current = s;
      const v = video.current;
      if (!v) { s.getTracks().forEach((t) => t.stop()); return; }
      v.srcObject = s;
      await v.play().catch(() => undefined);
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      setDevices(list.map((d, i) => ({ value: d.deviceId, label: d.label || `Camera ${i + 1}` })));
      setDeviceId(s.getVideoTracks()[0]?.getSettings().deviceId ?? id ?? '');
      setStatus('live'); setSelected(null);
    } catch (e) { stop(); setError(cameraError(e)); setStatus('error'); }
  }, [stop]);

  // Release the camera when the tool is closed, and tidy up preview URLs.
  const shotsRef = useRef(shots); shotsRef.current = shots;
  useEffect(() => () => { stop(); shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)); }, [stop]);

  const snap = useCallback(async () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const { canvas, ctx } = makeCanvas(v.videoWidth, v.videoHeight);
    if (mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, 0, 0);
    try {
      const blob = await canvasBlob(canvas, format, 0.92), id = nextId.current++;
      setShots((s) => [{ id, blob, url: URL.createObjectURL(blob), name: shotName(new Date(), format), w: canvas.width, h: canvas.height }, ...s]);
    } catch (e) { toast.error((e as Error).message); }
  }, [mirror, format]);

  const capture = () => {
    const secs = Number(timer);
    if (!secs) return void snap();
    setCount(secs);
  };
  useEffect(() => {
    if (count <= 0) return;
    const t = setTimeout(() => { if (count === 1) snap(); setCount(count - 1); }, 1000);
    return () => clearTimeout(t);
  }, [count, snap]);

  const remove = (id: number) => setShots((list) => { const s = list.find((x) => x.id === id); if (s) URL.revokeObjectURL(s.url); return list.filter((x) => x.id !== id); });
  const shown = shots.find((s) => s.id === selected) ?? null;
  const live = status === 'live';

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title={shown ? 'Photo' : 'Camera'} right={live && <Button variant="ghost" onClick={() => { stop(); setStatus('idle'); }}><Icon name="VideoOff" size={13} />Stop camera</Button>}>
          {live && !shown && <span className="font-mono text-2xs text-fg-subtle">{size}</span>}
          {shown && <span className="truncate font-mono text-2xs text-fg-subtle">{shown.name} · {shown.w} x {shown.h} px · {formatBytes(shown.blob.size)}</span>}
        </PaneHead>
        <div className="relative min-h-0 flex-1 bg-black">
          <video ref={video} playsInline muted onLoadedMetadata={(e) => setSize(`${e.currentTarget.videoWidth} x ${e.currentTarget.videoHeight} px`)}
            className={cn('h-full w-full object-contain', mirror && '-scale-x-100', (!live || shown) && 'invisible')} />
          {shown && <img src={shown.url} alt={shown.name} className="absolute inset-0 h-full w-full object-contain" />}
          {!live && !shown && (
            <div className="absolute inset-0 bg-panel">
              {status === 'error' && error
                ? <Empty icon="CameraOff" title={error.title} hint={error.hint}><Button variant="primary" className="mt-2" onClick={() => start(deviceId || undefined)}>Try again</Button></Empty>
                : <Empty icon="Camera" title={status === 'starting' ? 'Starting the camera...' : 'The camera is off'} hint="You will be asked for permission the first time. Nothing is uploaded.">
                    <Button variant="primary" className="mt-2" disabled={status === 'starting'} onClick={() => start()}><Icon name="Video" size={13} />Start camera</Button>
                  </Empty>}
            </div>
          )}
          {count > 0 && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-8xl font-semibold text-white [text-shadow:0_2px_16px_rgba(0,0,0,0.7)]">{count}</div>}
        </div>
        <div className="flex h-12 shrink-0 items-center justify-center gap-2 border-t border-line px-3">
          {shown ? <>
            <Button onClick={() => setSelected(null)}><Icon name="ArrowLeft" size={13} />{live ? 'Back to camera' : 'Close photo'}</Button>
            <Button onClick={() => copyBlob(shown.blob)}><Icon name="Copy" size={13} />Copy</Button>
            <Button variant="primary" onClick={() => download(shown.blob, shown.name)}><Icon name="Download" size={13} />Download</Button>
          </> : <Button variant="primary" size="md" disabled={!live || count > 0} onClick={capture}><Icon name="Camera" size={14} />{count > 0 ? 'Get ready' : 'Take photo'}</Button>}
        </div>
      </div>
      <aside className="flex w-64 shrink-0 flex-col border-l border-line bg-panel">
        <PaneHead title="Settings" />
        <div className="space-y-2.5 border-b border-line p-3">
          {devices.length > 1 && <div><div className="mb-1 text-xs text-fg-muted">Camera</div><Select value={deviceId} onChange={(v) => { setDeviceId(v); start(v); }} choices={devices} /></div>}
          <div className="flex items-center justify-between"><span className="text-xs text-fg-muted">Mirror like a selfie</span><Switch checked={mirror} onChange={setMirror} /></div>
          <div className="flex items-center justify-between gap-2"><span className="text-xs text-fg-muted">Timer</span>
            <Segmented value={timer} onChange={setTimer} items={[{ value: '0', label: 'Off' }, { value: '3', label: '3 s' }, { value: '10', label: '10 s' }]} /></div>
          <div className="flex items-center justify-between gap-2"><span className="text-xs text-fg-muted">Save as</span>
            <Segmented value={format} onChange={setFormat} items={[{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }]} /></div>
        </div>
        <PaneHead title={`Photos (${shots.length})`} right={shots.length > 0 && <IconButton label="Delete all photos" icon="Trash" onClick={() => { shots.forEach((s) => URL.revokeObjectURL(s.url)); setShots([]); setSelected(null); }} />} />
        <div className="min-h-0 flex-1 overflow-y-auto p-2 scroll-thin">
          {!shots.length ? <Empty icon="Images" title="No photos yet" hint="Photos you take appear here until you close this tool." /> : (
            <div className="grid grid-cols-2 gap-2">
              {shots.map((s) => (
                <div key={s.id} className={cn('group relative overflow-hidden rounded-lg border bg-black', selected === s.id ? 'border-accent ring-1 ring-accent' : 'border-line')}>
                  <button type="button" className="block w-full" onClick={() => setSelected(s.id)} aria-label={`View ${s.name}`}><img src={s.url} alt="" className="aspect-[4/3] w-full object-cover" /></button>
                  <div className="absolute inset-x-0 bottom-0 flex justify-end gap-0.5 bg-black/60 p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <IconButton label="Download" icon="Download" size={13} className="h-6 w-6 text-white" onClick={() => download(s.blob, s.name)} />
                    <IconButton label="Delete" icon="X" size={13} className="h-6 w-6 text-white" onClick={() => { if (selected === s.id) setSelected(null); remove(s.id); }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
