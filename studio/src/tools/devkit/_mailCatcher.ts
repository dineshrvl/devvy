/**
 * Mail Catcher: talking to the engine's SMTP catcher (backend/studio/mail_routes.py), and reading a
 * caught message for the things a developer actually came for.
 *
 * The catcher runs in the engine on this computer, so the desktop app or the VS Code extension has
 * to be running; nothing here reaches any other machine, and no message ever leaves this one.
 */
import { api, backendUrl } from '~/platform/api';
import { useStore } from '~/state/store';

export interface MailLimits { messages: number; bytes: number; message_bytes: number }
export interface MailStatus {
  running: boolean; host: string; port: number; started_at: string | null;
  messages: number; bytes: number; limits: MailLimits;
}
export interface MailSummary {
  id: string; received_at: string; envelope_from: string; envelope_to: string[];
  from: string; to: string[]; cc: string[]; subject: string;
  size: number; attachments: number; has_html: boolean; preview: string;
}
export interface MailAttachment { filename: string; content_type: string; content_id: string; size: number; data: string }
export interface MailMessage extends Omit<MailSummary, 'attachments'> {
  headers: [string, string][]; headers_text: string; text: string; html: string; attachments: MailAttachment[];
}

const query = (q: Record<string, string>) => {
  const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v));
  return p.toString() ? `?${p}` : '';
};

export const mail = {
  status: () => api.json<MailStatus>('GET', '/studio/mail/status'),
  start: (port: number) => api.json<MailStatus>('POST', '/studio/mail/start', { port }),
  stop: () => api.json<MailStatus>('POST', '/studio/mail/stop'),
  list: (filter: { to?: string; q?: string } = {}) =>
    api.json<{ messages: MailSummary[]; total: number }>('GET', `/studio/mail/messages${query({ to: filter.to ?? '', q: filter.q ?? '' })}`),
  read: (id: string) => api.json<MailMessage>('GET', `/studio/mail/messages/${id}`),
  remove: (id: string) => api.json<MailStatus>('DELETE', `/studio/mail/messages/${id}`),
  clear: () => api.json<MailStatus>('DELETE', '/studio/mail/messages'),
  /** The message as it arrived. Fetched rather than linked: the engine's key goes on the request (platform/engine.ts). */
  raw: async (id: string): Promise<Blob> => {
    const res = await fetch(`${backendUrl()}/api/studio/mail/messages/${id}/raw`);
    if (!res.ok) throw new Error(`The message could not be read (${res.status}).`);
    return res.blob();
  },
};

/** What to put in the product under test. */
export const SMTP_SETTINGS = (host: string, port: number) =>
  `SMTP_HOST=${host}\nSMTP_PORT=${port}\nno TLS and no auth needed; a client that requires TLS can use STARTTLS with certificate checking turned off`;

/** The raw headers of a message, opened in the Email Headers tool. */
export function checkHeaders(headersText: string): void {
  const store = useStore.getState();
  store.openEntry('email-header-analyzer', { newTab: true });
  const after = useStore.getState();
  const tab = after.tabs.find((t) => t.id === after.activeTabId);
  if (tab) after.patchValues(tab.id, tab.modeId ?? 'email-header-analyzer', { input: { src: headersText } });
}

// ---- links and codes ----

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
/** Punctuation that ends the sentence rather than the address. */
const TRAILING = /[.,;:!?)\]}>'"]+$/;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'" };

const unescapeHtml = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, name: string) => {
  const key = name.toLowerCase();
  if (ENTITIES[key]) return ENTITIES[key];
  const num = /^#x(.+)$/i.exec(key) ? parseInt(key.slice(2), 16) : /^#(\d+)$/.test(key) ? parseInt(key.slice(1), 10) : NaN;
  return Number.isFinite(num) ? String.fromCodePoint(num) : m;
});

/** The readable text of an HTML part: enough to search for a code in, not a renderer. */
export const htmlText = (html: string) =>
  unescapeHtml(html.replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');

const tidy = (url: string) => url.replace(TRAILING, '');

function links(text: string, html: string): string[] {
  const out: string[] = [];
  const add = (u: string) => { const v = tidy(unescapeHtml(u)); if (v && !out.includes(v)) out.push(v); };
  for (const m of html.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const href = (m[1] ?? m[2] ?? '').trim();
    if (/^https?:\/\//i.test(href)) add(href);
  }
  for (const m of `${text} ${htmlText(html)}`.matchAll(URL_RE)) add(m[0]);
  return out.slice(0, 50);
}

const TOKEN = /[A-Za-z0-9][A-Za-z0-9-]{3,11}/g;
const A_YEAR = /^(19|20)\d{2}$/;
const A_DATE = /^\d{4}-\d\d(-\d\d)?$/;
const CODE_WORD = /\b(code|otp|pin|token|password|passcode|verification|verify|confirm)\b/i;

/** A token with a word, an address or a longer number around it is part of that, not a code. */
const joined = (text: string, at: number, side: 'before' | 'after') => {
  const c = text[at];
  if (!c) return false;
  if (/[A-Za-z0-9@+]/.test(c)) return true;
  // A full stop or a dash joins only when something follows it: "1.2.3" and "A-1" do, "481902." does not.
  const next = side === 'before' ? text[at - 1] : text[at + 1];
  return /[._-]/.test(c) && /[A-Za-z0-9]/.test(next ?? '');
};

/**
 * Short codes to type into a signup or password-reset form: digits, or capitals with a digit in
 * them, standing on their own. Addresses are taken out first, so the random part of a verification
 * link is never offered as a code, and a year or a date is not one either. Four characters is the
 * length of half the numbers in a footer, so a token that short counts only where the words around
 * it are about a code; five and up stand on their own.
 */
function codes(subject: string, body: string): string[] {
  const clean = `${subject}\n${body}`.replace(URL_RE, ' ');
  const out: string[] = [];
  for (const m of clean.matchAll(TOKEN)) {
    const token = m[0];
    if (joined(clean, m.index - 1, 'before') || joined(clean, m.index + token.length, 'after')) continue;
    if (!/\d/.test(token) || /[a-z]/.test(token) || A_YEAR.test(token) || A_DATE.test(token)) continue;
    if (token.length < 5 && !CODE_WORD.test(clean.slice(Math.max(0, m.index - 48), m.index + 48))) continue;
    if (!out.includes(token)) out.push(token);
  }
  return out.slice(0, 20);
}

/** Everything in a message worth one click: the addresses to open and the codes to type. */
export function linksAndCodes(m: { subject?: string; text?: string; html?: string }): { links: string[]; codes: string[] } {
  const text = m.text ?? '';
  const html = m.html ?? '';
  return { links: links(text, html), codes: codes(m.subject ?? '', text || htmlText(html)) };
}
