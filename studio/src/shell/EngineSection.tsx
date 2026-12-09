/**
 * Settings → Engine: the engine's state, memory and CPU, the helpers it runs, and Start / Stop /
 * Restart / Free memory / Diagnostics where this app can do them (platform/engineControl.ts). Shown in
 * the desktop app, VS Code, and the web app while it is paired with an engine on this computer.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Icon } from '~/components/ui';
import { useLocalEngine } from '~/platform/localEngine';
import { APP_VERSION } from '~/platform/version';
import { copyText, cn } from '~/lib/util';
import {
  backendIsLocal, diagnosticsText, engineApp, fetchStatus, formatBytes, formatUptime, freeMemory, hostInfo, openHostDiagnostics,
  ownership, restartEngineAnywhere, showsEngine, startEngine, stopEngine, type EngineStatus, type HostEngineInfo,
} from '~/platform/engineControl';

const POLL_MS = 5000;

export function EngineSection() {
  useLocalEngine((x) => `${x.status}:${x.port}`);
  if (!showsEngine()) return null;
  return <EngineBody />;
}

function EngineBody() {
  const app = engineApp();
  const [st, setSt] = useState<EngineStatus | null | 'old' | undefined>(undefined);
  const [host, setHost] = useState<HostEngineInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const [s, h] = await Promise.all([fetchStatus(), hostInfo()]);
    if (!alive.current) return;
    setSt(s);
    setHost(h);
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    // Only while Settings is open and the page is visible: nothing polls an idle app.
    const t = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void refresh(); }, POLL_MS);
    return () => { alive.current = false; clearInterval(t); };
  }, [refresh]);

  const act = async (name: string, fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(name);
    try {
      const r = await fn();
      (r.ok ? toast.success : toast.error)(r.message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      // A stopping engine answers for a moment longer; a starting one needs a moment.
      setTimeout(() => { if (alive.current) void refresh(); }, 1200);
    }
  };

  const local = backendIsLocal();
  const running = st !== null && st !== undefined;
  const status = running && st !== 'old' ? st : null;
  const own = status ? ownership(status, app, host, local) : null;
  const canStart = !running && (app === 'desktop' || (app === 'vscode' && host?.source !== 'manual'));

  const line = st === undefined ? 'Checking…'
    : st === null ? 'Not running'
      : st === 'old' ? 'Running (an older engine that does not report its status)'
        : `Running · ${status!.version} · up ${formatUptime(status!.uptime_s)}`;

  return (
    <section aria-label="Engine" className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-fg">Engine</div>
          <div className="flex items-center gap-1.5 text-2xs text-fg-muted">
            <span className={cn('h-2 w-2 shrink-0 rounded-full', running ? 'bg-ok' : st === undefined ? 'bg-fg-subtle' : 'bg-danger')} />
            <span className="truncate" data-testid="engine-line">{line}</span>
          </div>
        </div>
      </div>

      {own && <p className="mt-1.5 text-2xs text-fg-subtle" data-testid="engine-owner">{own.text}</p>}
      {st === null && <p className="mt-1.5 text-2xs text-fg-subtle">
        {app === 'web' ? 'The engine on this computer does not answer. Open the Devvy desktop app or VS Code to start it.'
          : app === 'vscode' && host?.source === 'manual' ? `Devvy uses your own backend (${host.url}). Start it where it runs.`
            : 'Tools that need it start it when you use them, or start it now.'}
      </p>}

      {status && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-2xs">
          <dt className="text-fg-subtle">Memory</dt>
          <dd className="min-w-0 truncate text-fg" data-testid="engine-memory">
            {formatBytes(status.memory.total)}
            {status.memory.helpers > 0 && <span className="text-fg-muted"> (engine {formatBytes(status.memory.engine)}, helpers {formatBytes(status.memory.helpers)})</span>}
          </dd>
          {status.cpu && <>
            <dt className="text-fg-subtle">CPU</dt>
            <dd className="text-fg" data-testid="engine-cpu">{status.cpu.total.toFixed(1)}%{status.cpu.total < 1 ? <span className="text-fg-muted"> (idle)</span> : null}</dd>
          </>}
          <dt className="text-fg-subtle">Helpers</dt>
          <dd className="min-w-0 text-fg" data-testid="engine-helpers">
            {status.helpers.length ? status.helpers.map((h) => `${h.name}${h.count > 1 ? ` ×${h.count}` : ''} ${formatBytes(h.rss)}`).join(', ') : <span className="text-fg-muted">None running</span>}
          </dd>
          <dt className="text-fg-subtle">Open</dt>
          <dd className="min-w-0 truncate text-fg-muted">{openLine(status)}</dd>
        </dl>
      )}

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {canStart && <Button disabled={!!busy} onClick={() => void act('start', startEngine)}><Icon name="Play" size={13} />{busy === 'start' ? 'Starting…' : 'Start'}</Button>}
        {running && own && !own.remote && <>
          <Button disabled={!!busy || !own.canRestart} title={own.canRestart ? undefined : own.text} onClick={() => void act('restart', restartEngineAnywhere)}>
            <Icon name="RotateCw" size={13} />{busy === 'restart' ? 'Restarting…' : 'Restart'}
          </Button>
          <Button disabled={!!busy || !own.canStop} title={own.canStop ? undefined : own.text} onClick={() => void act('stop', stopEngine)}>
            <Icon name="Square" size={13} />{busy === 'stop' ? 'Stopping…' : 'Stop'}
          </Button>
        </>}
        {status && <Button disabled={!!busy} title="Unload models and caches kept only for speed, and hand unused memory back" onClick={() => void act('free', freeMemory)}>
          <Icon name="Eraser" size={13} />{busy === 'free' ? 'Freeing…' : 'Free memory'}
        </Button>}
        {app === 'vscode'
          ? <Button variant="ghost" onClick={() => void openHostDiagnostics().catch((e: Error) => toast.error(e.message))}><Icon name="Stethoscope" size={13} />Diagnostics</Button>
          : <Button variant="ghost" onClick={() => void copyText(diagnosticsText(status, APP_VERSION), 'Diagnostics copied')}><Icon name="Stethoscope" size={13} />Copy diagnostics</Button>}
      </div>
    </section>
  );
}

function openLine(s: EngineStatus): string {
  const o = s.open ?? {};
  const n = (v: number | undefined, one: string, many = `${one}s`) => (v ? `${v} ${v === 1 ? one : many}` : '');
  const parts = [
    n(o.mocks_enabled, 'mock API'), n(o.websockets, 'WebSocket'), n(o.grpc_streams, 'gRPC stream'),
    n(o.media_jobs_running, 'media job'), n(o.script_runs, 'script'), n(o.models_loaded, 'model'), n(o.schedules_enabled, 'schedule'),
  ].filter(Boolean);
  const temp = s.temp?.bytes ? `temp files ${formatBytes(s.temp.bytes)}` : '';
  return [...parts, temp].filter(Boolean).join(' · ') || 'Nothing';
}
