/**
 * The bridge between Devvy and an onboarded tool's own web app (frontend type "webapp").
 *
 * The page is rendered from the tool's files in a srcdoc frame with sandbox="allow-scripts
 * allow-forms": an opaque origin (no same-origin: no access to the app, its storage or cookies), no
 * top navigation, no popups. A Content-Security-Policy meta tag blocks every network request, so the
 * page reaches its backend only through Devvy (devvy.run), which applies the tool's rules (trust,
 * declared hosts and secrets, time limits). Its CSS, scripts and images are inlined from the bundle.
 *
 * Wire protocol, version 2 (docs/guide/onboard-a-tool.md):
 *   page -> app   { devvy: 2, id, method, params }      method: ready | getInputs | run | output | theme
 *   app  -> page  { devvy: 2, id, result } | { devvy: 2, id, error }
 *   app  -> page  { devvy: 2, event, data }             event: inputs | theme | progress
 * The page uses window.devvy (BRIDGE_SHIM): getInputs(), run(req), output(outputs), theme(), on(event, fn).
 */

export const BRIDGE_VERSION = 2;
export const BRIDGE_METHODS = ['ready', 'getInputs', 'run', 'output', 'theme'] as const;
export type BridgeMethod = typeof BRIDGE_METHODS[number];
export type BridgeRequest = { devvy: 2; id: number | string; method: BridgeMethod; params: Record<string, unknown> };

/** The frame's sandbox: scripts and forms only. Never allow-same-origin, allow-top-navigation or allow-popups. */
export const PACKAGE_SANDBOX = 'allow-scripts allow-forms';
/** The page's policy: its own inline code and styles, data: images and fonts, no network at all. */
export const PACKAGE_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const MAX_MESSAGE = 5_000_000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Check a message from the page. Returns the request, or a reason it is refused. Anything else the
 * page posts (other libraries' messages) is ignored by the caller (reason 'not-bridge').
 */
export function validateBridgeMessage(data: unknown): { ok: true; msg: BridgeRequest } | { ok: false; reason: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'not-bridge' };
  const d = data as Record<string, unknown>;
  if (d.devvy !== BRIDGE_VERSION) return { ok: false, reason: 'not-bridge' };
  const id = d.id;
  if (!((typeof id === 'number' && Number.isSafeInteger(id) && id > 0) || (typeof id === 'string' && ID.test(id)))) return { ok: false, reason: 'id must be a positive integer or a short string' };
  if (typeof d.method !== 'string' || !(BRIDGE_METHODS as readonly string[]).includes(d.method)) return { ok: false, reason: `method must be one of ${BRIDGE_METHODS.join(', ')}` };
  const params = d.params ?? {};
  if (typeof params !== 'object' || Array.isArray(params) || params === null) return { ok: false, reason: 'params must be an object' };
  let size = 0;
  try { size = JSON.stringify(params).length; } catch { return { ok: false, reason: 'params must be plain JSON' }; }
  if (size > MAX_MESSAGE) return { ok: false, reason: 'the message is larger than 5 MB' };
  const p = params as Record<string, unknown>;
  const obj = (v: unknown) => v === undefined || (typeof v === 'object' && v !== null && !Array.isArray(v));
  if (d.method === 'run') {
    if (!obj(p.inputs) || !obj(p.options)) return { ok: false, reason: 'run: inputs and options must be objects' };
    if (p.items !== undefined && !Array.isArray(p.items)) return { ok: false, reason: 'run: items must be a list' };
  }
  if (d.method === 'output' && (!p.outputs || typeof p.outputs !== 'object' || Array.isArray(p.outputs))) return { ok: false, reason: 'output: outputs must be an object' };
  return { ok: true, msg: { devvy: 2, id: id as number | string, method: d.method as BridgeMethod, params: p } };
}

/** The page side: defines window.devvy. Injected first in the page's head. */
export const BRIDGE_SHIM = `(function(){var n=0,w={},h={};
addEventListener('message',function(e){if(e.source!==parent)return;var d=e.data;if(!d||d.devvy!==2)return;
if(d.id!=null&&w[d.id]){var f=w[d.id];delete w[d.id];f(d.error!=null?{error:String(d.error)}:d.result);}
else if(d.event&&h[d.event])h[d.event].forEach(function(f){try{f(d.data);}catch(err){console.error(err);}});});
function send(m,p){var id=++n;parent.postMessage({devvy:2,id:id,method:m,params:p||{}},'*');return id;}
function call(m,p){return new Promise(function(r){w[send(m,p)]=r;});}
window.devvy=Object.freeze({version:2,getInputs:function(){return call('getInputs');},run:function(r){return call('run',r||{});},
output:function(o){send('output',{outputs:o||{}});},theme:function(){return call('theme');},
on:function(ev,f){(h[ev]=h[ev]||[]).push(f);}});
addEventListener('DOMContentLoaded',function(){send('ready');});})();`;

const decode = (b64: string): string => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf' };

/** A path in the bundle from a reference in a file at `from` (relative, no scheme, no going above the root). */
export function resolveRef(from: string, ref: string): string | null {
  if (!ref || /^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//') || ref.startsWith('#')) return null;
  const clean = ref.split(/[?#]/)[0];
  const parts = clean.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(seg);
  }
  return parts.join('/');
}

const escapeScript = (s: string) => s.replace(/<\/(script)/gi, '<\\/$1');
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
const attrValue = (m: RegExpMatchArray | null) => (m ? m[2] ?? m[3] ?? m[4] ?? '' : '');

/**
 * The page to put in the frame's srcdoc: the entry HTML with the policy and the bridge first in its
 * head, and its local scripts, stylesheets, images and url(...) in CSS inlined from the bundle.
 * References that leave the bundle (http:, //host) are left as they are: the policy blocks them.
 */
export function buildWebAppDoc(files: Record<string, string>, entry: string, theme?: { mode: 'dark' | 'light'; tokens: Record<string, string> }): string {
  const read = (p: string | null) => (p && files[p] !== undefined ? decode(files[p]) : null);
  const dataUrl = (p: string | null) => {
    if (!p || files[p] === undefined) return null;
    const ext = p.split('.').pop()!.toLowerCase();
    return `data:${MIME[ext] ?? 'application/octet-stream'};base64,${files[p]}`;
  };
  const css = (text: string, at: string) => text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, _q, ref) => { const u = dataUrl(resolveRef(at, ref)); return u ? `url("${u}")` : all; });
  let html = read(entry);
  if (html === null) throw new Error(`The web app's entry ${entry} is not in the tool's files.`);
  html = html.replace(/<script\b([^>]*)\bsrc\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))([^>]*)>\s*<\/script>/gi, (all, pre: string, _v, a, b, c, post: string) => {
    const p = resolveRef(entry, a ?? b ?? c ?? '');
    const code = read(p);
    if (code === null) return all;
    return `<script${pre}${post}>${escapeScript(code)}</script>`;
  });
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) return /\brel\s*=\s*["']?(icon|preload|modulepreload)/i.test(tag) ? '' : tag;
    const p = resolveRef(entry, attrValue(attr(tag, 'href')));
    const text = read(p);
    return text === null ? tag : `<style>${css(text, p!).replace(/<\/style/gi, '<\\/style')}</style>`;
  });
  html = html.replace(/<(img|source|audio|video)\b[^>]*>/gi, (tag) => {
    const m = attr(tag, 'src');
    const u = dataUrl(resolveRef(entry, attrValue(m)));
    return u && m ? tag.replace(m[0], ` src="${u}"`) : tag;
  });
  html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_all, a: string, body: string) => `<style${a}>${css(body, entry)}</style>`);
  // Any <meta http-equiv> or <base> from the tool is dropped: the app's policy is the only one.
  html = html.replace(/<meta\b[^>]*http-equiv[^>]*>/gi, '').replace(/<base\b[^>]*>/gi, '');
  const vars = theme ? `<style>:root{${Object.entries(theme.tokens).map(([k, v]) => `--devvy-${k.replace(/[^\w-]/g, '')}:${v.replace(/[;{}<>]/g, '')}`).join(';')}}</style>` : '';
  const head = `<meta http-equiv="Content-Security-Policy" content="${PACKAGE_CSP}"><script>${BRIDGE_SHIM}</script>${vars}`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (h) => `${h}${head}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (h) => `${h}<head>${head}</head>`);
  return `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
}

/** Devvy's colours for the page (devvy.theme()), read from the app's CSS variables. */
export function themeTokens(mode: 'dark' | 'light'): { mode: 'dark' | 'light'; tokens: Record<string, string> } {
  const tokens: Record<string, string> = {};
  if (typeof document !== 'undefined') {
    const cs = getComputedStyle(document.documentElement);
    for (const k of ['canvas', 'panel', 'raised', 'fg', 'fg-muted', 'fg-subtle', 'line', 'accent', 'accent-fg', 'ok', 'warn', 'danger']) {
      const v = cs.getPropertyValue(`--${k}`).trim();
      if (v) tokens[k] = /^\d/.test(v) ? `rgb(${v.split(/\s+/).join(' ')})` : v;
    }
  }
  return { mode, tokens };
}
