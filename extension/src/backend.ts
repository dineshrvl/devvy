/**
 * Backend status in the status bar. Most tools run on this computer without it; file conversion
 * (FFmpeg, OCR, LaTeX, Office to PDF) and some network tools need the Devvy engine (the backend,
 * run on this computer: see engine.ts). Requests to the engine carry its key (X-Devvy-Key).
 */
import * as vscode from 'vscode';
import type { EngineConn, EngineManager } from './engine';
import { engineFetch } from './engineUtil';
import { settings } from './settings';
import { fetchEngineStats, memoryLine } from './runtimeStats';
import { SERVERS } from './publicServers';

export async function backendUp(url: string, timeoutMs = 2500): Promise<boolean> {
  try {
    const r = await fetch(`${url}/api/`, { signal: AbortSignal.timeout(timeoutMs) });
    return r.ok;
  } catch { return false; }
}

/** The website and its Enterprise contact page; both '' in the open-source line (publicServers.ts), which links to neither. */
export const SITE_URL = SERVERS.site;
export const ENTERPRISE_URL = SERVERS.enterprise;
export type Plan = 'community' | 'pro' | 'enterprise';
const PLAN_NAME: Record<Plan, string> = { community: 'Free', pro: 'Legacy licence', enterprise: 'Enterprise' };

/** The plan the backend's licence gives, or Free when there is no backend or no licence. */
export async function backendPlan(url: string, key?: string, timeoutMs = 2500): Promise<Plan> {
  try {
    const r = await engineFetch(`${url}/api/license/status`, key, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return 'community';
    const s = await r.json() as { pro?: boolean; enterprise?: boolean };
    return s.enterprise ? 'enterprise' : s.pro ? 'pro' : 'community';
  } catch { return 'community'; }
}

/**
 * Devvy is free. When the engine answers that something is an Enterprise feature (the AI features, or
 * company features), say so calmly and offer to talk to us; there is nothing to buy here.
 */
export async function offerEnterprise(what: string) {
  // The open-source line: say where the feature is, with no link and nothing to enter.
  if (!ENTERPRISE_URL) {
    void vscode.window.showInformationMessage(`${what} is part of the commercial desktop edition. Everything else in this extension is free and open source.`);
    return;
  }
  const pick = await vscode.window.showInformationMessage(
    `${what} is an Enterprise feature. Everything else in Devvy is free.`,
    'Talk to us', 'I have a licence');
  if (pick === 'Talk to us') void vscode.env.openExternal(vscode.Uri.parse(ENTERPRISE_URL));
  else if (pick === 'I have a licence') void vscode.commands.executeCommand('devvy.openStudio');
}

export class BackendStatus implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('devvy.backend', vscode.StatusBarAlignment.Right, 100);
  private timer: NodeJS.Timeout | undefined;
  up: boolean | undefined;
  plan: Plan = 'community';
  /** The engine's memory as last read ("182 MB (engine 150 MB, helpers 32 MB)"), if it answered. */
  memory: string | undefined;

  constructor(private readonly engine: EngineManager) {
    this.item.name = 'Devvy backend';
    this.item.command = 'devvy.backendStatus';
    this.start();
  }

  start() {
    clearInterval(this.timer);
    if (!settings().checkBackend) { this.item.hide(); return; }
    void this.check();
    this.timer = setInterval(() => { if (vscode.window.state.focused) void this.check(); }, 30_000);
  }

  /** Looks for a running engine (starts nothing) and shows it with the plan its licence gives. */
  async check(): Promise<boolean> {
    const conn: EngineConn | undefined = await this.engine.discover();
    this.up = !!conn;
    this.plan = conn ? await backendPlan(conn.url, conn.key) : 'community';
    const name = PLAN_NAME[this.plan];
    this.item.text = this.up ? `$(check) Devvy ${name}` : `$(circle-outline) Devvy ${name}`;
    // The engine's memory (engine and the helpers it runs), from GET /api/engine/status.
    const stats = conn && conn.source !== 'manual' ? await fetchEngineStats(conn.url, conn.key) : undefined;
    this.memory = stats ? memoryLine(stats) : undefined;
    this.item.tooltip = conn
      ? `Devvy ${name}. Heavy tools run free on your machine (${conn.source === 'manual' ? conn.url : `Devvy engine at ${conn.url}`}).${this.memory ? `\nEngine memory: ${this.memory}.` : ''}`
      : `Devvy ${name}. Every browser tool works here. To run the heavy tools, set up the engine (free, one click) on first use. Click for details.`;
    this.item.show();
    return this.up;
  }

  async explain() {
    const up = await this.check();
    const conn = this.engine.current;
    if (up && conn) { void vscode.window.showInformationMessage(`Devvy ${PLAN_NAME[this.plan]}: heavy tools run free on your machine (${conn.url}${this.memory ? `, engine using ${this.memory}` : ''}).`, 'Engine status').then((p) => { if (p) void vscode.commands.executeCommand('devvy.engine.status'); }); return; }
    const pick = await vscode.window.showInformationMessage(
      'You are on Devvy Free: unlimited, free for life. Every browser tool works here. Set up the engine (free, one click) to run the heavy tools (video and audio, OCR, Office to PDF) and the desktop tools (Docker, Shell, S3) on your own machine.',
      'Set up the engine', 'Use my own backend');
    if (pick === 'Set up the engine') { await this.engine.ensure({ interactive: true }); await this.check(); }
    else if (pick === 'Use my own backend') void vscode.commands.executeCommand('workbench.action.openSettings', 'devvy.backendUrl');
  }

  dispose() { clearInterval(this.timer); this.item.dispose(); }
}
