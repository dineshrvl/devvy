import { describe, expect, it } from 'vitest';
import { previewHost, previewHostList } from '../../src/previewHosts';
import { buildPage, contentSecurityPolicy } from '../../src/html';

describe('devvy.previewHosts entries', () => {
  it('keeps an origin as a CSP source, normalised', () => {
    expect(previewHost('https://cdnjs.cloudflare.com')).toBe('https://cdnjs.cloudflare.com');
    expect(previewHost(' https://CDN.Example.COM:443/ ')).toBe('https://cdn.example.com');
    expect(previewHost('https://cdn.example.com:8443')).toBe('https://cdn.example.com:8443');
    expect(previewHost('http://localhost:5173')).toBe('http://localhost:5173');
    expect(previewHost('http://127.0.0.1:8000/')).toBe('http://127.0.0.1:8000');
  });

  it('rejects what is not an origin a preview may load from', () => {
    for (const bad of [undefined, null, 42, '', '   ', 'cdn.example.com', 'http://cdn.example.com', 'ftp://cdn.example.com', 'javascript:alert(1)',
      'https://cdn.example.com/path', 'https://cdn.example.com/?q=1', 'https://cdn.example.com/#x', 'https://*.example.com', 'https://u:p@cdn.example.com', 'data:text/css,body{}', 'http://localhost.evil.com']) {
      expect(previewHost(bad), String(bad)).toBeUndefined();
    }
  });

  it('reads a list without repeats', () => {
    expect(previewHostList(['https://cdn.example.com', 'https://cdn.example.com/', 'http://bad.example.com', 'http://localhost:3000', 'https://cdn.example.com'])).toEqual(['https://cdn.example.com', 'http://localhost:3000']);
    expect(previewHostList('https://a.example, https://b.example\nhttps://a.example')).toEqual(['https://a.example', 'https://b.example']);
    expect(previewHostList(undefined)).toEqual([]);
  });
});

describe('preview hosts in the webview policy', () => {
  const directives = (csp: string) => Object.fromEntries(csp.split('; ').map((d) => {
    const [name, ...rest] = d.split(' ');
    return [name, rest];
  })) as Record<string, string[]>;

  it('allows cdn.jsdelivr.net stylesheets and fonts by default', () => {
    const d = directives(contentSecurityPolicy('https://res.example', 'n'));
    expect(d['style-src']).toContain('https://cdn.jsdelivr.net');
    expect(d['font-src']).toContain('https://cdn.jsdelivr.net');
  });

  it('adds allowed hosts only to the directives previews load from, with their WebSocket schemes', () => {
    const d = directives(contentSecurityPolicy('https://res.example', 'n', undefined, ['https://cdnjs.cloudflare.com', 'http://localhost:5173']));
    for (const name of ['script-src', 'style-src', 'font-src', 'media-src', 'connect-src']) expect(d[name], name).toEqual(expect.arrayContaining(['https://cdnjs.cloudflare.com', 'http://localhost:5173']));
    expect(d['connect-src']).toEqual(expect.arrayContaining(['wss://cdnjs.cloudflare.com', 'ws://localhost:5173']));
    for (const name of ['default-src', 'worker-src', 'frame-src', 'img-src', 'form-action', 'base-uri']) expect(d[name], name).not.toContain('https://cdnjs.cloudflare.com');
  });

  it('ignores values that are not allowable hosts', () => {
    const d = directives(contentSecurityPolicy('https://res.example', 'n', undefined, ['http://cdn.example.com', 'https://cdn.example.com/path', 'https://*.example.com', 'javascript:alert(1)']));
    expect(JSON.stringify(d)).not.toContain('example.com');
  });

  it('a built page puts the allowed preview hosts in its policy', () => {
    const html = buildPage({
      indexHtml: '<html><head></head><body></body></html>', appUri: 'https://res.example/app', cspSource: 'https://res.example', nonce: 'N',
      config: { kind: 'vscode', view: 'panel', previewHosts: ['https://cdnjs.cloudflare.com'] }, persist: false,
    });
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1];
    expect(directives(meta)['script-src']).toContain('https://cdnjs.cloudflare.com');
  });
});
