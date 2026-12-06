/**
 * Workers in VS Code webviews.
 *
 * A webview serves the extension's files through a service worker that controls the page but not
 * the page's workers, and a worker cannot be started from the files' origin at all. So a worker
 * can neither be created from the app's worker script nor fetch anything (WebAssembly, chunks).
 *
 * The fix, installed by the webview bootstrap (html.ts):
 * - `new Worker(url)` for one of the app's files starts a small loader worker from a blob instead.
 * - The loader gets a private MessagePort to the page. Through it, it fetches the real script, and
 *   later every fetch and dynamic import of the app's files: the page does the request (which the
 *   service worker answers) and sends back the bytes.
 * - Messages the app posts before the script has loaded are held, then delivered in order.
 * - Inside the script, `import.meta.url` becomes the script's real URL and relative dynamic
 *   imports load through the page, so WebAssembly and chunks resolve as they would normally.
 * - Workers started by workers get the same treatment.
 *
 * These functions are injected as source text (Function.prototype.toString), so they must not use
 * anything from module scope: only their parameters, globals, and the three `__devvy*` names the
 * injected text declares.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const __devvyTransform: (text: string, url: string) => string;
declare const __devvyPrelude: (target: string, isModule: boolean) => void;
declare const __devvyInstall: (scope: any, base: string, fetchFn: (url: string) => Promise<Response>) => void;

/** Rewrite a worker script or chunk so it can run from a blob: real URLs instead of blob-relative ones. */
export function transformSource(text: string, url: string): string {
  const u = JSON.stringify(url);
  return text
    .replace(/\bimport\.meta\.url\b/g, u)
    .replace(/(^|[^\w$.])import\(\s*(["'`])(\.{1,2}\/[^"'`$\\]*)\2\s*\)/g, (_m, pre: string, _q: string, spec: string) => `${pre}__devvyImport(new URL(${JSON.stringify(spec)}, ${u}).href)`);
}

/**
 * Replace `scope.Worker` with one that starts a loader for scripts not on the page's own origin.
 * `fetchFn` must be able to read those scripts (on the page: fetch; in a worker: the proxied fetch).
 */
export function installWorkerShim(scope: any, base: string, fetchFn: (url: string) => Promise<Response>): void {
  const Native = scope.Worker;
  if (!Native || Native.__devvy) return;
  const own = typeof location !== 'undefined' ? location.origin : '';
  const Shim: any = function Worker(url: any, options?: any) {
    let abs: URL;
    try { abs = new URL(String(url), base); } catch { return new Native(url, options); }
    if (abs.protocol === 'blob:' || abs.protocol === 'data:' || abs.origin === own) return new Native(url, options);
    const channel = new MessageChannel();
    channel.port1.onmessage = (ev: MessageEvent) => {
      const d = ev.data;
      fetchFn(d.url).then((res) => res.arrayBuffer().then((buf) => {
        const headers: Record<string, string> = {};
        res.headers.forEach((v, k) => { headers[k] = v; });
        channel.port1.postMessage({ id: d.id, status: res.status, statusText: res.statusText, headers, body: buf }, [buf]);
      })).catch((e: any) => channel.port1.postMessage({ id: d.id, error: String((e && e.message) || e) }));
    };
    const isModule = !!(options && options.type === 'module');
    const src = [
      `var __devvyTransform = ${__devvyTransform.toString()};`,
      `var __devvyInstall = ${__devvyInstall.toString()};`,
      `var __devvyPrelude = ${__devvyPrelude.toString()};`,
      `__devvyPrelude(${JSON.stringify(abs.href)}, ${isModule ? 'true' : 'false'});`,
    ].join('\n');
    const w = new Native(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), options);
    w.postMessage({ __devvyPort: channel.port2 }, [channel.port2]);
    return w;
  };
  Shim.prototype = Native.prototype;
  Shim.__devvy = true;
  scope.Worker = Shim;
}

/** Runs first in a loader worker: set up the port, proxied fetch and imports, then load the script. */
export function workerPrelude(target: string, isModule: boolean): void {
  const g: any = self;
  const origin = new URL(target).origin;
  let port: MessagePort | null = null;
  const waiting: (() => void)[] = [];
  const pending: Record<number, (r: any) => void> = {};
  const held: MessageEvent[] = [];
  let seq = 0;
  let loaded = false;

  g.addEventListener('message', (e: MessageEvent) => {
    if (e.data && e.data.__devvyPort) {
      port = e.data.__devvyPort as MessagePort;
      port.onmessage = (ev) => { const p = pending[ev.data.id]; delete pending[ev.data.id]; if (p) p(ev.data); };
      waiting.splice(0).forEach((f) => f());
      e.stopImmediatePropagation();
      return;
    }
    if (!loaded) { held.push(e); e.stopImmediatePropagation(); }
  });

  const get = (url: string) => new Promise<any>((resolve) => {
    const go = () => { const id = ++seq; pending[id] = resolve; port!.postMessage({ id, url }); };
    if (port) go(); else waiting.push(go);
  });

  const nativeFetch = g.fetch.bind(g);
  g.fetch = (input: any, init?: any) => {
    let u: URL;
    try { u = new URL(typeof input === 'string' ? input : (input && input.url) || String(input), target); } catch { return nativeFetch(input, init); }
    if (u.origin !== origin) return nativeFetch(input, init);
    return get(u.href).then((r) => {
      if (r.error) throw new TypeError(`Failed to fetch ${u.href}: ${r.error}`);
      return new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers });
    });
  };

  const toBlob = (url: string) => get(url).then((r) => {
    if (r.error || r.status >= 400) throw new TypeError(`Failed to load ${url}${r.error ? `: ${r.error}` : ` (${r.status})`}`);
    const text = new TextDecoder().decode(r.body);
    return URL.createObjectURL(new Blob([__devvyTransform(text, url)], { type: 'text/javascript' }));
  });
  const modules: Record<string, Promise<any>> = {};
  g.__devvyImport = (url: string) => (modules[url] ??= toBlob(url).then((b) => import(/* @vite-ignore */ b)));

  __devvyInstall(g, target, (url: string) => g.fetch(url));

  toBlob(target)
    .then((b) => (isModule ? import(/* @vite-ignore */ b) : g.importScripts(b)))
    .then(() => {
      loaded = true;
      held.splice(0).forEach((e) => g.dispatchEvent(new MessageEvent('message', { data: e.data, ports: [...e.ports] })));
    }, (err: unknown) => { setTimeout(() => { throw err; }); });
}

/** The bootstrap line that installs the shim on the page. */
export function pageInstallScript(): string {
  return [
    `var __devvyTransform = ${transformSource.toString()};`,
    `var __devvyInstall = ${installWorkerShim.toString()};`,
    `var __devvyPrelude = ${workerPrelude.toString()};`,
    `__devvyInstall(window, document.baseURI, function (u) { return fetch(u); });`,
  ].join('\n');
}
