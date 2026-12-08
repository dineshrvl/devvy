/**
 * The app's EngineHost: everything the engine needs from the running app. This file is the
 * DOM-bound part: the tool registry (Vite import.meta.glob), the user-tool sandbox (an iframe and
 * a Worker), file saving (download, File System Access, Tauri) and the active environment.
 * A headless runner (command line, MCP server) would provide its own host with the same shape.
 */
import { blockedById } from '~/access/runtime';
import { findMode } from './findMode';
import { api, BackendDown } from '~/platform/api';
import { HOSTED } from '~/platform/hosted';
import { localEngineActive } from '~/platform/localEngine';
import { can, useLicence } from '~/platform/license';
import * as files from '~/platform/files';
import { activeVars, useStore } from '~/state/store';
import { download } from '~/lib/util';
import { sendViaBackend } from './steps/http';
import type { Catalog, EngineHost, HttpRequest, HttpResponse } from './steps';
import { useWorkflows } from './store';
import type { Workflow } from './model';

export { findMode };

// The API client's engine is loaded once (it is large); until then the pickers list nothing and
// say it is loading. A failed load is reported in the picker and retried on the next look.
type ApiEngine = typeof import('@/apitools/engine');
let apiEngine: Promise<ApiEngine> | null = null;
let apiEngineLoaded: ApiEngine | null = null;
let apiEngineError: string | null = null;
export function loadApiEngine(): Promise<ApiEngine> {
  return (apiEngine ??= import('@/apitools/engine').then(
    (m) => { apiEngineLoaded = m; apiEngineError = null; return m; },
    (e) => { apiEngine = null; apiEngineError = `Could not load the API Client: ${String((e as Error)?.message ?? e)}`; throw e; },
  ));
}

/** The saved requests, once the API client's engine has loaded (resolves with them). */
export async function savedRequestsLoaded() {
  await loadApiEngine();
  return savedRequests();
}

function savedRequests() {
  if (!apiEngineLoaded) { loadApiEngine().catch(() => undefined); return []; }
  return apiEngineLoaded.listSavedRequests().filter((r) => r.kind === 'http' || r.kind === 'grpc');
}

function savedRequestsStatus(): string | null {
  if (apiEngineLoaded) return null;
  return apiEngineError ?? 'Loading the saved requests…';
}

export const appCatalog: Catalog = {
  mode: findMode,
  workflow: (id: string): Workflow | undefined => useWorkflows.getState().list.find((w) => w.id === id),
  savedRequests,
  savedRequestsStatus,
  blocked: blockedById,
};

// Start loading as soon as the workflow editor is in use, so the picker is filled when it opens.
if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') loadApiEngine().catch(() => undefined);

/** Send through the backend; when it is not running, try the browser directly (works where the server allows CORS). */
async function http(req: HttpRequest, signal: AbortSignal): Promise<HttpResponse> {
  try {
    // The hosted web app's server does not proxy requests (public_guard.py): go direct.
    if (HOSTED && !localEngineActive()) throw new BackendDown();
    return await sendViaBackend(appHost(), req, signal);
  } catch (e) {
    if (!(e instanceof BackendDown)) throw e;
    const t0 = performance.now();
    let res: Response;
    try {
      res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body, redirect: req.followRedirects ? 'follow' : 'manual', signal });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      if (HOSTED) throw new Error('On the web app requests go straight from your browser, and this server did not allow it (it may not accept requests from web pages). Use Devvy on this computer (status bar), or the desktop app, to send it.');
      throw new Error('The backend is not running and the browser could not reach the server directly (it may not allow requests from web pages). Start the backend to send this request.');
    }
    const body = await res.text();
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => { headers[k] = v; });
    return { status: res.status, statusText: res.statusText, headers, body, ms: performance.now() - t0, size: body.length };
  }
}

async function saveFile(name: string, blob: Blob, how: string): Promise<string | void> {
  if (how === 'cloud') { const ref = await files.saveToCloud(null, blob, [], name); return ref ? `saved to cloud as ${ref.name}` : 'cancelled'; }
  if (how === 'save-as') { const ref = await files.saveFileAs(name, blob); return ref ? ref.path ?? ref.name : 'cancelled'; }
  download(blob, name);
  return 'downloaded';
}

export function appHost(): EngineHost {
  return {
    catalog: appCatalog,
    api,
    env: activeVars(useStore.getState()),
    runCode: async (code, data, opts) => (await import('~/usertools/sandbox')).runUserCode(code, data, { ...opts, allowNetwork: false }),
    http,
    sendSavedRequest: async (input) => (await loadApiEngine()).sendSavedRequest(input),
    saveFile,
    hosted: HOSTED && !localEngineActive(),
    can: (feature) => can(useLicence.getState().status, feature),
  };
}
