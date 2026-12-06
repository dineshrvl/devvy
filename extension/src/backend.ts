/**
 * Backend status in the status bar. Most tools run on this computer without it; file conversion
 * (FFmpeg, OCR, LaTeX, Office to PDF) and some network tools need the Devvy backend running.
 */
import * as vscode from 'vscode';
import { settings } from './settings';

export async function backendUp(url: string, timeoutMs = 2500): Promise<boolean> {
  try {
    const r = await fetch(`${url}/api/`, { signal: AbortSignal.timeout(timeoutMs) });
    return r.ok;
  } catch { return false; }
}

export const PRICING_URL = 'https://thedevvy.com/#pricing';
export type Plan = 'community' | 'pro' | 'enterprise';
const PLAN_NAME: Record<Plan, string> = { community: 'Free', pro: 'Pro', enterprise: 'Enterprise' };

/** The plan the backend's licence gives, or Free when there is no backend or no licence. */
export async function backendPlan(url: string, timeoutMs = 2500): Promise<Plan> {
  try {
    const r = await fetch(`${url}/api/license/status`, { signal: AbortSignal.timeout(timeoutMs) });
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

  constructor() {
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

  async check(): Promise<boolean> {
    const url = settings().backendUrl;
    this.up = await backendUp(url);
    this.plan = this.up ? await backendPlan(url) : 'community';
    const name = PLAN_NAME[this.plan];
    this.item.text = this.up ? `$(check) Devvy ${name}` : `$(circle-outline) Devvy ${name}`;
    this.item.tooltip = this.up
      ? `Devvy ${name}. Heavy tools run on your machine (${url}).`
      : `Devvy ${name}. Every browser tool works here. Heavy tools (media, OCR, Office to PDF) come with Devvy Pro. Click for details.`;
    this.item.show();
    return this.up;
  }

  async explain() {
    const url = settings().backendUrl;
    const up = await this.check();
    if (up) { void vscode.window.showInformationMessage(`Devvy ${PLAN_NAME[this.plan]}: heavy tools run on your machine (${url}).`); return; }
    const pick = await vscode.window.showInformationMessage(
      'You are on Devvy Free: every browser tool works here. Heavy tools (video and audio, OCR, Office to PDF) run on your own machine with Devvy Pro, set up in one click.',
      'Get Pro', 'Check again', 'Use my own backend');
    if (pick === 'Get Pro') void vscode.env.openExternal(vscode.Uri.parse(PRICING_URL));
    else if (pick === 'Check again') await this.explain();
    else if (pick === 'Use my own backend') void vscode.commands.executeCommand('workbench.action.openSettings', 'devvy.backendUrl');
  }

  dispose() { clearInterval(this.timer); this.item.dispose(); }
}
