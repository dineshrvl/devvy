/** The Speed Test screen (speed-test.ts): gauge, graph, result card, history in this browser only. */
import { useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { oneOf, seedOver } from '~/state/screenSeed';
import { Badge, Button, Icon, Select, Switch, TextInput } from '~/components/ui';
import { askConfirm } from '~/components/ask';
import { PaneHead } from '~/workbench/Workbench';
import { copyText, download, downloadText } from '~/lib/util';
import {
  bloatGrade, CLOUDFLARE, compact, drawSummary, fmtMbps, gaugeSvg, historyCsv, measureSpeed, SELF_HOST_NODE, speedChartSvg, summaryText,
  type Progress, type SpeedResult, type SpeedServer,
} from './_speed';
import { browserTransport } from './_speedBrowser';

const HISTORY = 'devvy.speed.history';
const SETTINGS = 'devvy.speed.settings';
interface Settings { server: 'cloudflare' | 'custom'; down: string; up: string; streams: string; seconds: string; upload: boolean }
const DEFAULTS: Settings = { server: 'cloudflare', down: 'http://localhost:8080/down?bytes={bytes}', up: 'http://localhost:8080/up', streams: '6', seconds: '10', upload: true };

function load<T>(key: string, fallback: T): T {
  try { const v = JSON.parse(localStorage.getItem(key) ?? 'null'); return v ?? fallback; } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }

const host = (u: string) => { try { return new URL(u.replace('{bytes}', '0')).host; } catch { return u; } };
const ms = (v: number) => (isFinite(v) ? `${v < 10 ? v.toFixed(1) : v.toFixed(0)} ms` : '–');
const PHASE_LABEL: Record<Progress['phase'], string> = { latency: 'Measuring latency', download: 'Download', upload: 'Upload', done: 'Done' };

function Svg({ svg, className }: { svg: string; className?: string }) {
  // Our own SVG strings (_speed.ts), with every label escaped or numeric.
  return <div className={className} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="min-w-0 rounded-md border border-line bg-raised px-3 py-2" title={hint}>
    <div className="text-2xs text-fg-muted">{label}</div>
    <div className="truncate text-base font-semibold tabular-nums text-fg">{value}</div>
  </div>;
}

export default function SpeedView({ tabId }: ToolViewProps) {
  // Saved with the tab: the server and test settings. Results and history stay in this browser.
  const [s, setS] = useState<Settings>(() => {
    const start = screenStart(tabId);
    return start ? seedOver(DEFAULTS, start, { server: oneOf(['cloudflare', 'custom']) }) : { ...DEFAULTS, ...load<Partial<Settings>>(SETTINGS, {}) };
  });
  useScreenState(tabId, { ...s });
  const [history, setHistory] = useState<SpeedResult[]>(() => load<SpeedResult[]>(HISTORY, []));
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<SpeedResult | null>(null);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => save(SETTINGS, s), [s]);
  useEffect(() => () => abort.current?.abort(), []);
  const set = (p: Partial<Settings>) => setS((x) => ({ ...x, ...p }));

  const server: SpeedServer = s.server === 'custom' ? { label: host(s.down), down: s.down, up: s.up } : CLOUDFLARE;
  const running = !!abort.current && !!progress && progress.phase !== 'done';

  const start = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setError(''); setResult(null);
    setProgress({ phase: 'latency', done: 0, down: [], up: [], pings: [] });
    try {
      const r = await measureSpeed(browserTransport(server), { streams: Number(s.streams) || 6, durationMs: (Number(s.seconds) || 10) * 1000, skipUpload: !s.upload },
        (p) => setProgress({ ...p, down: [...p.down], up: [...p.up], pings: [...p.pings] }), ac.signal, server.label);
      setResult(r);
      const next = [compact(r), ...history].slice(0, 100);
      setHistory(next); save(HISTORY, next);
    } catch (e) {
      if (!ac.signal.aborted) setError((e as Error).message);
      setProgress(null);
    } finally { abort.current = null; }
  };
  const stop = () => { abort.current?.abort(); abort.current = null; setProgress(null); };

  const savePng = () => {
    if (!result) return;
    const c = document.createElement('canvas');
    c.width = 800; c.height = 420;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawSummary(ctx, result);
    c.toBlob((b) => { if (b) download(b, `speed-test-${result.at.slice(0, 16).replace(/[:T]/g, '-')}.png`); }, 'image/png');
  };
  const clearHistory = async () => {
    if (!(await askConfirm({ title: 'Clear the speed test history?', body: 'The results kept in this browser are deleted.', confirmLabel: 'Clear', danger: true }))) return;
    setHistory([]); save(HISTORY, []);
  };

  const p = progress;
  const live = p && p.phase !== 'done';
  const gaugeValue = live ? (p.phase === 'latency' ? undefined : p.mbps) : result ? result.downloadMbps : undefined;
  const gaugeLabel = live ? PHASE_LABEL[p.phase] : result ? 'Download' : 'Ready';
  const loaded = result ? Math.max(result.loadedDown.median || 0, result.loadedUp.median || 0) : NaN;
  const bloat = result ? bloatGrade(result.idle.median, loaded) : null;

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="flex min-h-0 w-full shrink-0 flex-col border-b border-line lg:w-[340px] lg:border-b-0 lg:border-r">
        <PaneHead title="Test server" />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 text-xs scroll-thin">
          <label className="block"><div className="mb-1 text-fg-muted">Server</div>
            <Select value={s.server} onChange={(v) => set({ server: v as Settings['server'] })} choices={[{ value: 'cloudflare', label: 'Cloudflare (speed.cloudflare.com)' }, { value: 'custom', label: 'My own server' }]} /></label>
          {s.server === 'custom' && <>
            <label className="block"><div className="mb-1 text-fg-muted">Download URL ({'{bytes}'} is the size)</div><TextInput value={s.down} onChange={(e) => set({ down: e.target.value })} className="font-mono" /></label>
            <label className="block"><div className="mb-1 text-fg-muted">Upload URL (takes a POST)</div><TextInput value={s.up} onChange={(e) => set({ up: e.target.value })} className="font-mono" /></label>
          </>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><div className="mb-1 text-fg-muted">Parallel streams</div>
              <Select value={s.streams} onChange={(v) => set({ streams: v })} choices={['1', '2', '4', '6', '8', '12'].map((n) => ({ value: n, label: n }))} /></label>
            <label className="block"><div className="mb-1 text-fg-muted">Length of each part</div>
              <Select value={s.seconds} onChange={(v) => set({ seconds: v })} choices={[{ value: '6', label: '6 s (quick)' }, { value: '10', label: '10 s' }, { value: '20', label: '20 s' }]} /></label>
          </div>
          <label className="flex items-center justify-between gap-2"><span className="text-fg-muted">Test upload too</span><Switch checked={s.upload} onChange={(v) => set({ upload: v })} /></label>
          <p className="rounded-md border border-line bg-raised p-2 text-fg-muted">
            <Icon name="Info" size={12} className="mr-1 inline" />Data goes directly between this device and <b className="text-fg">{server.label}</b>. Devvy&apos;s servers are not used and results stay in this browser. A test can move hundreds of MB.
          </p>
          <details className="rounded-md border border-line p-2">
            <summary className="cursor-pointer text-fg">Run your own test server</summary>
            <p className="my-2 text-fg-muted">Any address that sends N bytes for a GET and accepts a POST works, if it allows requests from this page (CORS). This Node.js script needs no packages:</p>
            <pre className="max-h-48 overflow-auto rounded bg-raised p-2 font-mono text-2xs scroll-thin">{SELF_HOST_NODE}</pre>
            <Button className="mt-2" onClick={() => copyText(SELF_HOST_NODE)}><Icon name="Copy" size={12} />Copy script</Button>
          </details>
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title="Speed test" right={running
          ? <Button variant="outline" onClick={stop}><Icon name="Square" size={12} />Stop</Button>
          : <Button variant="primary" onClick={start}><Icon name="Play" size={12} />{result ? 'Test again' : 'Start'}</Button>} />
        <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4 scroll-thin">
          {error && <div role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-2 text-xs text-danger">{error}</div>}
          <div className="flex flex-col items-center gap-2 text-fg sm:flex-row sm:items-start sm:justify-center sm:gap-8">
            <Svg className="w-full max-w-[300px]" svg={gaugeSvg(gaugeValue, gaugeLabel, p?.phase === 'upload' ? '#f47230' : '#257de0')} />
            <div className="grid w-full max-w-sm grid-cols-2 gap-2">
              <Stat label="Download" value={result ? `${fmtMbps(result.downloadMbps)} Mbit/s` : '–'} hint="90th percentile of 1-second windows after the warm-up" />
              <Stat label="Upload" value={result ? (s.upload || isFinite(result.uploadMbps) ? `${fmtMbps(result.uploadMbps)} Mbit/s` : 'skipped') : '–'} />
              <Stat label="Latency (idle)" value={result ? ms(result.idle.median) : live && p.pingMs !== undefined ? ms(p.pingMs) : '–'} hint="Median of the small requests before the transfers" />
              <Stat label="Jitter" value={result ? ms(result.idle.jitter) : '–'} hint="Mean |difference| between consecutive idle requests" />
              <Stat label="Latency under load" value={result ? `${ms(result.loadedDown.median)} / ${ms(result.loadedUp.median)}` : '–'} hint="Median during download / upload" />
              <Stat label="Bufferbloat" value={bloat ? `${bloat.grade} (+${ms(bloat.addedMs)})` : '–'} hint="How much latency rises under load: A+ under 5 ms, A under 30, B under 60, C under 200, D under 400" />
              <Stat label="Failed requests" value={result ? `${result.lossPct.toFixed(1)} %` : '–'} hint="Small requests that failed or timed out: a rough sign of loss" />
              <Stat label="Data used" value={result ? `${((result.bytesDown + result.bytesUp) / 1e6).toFixed(0)} MB` : '–'} />
            </div>
          </div>
          {live && <div className="h-1 overflow-hidden rounded bg-line"><div className="h-full bg-accent transition-all" style={{ width: `${Math.round(p.done * 100)}%` }} /></div>}
          {(p || result) && <Svg className="text-fg" svg={speedChartSvg(result ?? p!)} />}
          {result && <div className="flex flex-wrap gap-2">
            <Button onClick={() => copyText(summaryText(result))}><Icon name="Copy" size={12} />Copy summary</Button>
            <Button onClick={savePng}><Icon name="Image" size={12} />Save as picture</Button>
          </div>}

          <section>
            <div className="mb-2 flex items-center gap-2">
              <h3 className="text-xs font-semibold text-fg">History <Badge>{history.length}</Badge></h3>
              <span className="text-2xs text-fg-subtle">kept in this browser only</span>
              <div className="ml-auto flex gap-1">
                <Button variant="ghost" disabled={!history.length} onClick={() => downloadText(historyCsv(history), 'speed-tests.csv', 'text/csv')}><Icon name="Download" size={12} />CSV</Button>
                <Button variant="ghost" disabled={!history.length} onClick={clearHistory}><Icon name="Trash2" size={12} />Clear</Button>
              </div>
            </div>
            {history.length ? <div className="overflow-auto rounded-md border border-line scroll-thin">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-raised text-fg-muted"><tr>{['When', 'Download', 'Upload', 'Idle', 'Loaded', 'Server'].map((h) => <th key={h} className="px-2 py-1 text-left font-normal">{h}</th>)}</tr></thead>
                <tbody>{history.slice(0, 30).map((r) => <tr key={r.at} className="border-t border-line">
                  <td className="px-2 py-1">{new Date(r.at).toLocaleString()}</td><td className="px-2 py-1">{fmtMbps(r.downloadMbps)}</td><td className="px-2 py-1">{fmtMbps(r.uploadMbps)}</td>
                  <td className="px-2 py-1">{ms(r.idle.median)}</td><td className="px-2 py-1">{ms(Math.max(r.loadedDown.median || 0, r.loadedUp.median || 0))}</td><td className="truncate px-2 py-1 text-fg-muted">{r.server}</td>
                </tr>)}</tbody>
              </table>
            </div> : <p className="text-xs text-fg-muted">No tests yet.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
