import { describe, expect, it } from 'vitest';
import { LICENSING_API, looksLikeEmail, postForm, toolRequestBody, toolRequestMailto } from '../../src/forms';

describe('Request a tool', () => {
  it('sends only what was typed, the plan and the source', () => {
    const b = toolRequestBody('  CSV to Parquet ', ' keep types ', '', 'pro', 10);
    expect(b).toEqual({ tool: 'CSV to Parquet', detail: 'keep types', email: null, notify: false, plan: 'pro', source: 'vscode', elapsed_ms: 1500 });
  });
  it('an email means "tell me when it is ready"; a bad one is left out', () => {
    expect(toolRequestBody('X tool', '', 'a@b.co', 'free', 5000)).toMatchObject({ email: 'a@b.co', notify: true, elapsed_ms: 5000 });
    expect(toolRequestBody('X tool', '', 'nope', 'free', 5000)).toMatchObject({ email: null, notify: false });
    expect(looksLikeEmail('a@b.co')).toBe(true);
    expect(looksLikeEmail('a b@c.d')).toBe(false);
  });
  it('caps the lengths', () => {
    const b = toolRequestBody('t'.repeat(500), 'd'.repeat(5000), '', 'free', 2000);
    expect(b.tool.length).toBe(120);
    expect(b.detail.length).toBe(1500);
  });
  it('the email fallback goes to the team with the request in it', () => {
    const m = toolRequestMailto(toolRequestBody('CSV to Parquet', 'keep types', 'a@b.co', 'free', 2000));
    expect(m.startsWith('mailto:admin@thedevvy.com?subject=Tool%20request%3A%20CSV%20to%20Parquet&body=')).toBe(true);
    expect(decodeURIComponent(m)).toContain('Reply to: a@b.co');
  });
  it('posts JSON to the licence server and reports its message', async () => {
    const calls: { url: string; body: string }[] = [];
    await postForm('requests', { tool: 'x' }, async (url, init) => { calls.push({ url, body: init.body }); return { ok: true, status: 200, json: async () => ({ ok: true }) }; });
    expect(calls).toEqual([{ url: `${LICENSING_API}/requests`, body: '{"tool":"x"}' }]);
    await expect(postForm('requests', {}, async () => ({ ok: false, status: 429, json: async () => ({ detail: 'Too many requests from here.' }) })))
      .rejects.toThrow('Too many requests from here.');
    await expect(postForm('requests', {}, async () => { throw new TypeError('fetch failed'); })).rejects.toThrow('Could not reach thedevvy.com.');
  });
});
