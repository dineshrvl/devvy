/**
 * Email on the device: header analysis (hops, delays, SPF/DKIM/DMARC results, spoofing signs), a MIME reader for .eml
 * files and an Outlook .msg reader (an OLE compound file, read with the CFB reader that ships with SheetJS).
 * Nothing here makes a network request.
 */

export interface Header { name: string; value: string }

// ---------- headers ----------

/** Bytes held in a "binary string" (one char per byte) to a Uint8Array. */
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const decodeBytes = (b: Uint8Array, charset = 'utf-8') => {
  try { return new TextDecoder(charset.trim().toLowerCase().replace(/^(us-ascii|ascii)$/, 'utf-8'), { fatal: false }).decode(b); }
  catch { return new TextDecoder('utf-8').decode(b); }
};
/** Header text read as one char per byte: when it holds raw UTF-8, decode it. */
const fixRaw8bit = (s: string) => (/[\x80-\xff]/.test(s) && !/[^\x00-\xff]/.test(s) ? (() => { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytesOf(s)); } catch { return s; } })() : s);

function qpDecode(s: string, header = false): Uint8Array {
  const t = header ? s.replace(/_/g, ' ') : s.replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) { out.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else out.push(t.charCodeAt(i) & 0xff);
  }
  return Uint8Array.from(out);
}
function b64Decode(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/=_-]/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bin = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4));
  return bytesOf(bin);
}

/** RFC 2047 encoded words: =?utf-8?B?...?= and =?iso-8859-1?Q?...?=. Whitespace between two encoded words is dropped. */
export function decodeWords(s: string): string {
  return fixRaw8bit(s).replace(/(=\?[^?\s]+\?[bBqQ]\?[^?\s]*\?=)\s+(?==\?)/g, '$1').replace(/=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g, (_, cs: string, enc: string, data: string) => {
    try { return decodeBytes(enc.toUpperCase() === 'B' ? b64Decode(data) : qpDecode(data, true), cs.split('*')[0]); } catch { return data; }
  });
}

/** Header lines of a message (or just its headers), unfolded, in order. Stops at the first empty line. */
export function parseHeaders(raw: string): Header[] {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^\s*\n/, '');
  const end = text.search(/\n\s*\n/);
  const block = end < 0 ? text : text.slice(0, end);
  const out: Header[] = [];
  for (const line of block.split('\n')) {
    if (/^[ \t]/.test(line) && out.length) { out[out.length - 1].value += ` ${line.trim()}`; continue; }
    const m = /^([!-9;-~]+):\s?(.*)$/.exec(line);
    if (m) out.push({ name: m[1], value: m[2].trim() });
  }
  return out;
}

export const headerValues = (hs: Header[], name: string) => hs.filter((h) => h.name.toLowerCase() === name.toLowerCase()).map((h) => h.value);
export const headerValue = (hs: Header[], name: string) => headerValues(hs, name)[0];

/** Mail dates ("Tue, 3 Dec 2024 10:15:02 -0800 (PST)") to a Date, or null. */
export function parseMailDate(s: string | undefined): Date | null {
  if (!s) return null;
  const t = s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  let d = new Date(t);
  if (isNaN(d.getTime())) d = new Date(t.replace(/^\w{3},\s*/, ''));
  return isNaN(d.getTime()) ? null : d;
}

/** The address in "Name <a@b.c>" or a bare address, lower-cased. */
export function addressOf(s: string | undefined): string {
  if (!s) return '';
  const m = /<([^>]*)>/.exec(s) ?? /([^\s<>"'(),;:]+@[^\s<>"'(),;:]+)/.exec(s);
  return (m ? m[1] : s).trim().toLowerCase();
}
export const domainOf = (addr: string) => addr.split('@').pop()!.replace(/[>\s]+$/, '').toLowerCase();
/** A rough organisational domain: the last two labels, or three for names like example.co.uk. */
export function orgDomain(d: string): string {
  const p = d.toLowerCase().replace(/\.$/, '').split('.');
  if (p.length <= 2) return p.join('.');
  const two = p.slice(-2).join('.');
  return /^(co|com|net|org|gov|ac|edu|ltd|plc|ne|or|go)\.[a-z]{2}$/.test(two) ? p.slice(-3).join('.') : two;
}

// ---------- Received hops ----------

export interface Hop { index: number; from: string; by: string; with: string; date: Date | null; delay: number | null; raw: string }

export function parseReceived(v: string): Omit<Hop, 'index' | 'delay'> {
  const semi = v.lastIndexOf(';');
  const body = semi >= 0 ? v.slice(0, semi) : v;
  const date = semi >= 0 ? parseMailDate(v.slice(semi + 1)) : null;
  const grab = (word: string) => {
    const m = new RegExp(`(?:^|\\s)${word}\\s+([^\\s;]+(?:\\s+\\([^)]*\\))?)`, 'i').exec(body);
    return m ? m[1].replace(/\s+/g, ' ') : '';
  };
  return { from: grab('from'), by: grab('by'), with: grab('with').replace(/\s*\(.*$/, ''), date, raw: v };
}

/** Hops in the order the message travelled (Received headers are added on top, so they are read bottom up). */
export function hopsOf(hs: Header[]): Hop[] {
  const list = headerValues(hs, 'Received').reverse().map(parseReceived);
  let prev: Date | null = null;
  return list.map((h, i) => {
    const delay = h.date && prev ? (h.date.getTime() - prev.getTime()) / 1000 : null;
    if (h.date) prev = h.date;
    return { index: i + 1, ...h, delay };
  });
}

export function formatDelay(sec: number | null): string {
  if (sec === null) return '';
  const neg = sec < 0, s = Math.abs(Math.round(sec));
  const txt = s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : s < 86400 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
  return neg ? `-${txt}` : txt;
}

// ---------- Authentication-Results ----------

export interface AuthResult { method: string; result: string; props: Record<string, string>; comment: string; source: string }

/** One Authentication-Results header (RFC 8601): "authserv-id; spf=pass smtp.mailfrom=x; dkim=pass header.d=y". */
export function parseAuthResults(v: string, source = 'Authentication-Results'): AuthResult[] {
  // Split at semicolons that are not inside a comment.
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of v) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ';' && !depth) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const out: AuthResult[] = [];
  for (const p of parts.slice(1)) {
    const m = /^\s*([a-z0-9_-]+)\s*=\s*([a-z0-9_-]+)\s*(.*)$/i.exec(p.trim());
    if (!m) continue;
    const comments = [...m[3].matchAll(/\(([^)]*)\)/g)].map((x) => x[1].trim());
    const rest = m[3].replace(/\([^)]*\)/g, ' ');
    const props: Record<string, string> = {};
    for (const x of rest.matchAll(/([a-z0-9_.-]+)\s*=\s*("[^"]*"|[^\s]+)/gi)) props[x[1].toLowerCase()] = x[2].replace(/^"|"$/g, '');
    out.push({ method: m[1].toLowerCase(), result: m[2].toLowerCase(), props, comment: comments.join('; '), source });
  }
  return out;
}

/** "Received-SPF: pass (google.com: domain of ...) client-ip=1.2.3.4; envelope-from=..." */
export function parseReceivedSpf(v: string): AuthResult | null {
  const m = /^\s*([a-z]+)\b\s*(?:\(([^)]*)\))?\s*(.*)$/i.exec(v);
  if (!m) return null;
  const props: Record<string, string> = {};
  for (const x of (m[3] ?? '').matchAll(/([a-z0-9_.-]+)\s*=\s*("[^"]*"|[^\s;]+)/gi)) props[x[1].toLowerCase()] = x[2].replace(/^"|"$/g, '');
  return { method: 'spf', result: m[1].toLowerCase(), props, comment: m[2] ?? '', source: 'Received-SPF' };
}

export interface DkimSig { d: string; s: string; a: string; h: string }
export function parseDkimSignature(v: string): DkimSig {
  const tags: Record<string, string> = {};
  for (const t of v.split(';')) { const i = t.indexOf('='); if (i > 0) tags[t.slice(0, i).trim().toLowerCase()] = t.slice(i + 1).replace(/\s+/g, ''); }
  return { d: (tags.d ?? '').toLowerCase(), s: tags.s ?? '', a: tags.a ?? '', h: tags.h ?? '' };
}

// ---------- the analysis ----------

export type Level = 'fail' | 'warn' | 'info' | 'ok';
export interface Finding { level: Level; message: string }
export interface HeaderAnalysis {
  headers: Header[];
  hops: Hop[];
  auth: AuthResult[];
  dkim: DkimSig[];
  findings: Finding[];
  summary: { from: string; to: string; subject: string; date: Date | null; messageId: string; returnPath: string; replyTo: string; totalDelay: number | null; spf: string; dkim: string; dmarc: string };
}

const PASS = new Set(['pass']);
export function analyzeHeaders(raw: string, now = new Date()): HeaderAnalysis {
  const headers = parseHeaders(raw);
  if (!headers.length) throw new Error('No email headers found. Paste the full headers, starting with a line such as "Received:" or "From:".');
  const hops = hopsOf(headers);
  const auth: AuthResult[] = [];
  // The top Authentication-Results header was added by the receiving server: it is the one to trust.
  const ar = headerValues(headers, 'Authentication-Results');
  if (ar.length) auth.push(...parseAuthResults(ar[0]));
  for (const v of headerValues(headers, 'ARC-Authentication-Results').slice(0, 1)) auth.push(...parseAuthResults(v.replace(/^\s*i=\d+;\s*/, ''), 'ARC-Authentication-Results').filter((a) => !auth.some((b) => b.method === a.method)));
  const rspf = headerValue(headers, 'Received-SPF');
  if (rspf && !auth.some((a) => a.method === 'spf')) { const r = parseReceivedSpf(rspf); if (r) auth.push(r); }
  const dkim = headerValues(headers, 'DKIM-Signature').map(parseDkimSignature);

  const from = decodeWords(headerValue(headers, 'From') ?? '');
  const fromAddr = addressOf(from), fromDomain = fromAddr.includes('@') ? domainOf(fromAddr) : '';
  const returnPath = headerValue(headers, 'Return-Path') ?? '';
  const rpAddr = addressOf(returnPath), rpDomain = rpAddr.includes('@') ? domainOf(rpAddr) : '';
  const replyTo = decodeWords(headerValue(headers, 'Reply-To') ?? '');
  const date = parseMailDate(headerValue(headers, 'Date'));
  const findings: Finding[] = [];
  const result = (m: string) => auth.find((a) => a.method === m)?.result ?? '';

  for (const m of ['spf', 'dkim', 'dmarc']) {
    const r = result(m);
    if (!r) findings.push({ level: 'info', message: `No ${m.toUpperCase()} result in the headers. Paste the headers as received, including Authentication-Results.` });
    else if (PASS.has(r)) findings.push({ level: 'ok', message: `${m.toUpperCase()} passed.` });
    else if (['fail', 'permerror', 'hardfail'].includes(r)) findings.push({ level: 'fail', message: `${m.toUpperCase()} ${r}: the receiving server could not confirm the sender.` });
    else findings.push({ level: 'warn', message: `${m.toUpperCase()} result is "${r}".` });
  }
  if (fromDomain && rpDomain && orgDomain(fromDomain) !== orgDomain(rpDomain)) findings.push({ level: 'warn', message: `The From domain (${fromDomain}) differs from the Return-Path domain (${rpDomain}). Common for mailing services, but also a sign of spoofing when DMARC does not pass.` });
  const replyAddr = addressOf(replyTo);
  if (replyAddr && fromDomain && replyAddr.includes('@') && orgDomain(domainOf(replyAddr)) !== orgDomain(fromDomain)) findings.push({ level: 'warn', message: `Replies go to ${replyAddr}, a different domain from the sender (${fromDomain}). Phishing often uses this.` });
  const display = from.replace(/<[^>]*>/, '');
  const shown = /([^\s<>"'(),;:]+@[^\s<>"'(),;:]+)/.exec(display)?.[1]?.toLowerCase();
  if (shown && fromAddr && shown !== fromAddr) findings.push({ level: 'fail', message: `The display name shows ${shown} but the message is from ${fromAddr}.` });
  if (dkim.length && fromDomain && !dkim.some((d) => d.d && orgDomain(d.d) === orgDomain(fromDomain))) findings.push({ level: 'warn', message: `No DKIM signature is from the sender's domain: signed by ${dkim.map((d) => d.d).join(', ')}, sent from ${fromDomain}.` });
  if (!dkim.length) findings.push({ level: 'info', message: 'The message has no DKIM-Signature header.' });
  for (const h of hops) if (h.delay !== null && h.delay > 300) findings.push({ level: 'warn', message: `Hop ${h.index} took ${formatDelay(h.delay)}.` });
  if (hops.some((h) => h.delay !== null && h.delay < -60)) findings.push({ level: 'info', message: 'Some hop times go backwards: a server clock is wrong, which makes the delays unreliable.' });
  if (date && date.getTime() - now.getTime() > 3600_000) findings.push({ level: 'warn', message: 'The Date header is in the future.' });
  if (!headerValue(headers, 'Message-ID')) findings.push({ level: 'info', message: 'There is no Message-ID header.' });

  const dated = hops.filter((h) => h.date);
  const totalDelay = dated.length >= 2 ? (dated[dated.length - 1].date!.getTime() - dated[0].date!.getTime()) / 1000 : null;
  return {
    headers, hops, auth, dkim, findings,
    summary: { from, to: decodeWords(headerValue(headers, 'To') ?? ''), subject: decodeWords(headerValue(headers, 'Subject') ?? ''), date, messageId: headerValue(headers, 'Message-ID') ?? '',
      returnPath, replyTo, totalDelay, spf: result('spf'), dkim: result('dkim'), dmarc: result('dmarc') },
  };
}

// ---------- MIME (.eml) ----------

export interface Attachment { filename: string; type: string; size: number; data: Uint8Array; contentId?: string; inline?: boolean }
export interface ParsedEmail { headers: Header[]; text: string; html: string; attachments: Attachment[] }

/** "text/plain; charset=utf-8; name=\"a b.txt\"" to its value and parameters (RFC 2231 continuations and charsets included). */
export function headerParams(v: string): { value: string; params: Record<string, string> } {
  const parts = v.match(/(?:[^;"]|"(?:[^"\\]|\\.)*")+/g) ?? [''];
  const params: Record<string, string> = {};
  const ext: Record<string, string[]> = {};
  for (const p of parts.slice(1)) {
    const i = p.indexOf('=');
    if (i < 0) continue;
    const k = p.slice(0, i).trim().toLowerCase();
    let val = p.slice(i + 1).trim();
    if (val.startsWith('"')) val = val.slice(1, -1).replace(/\\(.)/g, '$1');
    const m = /^(.*?)(?:\*(\d+))?(\*)?$/.exec(k);
    if (m && (m[2] !== undefined || m[3])) { (ext[m[1]] ??= [])[Number(m[2] ?? 0)] = (m[3] ? '*' : '') + val; continue; }
    params[k] = decodeWords(val);
  }
  for (const [k, segs] of Object.entries(ext)) {
    let charset = 'utf-8';
    params[k] = segs.map((s, idx) => {
      if (!s?.startsWith('*')) return s ?? '';
      let t = s.slice(1);
      if (idx === 0) { const q = /^([^']*)'[^']*'(.*)$/.exec(t); if (q) { charset = q[1] || 'utf-8'; t = q[2]; } }
      try { return decodeBytes(bytesOf(t.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))), charset); } catch { return t; }
    }).join('');
  }
  return { value: (parts[0] ?? '').trim().toLowerCase(), params };
}

/** Read a message held as a binary string (one char per byte). */
export function parseMime(bin: string): ParsedEmail {
  const out: ParsedEmail = { headers: [], text: '', html: '', attachments: [] };
  const walk = (part: string, top: boolean) => {
    const norm = part.replace(/\r\n/g, '\n');
    const split = norm.search(/\n\n/);
    const head = split < 0 ? norm : norm.slice(0, split);
    const body = split < 0 ? '' : norm.slice(split + 2);
    const hs = parseHeaders(`${head}\n\n`);
    if (top) out.headers = hs;
    const ct = headerParams(headerValue(hs, 'Content-Type') ?? 'text/plain; charset=us-ascii');
    const cd = headerParams(headerValue(hs, 'Content-Disposition') ?? '');
    const cte = (headerValue(hs, 'Content-Transfer-Encoding') ?? '7bit').toLowerCase().trim();
    if (ct.value.startsWith('multipart/') && ct.params.boundary) {
      const b = `--${ct.params.boundary}`;
      const pieces = body.split(new RegExp(`^${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*$`, 'm'));
      // The line break before a boundary belongs to the boundary, not the part.
      const trim = (p: string) => p.replace(/^\n/, '').replace(/\n$/, '');
      for (const p of pieces.slice(1, -1)) walk(trim(p), false);
      // A message without a closing boundary still has its last part.
      if (pieces.length > 1 && !new RegExp(`^${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}--`, 'm').test(body)) walk(trim(pieces[pieces.length - 1]), false);
      return;
    }
    const data = cte === 'base64' ? b64Decode(body) : cte === 'quoted-printable' ? qpDecode(body) : bytesOf(body);
    const filename = cd.params.filename || ct.params.name || '';
    const isAttachment = cd.value === 'attachment' || (!!filename && !ct.value.startsWith('text/')) || (!ct.value.startsWith('text/') && !ct.value.startsWith('multipart/'));
    if (!isAttachment && ct.value === 'text/plain' && !out.text) { out.text = decodeBytes(data, ct.params.charset); return; }
    if (!isAttachment && ct.value === 'text/html' && !out.html) { out.html = decodeBytes(data, ct.params.charset); return; }
    const cid = headerValue(hs, 'Content-ID')?.replace(/^<|>$/g, '');
    const ext = ct.value === 'message/rfc822' ? 'eml' : ct.value.split('/')[1]?.replace(/[^a-z0-9]/g, '') || 'bin';
    out.attachments.push({ filename: filename || `part-${out.attachments.length + 1}.${ext}`, type: ct.value, size: data.length, data, contentId: cid, inline: cd.value === 'inline' || (!!cid && cd.value !== 'attachment') });
  };
  walk(bin, true);
  return out;
}

export const readBinary = async (f: Blob) => { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };

// ---------- Outlook .msg ----------

/** An Outlook .msg file: a compound file whose streams are MAPI properties (MS-OXMSG). */
export async function parseMsg(bytes: Uint8Array): Promise<ParsedEmail & { recipients: { name: string; address: string }[]; rtf?: Uint8Array }> {
  const { CFB } = await import('xlsx');
  let cfb: any;
  try { cfb = CFB.read(bytes, { type: 'array' }); } catch { throw new Error('This is not an Outlook .msg file: it is not a compound document.'); }
  const streams = new Map<string, Uint8Array>();
  (cfb.FullPaths as string[]).forEach((p, i) => { const c = cfb.FileIndex[i]?.content; if (c && cfb.FileIndex[i].type === 2) streams.set(p.replace(/^[^/]*\//, '').toLowerCase(), c instanceof Uint8Array ? c : Uint8Array.from(c)); });
  if (![...streams.keys()].some((k) => k.includes('__substg1.0_'))) throw new Error('This compound file is not an Outlook message (no MAPI properties found).');
  const prop = (dir: string, id: string): string | undefined => {
    const base = `${dir}__substg1.0_${id}`.toLowerCase();
    const u = streams.get(`${base}001f`);
    if (u) return new TextDecoder('utf-16le').decode(u).replace(/\0+$/, '');
    const a = streams.get(`${base}001e`);
    if (a) return new TextDecoder('windows-1252').decode(a).replace(/\0+$/, '');
    return undefined;
  };
  const bin = (dir: string, id: string) => streams.get(`${dir}__substg1.0_${id}0102`.toLowerCase());
  const transport = prop('', '007D') ?? '';
  const headers = transport ? parseHeaders(transport) : [];
  const put = (name: string, value?: string) => { if (value && !headers.some((h) => h.name.toLowerCase() === name.toLowerCase())) headers.push({ name, value }); };
  const senderName = prop('', '0C1A') ?? prop('', '0042');
  const senderAddr = prop('', '5D01') ?? prop('', '0C1F') ?? prop('', '0065');
  put('From', senderAddr ? (senderName && senderName !== senderAddr ? `${senderName} <${senderAddr}>` : senderAddr) : senderName);
  put('Subject', prop('', '0037'));
  put('To', prop('', '0E04'));
  put('Cc', prop('', '0E03'));
  const html = bin('', '1013');
  const recipients: { name: string; address: string }[] = [];
  const recipDirs = new Set([...streams.keys()].map((k) => /^(__recip_version1\.0_#[0-9a-f]{8}\/)/.exec(k)?.[1]).filter(Boolean) as string[]);
  for (const d of [...recipDirs].sort()) {
    recipients.push({ name: prop(d, '3001') ?? '', address: prop(d, '39FE') ?? prop(d, '3003') ?? '' });
  }
  const attachments: Attachment[] = [];
  const attDirs = new Set([...streams.keys()].map((k) => /^(__attach_version1\.0_#[0-9a-f]{8}\/)/.exec(k)?.[1]).filter(Boolean) as string[]);
  for (const d of [...attDirs].sort()) {
    const data = bin(d, '3701');
    const filename = prop(d, '3707') ?? prop(d, '3704') ?? prop(d, '3001') ?? `attachment-${attachments.length + 1}`;
    if (!data) { attachments.push({ filename: `${filename} (embedded message, not extracted)`, type: 'application/vnd.ms-outlook', size: 0, data: new Uint8Array() }); continue; }
    const cid = prop(d, '3712');
    attachments.push({ filename, type: prop(d, '370E') ?? 'application/octet-stream', size: data.length, data, contentId: cid, inline: !!cid });
  }
  // PR_RTF_COMPRESSED: the body of messages written in Outlook's rich-text editor (decompressed by the caller).
  return { headers, text: prop('', '1000') ?? '', html: html ? decodeBytes(html, 'utf-8') : (prop('', '1013') ?? ''), attachments, recipients, rtf: bin('', '1009') };
}

/** Is this the start of a compound file (an Outlook .msg)? */
export const isCompoundFile = (b: Uint8Array) => b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

/**
 * The HTML body made safe to show: no scripts, nothing loaded from the network (a Content-Security-Policy that allows
 * only inline styles and data: images), and cid: images replaced by the attached pictures.
 */
export function safeEmailHtml(html: string, attachments: Attachment[]): string {
  let h = html;
  for (const a of attachments) {
    if (!a.contentId || !a.type.startsWith('image/')) continue;
    let b = ''; for (let i = 0; i < a.data.length; i += 0x8000) b += String.fromCharCode(...a.data.subarray(i, i + 0x8000));
    const url = `data:${a.type};base64,${btoa(b)}`;
    h = h.split(`cid:${a.contentId}`).join(url);
  }
  h = h.replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<meta[^>]+http-equiv[^>]*>/gi, '');
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">`;
  return /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => `${m}${csp}`) : `${csp}${h}`;
}
