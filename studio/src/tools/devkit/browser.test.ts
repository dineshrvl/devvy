import { describe, expect, it, vi } from 'vitest';
import tool, { describeHints, parseUserAgent, platformRelease } from './browser';
import { htmlToPdfMode, marginBoxCss, withBase } from '../pdf/_htmlToPdf';

const mode = (id: string) => tool.modes!.find((m) => m.id === id)!;
const ctx = (input: Record<string, string>, opt: Record<string, unknown>, api: any = {}) => ({ input, opt, files: {}, api, signal: new AbortController().signal });

describe('user agent (ua-parser-js)', () => {
  it('reports vendor, model, CPU and device class', () => {
    expect(parseUserAgent('Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36')).toMatchObject({ browser: 'Samsung Internet', vendor: 'Samsung', model: 'SM-S918B', device: 'Phone', engine: 'Blink' });
    expect(parseUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36')).toMatchObject({ cpu: 'amd64', architecture: 'x86 64-bit', reduced: true });
    expect(parseUserAgent('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36')).toMatchObject({ model: '', device: 'Phone', reduced: true });
    expect(parseUserAgent('Mozilla/5.0 (Linux; Android 12; SM-G991B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36').browser).toBe('Android WebView');
    expect(parseUserAgent('Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Safari/605.1.15')).toMatchObject({ device: 'Console', vendor: 'Sony', os: 'PlayStation' });
    expect(parseUserAgent('Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.0 TV Safari/537.36')).toMatchObject({ device: 'TV', os: 'Tizen' });
    expect(parseUserAgent('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)')).toMatchObject({ bot: 'ClaudeBot', device: 'Bot' });
    expect(parseUserAgent('Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.1 Safari/537.36')).toMatchObject({ os: 'Linux', osVersion: '', architecture: 'ARM 64-bit', reduced: false });
  });
  it('reads Client Hints, including Windows 11', () => {
    expect(platformRelease('Windows', '15.0.0')).toBe('11');
    expect(platformRelease('Windows', '10.0.0')).toBe('10');
    expect(platformRelease('macOS', '14.5.0')).toBe('14.5');
    expect(platformRelease('Android', '')).toBe('');
    const rows = describeHints({ brands: [{ brand: 'Not/A)Brand', version: '8' }, { brand: 'Chromium', version: '126' }, { brand: 'Microsoft Edge', version: '126' }],
      fullVersionList: [{ brand: 'Not/A)Brand', version: '8.0.0.0' }, { brand: 'Chromium', version: '126.0.6478.127' }, { brand: 'Microsoft Edge', version: '126.0.2592.87' }],
      mobile: false, platform: 'Windows', platformVersion: '15.0.0', architecture: 'x86', bitness: '64', model: '' });
    const get = (l: string) => rows.find((r) => r.label === l)?.value;
    expect(get('Browser')).toBe('Microsoft Edge 126.0.2592.87');
    expect(get('Based on')).toBe('Chromium 126.0.6478.127');
    expect(get('Operating system')).toBe('Windows 11');
    expect(get('CPU')).toBe('x86, 64-bit');
    expect(get('Mobile')).toBe('No');
    expect(get('Brands')).not.toContain('Brand');
    expect(describeHints({})).toEqual([]);
  });
  it('parses one string, a list, and this browser', async () => {
    const one = await mode('user-agent').run(ctx({ src: 'User-Agent: curl/8.6.0' }, {})) as any;
    expect(one.rows.find((r: any) => r.label === 'Bot or tool').value).toBe('curl');
    const many = await mode('user-agent').run(ctx({ src: 'curl/8.6.0\nMozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0' }, {})) as any;
    expect(many.parts[0].output.rows[1].slice(0, 5)).toEqual(['Firefox', '127.0', 'Gecko', '127.0', 'Ubuntu (Linux)']);
    expect(many.parts[0].output.rows[0].length).toBe(many.parts[0].output.columns.length);
    const mine = await mode('user-agent').run(ctx({ src: '' }, { mine: true })) as any;
    expect(mine.parts.map((p: any) => p.title)).toEqual(['User-Agent string', 'Client Hints']);
    expect(mine.parts[1].output.rows[0].value).toMatch(/Not available/);
  });
});

describe('html to pdf', () => {
  it('adds a base URL once and rejects odd schemes', () => {
    expect(withBase('<html><head><title>x</title></head></html>', 'https://e.com/a/')).toBe('<html><head><base href="https://e.com/a/"><title>x</title></head></html>');
    expect(withBase('<p>x</p>', 'https://e.com/?a="b"&c')).toBe('<base href="https://e.com/?a=&quot;b&quot;&amp;c"><p>x</p>');
    expect(withBase('<head><base href="/x"></head>', 'https://e.com/')).toBe('<head><base href="/x"></head>');
    expect(withBase('<p>x</p>', '')).toBe('<p>x</p>');
    expect(() => withBase('<p>x</p>', 'javascript:alert(1)')).toThrow(/http/);
  });
  it('writes page-margin boxes for numbers and a header', () => {
    expect(marginBoxCss('none', '')).toBe('');
    expect(marginBoxCss('words', '')).toContain('@bottom-center { content: "Page " counter(page) " of " counter(pages);');
    expect(marginBoxCss('right', '')).toContain('@bottom-right { content: counter(page) " / " counter(pages);');
    const css = marginBoxCss('none', 'Q3 "draft" </style>');
    expect(css).toContain('@top-center { content: "Q3 \\"draft\\" \\3c /style>";');
    expect(css.match(/<\/style>/g)!.length).toBe(1);
  });
  it('prints with the browser engine when the backend has one', async () => {
    const calls: any[] = [];
    const pdf = new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => { calls.push({ url, body: JSON.parse(init.body) }); return new Response(pdf, { status: 200 }); }));
    try {
      const api = { base: 'http://backend.test', json: async () => ({ available: true }) };
      const out = await htmlToPdfMode.run(ctx({ src: '<h1>Hi</h1>' }, { page: 'letter', landscape: true, margin: 12, scripts: true, cssPage: false, numbers: 'center', header: '', base: '', quality: '2', filename: 'report' }, api)) as any;
      expect(calls[0].url).toBe('http://backend.test/api/studio/html/to-pdf');
      expect(calls[0].body).toMatchObject({ page_size: 'Letter', landscape: true, margin_mm: 12, javascript: true, use_css_page: false });
      expect(calls[0].body.html).toContain('<h1>Hi</h1><style>@page { @bottom-center');
      expect(out.parts[0].output.files[0].filename).toBe('report.pdf');
      expect(out.parts[1].output.rows[0].value).toBe('Browser engine');
    } finally { vi.unstubAllGlobals(); }
  });
});
