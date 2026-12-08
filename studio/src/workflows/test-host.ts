/** A host for tests: real tool modes, an offline backend, and JavaScript run with new Function. */
import { BackendDown, type ApiClient } from '~/platform/api';
import { findMode } from './findMode';
import type { Workflow } from './model';
import type { EngineHost, HttpRequest, HttpResponse } from './steps';

export const offlineApi: ApiClient = {
  base: 'http://offline.test',
  json: async () => { throw new BackendDown(); },
  blob: async () => { throw new BackendDown(); },
  form: async () => { throw new BackendDown(); },
  health: async () => false,
};

export function testHost(over: Partial<EngineHost> & { workflows?: Workflow[]; http?: (r: HttpRequest, s: AbortSignal) => Promise<HttpResponse> } = {}): EngineHost & { saved: { name: string; blob: Blob; how: string }[] } {
  const saved: { name: string; blob: Blob; how: string }[] = [];
  return {
    catalog: { mode: findMode, workflow: (id) => over.workflows?.find((w) => w.id === id) },
    api: offlineApi,
    env: [{ key: 'BASE', value: 'https://api.test' }, { key: 'TOKEN', value: 's3cret', secret: true }],
    // Tests only: the app runs this code in the sandboxed iframe worker instead.
    runCode: async (code, data) => {
      const logs: string[] = [];
      const console = { log: (...a: unknown[]) => logs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')) };
      try {
        const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
        const v = await new AsyncFunction('input', 'options', 'vars', 'console', code)(data.input, data.options, data.vars, console);
        return typeof v === 'string' ? { ok: true, text: v, json: false, logs } : { ok: true, text: JSON.stringify(v), json: true, logs };
      } catch (e) { return { ok: false, error: String((e as Error).message), logs }; }
    },
    saveFile: async (name, blob, how) => { saved.push({ name, blob, how }); return 'saved'; },
    ...over,
    saved,
  };
}
