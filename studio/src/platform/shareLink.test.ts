import { describe, expect, it } from 'vitest';
import { deflateSync, strToU8 } from 'fflate';
import { checkPayload, fromBase64Url, MAX_UNPACKED, packShareLink, toBase64Url, unpackFragment, type SharePayload } from './shareLink';
import { MAX_LINK } from './share';

const fragment = (url: string) => url.slice(url.indexOf('#'));
const pack = (obj: unknown) => `#d=${toBase64Url(deflateSync(strToU8(JSON.stringify(obj))))}`;

describe('share link pack and unpack', () => {
  it('round-trips input and options in the fragment of app.thedevvy.com/open', () => {
    const p: SharePayload = { v: 1, t: 'json-formatter', i: { src: '{"a": "ünïcødé ✓ 😀", "b": [1, 2, 3]}' }, o: { indent: '4', sort: true, printWidth: 100 } };
    const r = packShareLink(p);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.url.startsWith('https://app.thedevvy.com/open#d=')).toBe(true);
    expect(r.url).toMatch(/^[^?]*#d=[A-Za-z0-9_-]+$/);   // nothing in the query: all of it after the #
    expect(unpackFragment(fragment(r.url))).toEqual({ ok: true, payload: p });
  });

  it('compresses: repetitive input well past the inline size still fits', () => {
    const r = packShareLink({ v: 1, t: 'json-formatter', i: { src: '{"key": "value"},\n'.repeat(2000) } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.url.length).toBeLessThanOrEqual(MAX_LINK);
  });

  it('refuses links over the limit, saying how long they would be', () => {
    let seed = 1;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed; };
    const noise = Array.from({ length: 12_000 }, () => String.fromCharCode(33 + (rand() % 90))).join('');
    const r = packShareLink({ v: 1, t: 'json-formatter', i: { src: noise } });
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.reason).toBe('too-big'); expect(r.length).toBeGreaterThan(MAX_LINK); }
  });

  it('base64url has no +, / or =', () => {
    const bytes = new Uint8Array(256).map((_, i) => i);
    const s = toBase64Url(bytes);
    expect(s).not.toMatch(/[+/=]/);
    expect(fromBase64Url(s)).toEqual(bytes);
    expect(() => fromBase64Url('a+b')).toThrow();
  });

  it('refuses what is not a share fragment, damaged or too long', () => {
    expect(unpackFragment('#x=abc').ok).toBe(false);
    expect(unpackFragment('#d=***').ok).toBe(false);
    expect(unpackFragment('#d=AAAA').ok).toBe(false);
    expect(unpackFragment(`#d=${'A'.repeat(MAX_LINK + 1)}`)).toMatchObject({ ok: false, error: expect.stringContaining('too long') });
    expect(unpackFragment(`#d=${toBase64Url(deflateSync(strToU8('not json')))}`).ok).toBe(false);
  });

  it('stops a decompression bomb', () => {
    const bomb = { v: 1, t: 'json-formatter', i: { src: 'a'.repeat(MAX_UNPACKED + 10) } };
    const frag = pack(bomb);
    expect(frag.length).toBeLessThan(MAX_LINK);
    expect(unpackFragment(frag).ok).toBe(false);
  });

  it('checks the shape: version, slug, string inputs, plain options', () => {
    expect(checkPayload({ v: 1, t: 'json-formatter', i: { src: 'x' }, extra: 1 })).toEqual({ v: 1, t: 'json-formatter', i: { src: 'x' } });
    for (const bad of [null, [], 'x', { v: 2, t: 'a' }, { v: 1, t: '../x' }, { v: 1, t: 'A' }, { v: 1, t: 'a', i: { src: 1 } }, { v: 1, t: 'a', i: [] },
      { v: 1, t: 'a', i: { 'bad key': 'x' } }, { v: 1, t: 'a', o: { x: {} } }, { v: 1, t: 'a', o: { x: Infinity } }, { v: 1, t: 'a', i: Object.fromEntries(Array.from({ length: 40 }, (_, k) => [`k${k}`, 'x'])) }]) {
      expect(checkPayload(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(unpackFragment(pack({ v: 1, t: 'a', i: { __proto__: 'x' } })).ok).toBe(true);
  });
});
