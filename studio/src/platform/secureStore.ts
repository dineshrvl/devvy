/**
 * Where secret values can be kept on this computer (state/secrets.ts decides which is used):
 *
 * - engine: the local engine's secure store (backend/studio/secrets_routes.py), which is the system
 *   keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux), or a file
 *   encrypted with a key kept in the keychain. Shared by the desktop app and the VS Code extension.
 * - host: the editor's secret storage (VS Code SecretStorage, itself kept in the system keychain),
 *   through the extension (request 'secrets', extension/src/secretVars.ts). Used in VS Code while
 *   no engine runs; values move to the engine once it does.
 *
 * Values travel only to the engine (with its key, platform/engine.ts) or to the extension.
 */
import { BackendDown, backendUrl } from './api';
import { request } from './host';
import type { SecureWhere } from '~/core/secretValues';

export interface SecureLoad { where: SecureWhere; persistent: boolean; values: Record<string, string> }
export interface SecureBackend {
  readonly name: 'engine' | 'host';
  load(): Promise<SecureLoad>;
  write(put: Record<string, string>, remove: string[]): Promise<{ where: SecureWhere; persistent: boolean }>;
}

const engineWhere = (kind: unknown): SecureWhere => (kind === 'keychain' ? 'keychain' : kind === 'encrypted-file' ? 'encrypted-file' : 'memory-only');

async function engineCall(method: 'GET' | 'POST', body?: unknown): Promise<any> {
  let r: Response;
  try {
    r = await fetch(`${backendUrl()}/api/studio/secrets`, {
      method, signal: AbortSignal.timeout(8000),
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Not reachable (or no answer in time): the same error as every other engine call.
    throw new BackendDown();
  }
  if (!r.ok) throw new Error(r.status === 404 ? 'This engine cannot keep secrets (update the app).' : `The engine could not ${method === 'GET' ? 'read' : 'save'} secrets (${r.status}).`);
  return r.json();
}

export const engineSecrets: SecureBackend = {
  name: 'engine',
  async load() {
    const j = await engineCall('GET');
    return { where: engineWhere(j.kind), persistent: j.persistent === true, values: j.values && typeof j.values === 'object' ? j.values : {} };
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
