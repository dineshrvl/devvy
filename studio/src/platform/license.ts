/**
 * The app's view of the licence. The backend is the authority: it verifies the signed
 * activation on this device and enforces Pro routes. This module only reflects that state
 * so the interface can show locks, badges and the activation form.
 */
import { create } from 'zustand';
import type { Mode, Tool } from '~/core/types';
import { BACKEND_URL } from './api';

export interface LicencePolicy { version: number; categories: string[]; tools: string[]; modes: string[]; all_backend_modes: boolean }
export interface LicenceStatus {
  plan: 'community' | 'pro' | string;
  pro: boolean;
  activated: boolean;
  /** Why Pro is not active, in plain words. Empty when there is nothing to say. */
  reason: string;
  device: { id: string; name: string };
  build: { version: string; released: string };
  policy: LicencePolicy;
  licence?: { id: string; plan: string; name: string; email: string; key_hint: string; max_devices: number; activated_at: string; support_until: string };
}

interface LicenceState {
  status: LicenceStatus | null;
  busy: boolean;
  load(): Promise<void>;
  activate(key: string): Promise<LicenceStatus>;
  deactivate(): Promise<LicenceStatus>;
  refresh(): Promise<LicenceStatus>;
}

async function call(path: string, init?: RequestInit): Promise<LicenceStatus> {
  let res: Response;
  try { res = await fetch(`${BACKEND_URL}/api/license${path}`, init); }
  catch { throw new Error('The Devvy backend is not running, so the licence cannot be checked.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'The licence request failed.');
  return data as LicenceStatus;
}
const post = (path: string, body?: unknown) => call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

export const useLicence = create<LicenceState>((set) => ({
  status: null,
  busy: false,
  async load() { try { set({ status: await call('/status') }); } catch { /* backend offline: keep what we have */ } },
  async activate(key) { set({ busy: true }); try { const s = await post('/activate', { key }); set({ status: s }); return s; } finally { set({ busy: false }); } },
  async deactivate() { set({ busy: true }); try { const s = await post('/deactivate'); set({ status: s }); return s; } finally { set({ busy: false }); } },
  async refresh() { set({ busy: true }); try { const s = await post('/refresh'); set({ status: s }); return s; } finally { set({ busy: false }); } },
}));

/** Whether a screen, or one tool inside it, is Pro under the current policy. */
export function needsPro(policy: LicencePolicy | undefined, tool: Tool, mode?: Mode): boolean {
  if (!policy) return false;
  if (policy.categories.includes(tool.category) || policy.tools.includes(tool.id)) return true;
  if (mode) return policy.modes.includes(mode.id) || (policy.all_backend_modes && mode.runsOn === 'backend');
  return false;
}

/** True when the user may use it right now. */
export function unlocked(status: LicenceStatus | null, tool: Tool, mode?: Mode): boolean {
  return !needsPro(status?.policy, tool, mode) || !!status?.pro;
}

export const supportEnded = (s: LicenceStatus | null) => !!s?.licence && new Date(s.licence.support_until) < new Date(new Date().toISOString().slice(0, 10));
