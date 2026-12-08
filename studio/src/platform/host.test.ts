import { beforeAll, describe, expect, it } from 'vitest';
import { request } from './host';

/** What the stub editor answers to a request (the page keeps the first editor API it gets). */
let answer: (id: string) => Record<string, unknown> = (id) => ({ type: 'reply', id, ok: true });

describe('requests to the editor', () => {
  beforeAll(() => {
    window.__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', tool: 'json-tools' };
    window.acquireVsCodeApi = () => ({
      postMessage: (m: unknown) => {
        const msg = m as { type: string; id: string };
        if (msg.type === 'request') queueMicrotask(() => window.dispatchEvent(new MessageEvent('message', { data: answer(msg.id) })));
      },
    });
    return () => { delete window.__DEVVY_HOST__; delete window.acquireVsCodeApi; };
  });

  // The startup asks for secret values before the app's code (and startHost) is loaded. The editor
  // answers at once: the reply must arrive, not wait for a time-out (a 3 s stall on every tool tab).
  it('gets the reply to a request made before the app has started', async () => {
    answer = (id) => ({ type: 'reply', id, ok: true, result: { values: { a: '1' } } });
    const t0 = performance.now();
    await expect(request('secrets', { op: 'list' })).resolves.toEqual({ values: { a: '1' } });
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it("rejects with the editor's error", async () => {
    answer = (id) => ({ type: 'reply', id, ok: false, error: 'no' });
    await expect(request('openExternal', { url: 'x' })).rejects.toThrow('no');
  });
});
