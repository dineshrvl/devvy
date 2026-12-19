/**
 * Opt-in anonymous usage counts in the app (the logic is core/usageCounts.ts; docs/privacy.md).
 *
 * In the VS Code extension the editor keeps the counts and the setting (extension/src/usage.ts): the
 * page only says which built-in tool was used. In the desktop app and the web app the counts stay in
 * this browser's storage, OFF by default, and are sent at most once a day after the user said yes.
 * A browser that sends Do Not Track or Global Privacy Control is never asked and never sends.
 *
 * Kept small: it is loaded with every tool. The question and the Settings section are lazy.
 */
import { create } from 'zustand';
import { isBuiltInTool } from '~/core/registry';
import {
  afterAsk, afterSend, clearCounts, noteUse, osFamily, pendingBatch, shouldAsk, shouldSend, todaysCounts,
  type UsageBatch, type UsageState,
} from '~/core/usageCounts';
import { inHost, request } from './host';
import { isDesktop } from './files';
import { APP_VERSION } from './version';
import { hidesDevvy } from './edition';
import { SERVERS } from './servers';

/** The counter's address; '' in the open-source line, which never counts, asks or sends (USAGE_HERE). */
const USAGE_URL = SERVERS.usage;
export const USAGE_HERE = !!USAGE_URL;

const KEY = 'devvy.usageCounts';
interface Saved { on?: boolean; s?: UsageState }

function load(): Saved {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v as Saved : {}; } catch { return {}; }
}
function save(v: Saved) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage full or blocked: nothing is counted */ } }

/** Do Not Track or Global Privacy Control: never ask, never send. */
export function privacySignal(): boolean {
  if (typeof navigator === 'undefined') return false;
  const n = navigator as Navigator & { globalPrivacyControl?: boolean; doNotTrack?: string | null };
  return n.globalPrivacyControl === true || n.doNotTrack === '1';
}

const product = () => (isDesktop() ? 'desktop' as const : 'web' as const);
function meta() {
  const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { userAgentData?: { platform?: string } } : undefined;
  return { product: product(), version: APP_VERSION, os: osFamily(nav?.userAgentData?.platform || nav?.platform || '') };
}
const enabled = (v: Saved) => v.on === true && !privacySignal();

/** The one-time question (desktop and web app): shell/UsageAsk.tsx, loaded only when it opens. */
export const useUsageAsk = create<{ open: boolean; set(open: boolean): void }>((set) => ({ open: false, set: (open) => set({ open }) }));

/** A built-in tool was used (opened screen, or a run that gave a result). Your own tools are never counted. */
export function noteToolUse(tool: string): void {
  if (!isBuiltInTool(tool)) return;
  count(tool);
}

/** The Share dialog was opened: counted as the tool "share" (only that it opened; never what or where). */
export function noteShareOpened(): void { count('share'); }

function count(tool: string): void {
  // A company edition never counts, asks or sends: the counts go to the public product's server.
  // Nor does the open-source line: it has no counter.
  if (hidesDevvy() || !USAGE_HERE) return;
  if (inHost()) { void request('usage', { op: 'use', tool }).catch(() => undefined); return; }
  const v = load();
  const s = v.s ?? {};
  const next = noteUse(s, tool, { enabled: enabled(v) });
  if (next !== s) save({ ...v, s: next });
  if (shouldAsk(next, { enabled: v.on === true, allowed: !privacySignal() })) useUsageAsk.getState().set(true);
  void maybeSend();
}

/** Answer to the question: counting starts only on yes. Never asked again either way. */
export function answerAsk(yes: boolean): void {
  const v = load();
  save({ on: yes, s: afterAsk(v.s ?? {}) });
  useUsageAsk.getState().set(false);
}

let sending = false;
/** Send the days that ended, at most once a day; dropped if it fails (offline), never queued. */
export async function maybeSend(now = new Date()): Promise<'sent' | 'failed' | 'skipped'> {
  if (inHost() || sending || hidesDevvy() || !USAGE_URL) return 'skipped';
  const v = load();
  const s = v.s ?? {};
  if (!shouldSend(s, { enabled: enabled(v), allowed: !privacySignal() }, now)) return 'skipped';
  const batch = pendingBatch(s, meta(), now);
  save({ ...v, s: afterSend(s, now) });
  if (!batch) return 'skipped';
  sending = true;
  try {
    // text/plain without credentials: no cookies, no CORS preflight; the answer is not read.
    await fetch(USAGE_URL, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(batch) });
    return 'sent';
  } catch {
    return 'failed';
  } finally { sending = false; }
}

export interface UsageStatus {
  enabled: boolean; setting: boolean;
  /** VS Code telemetry is off (in the extension), or Do Not Track / GPC (in a browser): nothing is sent. */
  telemetryOff: boolean; privacySignal?: boolean;
  url: string; pending: UsageBatch | null; today: Record<string, number>;
}

/** For Settings: the switch and the exact message that would be sent next. */
export async function usageStatus(): Promise<UsageStatus> {
  if (inHost()) return request<UsageStatus>('usage', { op: 'get' });
  const v = load();
  const on = enabled(v);
  return {
    enabled: on, setting: v.on === true, telemetryOff: false, privacySignal: privacySignal(), url: USAGE_URL,
    pending: on ? pendingBatch(v.s ?? {}, meta()) : null, today: on ? todaysCounts(v.s ?? {}) : {},
  };
}

/** The Settings switch. Off forgets every count kept so far. */
export async function setUsageCounts(on: boolean): Promise<UsageStatus> {
  if (inHost()) return request<UsageStatus>('usage', { op: 'set', on });
  const v = load();
  const s = { ...(v.s ?? {}), asked: true };
  save({ on, s: on ? s : clearCounts(s) });
  return usageStatus();
}
