/**
 * Backend status in the status bar. Most tools run on this computer without it; file conversion
 * (FFmpeg, OCR, LaTeX, Office to PDF) and some network tools need the Devvy engine (the backend,
 * run on this computer: see engine.ts). Requests to the engine carry its key (X-Devvy-Key).
 */
import * as vscode from 'vscode';
import type { EngineConn, EngineManager } from './engine';
import { engineFetch } from './engineUtil';
import { settings } from './settings';

export async function backendUp(url: string, timeoutMs = 2500): Promise<boolean> {
  try {
    const r = await fetch(`${url}/api/`, { signal: AbortSignal.timeout(timeoutMs) });
    return r.ok;
  } catch { return false; }
}

/** The website: pricing, tool requests and the engine's release list (releases/engine.json). */
export const SITE_URL = 'https://thedevvy.com';
export const PRICING_URL = `${SITE_URL}/#pricing`;
export type Plan = 'community' | 'pro' | 'enterprise';
const PLAN_NAME: Record<Plan, string> = { community: 'Free', pro: 'Pro', enterprise: 'Enterprise' };

/** The plan the backend's licence gives, or Free when there is no backend or no licence. */
export async function backendPlan(url: string, key?: string, timeoutMs = 2500): Promise<Plan> {
  try {
    const r = await engineFetch(`${url}/api/license/status`, key, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return 'community';
    const s = await r.json() as { pro?: boolean; enterprise?: boolean };
    return s.enterprise ? 'enterprise' : s.pro ? 'pro' : 'community';
  } catch { return 'community'; }
}

/** Offer Pro when a heavy tool is used without it. */
export async function offerPro(what: string) {
  const pick = await vscode.window.showInformationMessage(
    `${what} runs heavy work on your own machine with Devvy Pro: video and audio, OCR, Office to PDF and more, set up in one click. $5 a month, or pay once and keep it.`,
    'Get Pro', 'I have a licence');
  if (pick === 'Get Pro') void vscode.env.openExternal(vscode.Uri.parse(PRICING_URL));
  else if (pick === 'I have a licence') void vscode.commands.executeCommand('devvy.openStudio');
}

export class BackendStatus implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('devvy.backend', vscode.StatusBarAlignment.Right, 100);
  private timer: NodeJS.Timeout | undefined;
  up: boolean | undefined;
  plan: Plan = 'community';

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
    this.item.tooltip = conn
      ? `Devvy ${name}. Heavy tools run on your machine (${conn.source === 'manual' ? conn.url : `Devvy engine at ${conn.url}`}).`
      : `Devvy ${name}. Every browser tool works here. Tools that need the Devvy engine set it up on first use. Click for details.`;
    this.item.show();
    return this.up;
  }

  async explain() {
    const up = await this.check();
    const conn = this.engine.current;
    if (up && conn) { void vscode.window.showInformationMessage(`Devvy ${PLAN_NAME[this.plan]}: heavy tools run on your machine (${conn.url}).`, 'Engine status').then((p) => { if (p) void vscode.commands.executeCommand('devvy.engine.status'); }); return; }
    const pick = await vscode.window.showInformationMessage(
      'You are on Devvy Free: every browser tool works here. Desktop tools (Docker, Shell, S3) and Pro heavy tools (video and audio, OCR, Office to PDF) run in the Devvy engine on your own machine, set up in one click.',
      'Set up the engine', 'Get Pro', 'Use my own backend');
    if (pick === 'Set up the engine') { await this.engine.ensure({ interactive: true }); await this.check(); }
    else if (pick === 'Get Pro') void vscode.env.openExternal(vscode.Uri.parse(PRICING_URL));
    else if (pick === 'Use my own backend') void vscode.commands.executeCommand('workbench.action.openSettings', 'devvy.backendUrl');
  }

  dispose() { clearInterval(this.timer); this.item.dispose(); }
}
