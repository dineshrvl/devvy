/**
 * Where secret values can be kept on this computer (state/secrets.ts decides which is used):
 *
 * - engine: the local engine's secure store (backend/studio/secrets_routes.py): a file encrypted with
 *   a key kept in a file in the user's folder on macOS (the keychain is never asked), or in one system
 *   keychain item on Windows (Credential Manager) and Linux (Secret Service). Shared by the desktop app
 *   and the VS Code extension. On macOS, values an older version kept in the keychain wait for the
 *   person to press Unlock or Start fresh (`legacy`, `engineLegacy`).
 * - host: the editor's secret storage (VS Code SecretStorage, itself kept in the system keychain),
 *   through the extension (request 'secrets', extension/src/secretVars.ts). Used in VS Code while
 *   no engine runs; values move to the engine once it does.
 *
 * Values travel only to the engine (with its key, platform/engine.ts) or to the extension.
 */
import { BackendDown, backendUrl } from './api';
import { request } from './host';
import type { SecureWhere } from '~/core/secretValues';

/**
 * macOS: secrets an older version kept in the keychain, not read yet. `state` is 'locked-legacy' (offer
 * Unlock and Start fresh), 'waiting' (the macOS password prompt is up) or 'denied' (it was refused).
 */
export interface LegacySecrets { state: string; message: string }
export interface SecureLoad { where: SecureWhere; persistent: boolean; values: Record<string, string>; legacy?: LegacySecrets }

/** The engine's status says older secrets wait in the keychain (macOS): what to show, or undefined. */
export function legacyOf(j: { legacy?: unknown; keychain?: unknown; message?: unknown } | null | undefined): LegacySecrets | undefined {
  if (!j || j.legacy !== true) return undefined;
  return { state: String(j.keychain || 'locked-legacy'), message: String(j.message || '') };
}
export interface SecureBackend {
  readonly name: 'engine' | 'host';
  load(): Promise<SecureLoad>;
  write(put: Record<string, string>, remove: string[]): Promise<{ where: SecureWhere; persistent: boolean }>;
}

const engineWhere = (kind: unknown): SecureWhere => (kind === 'keychain' ? 'keychain' : kind === 'encrypted-file' ? 'encrypted-file' : 'memory-only');

/**
 * The engine is waiting for the person to answer the system's keychain prompt, or they refused it
 * (the engine answers 503 with X-Devvy-Keychain). The app offers "Try again" (`engineKeychainRetry`).
 */
export class KeychainBlocked extends Error {
  constructor(message: string, readonly state: 'waiting' | 'denied') { super(message); this.name = 'KeychainBlocked'; }
}

// The engine waits up to a minute for an answer to the keychain prompt, then says so: wait a little longer.
const ENGINE_WAIT_MS = 70_000;

async function engineCall(method: 'GET' | 'POST', body?: unknown, path = ''): Promise<any> {
  let r: Response;
  try {
    r = await fetch(`${backendUrl()}/api/studio/secrets${path}`, {
      method, signal: AbortSignal.timeout(ENGINE_WAIT_MS),
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Not reachable (or no answer in time): the same error as every other engine call.
    throw new BackendDown();
  }
  const blocked = r.headers.get('x-devvy-keychain');
  if (r.status === 503 && (blocked === 'waiting' || blocked === 'denied')) {
    let detail = 'The system keychain did not answer.';
    try { const j = await r.json(); if (typeof j?.detail === 'string') detail = j.detail; } catch { /* not JSON */ }
    throw new KeychainBlocked(detail, blocked);
  }
  if (!r.ok) throw new Error(r.status === 404 ? 'This engine cannot keep secrets (update the app).' : `The engine could not ${method === 'GET' ? 'read' : 'save'} secrets (${r.status}).`);
  return r.json();
}

/** "Try again" after a refused or unanswered keychain prompt: the engine asks once more. */
export async function engineKeychainRetry(): Promise<{ keychain?: string; message?: string }> {
  return engineCall('POST', {}, '/keychain/retry');
}

/**
 * macOS: the person pressed Unlock (the engine reads what older versions kept in the keychain, once,
 * for every store) or Start fresh (it leaves them). Answers the variables store's status.
 */
export async function engineLegacy(action: 'unlock' | 'fresh'): Promise<{ legacy?: boolean; keychain?: string; message?: string }> {
  return engineCall('POST', {}, `/legacy/${action}`);
}

export const engineSecrets: SecureBackend = {
  name: 'engine',
  async load() {
    const j = await engineCall('GET');
    const legacy = legacyOf(j);
    // Nothing kept yet and the keychain refused: say so rather than "no keychain". (Unlocking older
    // secrets on macOS is not that: the store works meanwhile, and `legacy` says what is waiting.)
    if (!legacy && (j.keychain === 'denied' || j.keychain === 'waiting')) throw new KeychainBlocked(String(j.message || 'The system keychain did not answer.'), j.keychain);
    return { where: engineWhere(j.kind), persistent: j.persistent === true, values: j.values && typeof j.values === 'object' ? j.values : {}, legacy };
  },
  async write(put, remove) {
    const j = await engineCall('POST', { put, delete: remove });
    return { where: engineWhere(j.kind), persistent: j.persistent === true };
  },
};

function timed<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('The editor did not answer.')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export const hostSecrets: SecureBackend = {
  name: 'host',
  async load() {
    const j = await timed(request<{ values?: Record<string, string> }>('secrets', { op: 'list' }), 8000);
    return { where: 'host', persistent: true, values: j?.values && typeof j.values === 'object' ? j.values : {} };
  },
  async write(put, remove) {
    await timed(request('secrets', { op: 'write', put, delete: remove }), 8000);
    return { where: 'host', persistent: true };
  },
};
