/**
 * The webview page: the built Devvy app's index.html, pointed at the extension's copy of its
 * assets and given a content security policy and a small bootstrap. Kept free of the `vscode`
 * module so it can be tested on its own.
 */
import type { HostConfig } from './protocol';
import { previewHostList } from './previewHosts';
import { SERVERS } from './publicServers';
import { pageInstallScript } from './webviewWorkers';

export interface PageOptions {
  /** The app's index.html as built (vite, base './'). */
  indexHtml: string;
  /** webview.asWebviewUri(<extension>/media/app), as a string, without a trailing slash. */
  appUri: string;
  /** webview.cspSource */
  cspSource: string;
  nonce: string;
  config: HostConfig;
  /** Mirror the app's localStorage into the webview's saved state, so it survives reloads. */
  persist: boolean;
}

export function makeNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 32; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

/**
 * Hosts the app itself calls from the page (everything else goes through the engine's proxy):
 * licences and shareable mock APIs (studio/src/platform/license.ts, tools/devkit/_mockApi.ts), the
 * update check (platform/version.ts), exchange rates (tools/utilities/_rates.ts), and the Python,
 * Ruby, Lua and R runtimes of the API client's script runners (legacy/apitools/runner.ts), and the
 * Speed Test's default server (tools/network/_speed.ts: Cloudflare's public speed endpoints).
 */
export const DIRECT_HOSTS = [
  // The line's own hosts (publicServers.ts): the licence server and website, or in the open-source
  // line only this repository's GitHub Pages (tool packs).
  ...SERVERS.directHosts,
  'https://api.frankfurter.dev', 'https://api.frankfurter.app',
  'https://cdn.jsdelivr.net', 'https://webr.r-wasm.org',
  'https://speed.cloudflare.com',
];

/**
 * The policy. The app runs user code in its playgrounds and formula engine (eval), compiles
 * WebAssembly codecs, starts workers from blobs, and web app tools frame the user's own app, so
 * those are allowed. Network access is limited to the engine on this computer (any port: it can
 * move), the configured backend, and the few hosts the app calls directly (DIRECT_HOSTS); requests
 * the user sends to other addresses go through the engine's HTTP proxy.
 *
 * Previews (the playground, HTML outputs, other frames: studio/src/lib/frameHtml.ts) inherit this
 * policy. Their own scripts and stylesheets come from cdn.jsdelivr.net, unless the user allows more
 * hosts in devvy.previewHosts: each is added to the directives a page loads content with, and to
 * connect-src with its WebSocket scheme. The setting is validated again here (previewHostList).
 */
export function contentSecurityPolicy(cspSource: string, nonce: string, backendUrl?: string, hosts?: readonly string[]): string {
  const origin = backendUrl ? originOf(backendUrl) : '';
  const backend = origin ? ` ${origin} ${origin.replace(/^http/, 'ws')}` : '';
  const extra = previewHostList(hosts);
  const preview = extra.length ? ` ${extra.join(' ')}` : '';
  const sockets = extra.map((u) => ` ${u.replace(/^http/, 'ws')}`).join('');
  return [
    `default-src 'none'`,
    `script-src ${cspSource} 'nonce-${nonce}' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://webr.r-wasm.org${preview}`,
    `worker-src ${cspSource} blob: data:`,
    // cdn.jsdelivr.net: stylesheets and fonts previews load, such as the playground's example water.css.
    `style-src ${cspSource} 'unsafe-inline' https://cdn.jsdelivr.net${preview}`,
    `img-src ${cspSource} data: blob: https: http:`,
    `font-src ${cspSource} data: https://cdn.jsdelivr.net${preview}`,
    `media-src ${cspSource} data: blob:${preview}`,
    `connect-src ${cspSource} data: blob: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*${backend} ${DIRECT_HOSTS.join(' ')}${preview}${sockets}`,
    // https and this computer's http: web app tools (custom tools that show the user's own app in a sandboxed frame).
    `frame-src ${cspSource} blob: data: https: http://localhost:* http://127.0.0.1:*`,
    `child-src ${cspSource} blob: data:`,
    `form-action 'none'`,
    `base-uri ${cspSource}`,
  ].join('; ');
}

function originOf(url: string): string {
  try { return new URL(url).origin; } catch { return ''; }
}

/** A value as JavaScript inside an inline script: `<` escaped, so a name with `</script>` in it stays text. */
export const js = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * Runs before the app. Keeps the one VS Code API handle (it can be acquired only once), mirrors
 * localStorage into webview state, and lets the app start workers from the extension's files
 * (see webviewWorkers.ts).
 */
export function bootstrapScript(config: HostConfig, persist: boolean): string {
  return `
window.__DEVVY_HOST__ = ${js(config)};
(function () {
  var api = acquireVsCodeApi();
  window.acquireVsCodeApi = function () { return api; };
  ${config.tool ? `
  // What this tool tab shows, which of its tabs it is and the name it was given, for restoring it
  // after a restart (extension: ToolPanel.revive), with the saved item of a collection it shows. Renaming it
  // or saving it to another item later sends the change (tabState).
  try {
    var st0 = api.getState() || {}; st0.tool = ${js(config.tool)};
    ${config.instance ? `st0.instance = ${js(config.instance)};` : 'delete st0.instance;'}
    ${config.title ? `st0.title = ${js(config.title)};` : ''}
    ${config.savedItemId ? `st0.savedItemId = ${js(config.savedItemId)};` : 'delete st0.savedItemId;'}
    api.setState(st0);
  } catch (e) {}
  window.addEventListener('message', function (ev) {
    var m = ev.data;
    if (!m || m.type !== 'tabState') return;
    try {
      var st = api.getState() || {};
      ['title', 'savedItemId'].forEach(function (f) { if (!(f in m)) return; if (typeof m[f] === 'string' && m[f]) st[f] = m[f]; else delete st[f]; });
      api.setState(st);
    } catch (e) {}
  });
  ` : ''}  ${persist ? `
  try {
    var saved = (api.getState() || {}).storage || {};
    Object.keys(saved).forEach(function (k) { try { localStorage.setItem(k, saved[k]); } catch (e) {} });
  } catch (e) {}
  var timer = 0;
  function flush() {
    var out = {};
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); out[k] = localStorage.getItem(k); } } catch (e) {}
    var st = api.getState() || {};
    st.storage = out;
    api.setState(st);
  }
  function later() { clearTimeout(timer); timer = setTimeout(flush, 300); }
  var setItem = Storage.prototype.setItem, removeItem = Storage.prototype.removeItem, clear = Storage.prototype.clear;
  Storage.prototype.setItem = function (k, v) { setItem.call(this, k, v); if (this === window.localStorage) later(); };
  Storage.prototype.removeItem = function (k) { removeItem.call(this, k); if (this === window.localStorage) later(); };
  Storage.prototype.clear = function () { clear.call(this); if (this === window.localStorage) later(); };
  window.addEventListener('pagehide', flush);
  ` : ''}
})();
${pageInstallScript()}
`;
}

/** The app's index.html made ready for a webview. */
export function buildPage(o: PageOptions): string {
  const csp = contentSecurityPolicy(o.cspSource, o.nonce, o.config.backendUrl, o.config.previewHosts);
  const head = [
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    `<base href="${o.appUri}/">`,
    `<script nonce="${o.nonce}">${bootstrapScript(o.config, o.persist)}</script>`,
  ].join('\n');
  let html = o.indexHtml;
  // Drop any policy the app ships with; ours replaces it.
  html = html.replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '');
  html = html.replace(/<head([^>]*)>/i, (m) => `${m}\n${head}`);
  // Vite writes root-relative or ./ asset paths; with <base> both must be relative.
  html = html.replace(/(src|href)=(["'])\/(?!\/)/g, '$1=$2./');
  // Every script gets the nonce (inline ones need it; it does no harm on the others).
  html = html.replace(/<script(?![^>]*\bnonce=)/gi, `<script nonce="${o.nonce}"`);
  return html;
}
