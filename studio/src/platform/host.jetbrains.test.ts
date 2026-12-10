import { beforeAll, describe, expect, it } from 'vitest';
import { editorTheme, engineDownHint, hostEditorName, inHost, inJetBrains, request } from './host';

/** The app inside the JetBrains plugin: the same requests as in VS Code, over the plugin's bridge. */
describe('requests to the JetBrains plugin', () => {
  const sent: Record<string, unknown>[] = [];
  beforeAll(() => {
    window.__DEVVY_HOST__ = { kind: 'jetbrains', view: 'tool', tool: 'json-tools', ideTheme: 'light', offline: true };
    window.__devvyJbPost = (json: string) => {
      const msg = JSON.parse(json) as { type: string; id: string; method: string; params?: { bytes?: unknown } };
      sent.push(msg);
      if (msg.type !== 'request') return;
      const reply = msg.method === 'editorSelection'
        ? { type: 'reply', id: msg.id, ok: true, result: { text: 'sel', language: 'json', file: { $bytes: 'QQ==' } } }
        : { type: 'reply', id: msg.id, ok: false, error: `Unknown request ${msg.method}` };
      queueMicrotask(() => window.__devvyJbReceive!(JSON.stringify(reply)));
    };
    return () => { delete window.__DEVVY_HOST__; delete window.__devvyJbPost; delete window.__devvyJbReceive; };
  });

  it('knows where it runs', () => {
    expect(inHost()).toBe(true);
    expect(inJetBrains()).toBe(true);
    expect(hostEditorName()).toBe('the IDE');
    expect(editorTheme()).toBe('light');
    expect(engineDownHint()).toContain('Install Engine from File');
  });

  it('gets replies, bytes decoded, and errors as rejections', async () => {
    await expect(request('editorSelection', {})).resolves.toEqual({ text: 'sel', language: 'json', file: new Uint8Array([65]) });
    await expect(request('nope', {})).rejects.toThrow('Unknown request nope');
  });

  it('sends bytes as base64', async () => {
    await request('write', { id: 'f', bytes: new Uint8Array([1, 2]) }).catch(() => undefined);
    expect(sent.find((m) => (m as { method?: string }).method === 'write')).toMatchObject({ params: { id: 'f', bytes: { $bytes: 'AQI=' } } });
  });
});
