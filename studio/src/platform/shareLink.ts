/**
 * A result shared as a link: the tool's input (and options), compressed with fflate and written in
 * base64url into the URL fragment of the web app's address: <web app>/open#d=… . Browsers never send the
 * fragment to the server, and nothing is stored anywhere: the link is the data.
 *
 * Opening one (platform/shareReceive.ts) checks everything here: the size before and after
 * decompression, the shape, and that the tool exists, before any of it reaches a tool.
 *
 * Loaded only by the share dialog and the receiver (both lazy): fflate stays out of app-main.
 */
import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate';
import { APP_URL, MAX_LINK } from './share';

/** What a link carries. `t`: the mode (or screen) slug; `i`: text inputs by id; `o`: options by id. */
export interface SharePayload {
  v: 1;
  t: string;
  i?: Record<string, string>;
  o?: Record<string, string | number | boolean>;
}

/** The fragment's key: #d=<base64url>. */
export const FRAGMENT_KEY = 'd';
const PREFIX = `${APP_URL}/open#${FRAGMENT_KEY}=`;
/** False in the open-source line: it has no web app for a result link to open in (platform/publicServers.ts). */
export const RESULT_LINKS = !!APP_URL;
/** The most JSON a link may unpack to: a decompression bomb stops here. */
export const MAX_UNPACKED = 256 * 1024;
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_FIELDS = 32;

// ---- base64url ----

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---- pack ----

export type PackResult =
  | { ok: true; url: string; bytes: number }
  | { ok: false; reason: 'too-big'; length: number };

/** The link for `p`, or why there is none: longer than MAX_LINK characters. */
export function packShareLink(p: SharePayload): PackResult {
  const json = JSON.stringify(p);
  const packed = deflateSync(strToU8(json), { level: 9 });
  const url = PREFIX + toBase64Url(packed);
  if (url.length > MAX_LINK) return { ok: false, reason: 'too-big', length: url.length };
  return { ok: true, url, bytes: packed.length };
}

// ---- unpack ----

export type UnpackResult = { ok: true; payload: SharePayload } | { ok: false; error: string };

/**
 * Inflate, refusing output past `max` bytes. The input is at most MAX_LINK characters, so even a
 * crafted link inflates to a few MB at most before it is refused.
 */
function inflateCapped(data: Uint8Array, max: number): Uint8Array {
  const parts: Uint8Array[] = [];
  let total = 0;
  const inf = new Inflate((chunk) => {
    total += chunk.length;
    if (total > max) throw new Error('too big');
    parts.push(chunk);
  });
  inf.push(data, true);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The payload of a `#d=…` fragment (with or without the #), checked; or what is wrong with it. */
export function unpackFragment(hash: string): UnpackResult {
  const m = /^#?d=([A-Za-z0-9_-]*)$/.exec(hash);
  if (!m) return { ok: false, error: 'This is not a Devvy share link.' };
  if (m[1].length > MAX_LINK) return { ok: false, error: 'This link is too long to be a Devvy share link.' };
  let json: string;
  try { json = strFromU8(inflateCapped(fromBase64Url(m[1]), MAX_UNPACKED)); }
  catch { return { ok: false, error: 'This share link is damaged or incomplete. Ask for it again, or copy all of it.' }; }
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return { ok: false, error: 'This share link is damaged.' }; }
  const payload = checkPayload(raw);
  return payload ? { ok: true, payload } : { ok: false, error: 'This share link does not hold anything Devvy can open.' };
}

/** `raw` as a SharePayload, or null when anything about it is off. Unknown keys are dropped. */
export function checkPayload(raw: unknown): SharePayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || typeof r.t !== 'string' || !SLUG.test(r.t)) return null;
  const out: SharePayload = { v: 1, t: r.t };
  if (r.i !== undefined) {
    if (!r.i || typeof r.i !== 'object' || Array.isArray(r.i)) return null;
    const e = Object.entries(r.i as Record<string, unknown>);
    if (e.length > MAX_FIELDS || e.some(([k, v]) => !KEY.test(k) || typeof v !== 'string')) return null;
    out.i = Object.fromEntries(e) as Record<string, string>;
  }
  if (r.o !== undefined) {
    if (!r.o || typeof r.o !== 'object' || Array.isArray(r.o)) return null;
    const e = Object.entries(r.o as Record<string, unknown>);
    if (e.length > MAX_FIELDS || e.some(([k, v]) => !KEY.test(k) || !['string', 'number', 'boolean'].includes(typeof v) || (typeof v === 'number' && !Number.isFinite(v)) || (typeof v === 'string' && v.length > 10_000))) return null;
    out.o = Object.fromEntries(e) as Record<string, string | number | boolean>;
  }
  return out;
}
