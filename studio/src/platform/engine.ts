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
/** A website paired with the engine (backend/pairing.py) sends its token here instead of the key. */
export const PAIR_HEADER = 'X-Devvy-Pair';

/** The engine the host gave us, or undefined (web, dev server, no engine). */
export function engineInfo(): EngineInfo | undefined {
  if (g.__DEVVY_ENGINE__?.url) return g.__DEVVY_ENGINE__;
  const h = g.__DEVVY_HOST__;
  if (h?.backendUrl && h.engineKey) return { url: h.backendUrl, key: h.engineKey };
  return undefined;
}

const originOf = (url: string): string => { try { return new URL(url).origin; } catch { return ''; } };

let installed: { origin: string; key: string; header: string } | null = null;
let onDown: (() => void) | null = null;
let lastDown = 0;

/** The backend the app talks to now, whether or not it has a key. */
function backendOrigin(): string {
  const url = g.__DEVVY_BACKEND_URL__ ?? engineInfo()?.url ?? g.__DEVVY_HOST__?.backendUrl;
  return url ? originOf(url) : '';
}

/**
 * Ask the host to start the engine when a request to it cannot connect (VS Code sets this: the
 * engine is set up or started on demand). At most once every 20 seconds.
 */
export function whenEngineDown(fn: (() => void) | null): void { onDown = fn; wrapFetch(); }

function wrapFetch(): void {
  const f = globalThis.fetch as typeof fetch & { __devvyEngine?: boolean };
  if (!f || f.__devvyEngine) return;
  const base = f.bind(globalThis);
  const wrapped = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const origin = originOf(url);
    const target = installed;
    let res: Promise<Response>;
    if (target && origin === target.origin) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      headers.set(target.header, target.key);
      res = base(input, { ...init, headers });
    } else {
      res = base(input, init);
    }
    if (!onDown || !origin || (origin !== target?.origin && origin !== backendOrigin())) return res;
    try { return await res; } catch (e) {
      if ((e as Error)?.name !== 'AbortError' && Date.now() - lastDown > 20_000) { lastDown = Date.now(); try { onDown(); } catch { /* the host decides */ } }
      throw e;
    }
  }) as typeof fetch & { __devvyEngine?: boolean };
  wrapped.__devvyEngine = true;
  globalThis.fetch = wrapped;
}

/** Add the key to every fetch sent to the engine. Safe to call again with a new engine. */
export function installEngineKey(info: EngineInfo | undefined = engineInfo()): void {
  installed = info?.key ? { origin: originOf(info.url), key: info.key, header: KEY_HEADER } : null;
  if (installed) wrapFetch();
}

/**
 * The hosted web app paired with the engine on this computer (platform/localEngine.ts): its token
 * goes on every request to that engine, and nowhere else. null takes it off.
 */
export function installPairToken(url: string | null, token?: string): void {
  installed = url && token ? { origin: originOf(url), key: token, header: PAIR_HEADER } : null;
  if (installed) wrapFetch();
}

/** The header the engine at `url` needs ([name, value]), for clients that do not use fetch (axios). */
export function engineAuthHeader(url: string): [string, string] | null {
  return installed && originOf(url) === installed.origin ? [installed.header, installed.key] : null;
}

/** Point the app at an engine after start (the extension host, or a restarted engine on a new port). */
export function setEngine(url: string, key?: string): void {
  const clean = url.replace(/\/+$/, '');
  g.__DEVVY_ENGINE__ = { url: clean, key };
  g.__DEVVY_BACKEND_URL__ = clean;
  installEngineKey({ url: clean, key });
}
