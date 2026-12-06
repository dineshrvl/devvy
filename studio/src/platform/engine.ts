/**
 * The local engine: the backend that the desktop app and the VS Code extension start for the user
 * (backend/engine.py). It answers only requests carrying its key (backend/engine_guard.py).
 *
 * The host passes the engine's address and key before the app loads:
 * - desktop app: `window.__DEVVY_ENGINE__ = { url, key }` (a Tauri initialization script),
 * - VS Code: `window.__DEVVY_HOST__.backendUrl` and `.engineKey`,
 * - the extension host's headless core (Node): `setEngine(url, key)`.
 *
 * installEngineKey() wraps fetch once so every request to the engine's origin carries the key,
 * whichever module sends it. Requests anywhere else are untouched, so the key never leaves.
 */
export interface EngineInfo { url: string; key?: string }

type G = { __DEVVY_ENGINE__?: EngineInfo; __DEVVY_HOST__?: { backendUrl?: string; engineKey?: string }; __DEVVY_BACKEND_URL__?: string };
const g = globalThis as G;

export const KEY_HEADER = 'X-Devvy-Key';

/** The engine the host gave us, or undefined (web, dev server, no engine). */
export function engineInfo(): EngineInfo | undefined {
  if (g.__DEVVY_ENGINE__?.url) return g.__DEVVY_ENGINE__;
  const h = g.__DEVVY_HOST__;
  if (h?.backendUrl && h.engineKey) return { url: h.backendUrl, key: h.engineKey };
  return undefined;
}

const originOf = (url: string): string => { try { return new URL(url).origin; } catch { return ''; } };

let installed: { origin: string; key: string } | null = null;

/** Add the key to every fetch sent to the engine. Safe to call again with a new engine. */
export function installEngineKey(info: EngineInfo | undefined = engineInfo()): void {
  if (!info?.key) { installed = null; return; }
  installed = { origin: originOf(info.url), key: info.key };
  const f = globalThis.fetch as typeof fetch & { __devvyEngine?: boolean };
  if (!f || f.__devvyEngine) return;
  const base = f.bind(globalThis);
  const wrapped = ((input: RequestInfo | URL, init?: RequestInit) => {
    const target = installed;
    if (!target) return base(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (originOf(url) !== target.origin) return base(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set(KEY_HEADER, target.key);
    return base(input, { ...init, headers });
  }) as typeof fetch & { __devvyEngine?: boolean };
  wrapped.__devvyEngine = true;
  globalThis.fetch = wrapped;
}

/** Point the app at an engine after start (the extension host, or a restarted engine on a new port). */
export function setEngine(url: string, key?: string): void {
  const clean = url.replace(/\/+$/, '');
  g.__DEVVY_ENGINE__ = { url: clean, key };
  g.__DEVVY_BACKEND_URL__ = clean;
  installEngineKey({ url: clean, key });
}
