/**
 * The app's view of the licence. The backend is the authority: it verifies the signed
 * activation on this device and enforces Pro routes. This module only reflects that state
 * so the interface can show locks, badges and the activation form.
 */
import { create } from 'zustand';
import type { Mode, Tool } from '~/core/types';
import { backendUrl } from './api';
import { licensingOff } from './edition';

export type Plan = 'community' | 'pro' | 'enterprise';
export interface FeatureInfo { plan: Plan; name: string; detail: string }
export interface LicencePolicy {
  version: number; categories: string[]; tools: string[]; modes: string[]; all_backend_modes: boolean;
  /** Paid features by name, and the lowest plan that includes each. */
  features?: Record<string, FeatureInfo>;
}
export interface LicenceStatus {
  plan: Plan | string;
  /** True for Pro and Enterprise: Enterprise includes everything in Pro. */
  pro: boolean;
  enterprise?: boolean;
  /** Paid features this licence unlocks. */
  features?: string[];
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
  try { res = await fetch(`${backendUrl()}/api/license${path}`, init); }
  catch { throw new Error('The Devvy backend is not running, so the licence cannot be checked.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'The licence request failed.');
  return data as LicenceStatus;
}
const post = (path: string, body?: unknown) => call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

/**
 * A company edition built without licensing (edition.json "licensing": false): Enterprise with every
 * feature, fixed at build time. Its engine is launched unlocked too (DEVVY_EDITION_UNLOCKED), and the
 * app never asks it, or the licence server, about a licence.
 */
function unlockedStatus(): LicenceStatus {
  return {
    plan: 'enterprise', pro: true, enterprise: true, features: Object.keys(DEFAULT_FEATURES), activated: true, reason: '',
    device: { id: '', name: '' }, build: { version: '', released: '' },
    policy: { version: POLICY_VERSION, categories: [], tools: [], modes: [], all_backend_modes: false, features: DEFAULT_FEATURES },
  };
}

export const useLicence = create<LicenceState>((set, get) => ({
  status: null,
  busy: false,
  async load() { if (licensingOff()) { set({ status: unlockedStatus() }); return; } try { set({ status: await call('/status') }); } catch { /* backend offline: keep what we have */ } },
  async activate(key) { if (licensingOff()) return get().status!; set({ busy: true }); try { const s = await post('/activate', { key }); set({ status: s }); return s; } finally { set({ busy: false }); } },
  async deactivate() { if (licensingOff()) return get().status!; set({ busy: true }); try { const s = await post('/deactivate'); set({ status: s }); return s; } finally { set({ busy: false }); } },
  async refresh() { if (licensingOff()) return get().status!; set({ busy: true }); try { const s = await post('/refresh'); set({ status: s }); return s; } finally { set({ busy: false }); } },
}));

/** Whether a screen, or one tool inside it, is Pro under the current policy. */
/**
 * The policy version this app was built with (backend/licensing/policy.json). From version 6 on no
 * tool is paid; an older engine still on the machine (an old desktop app) sends a policy that locked
 * whole categories. Its tool locks are ignored: a tool is never more locked than this app says.
 */
export const POLICY_VERSION = 7;
const FIRST_ALL_FREE = 6;

export function needsPro(policy: LicencePolicy | undefined, tool: Tool, mode?: Mode): boolean {
  if (licensingOff() || !policy || (policy.version ?? 0) < FIRST_ALL_FREE) return false;
  if (policy.categories.includes(tool.category) || policy.tools.includes(tool.id)) return true;
  if (mode) return policy.modes.includes(mode.id) || (policy.all_backend_modes && mode.runsOn === 'backend');
  return false;
}

/** True when the user may use it right now. */
export function unlocked(status: LicenceStatus | null, tool: Tool, mode?: Mode): boolean {
  return !needsPro(status?.policy, tool, mode) || !!status?.pro;
}

export const supportEnded = (s: LicenceStatus | null) => !!s?.licence && new Date(s.licence.support_until) < new Date(new Date().toISOString().slice(0, 10));

export const PLAN_NAMES: Record<Plan, string> = { community: 'Free', pro: 'Pro', enterprise: 'Enterprise' };

/** How Free is described anywhere in the app. */
export const FREE_PITCH = 'Unlimited, free for life: every tool, the heavy ones too.';
/** Who Pro is for, in one breath. Shown only next to Pro features. */
export const PRO_PITCH = 'Pro is for power users: early access to new tools, prioritised support and tool requests, and automation (whole folders, watch folders, schedules). $5 a month, or $99 once (Founder licence, early-bird price).';
const RANK: Record<string, number> = { community: 0, pro: 1, enterprise: 2 };

/**
 * Paid features and their plans when no backend has sent a policy yet (web, VS Code without the
 * backend). Mirrors backend/licensing/policy.json, which stays the authority; a test keeps them equal.
 */
export const DEFAULT_FEATURES: Record<string, FeatureInfo> = {
  'workflow-ai': { plan: 'pro', name: "AI in workflows", detail: "AI prompt steps in your workflows, with your own AI key or a local model." },
  batch: { plan: 'pro', name: "Batch and automation", detail: "Run a tool or workflow on a whole folder, watch folders and schedules." },
  'ai-authoring': { plan: 'pro', name: "AI tool authoring", detail: "Describe a tool and AI builds it into My tools, with your own AI key." },
  'tool-builder': { plan: 'pro', name: "Tool builder", detail: "Make your own tools: scripts, calls to your own services and onboarded web apps. Tools you already have keep working on Free." },
  'new-tools': { plan: 'pro', name: "Early access to new tools", detail: "New tools reach Pro first; everyone gets them free a few weeks later." },
  'priority-support': { plan: 'pro', name: "Prioritised support", detail: "Your questions and bug reports are answered first, by email." },
  'tool-requests': { plan: 'pro', name: "Prioritised tool requests", detail: "Your tool requests, including custom tools you need, go to the front of the queue." },
  'device-sync': { plan: 'pro', name: "Sync across your devices", detail: "Collections, favourites, variables and My tools, through your own Drive, OneDrive or Dropbox." },
  'split-view': { plan: 'pro', name: "Split view", detail: "Two tools side by side." },
  'pinned-tabs': { plan: 'pro', name: "Pinned tabs and saved tab sets", detail: "Keep your everyday tools open and switch between sets of tabs." },
  'early-builds': { plan: 'pro', name: "Early builds", detail: "Try new versions first and vote on the roadmap." },
  'tool-access': { plan: 'pro', name: "Tool access by role", detail: "Turn tools off for a role on this device, with an admin lock; Enterprise can sign the policy with the company key." },
  mcp: { plan: 'enterprise', name: "MCP server", detail: "Let Claude and other AI assistants run your tools, under company policies." },
  workspaces: { plan: 'enterprise', name: "Team workspaces", detail: "Shared collections, variables and workflows." },
  'org-tools': { plan: 'enterprise', name: "Org tool library", detail: "Publish a tool once and it appears in everyone's sidebar, with versions and staged rollout." },
  'custom-tools': { plan: 'enterprise', name: "Custom tools for your company", detail: "Tools built for your team and shipped privately, only to your people." },
  'white-label': { plan: 'enterprise', name: "White-labelling", detail: "Your company's name, logo and colours in the app, on your own domain and in your own installers." },
  governance: { plan: 'enterprise', name: "Governance", detail: "Reviews and approvals, duplicate detection, approved libraries, owners and expiry." },
  sso: { plan: 'enterprise', name: "SSO and SCIM", detail: "Sign in with your company identity provider; users are added and removed automatically." },
  audit: { plan: 'enterprise', name: "Roles, audit log and policies", detail: "Who can do what, a record of what was done, and rules for every install." },
};

export const featureInfo = (status: LicenceStatus | null, feature: string): FeatureInfo | undefined =>
  status?.policy?.features?.[feature] ?? DEFAULT_FEATURES[feature];

/** The plan this device is on. */
export const planOf = (status: LicenceStatus | null): Plan =>
  licensingOff() ? 'enterprise' : status?.enterprise ? 'enterprise' : status?.pro ? (status.plan === 'enterprise' ? 'enterprise' : 'pro') : 'community';

/** Whether this device may use a paid feature. Unknown features are free. */
export function can(status: LicenceStatus | null, feature: string): boolean {
  if (licensingOff()) return true;
  const f = featureInfo(status, feature);
  if (!f) return true;
  if (status?.features?.includes(feature)) return true;
  return (RANK[planOf(status)] ?? 0) >= (RANK[f.plan] ?? 0);
}

/** What the upgrade dialog is about: a paid feature, or a plan. */
export interface UpgradeAsk { feature?: string; plan?: Plan; what?: string }
interface UpgradeState { ask: UpgradeAsk | null; open(ask: UpgradeAsk): void; close(): void }
export const useUpgrade = create<UpgradeState>((set) => ({
  ask: null,
  open: (ask) => set({ ask }),
  close: () => set({ ask: null }),
}));

/** Use a paid feature, or show the upgrade dialog. Returns whether the caller may go ahead. */
export function requireFeature(feature: string): boolean {
  const status = useLicence.getState().status;
  if (can(status, feature)) return true;
  useUpgrade.getState().open({ feature });
  return false;
}

// An edition without licensing starts as Enterprise (after DEFAULT_FEATURES and POLICY_VERSION exist).
if (licensingOff()) useLicence.setState({ status: unlockedStatus() });
