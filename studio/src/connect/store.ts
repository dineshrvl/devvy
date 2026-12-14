/** What the app knows about cloud connections: providers, accounts and sync links. Nothing here is a secret. */
import { create } from 'zustand';
import { isDesktop } from '~/platform/files';
import { connectApi, isKeychainBlocked, type KeyStorage } from './client';
import type { CloudAccount, ProviderId, ProviderInfo, SyncLink } from './types';

interface ConnectState {
  providers: ProviderInfo[];
  storage: KeyStorage | null;
  links: SyncLink[];
  loaded: boolean;
  loading: boolean;
  /** Why the last refresh failed (for example the backend is not running). */
  error: string | null;
  /** The last refresh failed because the system keychain refused or did not answer: offer Try again. */
  keychainError: boolean;
  refresh(): Promise<void>;
  refreshLinks(): Promise<void>;
  setLink(link: SyncLink): void;
  removeLink(id: string): void;
}

export const useConnect = create<ConnectState>((set, get) => ({
  providers: [], storage: null, links: [], loaded: false, loading: false, error: null, keychainError: false,
  async refresh() {
    set({ loading: true });
    try {
      const [p, l] = await Promise.all([connectApi.providers(), connectApi.links()]);
      set({ providers: p.providers, storage: p.storage, links: l.links, loaded: true, loading: false, error: null, keychainError: false });
    } catch (e) {
      set({ loading: false, loaded: true, error: (e as Error).message, keychainError: isKeychainBlocked(e) });
    }
  },
  async refreshLinks() {
    try { set({ links: (await connectApi.links()).links }); } catch { /* keep what we have */ }
  },
  setLink(link) {
    const links = get().links;
    set({ links: links.some((l) => l.id === link.id) ? links.map((l) => (l.id === link.id ? link : l)) : [...links, link] });
  },
  removeLink(id) { set({ links: get().links.filter((l) => l.id !== id) }); },
}));

export const accountsOf = (providers: ProviderInfo[]): CloudAccount[] => providers.flatMap((p) => p.accounts);
export const accountLabel = (a: CloudAccount) => a.email || a.name || a.id;

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(new DOMException('Cancelled', 'AbortError')); return; }
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Cancelled', 'AbortError')); }, { once: true });
});

/**
 * Sign in to a provider. The backend opens the provider's consent page in the system browser
 * (in a web browser, a new tab is opened instead) and receives the redirect itself; this waits
 * for it to finish. Resolves to the new account's id.
 */
export async function connectAccount(provider: ProviderId, opts: { signal?: AbortSignal; pollMs?: number; api?: typeof connectApi } = {}): Promise<string> {
  const api = opts.api ?? connectApi;
  const flow = await api.startSignIn(provider, isDesktop());
  if (!flow.opened) {
    if (typeof window !== 'undefined') window.open(flow.auth_url, '_blank', 'noopener,noreferrer');
  }
  const deadline = Date.now() + flow.expires_in * 1000;
  while (Date.now() < deadline) {
    await wait(opts.pollMs ?? 1000, opts.signal);
    const s = await api.flow(flow.state, opts.signal);
    if (s.status === 'done' && s.account_id) { await useConnect.getState().refresh(); return s.account_id; }
    if (s.status === 'error') throw new Error(s.error || 'Sign-in failed.');
    if (s.status === 'unknown') throw new Error('The backend restarted during sign-in. Try again.');
  }
  throw new Error('Sign-in took too long. Try again.');
}

export async function disconnectAccount(accountId: string, api = connectApi) {
  const r = await api.disconnect(accountId);
  await useConnect.getState().refresh();
  return r;
}
