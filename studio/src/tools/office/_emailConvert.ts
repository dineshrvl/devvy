/**
 * Email Converter: .eml and Outlook .msg messages to PDF or HTML with their attachments in a ZIP, and MBOX
 * mailboxes listed, searched, opened and exported (EML files, one PDF, CSV). The MIME and .msg readers are
 * Email Tools'; Outlook's rich-text bodies are decompressed and read with the RTF reader. Loaded on first run.
 */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { formatBytes, toCsv } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import type { Attachment, ParsedEmail } from '~/tools/security/_email';

export interface Mail extends ParsedEmail { kind: 'eml' | 'msg'; rtfBody?: boolean }

const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
const fromLatin1 = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'message';

/** Read an .eml or .msg file. */
export async function readMail(bytes: Uint8Array): Promise<Mail> {
  const E = await import('~/tools/security/_email');
  if (E.isCompoundFile(bytes)) {
    const m = await E.parseMsg(bytes);
    if (!m.html && m.rtf?.length) {
      // Outlook's rich-text editor stores the body only as compressed RTF, which often wraps HTML.
      try {
        const R = await import('./_rtf');
        const r = R.rtfToHtml(R.decompressRtf(m.rtf));
        if (r.html.trim()) return { ...m, html: r.html, kind: 'msg', rtfBody: true };
      } catch { /* the plain-text body is used */ }
    }
    return { ...m, kind: 'msg' };
  }
  return { ...E.parseMime(latin1(bytes)), kind: 'eml' };
}

export interface Summary { subject: string; from: string; to: string; cc: string; date: string; when: Date | null }
export async function summary(m: ParsedEmail & { recipients?: { name: string; address: string }[] }): Promise<Summary> {
  const E = await import('~/tools/security/_email');
  const h = (n: string) => E.decodeWords(E.headerValue(m.headers, n) ?? '');
  const date = h('Date');
  return { subject: h('Subject'), from: h('From'), to: h('To') || (m.recipients ?? []).map((r) => r.address || r.name).join(', '), cc: h('Cc'), date, when: E.parseMailDate(date) };
}

/** A printable page for one message: a header block, the body, and the list of attachments. */
export async function mailHtml(m: Mail, o: { headers?: boolean; inlineImages?: boolean } = {}): Promise<{ body: string; style: string }> {
  const E = await import('~/tools/security/_email');
  const s = await summary(m);
  const rows = [['From', s.from], ['To', s.to], ...(s.cc ? [['Cc', s.cc]] : []), ['Date', s.when ? s.when.toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' }) : s.date]].filter(([, v]) => v);
  const files = m.attachments.filter((a) => a.data.length && !(a.inline && a.contentId && /^image\//.test(a.type)));
  let bodyHtml: string;
  if (m.html) {
    // The body's own document wrapper is dropped; scripts and remote content are removed.
    const safe = E.safeEmailHtml(m.html, o.inlineImages === false ? [] : m.attachments);
    const inner = /<body[^>]*>([\s\S]*)<\/body>/i.exec(safe)?.[1] ?? safe.replace(/<\/?(html|head)[^>]*>/gi, '').replace(/<meta[^>]*>/gi, '').replace(/<title>[\s\S]*?<\/title>/i, '');
    const styles = (safe.match(/<style[\s\S]*?<\/style>/gi) ?? []).join('');
    bodyHtml = styles + inner.replace(/<img\b[^>]*\bsrc\s*=\s*["']?(?:https?:|\/\/)[^>]*>/gi, '');
  } else bodyHtml = `<pre class="mail-text">${esc(m.text)}</pre>`;
  const head = o.headers === false ? '' : `<header class="mail-head"><h1>${esc(s.subject || '(no subject)')}</h1><table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>${files.length ? `<p class="mail-att"><strong>Attachments:</strong> ${files.map((a) => `${esc(a.filename)} (${formatBytes(a.size)})`).join(', ')}</p>` : ''}</header>`;
  return { body: `<article class="mail">${head}<div class="mail-body">${bodyHtml}</div></article>`, style: MAIL_CSS };
}

const MAIL_CSS = `body{font:14px/1.5 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#111;margin:0;padding:24px}
.mail+.mail{page-break-before:always;break-before:page;margin-top:32px}
.mail-head{border-bottom:2px solid #ddd;margin-bottom:16px;padding-bottom:8px}.mail-head h1{font-size:20px;margin:0 0 8px}
.mail-head table{border-collapse:collapse;font-size:13px}.mail-head th{text-align:left;color:#555;font-weight:600;padding:2px 12px 2px 0;vertical-align:top}.mail-head td{padding:2px 0}
.mail-att{font-size:13px;color:#333}.mail-text{white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace}.mail-body img{max-width:100%;height:auto}`;

export const pageOf = (body: string, title: string, style = MAIL_CSS) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"><title>${esc(title)}</title><style>${style}</style></head><body>${body}</body></html>`;

const attachmentFiles = (atts: Attachment[]) => atts.filter((a) => a.data.length).map((a) => ({ blob: new Blob([a.data as BlobPart], { type: a.type || 'application/octet-stream' }), filename: safeName(a.filename) }));

// ---------------------------------------------------------------- .eml and .msg to PDF or HTML

export async function runEmailToDoc(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  if (!f) throw new Idle('Choose an .eml or .msg file');
  const m = await readMail(new Uint8Array(await f.arrayBuffer()));
  const s = await summary(m);
  if (!s.subject && !s.from && !m.text && !m.html) throw new Error('This file does not look like an email: no sender, subject or body was found. Choose an .eml (MIME) or Outlook .msg file.');
  const to = ctx.opt.to === 'html' ? 'html' : 'pdf';
  const { body } = await mailHtml(m, { headers: ctx.opt.headers !== false });
  const page = pageOf(body, s.subject || f.name);
  const files: { blob: Blob; filename: string }[] = [];
  const notes: KvRow[] = [{ label: 'Subject', value: s.subject || '(no subject)' }, { label: 'From', value: s.from }, { label: 'Format', value: m.kind === 'msg' ? 'Outlook .msg' : 'MIME (.eml)' },
    { label: 'Body', value: m.html ? (m.rtfBody ? 'Rich text (Outlook RTF), converted' : 'HTML') : 'Plain text', hint: 'Scripts and pictures from the internet are never loaded; pictures attached to the message are shown.' }];
  let how = '';
  if (to === 'html') files.push({ blob: new Blob([page], { type: 'text/html' }), filename: rename(f.name, '', 'html') });
  else {
    const { htmlToPdfFile } = await import('./_docConvert');
    const r = await htmlToPdfFile(ctx, page, rename(f.name, '', 'pdf'));
    files.push({ blob: r.blob, filename: rename(f.name, '', 'pdf') });
    how = r.how;
  }
  const atts = attachmentFiles(m.attachments.filter((a) => !(a.inline && a.contentId && /^image\//.test(a.type))));
  if (atts.length && ctx.opt.attachments !== false) {
    const { zipFiles } = await import('./_ooxml');
    files.push({ blob: await zipFiles(atts), filename: rename(f.name, '-attachments', 'zip') });
  }
  notes.push({ label: 'Attachments', value: atts.length ? `${atts.length}${ctx.opt.attachments !== false ? ', in the ZIP' : ' (not saved: turn on Attachments as a ZIP)'}` : 'None' });
  if (how) notes.push({ label: 'PDF', value: how });
  return { kind: 'multi', parts: [
    { title: 'Files', output: { kind: 'files', files } },
    { title: 'Preview', output: { kind: 'html', html: page, source: page, filename: rename(f.name, '', 'html') } },
    { title: 'Notes', output: { kind: 'kv', rows: notes } },
  ] };
}

// ---------------------------------------------------------------- MBOX

/**
 * Split an MBOX mailbox (mboxo, mboxrd, mboxcl) into raw messages. A message starts at a "From " line at the start
 * of the file or after a line break; ">From " escapes inside a message lose one ">".
 */
export function splitMbox(bin: string): { envelope: string; raw: string }[] {
  const text = bin.replace(/^﻿/, '');
  const starts: number[] = [];
  const re = /(^|\n)From [^\n]*\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) starts.push(m.index + m[1].length);
  if (!starts.length) return [];
  const out: { envelope: string; raw: string }[] = [];
  for (let i = 0; i < starts.length; i++) {
    const chunk = text.slice(starts[i], starts[i + 1] ?? text.length);
    const nl = chunk.indexOf('\n');
    const envelope = chunk.slice(5, nl).replace(/\r$/, '');
    let raw = chunk.slice(nl + 1).replace(/\r?\n$/, '');
    raw = raw.replace(/^>(>*From )/gm, '$1');
    out.push({ envelope, raw });
  }
  return out;
}

export interface MboxEntry { n: number; subject: string; from: string; to: string; date: string; when: Date | null; attachments: number; size: number; raw: string; mail: ParsedEmail }

export async function readMbox(bytes: Uint8Array): Promise<MboxEntry[]> {
  const E = await import('~/tools/security/_email');
  const msgs = splitMbox(latin1(bytes));
  const out: MboxEntry[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const mail = E.parseMime(msgs[i].raw);
    const s = await summary(mail);
    out.push({ n: i + 1, subject: s.subject, from: s.from, to: s.to, date: s.date, when: s.when, attachments: mail.attachments.filter((a) => a.data.length && !a.inline).length, size: msgs[i].raw.length, raw: msgs[i].raw, mail });
  }
  return out;
}

/** Messages whose sender, recipients, subject or text contain every word of the query (case is ignored). */
export function searchMbox(list: MboxEntry[], query: string): MboxEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((e) => {
    const hay = `${e.subject}\n${e.from}\n${e.to}\n${e.mail.text}\n${e.mail.html.replace(/<[^>]+>/g, ' ')}\n${e.mail.attachments.map((a) => a.filename).join(' ')}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : '');

export async function runMboxViewer(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  if (!f) throw new Idle('Choose an MBOX mailbox');
  const all = await readMbox(new Uint8Array(await f.arrayBuffer()));
  if (!all.length) throw new Error('No messages were found. An MBOX file starts each message with a line beginning "From ". Gmail (Google Takeout), Thunderbird and Apple Mail export this format.');
  const found = searchMbox(all, String(ctx.opt.search ?? ''));
  const sort = String(ctx.opt.sort ?? 'file');
  const list = sort === 'file' ? found : [...found].sort((a, b) => ((a.when?.getTime() ?? 0) - (b.when?.getTime() ?? 0)) * (sort === 'newest' ? -1 : 1));
  const base = f.name.replace(/\.[^.]+$/, '') || 'mailbox';
  const parts: { title: string; output: Output }[] = [];
  const columns = ['#', 'Date', 'From', 'To', 'Subject', 'Attachments', 'Size'];
  const rows = list.map((e) => [e.n, isoDay(e.when) || e.date, e.from, e.to, e.subject || '(no subject)', e.attachments, formatBytes(e.size)]);
  parts.push({ title: `Messages (${list.length}${list.length !== all.length ? ` of ${all.length}` : ''})`, output: { kind: 'table', columns, rows, filename: `${base}.csv` } });

  const open = Number(ctx.opt.open) || 0;
  const picked = open ? all.find((e) => e.n === open) : list.length === 1 ? list[0] : undefined;
  if (open && !picked) throw new Error(`There is no message number ${open}: this mailbox has ${all.length}.`);
  if (picked) {
    const { body } = await mailHtml({ ...picked.mail, kind: 'eml' });
    const page = pageOf(body, picked.subject);
    parts.push({ title: `Message ${picked.n}`, output: { kind: 'html', html: page, source: page, filename: `${base}-${picked.n}.html` } });
    const atts = attachmentFiles(picked.mail.attachments.filter((a) => !a.inline));
    parts.push({ title: 'Message files', output: { kind: 'files', files: [{ blob: new Blob([fromLatin1(picked.raw) as BlobPart], { type: 'message/rfc822' }), filename: `${picked.n}-${safeName(picked.subject)}.eml` }, ...atts] } });
  }

  const exp = String(ctx.opt.export ?? 'none');
  const chosen = picked && exp !== 'none' && ctx.opt.scope === 'open' ? [picked] : list;
  if (exp === 'eml') {
    const { zipFiles } = await import('./_ooxml');
    const files = chosen.map((e) => ({ blob: new Blob([fromLatin1(e.raw) as BlobPart], { type: 'message/rfc822' }), filename: `${String(e.n).padStart(String(all.length).length, '0')}-${safeName(e.subject)}.eml` }));
    parts.push({ title: 'Export', output: { kind: 'files', files: [{ blob: await zipFiles(files), filename: `${base}-eml.zip` }] } });
  } else if (exp === 'pdf') {
    const max = 200;
    if (chosen.length > max) throw new Error(`${chosen.length} messages is too many for one PDF here (at most ${max}). Narrow the list with Search first.`);
    const bodies: string[] = [];
    for (const e of chosen) { ctx.signal.throwIfAborted(); bodies.push((await mailHtml({ ...e.mail, kind: 'eml' })).body); }
    const { htmlToPdfFile } = await import('./_docConvert');
    const r = await htmlToPdfFile(ctx, pageOf(bodies.join('\n'), base), `${base}.pdf`);
    parts.push({ title: 'Export', output: { kind: 'files', files: [{ blob: r.blob, filename: `${base}.pdf` }] } });
  } else if (exp === 'csv') {
    const csv = toCsv(['Number', 'Date', 'From', 'To', 'Subject', 'Attachments', 'Bytes', 'Text'], chosen.map((e) => [String(e.n), e.when ? e.when.toISOString() : e.date, e.from, e.to, e.subject, String(e.attachments), String(e.size), (e.mail.text || e.mail.html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 32000)]));
    parts.push({ title: 'Export', output: { kind: 'files', files: [{ blob: new Blob(['﻿' + csv], { type: 'text/csv' }), filename: `${base}.csv` }] } });
  }
  parts.push({ title: 'Notes', output: { kind: 'kv', rows: [
    { label: 'Messages', value: String(all.length) }, ...(ctx.opt.search ? [{ label: 'Matching the search', value: String(found.length) }] : []),
    { label: 'Mailbox size', value: formatBytes(f.size) },
    { label: 'Read on', value: 'This device: nothing was uploaded.' },
    ...(picked ? [] : [{ label: 'Open a message', value: 'Type its number (#) under Open message number and press Run.' }]),
  ] } });
  return { kind: 'multi', parts };
}
