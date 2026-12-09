/**
 * The engine this window started stops on its own when nobody uses Devvy: after
 * `devvy.engine.idleStopMinutes` (default 15) with no Devvy view open, and only when nothing is
 * running in it and no other app or page has used it meanwhile (GET /api/engine/status: idle_s, open
 * scripts, media jobs, WebSocket relays, gRPC streams, enabled mocks and schedules). It starts again
 * when a tool needs it (engine.ts, ensure()). A shared engine (the desktop app's) is never stopped here.
 * AI assistants' tool calls (/mcp) count as use in idle_s; this window's own long poll for their
 * requests (aiHost.ts, /api/ai/host/) does not, so it neither keeps the engine running nor stops it
 * in the middle of an AI session (backend/engine_routes.py QUIET_PREFIXES).
 *
 * The decision is a pure function (idleDecision), unit-tested; the class only schedules it: one check
 * a minute, a timer that does not keep VS Code's extension host awake.
 */
import type { EngineStats } from './runtimeStats';

export interface IdleInput {
  /** Minutes before stopping; 0: never. */
  minutes: number;
  /** The engine in use is the one this window started. */
  ours: boolean;
  /** Devvy views (tool tabs, the Studio panel, editors) open now. */
  views: number;
  /** When the last view closed (ms), or undefined while one is open. */
  idleSince: number | undefined;
  now: number;
}

/** Whether to look at the engine's status now (cheap checks first, no request). */
export function idleDue(i: IdleInput): boolean {
  if (i.minutes <= 0 || !i.ours || i.views > 0 || i.idleSince === undefined) return false;
  return i.now - i.idleSince >= i.minutes * 60_000;
}

/** Why the engine must keep running though no view is open, or undefined when it may stop. */
export function busyReason(s: EngineStats, minutes: number): string | undefined {
  const o = s.open ?? {};
  if (s.idle_s !== undefined && s.idle_s < minutes * 60) return 'it was used recently';
  if (o.script_runs) return 'a script is running';
  if (o.media_jobs_running) return 'a media job is running';
  if (o.websockets || o.grpc_streams) return 'a connection is open';
  if (o.mocks_enabled) return 'mock APIs are on';
  if (o.schedules_enabled) return 'schedules are on';
  return undefined;
}

export interface IdleDeps {
  minutes(): number;
  ours(): boolean;
  views(): number;
  stats(): Promise<EngineStats | undefined>;
  stop(): Promise<unknown>;
  log(line: string): void;
  now?(): number;
}

export class IdleStopper {
  private idleSince: number | undefined;
  private readonly timer: NodeJS.Timeout;
  private checking = false;

  constructor(private readonly d: IdleDeps, everyMs = 60_000) {
    this.idleSince = d.views() > 0 ? undefined : this.now();
    this.timer = setInterval(() => { void this.check(); }, everyMs);
    this.timer.unref?.();
  }

  private now() { return this.d.now?.() ?? Date.now(); }

  /** A view opened or closed. */
  viewsChanged() {
    if (this.d.views() > 0) this.idleSince = undefined;
    else this.idleSince ??= this.now();
  }

  async check(): Promise<boolean> {
    if (this.checking) return false;
    this.viewsChanged();
    const minutes = this.d.minutes();
    if (!idleDue({ minutes, ours: this.d.ours(), views: this.d.views(), idleSince: this.idleSince, now: this.now() })) return false;
    this.checking = true;
    try {
      const s = await this.d.stats();
      const busy = s ? busyReason(s, minutes) : undefined;
      if (busy) { this.idleSince = this.now(); this.d.log(`engine kept running with no Devvy view open: ${busy}`); return false; }
      this.d.log(`no Devvy view open for ${minutes} min and nothing running: stopping the engine (it starts again when a tool needs it)`);
      await this.d.stop();
      this.idleSince = undefined;
      return true;
    } finally { this.checking = false; }
  }

  dispose() { clearInterval(this.timer); }
}
