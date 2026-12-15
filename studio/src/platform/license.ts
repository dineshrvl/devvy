/**
 * The app's view of the licence. Devvy is free; a licence (Enterprise, or a legacy Pro licence) adds
 * the Enterprise features. The backend is the authority: it verifies the signed activation on this
 * device and enforces the AI and Enterprise routes. This module only reflects that state so the
 * interface can show the "Enterprise feature" note and the activation form.
 */
import { create } from 'zustand';
import { backendUrl } from './api';
import { licensingOff } from './edition';

export type Plan = 'community' | 'pro' | 'enterprise';
export interface FeatureInfo { plan: Plan; name: string; detail: string }
export interface LicencePolicy {
  version: number; categories: string[]; tools: string[]; modes: string[]; all_backend_modes: boolean;
  /** Features by name, and the lowest plan that includes each ('community' is free). */
  features?: Record<string, FeatureInfo>;
  /** Enterprise features a legacy Pro licence keeps (policy version 8 and later). */
  legacy_pro?: string[];
}
export interface LicenceStatus {
  plan: Plan | string;
  /** True for any licence: Enterprise, or a Pro licence bought before Pro was retired. */
  pro: boolean;
  enterprise?: boolean;
  /** Features this device may use (free ones included, from engines of policy version 8 on). */
  features?: string[];
  activated: boolean;
  /** Why a licence is not active, in plain words. Empty when there is nothing to say. */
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
    policy: { version: POLICY_VERSION, categories: [], tools: [], modes: [], all_backend_modes: false, features: DEFAULT_FEATURES, legacy_pro: [...LEGACY_PRO_FEATURES] },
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

/**
 * The policy version this app was built with (backend/licensing/policy.json). From version 8 on Devvy
 * is free: only the AI features and the company features are Enterprise. An older engine still on the
 * machine (an old desktop app) sends an older policy that sold more as Pro, and before version 6 it even
 * locked whole tools. Neither can lock anything here: no tool is ever locked, a feature this app lists as
 * free is free whatever an engine says, and an engine's policy can only make a paid feature cheaper.
 */
export const POLICY_VERSION = 8;

export const supportEnded = (s: LicenceStatus | null) => !!s?.licence && new Date(s.licence.support_until) < new Date(new Date().toISOString().slice(0, 10));

export const PLAN_NAMES: Record<Plan, string> = { community: 'Free', pro: 'Legacy licence', enterprise: 'Enterprise' };

/** How Devvy is described anywhere in the app. */
export const FREE_PITCH = 'Always free: every tool, automation, the tool builder and the MCP server.';
/** What Enterprise adds, in one breath. Shown only next to Enterprise features. */
export const ENTERPRISE_PITCH = 'Enterprise adds AI tool authoring, AI steps in workflows, custom tools built for your company, private tool distribution, workspaces, SSO, audit and white-labelling.';
const RANK: Record<string, number> = { community: 0, pro: 1, enterprise: 2 };

/**
 * Every feature the app checks with can(), and the lowest plan that includes it: 'community' is free
 * for everyone, 'enterprise' is Enterprise only. Mirrors backend/licensing/policy.json, which stays the
 * authority for the backend; a test keeps them equal.
 */
export const DEFAULT_FEATURES: Record<string, FeatureInfo> = {
  'workflow-ai': { plan: 'enterprise', name: "AI in workflows", detail: "AI prompt steps in your workflows, with your own AI key or a local model." },
  'ai-authoring': { plan: 'enterprise', name: "AI tool authoring", detail: "Describe a tool and AI builds it into My tools, with your own AI key." },
  batch: { plan: 'community', name: "Batch and automation", detail: "Run a tool or workflow on a whole folder, watch folders and schedules." },
  'tool-builder': { plan: 'community', name: "Tool builder", detail: "Make your own tools: scripts, calls to your own services and onboarded web apps." },
  'new-tools': { plan: 'community', name: "New tools", detail: "New tools reach everyone as soon as they are released." },
  'tool-requests': { plan: 'community', name: "Tool requests", detail: "Ask for a tool you need; every request goes into one queue." },
  'early-builds': { plan: 'community', name: "Release builds", detail: "Everyone gets the same builds." },
  'device-sync': { plan: 'community', name: "Sync across your devices", detail: "Collections, favourites, variables and My tools, through your own Drive, OneDrive or Dropbox." },
  'split-view': { plan: 'community', name: "Split view", detail: "Two tools side by side." },
  'pinned-tabs': { plan: 'community', name: "Pinned tabs and saved tab sets", detail: "Keep your everyday tools open and switch between sets of tabs." },
  'tool-access': { plan: 'community', name: "Tool access by role", detail: "Turn tools off for a role on this device, with an admin lock; Enterprise can sign the policy with the company key." },
  mcp: { plan: 'community', name: "MCP server", detail: "Let Claude and other AI assistants run your tools." },
  'priority-support': { plan: 'enterprise', name: "Priority support", detail: "Your questions and bug reports are answered first." },
  workspaces: { plan: 'enterprise', name: "Team workspaces", detail: "Shared collections, variables and workflows." },
  'org-tools': { plan: 'enterprise', name: "Org tool library", detail: "Publish a tool once and it appears in everyone's sidebar, with versions and staged rollout." },
  'custom-tools': { plan: 'enterprise', name: "Custom tools for your company", detail: "Tools built for your team and shipped privately, only to your people." },
  'white-label': { plan: 'enterprise', name: "White-labelling", detail: "Your company's name, logo and colours in the app, on your own domain and in your own installers." },
  governance: { plan: 'enterprise', name: "Governance", detail: "Reviews and approvals, duplicate detection, approved libraries, owners and expiry." },
  sso: { plan: 'enterprise', name: "SSO and SCIM", detail: "Sign in with your company identity provider; users are added and removed automatically." },
  audit: { plan: 'enterprise', name: "Roles, audit log and policies", detail: "Who can do what, a record of what was done, and rules for every install." },
};

/**
 * Enterprise features a Pro licence bought before Pro was retired keeps, until its support period or
 * subscription ends (policy.json "legacy_pro"): the AI features it was sold with.
 */
export const LEGACY_PRO_FEATURES: readonly string[] = ['workflow-ai', 'ai-authoring'];

/** A feature's name and plan as this app knows it (an older engine's policy may name it differently). */
export const featureInfo = (status: LicenceStatus | null, feature: string): FeatureInfo | undefined =>
  DEFAULT_FEATURES[feature] ?? status?.policy?.features?.[feature];

/** The plan this device is on. */
export const planOf = (status: LicenceStatus | null): Plan =>
  licensingOff() ? 'enterprise' : status?.enterprise ? 'enterprise' : status?.pro ? (status.plan === 'enterprise' ? 'enterprise' : 'pro') : 'community';

/** Whether a feature is Enterprise in this app. Every other feature, and any unknown one, is free. */
export const isEnterpriseFeature = (feature: string): boolean => DEFAULT_FEATURES[feature]?.plan === 'enterprise';

/**
 * Whether this device may use a feature. Free features (and unknown ones) always; an Enterprise
 * feature with Enterprise, or, for the AI features, a legacy Pro licence. The engine's own answer
 * (status.features) or its policy can unlock more, never less.
 */
export function can(status: LicenceStatus | null, feature: string): boolean {
  if (licensingOff() || !isEnterpriseFeature(feature)) return true;
  if (status?.features?.includes(feature)) return true;
  const plan = planOf(status);
  if (plan === 'pro' && LEGACY_PRO_FEATURES.includes(feature)) return true;
  const theirs = status?.policy?.features?.[feature]?.plan;
  const need = Math.min(RANK.enterprise, theirs ? (RANK[theirs] ?? RANK.enterprise) : RANK.enterprise);
  return (RANK[plan] ?? 0) >= need;
}

/** Which Enterprise feature the "Enterprise feature" note is about. */
export interface EnterpriseAsk { feature?: string; what?: string }
interface EnterpriseNoteState { ask: EnterpriseAsk | null; open(ask: EnterpriseAsk): void; close(): void }
export const useEnterpriseNote = create<EnterpriseNoteState>((set) => ({
  ask: null,
  open: (ask) => set({ ask }),
  close: () => set({ ask: null }),
}));

/** Use an Enterprise feature, or show the calm "Enterprise feature" note. Returns whether the caller may go ahead. */
export function requireFeature(feature: string): boolean {
  const status = useLicence.getState().status;
  if (can(status, feature)) return true;
  useEnterpriseNote.getState().open({ feature });
  return false;
}

// An edition without licensing starts as Enterprise (after DEFAULT_FEATURES and POLICY_VERSION exist).
if (licensingOff()) useLicence.setState({ status: unlockedStatus() });
