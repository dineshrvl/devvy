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

export class BackendStatus implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('devvy.backend', vscode.StatusBarAlignment.Right, 100);
  private timer: NodeJS.Timeout | undefined;
  up: boolean | undefined;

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
    this.item.text = this.up ? '$(check) Devvy' : '$(circle-slash) Devvy';
    this.item.tooltip = this.up
      ? `Devvy backend running at ${url}. Every tool is available.`
      : `Devvy backend not running at ${url}. Tools that run on this computer still work; file conversion, OCR and media tools need the backend. Click for details.`;
    this.item.show();
    return this.up;
  }

  async explain() {
    const url = settings().backendUrl;
    const up = await this.check();
    if (up) { void vscode.window.showInformationMessage(`The Devvy backend is running at ${url}.`); return; }
    const pick = await vscode.window.showWarningMessage(
      `The Devvy backend is not running at ${url}. Text, data and most file tools still work. Converting media, OCR, LaTeX and Office to PDF need it.`,
      'Check again', 'How to start it', 'Change address');
    if (pick === 'Check again') await this.explain();
    else if (pick === 'How to start it') void vscode.env.openExternal(vscode.Uri.parse('https://github.com/dineshrvl/devvy#running-locally'));
    else if (pick === 'Change address') void vscode.commands.executeCommand('workbench.action.openSettings', 'devvy.backendUrl');
  }

  dispose() { clearInterval(this.timer); this.item.dispose(); }
}
