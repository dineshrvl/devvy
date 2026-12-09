/**
 * What the engine says about itself (GET /api/engine/status, backend/engine_routes.py): memory of the
 * engine and of each helper it started, uptime and what is open. Shown in the status bar's tooltip,
 * "Devvy: Engine status" and "Devvy: Diagnostics". No vscode import: unit-tested.
 */

export interface EngineStats {
  version: string;
  pid: number;
  owner: string;
  watched: boolean;
  remote: boolean;
  uptime_s: number;
  /** Seconds since the engine last had a request (from any app or page). */
  idle_s?: number;
  cpu?: { engine: number; helpers: number; total: number };
  memory: { engine: number; helpers: number; total: number };
  helpers: { name: string; count: number; rss: number }[];
  processes: { pid: number; name: string; label: string; rss: number }[];
  open: Record<string, number>;
  open_files: number | null;
  temp: { path: string; bytes: number; files: number };
}

/** The engine's status, or undefined when it does not answer (or is older than the status API). */
export async function fetchEngineStats(url: string, key: string | undefined, timeoutMs = 2500, f: typeof fetch = fetch): Promise<EngineStats | undefined> {
  try {
    const headers: Record<string, string> = { 'X-Devvy-App': 'vscode' };
    if (key) headers['X-Devvy-Key'] = key;
    const r = await f(`${url.replace(/\/$/, '')}/api/engine/status`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return undefined;
    const s = await r.json() as EngineStats;
    return s && typeof s.memory?.total === 'number' ? s : undefined;
  } catch { return undefined; }
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '?';
  if (n < 1024 * 1024) return `${n > 0 ? Math.max(1, Math.round(n / 1024)) : 0} KB`;
  if (n < 1024 * 1024 * 1024) return `${Math.round(n / (1024 * 1024))} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatUptime(s: number): string {
  if (s < 60) return `${Math.max(0, Math.floor(s))} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

/** "182 MB (engine 150 MB, helpers 32 MB)". */
export function memoryLine(s: EngineStats): string {
  return s.memory.helpers > 0
    ? `${formatBytes(s.memory.total)} (engine ${formatBytes(s.memory.engine)}, helpers ${formatBytes(s.memory.helpers)})`
    : formatBytes(s.memory.total);
}

/** "LibreOffice ×1 80 MB, ffmpeg ×2 40 MB", or "none running". */
export function helpersLine(s: EngineStats): string {
  if (!s.helpers.length) return 'none running';
  return s.helpers.map((h) => `${h.name}${h.count > 1 ? ` ×${h.count}` : ''} ${formatBytes(h.rss)}`).join(', ');
}

/** The lines "Engine status" and Diagnostics add: memory, helpers, uptime and what is open. */
export function statsLines(s: EngineStats, perProcess = false): string[] {
  const open = s.open ?? {};
  const bits = [
    open.mocks ? `${open.mocks} mock${open.mocks === 1 ? '' : 's'}` : '',
    open.websockets ? `${open.websockets} WebSocket${open.websockets === 1 ? '' : 's'}` : '',
    open.grpc_streams ? `${open.grpc_streams} gRPC stream${open.grpc_streams === 1 ? '' : 's'}` : '',
    open.media_jobs_running ? `${open.media_jobs_running} media job${open.media_jobs_running === 1 ? '' : 's'} running` : '',
    open.script_runs ? `${open.script_runs} script${open.script_runs === 1 ? '' : 's'} running` : '',
    open.models_loaded ? `${open.models_loaded} model${open.models_loaded === 1 ? '' : 's'} loaded` : '',
  ].filter(Boolean);
  const lines = [
    `Memory: ${memoryLine(s)}`,
    `Helpers: ${helpersLine(s)}`,
    `Uptime: ${formatUptime(s.uptime_s)}`,
    `Open: ${bits.length ? bits.join(', ') : 'nothing'}`,
    `Temp files: ${formatBytes(s.temp?.bytes ?? 0)} in ${s.temp?.files ?? 0} file${s.temp?.files === 1 ? '' : 's'}`,
  ];
  if (perProcess) {
    lines.push(`  engine (pid ${s.pid}): ${formatBytes(s.memory.engine)}`);
    for (const p of s.processes ?? []) lines.push(`  ${p.label === p.name ? p.name : `${p.label} (${p.name})`} (pid ${p.pid}): ${formatBytes(p.rss)}`);
  }
  return lines;
}
