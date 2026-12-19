// Opt-in anonymous usage counts in VS Code (the logic is usageCounts.ts, shared with the app).
//
// - Off by default: the setting devvy.usageCounts (false), also in the app's Settings.
// - Never asked and never sent while VS Code's telemetry is off (vscode.env.isTelemetryEnabled false,
//   or telemetry.telemetryLevel "off"), whatever the setting says.
// - Asked once, in one dialog, after tools were used on 3 different days; never on the first run.
// - At most one POST a day to the usage counter (publicServers.ts) with the days that ended.
//   The open-source line has no counter: nothing is counted, asked or sent there (USAGE_HERE). If it fails (offline),
//   those counts are dropped. "Devvy: Show What Usage Counts Send" shows the exact pending body.
import * as vscode from 'vscode';
import { readSetting, writeSetting } from './safeSettings';
import {
  afterAsk, afterSend, clearCounts, noteUse, osFamily, pendingBatch, shouldAsk, shouldSend, todaysCounts,
  USAGE_EXPLANATION, type UsageBatch, type UsageState,
} from './usageCounts';
import { SERVERS } from './publicServers';

const USAGE_URL = SERVERS.usage;
/** False in the open-source line: there is no usage counter, so nothing is counted, asked or sent. */
export const USAGE_HERE = !!USAGE_URL;

const KEY = 'devvy.usageCounts.state';
const CHECK_EVERY_MS = 60 * 60 * 1000;

/** VS Code's own telemetry switch: off means Devvy never asks and never sends. */
export function telemetryAllowed(): boolean {
  if (!vscode.env.isTelemetryEnabled) return false;
  return vscode.workspace.getConfiguration('telemetry').get<string>('telemetryLevel', 'all') !== 'off';
}

type Post = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<unknown>;

export class UsageCounts implements vscode.Disposable {
  private asking = false;
  /** Off in the extension's own test runs, where a modal question would block the window. */
  askEnabled = true;
  private timer: ReturnType<typeof setInterval> | undefined;
  private subs: vscode.Disposable[] = [];

  constructor(private readonly context: vscode.ExtensionContext, private readonly post: Post = fetch as unknown as Post) {}

  private get state(): UsageState { return this.context.globalState.get<UsageState>(KEY) ?? {}; }
  private save(s: UsageState) { return this.context.globalState.update(KEY, s); }
  private get version(): string { return String(this.context.extension?.packageJSON?.version ?? '0.0.0'); }
  private meta() { return { product: 'vscode' as const, version: this.version, os: osFamily(process.platform) }; }

  /** The user's choice (the setting). */
  setting(): boolean { return readSetting<boolean>('devvy', 'usageCounts') === true; }
  /** Whether counts are kept and sent: the setting on, and VS Code's telemetry not off. */
  enabled(): boolean { return USAGE_HERE && this.setting() && telemetryAllowed(); }

  start() {
    this.subs.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('devvy.usageCounts') || e.affectsConfiguration('telemetry')) this.recheck();
      }),
      vscode.env.onDidChangeTelemetryEnabled(() => this.recheck()),
    );
    this.recheck();
    // A minute after start, then hourly: sends at most once a day (the day's first check that has something).
    const first = setTimeout(() => void this.maybeSend(), 60_000);
    this.subs.push({ dispose: () => clearTimeout(first) });
    this.timer = setInterval(() => void this.maybeSend(), CHECK_EVERY_MS);
  }

  /** Turned off, or telemetry off: forget what was counted. */
  private recheck() {
    if (!this.enabled()) {
      const s = this.state;
      const c = clearCounts(s);
      if (c !== s) void this.save(c);
    }
  }

  /** A built-in tool was used (the app tells us: studio/src/platform/usage.ts). */
  noteUse(tool: string) {
    const s = this.state;
    const next = noteUse(s, tool, { enabled: this.enabled() });
    if (next !== s) void this.save(next);
    if (USAGE_HERE && this.askEnabled && !this.asking && shouldAsk(next, { enabled: this.setting(), allowed: telemetryAllowed() })) {
      this.asking = true;
      void this.ask().finally(() => { this.asking = false; });
    }
  }

  /** The one-time question: one screen, two choices. Closing it counts as "No thanks". */
  async ask(): Promise<boolean> {
    await this.save(afterAsk(this.state));
    const yes = 'Yes, share counts';
    const pick = await vscode.window.showInformationMessage(
      'Help us decide which tools to improve?',
      { modal: true, detail: `${USAGE_EXPLANATION.join('\n\n')}\n\nYou can change this later in Settings (devvy.usageCounts).` },
      yes, 'No thanks',
    );
    if (pick !== yes) return false;
    await writeSetting('devvy', 'usageCounts', true);
    return true;
  }

  /** What would be sent next, and today's counts so far. */
  preview(): { enabled: boolean; setting: boolean; telemetryOff: boolean; url: string; pending: UsageBatch | null; today: Record<string, number>; explanation: string[] } {
    const s = this.state;
    return {
      enabled: this.enabled(), setting: this.setting(), telemetryOff: !telemetryAllowed(), url: USAGE_URL,
      pending: this.enabled() ? pendingBatch(s, this.meta()) : null, today: this.enabled() ? todaysCounts(s) : {}, explanation: USAGE_EXPLANATION,
    };
  }

  /** Send the days that ended, at most once a day. Dropped if it fails: nothing is kept to retry. */
  async maybeSend(now = new Date()): Promise<'sent' | 'failed' | 'skipped'> {
    const s = this.state;
    if (!USAGE_HERE || !shouldSend(s, { enabled: this.enabled(), allowed: telemetryAllowed() }, now)) return 'skipped';
    const batch = pendingBatch(s, this.meta(), now);
    await this.save(afterSend(s, now));
    if (!batch) return 'skipped';
    try {
      // text/plain, like the website's counter: no cookies, no identifiers, nothing but the batch.
      await this.post(USAGE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(batch), signal: AbortSignal.timeout(10_000) });
      return 'sent';
    } catch {
      return 'failed';
    }
  }

  /** Devvy: Show What Usage Counts Send: the exact pending body, in a read-only document. */
  async show() {
    if (!USAGE_HERE) { void vscode.window.showInformationMessage('This build of Devvy has no usage counter: nothing is counted and nothing is sent.'); return; }
    const p = this.preview();
    const status = p.telemetryOff
      ? 'Off: VS Code telemetry is off, so Devvy sends nothing, whatever devvy.usageCounts says.'
      : p.enabled ? 'On (devvy.usageCounts is true).' : 'Off (devvy.usageCounts is false). Nothing is counted or sent.';
    const md = [
      '# What Devvy\'s anonymous usage counts send', '',
      `**Status:** ${status}`, '',
      ...p.explanation.flatMap((x) => [x, '']),
      `Sent to \`${p.url}\` at most once a day, for the days that have ended (UTC).`, '',
      '## The next message, exactly as it would be sent', '',
      '```json', p.pending ? JSON.stringify(p.pending, null, 2) : '(nothing to send)', '```', '',
      '## Today so far (sent after the day ends)', '',
      '```json', JSON.stringify(p.today, null, 2), '```', '',
      'Turn it on or off with the setting **devvy.usageCounts** or in Devvy\'s Settings.', '',
    ].join('\n');
    const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: md });
    await vscode.window.showTextDocument(doc, { preview: true });
  }

  /** Requests from the app's Settings and tool views (appHost.ts 'usage'). */
  async handle(params: Record<string, unknown>): Promise<unknown> {
    switch (params.op) {
      case 'use': {
        const tool = String(params.tool ?? '');
        this.noteUse(tool);
        return { ok: true };
      }
      case 'get': return this.preview();
      case 'set':
        await writeSetting('devvy', 'usageCounts', params.on === true);
        if (params.on !== true) { const s = this.state; const c = clearCounts(s); if (c !== s) await this.save(c); }
        return this.preview();
      case 'show': await this.show(); return { ok: true };
      default: throw new Error('Unknown usage request.');
    }
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.subs.forEach((d) => d.dispose());
  }
}
