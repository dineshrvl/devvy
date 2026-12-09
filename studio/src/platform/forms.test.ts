import { afterEach, describe, expect, it, vi } from 'vitest';
import { LICENSING_API, appSource, postForm, requestMailto } from './forms';

afterEach(() => { vi.unstubAllGlobals(); delete (window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__; });

describe('forms to the licence server', () => {
  it('knows which app sent it', () => {
    expect(appSource()).toBe('desktop'); // not hosted, not in an editor
    (window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__ = { kind: 'vscode', view: 'panel' };
    expect(appSource()).toBe('vscode');
  });
  it('posts JSON and reports the server message', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await postForm('requests', { tool: 'CSV to Parquet' });
    expect(fetchMock).toHaveBeenCalledWith(`${LICENSING_API}/requests`, expect.objectContaining({ method: 'POST', body: '{"tool":"CSV to Parquet"}' }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"Too many requests from here."}', { status: 429 })));
    await expect(postForm('requests', {})).rejects.toThrow('Too many requests from here.');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(postForm('requests', {})).rejects.toThrow(/Could not reach thedevvy.com/);
  });
  it('the email fallback carries the request', () => {
    const m = requestMailto('CSV to Parquet', 'keep types', 'Free', 'a@b.co');
    expect(m.startsWith('mailto:admin@thedevvy.com?subject=')).toBe(true);
    expect(decodeURIComponent(m)).toContain('What it should do:\nkeep types');
  });
});
