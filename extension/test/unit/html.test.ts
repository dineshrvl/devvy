import { describe, expect, it } from 'vitest';
import { buildPage, contentSecurityPolicy, bootstrapScript } from '../../src/html';

const index = `<!doctype html><html><head><meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src *">
<script type="module" crossorigin src="./assets/index-1.js"></script>
<link rel="stylesheet" href="/assets/index.css"></head><body><div id="root"></div></body></html>`;

const page = () => buildPage({ indexHtml: index, appUri: 'https://res.example/app', cspSource: 'https://res.example', nonce: 'N0NCE', config: { kind: 'vscode', view: 'panel', backendUrl: 'http://127.0.0.1:8001' }, persist: true });

describe('webview page', () => {
  it('replaces the app policy with ours and sets the base', () => {
    const html = page();
    expect(html).not.toContain('default-src *');
    expect(html.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(html).toContain('<base href="https://res.example/app/">');
    expect(html.indexOf('<base')).toBeLessThan(html.indexOf('assets/index-1.js'));
  });
  it('makes root-relative asset paths relative to the base', () => {
    expect(page()).toContain('href="./assets/index.css"');
  });
  it('puts the nonce on every script, once', () => {
    const scripts = page().match(/<script[^>]*>/g)!;
    expect(scripts.length).toBe(2);
    for (const s of scripts) expect(s.match(/nonce="N0NCE"/g)).toHaveLength(1);
  });
  it('injects the host config before the app', () => {
    const html = page();
    expect(html.indexOf('__DEVVY_HOST__')).toBeLessThan(html.indexOf('index-1.js'));
    expect(html).toContain('"view":"panel"');
  });
});

describe('content security policy', () => {
  it('keeps default-src none and allows the backend', () => {
    const csp = contentSecurityPolicy('https://res.example', 'n', 'http://127.0.0.1:8001/');
    expect(csp).toMatch(/^default-src 'none'/);
    expect(csp).toContain(`'nonce-n'`);
    expect(csp).toContain('http://127.0.0.1:8001');
    expect(csp).toContain('worker-src https://res.example blob:');
    expect(csp).toContain("form-action 'none'");
  });
  it('lets the page reach only the engine, the configured backend and the hosts the app calls itself', () => {
    const csp = contentSecurityPolicy('https://res.example', 'n', 'https://devvy.corp.example:9000/base');
    const connect = csp.split('; ').find((d) => d.startsWith('connect-src '))!.split(' ').slice(1);
    expect(connect).toContain('https://devvy.corp.example:9000');
    expect(connect).toContain('wss://devvy.corp.example:9000');
    expect(connect).toContain('http://127.0.0.1:*');
    expect(connect).toContain('https://api.thedevvy.com');
    for (const any of ['https:', 'http:', 'ws:', 'wss:']) expect(connect).not.toContain(any);
    expect(connect.filter((s) => /^(https?|wss?):\/\//.test(s)).every((s) => /^(https?|wss?):\/\/[^/*]+(:\*|:\d+)?$/.test(s))).toBe(true);
  });
});

describe('bootstrap', () => {
  it('only mirrors storage when asked', () => {
    expect(bootstrapScript({ kind: 'vscode', view: 'panel' }, true)).toContain('api.setState');
    expect(bootstrapScript({ kind: 'vscode', view: 'document' }, false)).not.toContain('api.setState');
  });
  it('keeps a tool tab\'s name and saved item in its webview state across reloads, and updates either alone', () => {
    let state: Record<string, unknown> | undefined = { storage: { a: '1' } };
    const listeners: ((ev: { data: unknown }) => void)[] = [];
    const api = { getState: () => state, setState: (s: Record<string, unknown>) => { state = s; }, postMessage: () => undefined };
    const win: Record<string, unknown> = { addEventListener: (t: string, f: (ev: { data: unknown }) => void) => { if (t === 'message') listeners.push(f); } };
    // Only the part before the app's worker install is run here.
    const script = (config: Parameters<typeof bootstrapScript>[0]) => bootstrapScript(config, false).split('})();')[0] + '})();';
    const run = (config: Parameters<typeof bootstrapScript>[0]) => new Function('window', 'acquireVsCodeApi', script(config))(win, () => api);
    run({ kind: 'vscode', view: 'tool', tool: 'calculator', title: 'Mine', savedItemId: 'item-1' });
    expect(state).toEqual({ storage: { a: '1' }, tool: 'calculator', title: 'Mine', savedItemId: 'item-1' });
    const send = (data: unknown) => listeners.forEach((f) => f({ data }));
    send({ type: 'tabState', title: 'Renamed' });
    expect(state).toMatchObject({ title: 'Renamed', savedItemId: 'item-1' });
    send({ type: 'tabState', savedItemId: 'item-2' });
    expect(state).toMatchObject({ title: 'Renamed', savedItemId: 'item-2' });
    send({ type: 'tabState', savedItemId: null });
    expect(state).not.toHaveProperty('savedItemId');
    // A page loaded without one (a plain tool tab) forgets an old one.
    state = { tool: 'calculator', savedItemId: 'stale' };
    run({ kind: 'vscode', view: 'tool', tool: 'calculator' });
    expect(state).not.toHaveProperty('savedItemId');
  });

  it('is valid JavaScript', () => {
    expect(() => new Function(bootstrapScript({ kind: 'vscode', view: 'panel' }, true))).not.toThrow();
  });
});

describe('local engine in the page', () => {
  it('passes the engine address and key to the app and allows its origin', () => {
    const html = buildPage({ indexHtml: index, appUri: 'https://res.example/app', cspSource: 'https://res.example', nonce: 'N', config: { kind: 'vscode', view: 'panel', backendUrl: 'http://127.0.0.1:54321', engineKey: 'K3y' }, persist: false });
    expect(html).toContain('"backendUrl":"http://127.0.0.1:54321","engineKey":"K3y"');
    expect(html).toMatch(/connect-src [^;]*http:\/\/127\.0\.0\.1:54321/);
  });
});
