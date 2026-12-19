/**
 * Hosted mode: the studio build served on the web (app. subdomain), made with VITE_HOSTED=1.
 *
 * In-browser tools never need an account. Tools that run on a server (Tool.needsBackend, or a
 * mode with runsOn 'backend') ask the visitor to create a free account, or to download the
 * desktop app, instead of showing "backend not connected".
 *
 * Accounts use Supabase Auth (email magic link and Google), configured only by
 * VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Without them, sign-up explains that accounts
 * are coming soon. The Supabase client is loaded on demand, so other builds never include it.
 */
import { create } from 'zustand';
import type { SupabaseClient, Session } from '@supabase/supabase-js';
import type { Mode, Tool } from '~/core/types';
import { desktopOnly, needsBackend } from '~/core/reach';
import { useLocalEngine } from './localEngine';
import { COMPANY_WEB, useCompany } from './companyState';
import { SERVERS } from './servers';

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

export const HOSTED = env.VITE_HOSTED === '1' || env.VITE_HOSTED === 'true';
const SUPABASE_URL = env.VITE_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY ?? '';
export const accountsAvailable = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

/**
 * The hosted backend (VITE_BACKEND_URL), or '' when there is none. A public page must never probe
 * the visitor's own machine on its own (browsers ask permission for local network access), so a
 * loopback address counts as none. The visitor can choose to use Devvy on their computer instead:
 * platform/localEngine.ts, after they allow it in the desktop app or VS Code. This runs when the module is first imported: main.tsx imports it first,
 * before platform/api reads the backend address.
 */
const HOSTED_BACKEND = (() => {
  const url = (env.VITE_BACKEND_URL ?? '').replace(/\/+$/, '');
  return url && !/\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(url) ? url : '';
})();
/** Where hosted tools go when they do not use the engine on this computer (platform/localEngine.ts). */
export const hostedBackendUrl = (): string => HOSTED_BACKEND || 'https://backend.invalid';
if (HOSTED && !HOSTED_BACKEND) (globalThis as { __DEVVY_BACKEND_URL__?: string }).__DEVVY_BACKEND_URL__ = hostedBackendUrl();

/** The Devvy website ('' in the open-source line: platform/publicServers.ts). */
export const SITE_URL = SERVERS.site;
/** Where the "Download the desktop app" links go. */
export const DOWNLOAD_URL = SERVERS.download;
/** Ways to contribute. */
export const CONTRIBUTE_URL = SERVERS.contribute;
/** The Enterprise contact page ("Talk to us"); '' in the open-source line, which shows no such link. */
export const ENTERPRISE_URL = SERVERS.enterprise;

export interface AccountUser { id: string; email: string }

interface AccountState {
  /** null until the saved session has been checked. */
  user: AccountUser | null;
  ready: boolean;
  /** The account panel (sign up / sign in) opened from the top bar or a ?signup link. */
  dialog: null | 'signup' | 'signin';
  /** The once-a-week nudge towards the desktop app. */
  nudge: boolean;
  set(p: Partial<AccountState>): void;
}

export const useAccount = create<AccountState>((set) => ({
  user: null, ready: !accountsAvailable, dialog: null, nudge: false,
  set: (p) => set(p),
}));

let client: Promise<SupabaseClient> | null = null;
function supabase(): Promise<SupabaseClient> {
  if (!accountsAvailable) return Promise.reject(new Error('Accounts are not available yet.'));
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } }));
  return client;
}

let token: string | null = null;
const fromSession = (s: Session | null): AccountUser | null => (s?.user ? { id: s.user.id, email: s.user.email ?? '' } : null);

/** Where a sign-in link or Google brings the visitor back to: this page, without auth parameters. */
function returnUrl(): string {
  const u = new URL(window.location.href);
  for (const k of ['code', 'error', 'error_description', 'signup', 'signin']) u.searchParams.delete(k);
  return u.toString();
}

export async function signInWithEmail(email: string): Promise<void> {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: returnUrl(), shouldCreateUser: true } });
  if (error) throw new Error(error.message);
}

export async function signInWithGoogle(): Promise<void> {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnUrl() } });
  if (error) throw new Error(error.message);
}

export async function signOut(): Promise<void> {
  const sb = await supabase();
  await sb.auth.signOut();
  token = null;
  useAccount.getState().set({ user: null });
}

/** The signed-in user's access token (a Supabase JWT), for the hosted backend to verify. */
export const accessToken = () => token;

/** True when this tool, or this mode of it, runs on a server and so needs an account here. */
export function runsOnServer(tool: Tool, mode?: Mode): boolean {
  return needsBackend(tool, mode);
}

/**
 * Hook: show the gate instead of the tool. Always false outside hosted mode. Desktop-only tools
 * are gated even for signed-in visitors: a shared server must never reach Docker, a shell or
 * someone's cloud credentials.
 */
export function useNeedsAccount(tool: Tool, mode?: Mode): boolean {
  const user = useAccount((s) => s.user);
  // Paired with Devvy on this computer (platform/localEngine.ts): every tool runs there.
  const local = useLocalEngine((s) => s.status === 'connected');
  // The web app on a company server (platform/companyServer.ts): signed in to it is the account.
  const company = useCompany((s) => s.status === 'signed-in');
  return HOSTED && !local && runsOnServer(tool, mode) && (!(COMPANY_WEB ? company : user) || desktopOnly(tool));
}

// ---------------------------------------------------------------------------------------------
// Gentle nudge: after heavy use, at most once a week, a dismissible banner pointing to the
// desktop app. Never on load: it can only appear right after the visitor opens a tool.

const USE_KEY = 'devvy-hosted-uses';
const NUDGE_KEY = 'devvy-hosted-nudged-at';
const HEAVY_USE = 25;
const WEEK = 7 * 24 * 3600 * 1000;

function readNumber(key: string): number { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } }
function write(key: string, v: number) { try { localStorage.setItem(key, String(v)); } catch { /* storage blocked */ } }

/** Count one tool opened; maybe show the nudge. Exported for tests. */
export function recordToolOpen(now = Date.now()): boolean {
  const uses = readNumber(USE_KEY) + 1;
  write(USE_KEY, uses);
  if (uses < HEAVY_USE || now - readNumber(NUDGE_KEY) < WEEK) return false;
  write(NUDGE_KEY, now);
  useAccount.getState().set({ nudge: true });
  return true;
}

export function dismissNudge() { useAccount.getState().set({ nudge: false }); }

// ---------------------------------------------------------------------------------------------

/** Send the account token with requests to the hosted backend, so it can check the account. */
function attachToken(backend: string) {
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!token || !url.startsWith(backend)) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
    return original(input, { ...init, headers });
  };
}

let started = false;
/**
 * Start hosted mode. Call once, before the app renders. Does nothing in other builds.
 * `subscribeToolOpens` connects the nudge counter to the app's tab store.
 */
export function startHosted(opts: { subscribeToolOpens?: (cb: () => void) => void } = {}) {
  if (!HOSTED || started || typeof window === 'undefined') return;
  started = true;

  if (HOSTED_BACKEND) attachToken(HOSTED_BACKEND);

  // ?signup=1 / ?signin=1 come from the website's buttons: the visitor asked for the account panel.
  const params = new URLSearchParams(window.location.search);
  if (params.has('signup') || params.has('signin')) {
    useAccount.getState().set({ dialog: params.has('signin') ? 'signin' : 'signup' });
    params.delete('signup'); params.delete('signin');
    const q = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`);
  }

  opts.subscribeToolOpens?.(() => recordToolOpen());

  if (!accountsAvailable) return;
  void supabase().then(async (sb) => {
    const { data } = await sb.auth.getSession();
    token = data.session?.access_token ?? null;
    useAccount.getState().set({ user: fromSession(data.session), ready: true });
    sb.auth.onAuthStateChange((_event, session) => {
      token = session?.access_token ?? null;
      const user = fromSession(session);
      useAccount.getState().set(user ? { user, dialog: null } : { user: null });
    });
  }).catch(() => useAccount.getState().set({ ready: true }));
}
