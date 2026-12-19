/**
 * "Report this": a link that opens a new GitHub issue, filled in from the error a tool showed.
 *
 * Nothing is sent: the link only opens the browser on GitHub's "new issue" page, where the user
 * reads the text, adds what they did, and decides whether to submit it.
 *
 * What goes in: the tool's id and name, the app's version, where it runs (web, desktop and the
 * operating system, or the editor's name and version) and the error message, after
 * `redactForReport` took out anything that could be private. Never the tool's input, files, URLs,
 * headers or tokens.
 *
 * Imports only platform/publicServers.ts (pure): the VS Code extension uses this file too (extension/src/report.ts).
 */

import { NEW_ISSUE_URL, SERVERS } from './publicServers';

export { NEW_ISSUE_URL };
/** Longer links can be cut off by browsers, servers and GitHub itself. */
export const MAX_REPORT_URL = 6000;
const MAX_ERROR = 1500;

export type ReportWhere =
  | { kind: 'web'; os?: string }
  | { kind: 'desktop'; os?: string }
  | { kind: 'editor'; editor?: string; editorVersion?: string; os?: string };

export interface ReportInput {
  toolId?: string;
  toolName?: string;
  /** The error as the tool showed it. Redacted here. Empty or left out: no error details. */
  error?: string;
  /** What the user wrote ("Report an issue"). Sent as they wrote it: they read it again on GitHub before submitting. */
  message?: string;
  /** A screenshot is on the clipboard for the user to paste: the issue says where. */
  screenshot?: boolean;
  /** The Devvy version (the app's or the extension's). */
  version: string;
  where: ReportWhere;
}

/**
 * The error text with anything that could identify the user or their data taken out: paths,
 * email addresses, URLs (only the origin of a URL on this computer is kept), IP addresses,
 * secrets after `token=`, `password:`, `Bearer`… and long hex or base64 strings (keys, hashes,
 * tokens). The result is trimmed to a length an issue can hold.
 */
export function redactForReport(text: string): string {
  let s = String(text ?? '');
  // Secrets named in the text: `Authorization: Bearer x`, `api_key=x`, `"password": "x"`.
  s = s.replace(/\b(bearer)\s+[^\s'"`,;]{6,}/gi, '$1 [redacted]');
  s = s.replace(/\b([Bb]asic|BASIC)\s+(?=[A-Za-z0-9+/]*(?:[0-9+/=]|[a-z][A-Z]))[A-Za-z0-9+/]{8,}={0,2}/g, '$1 [redacted]');
  s = s.replace(/\beyJ[\w-]{5,}\.[\w-]+(?:\.[\w-]*)?/g, '[token]');
  s = s.replace(/\b((?:x-)?(?:api[-_]?key|access[-_]?key|secret|client[-_]?secret|password|passwd|pwd|token|access[-_]?token|refresh[-_]?token|authorization|cookie|set-cookie|session[-_]?id|signature))(["']?\s*[:=]\s*["']?)(?!\[redacted\]|(?:bearer|basic)\s)[^\s'"`,;&}]+/gi, '$1$2[redacted]');
  // URLs: a file:// URL is a path; a URL on this computer keeps its origin (the engine's address
  // says what was not answering); any other URL could be something the user entered.
  s = s.replace(/\bfile:\/\/[^\s'"`<>)\]]+/gi, '[path]');
  s = s.replace(/\b([a-z][a-z0-9+.-]{1,15}):\/\/([^\s'"`<>)\]]+)/gi, (_m, scheme: string, rest: string) => {
    const host = /^(?:[^@/?#]*@)?(\[[^\]]*\]|[^/:?#]*)(:\d+)?/.exec(rest);
    const name = (host?.[1] ?? '').toLowerCase();
    if (name === 'localhost' || name === '127.0.0.1' || name === '[::1]') return `${scheme.toLowerCase()}://${name}${host?.[2] ?? ''}`;
    return '[url]';
  });
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]');
  // Windows paths (C:\Users\…, C:/…) and network shares (\\server\share).
  s = s.replace(/\b[a-z]:[\\/][^\s'"`<>|]*/gi, '[path]');
  s = s.replace(/\\\\[^\s'"`<>|]+/g, '[path]');
  // POSIX paths: ~/…, ./…, ../…, or two or more /segments (/home/me/x, /Users/me, /api/run).
  // A path ends at a space, quote, bracket, comma, semicolon or colon (`/a/b.json: bad`).
  s = s.replace(/(^|[\s'"`(=:,[{<])((?:~|\.{1,2})\/[^\s'"`<>)\],;:]*|(?:\/[^\s/'"`<>)\],;:]+){2,}\/?)/g, '$1[path]');
  // IP addresses other than this computer's.
  s = s.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (ip) => (ip.startsWith('127.') ? ip : '[ip]'));
  // Long hex (hashes, keys) and long base64 / base64url runs that mix letters and digits (tokens, JWTs).
  s = s.replace(/\b[0-9a-f]{24,}\b/gi, '[token]');
  s = s.replace(/[A-Za-z0-9+/_-]{24,}={0,2}/g, (m) => (/\d/.test(m) && /[A-Za-z]/.test(m) ? '[token]' : m));
  s = s.replace(/\[token\](?:\.\[token\])+/g, '[token]');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > MAX_ERROR ? `${s.slice(0, MAX_ERROR).trimEnd()}…` : s;
}

/** Where the app runs, as one line: "VS Code 1.96.0 on Windows", "Desktop app on macOS", "Web app". */
export function describeWhere(w: ReportWhere): string {
  const on = w.os ? ` on ${w.os}` : '';
  if (w.kind === 'editor') return `${[w.editor || 'VS Code', w.editorVersion].filter(Boolean).join(' ')}${on}`;
  if (w.kind === 'desktop') return `Desktop app${on}`;
  return `Web app${on}`;
}

const oneLine = (s: string, max: number) => {
  const line = (s.split('\n').find((l) => l.trim()) ?? '').trim().replace(/\s+/g, ' ');
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

/** A code fence longer than any run of backticks in `text`, so the text cannot close it. */
const fence = (text: string) => '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((r) => r.length + 1)));

export function reportTitle(r: ReportInput, error = redactForReport(r.error ?? ''), message = r.message ?? ''): string {
  const msg = oneLine(message, 90) || oneLine(error, 90);
  const tool = r.toolName || r.toolId || 'Devvy';
  return msg ? `${tool}: ${msg}` : r.message !== undefined && !error ? `${tool}: an issue` : `${tool}: an error`;
}

/** The issue text, with the headings of .github/ISSUE_TEMPLATE/bug_report.md. */
export function reportBody(r: ReportInput, error = redactForReport(r.error ?? ''), message = (r.message ?? '').trim()): string {
  const where = describeWhere(r.where);
  const box = (on: boolean, label: string) => `- [${on ? 'x' : ' '}] ${label}`;
  const f = fence(error);
  const tool = r.toolName && r.toolId && r.toolName !== r.toolId ? `${r.toolName} (\`${r.toolId}\`)` : r.toolName || (r.toolId ? `\`${r.toolId}\`` : '(not in a tool)');
  // From "Report an issue": the user's words first, then the error only when they chose to include it.
  const happened = r.message !== undefined
    ? [message || '(Describe what went wrong.)', '', ...(error ? ['The tool showed this error:', '', f, error, f, ''] : [])]
    : ['The tool showed this error:', '', f, error || '(no message)', f, ''];
  return [
    '**What happened**',
    ...happened,
    ...(r.screenshot ? ['**Screenshot**', '(Paste the screenshot from your clipboard here: Ctrl+V, or Cmd+V on a Mac. Check it shows nothing private first.)', ''] : []),
    '**What you expected**',
    '',
    '',
    '**Steps to reproduce**',
    '(What did you do just before the error? A small made-up example is best.)',
    '1. ',
    '',
    '**Tool**',
    tool,
    '',
    '**Where**',
    box(r.where.kind === 'editor', `VS Code / Cursor extension${r.where.kind === 'editor' ? `: ${where}` : ''}`),
    box(r.where.kind === 'web', `Web app${SERVERS.webAppName ? ` (${SERVERS.webAppName})` : ''}${r.where.kind === 'web' && r.where.os ? `: ${where}` : ''}`),
    box(r.where.kind === 'desktop', `Desktop app (Windows / Linux / macOS)${r.where.kind === 'desktop' ? `: ${where}` : ''}`),
    '',
    '**Versions**',
    `Devvy ${r.version}${r.where.kind === 'editor' ? `, ${where}` : ''}`,
    '',
    `<!-- Opened from "${r.message !== undefined ? 'Report an issue' : 'Report this'}" in Devvy. Nothing was sent: only this page was filled in. The error text had paths, addresses and tokens taken out; please check it for anything private before you submit. -->`,
  ].join('\n');
}

const link = (title: string, body: string) =>
  `${NEW_ISSUE_URL}?template=bug_report.md&labels=bug&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;

/** The "new issue" link, at most MAX_REPORT_URL characters: a long error is shortened to fit. */
export function reportUrl(r: ReportInput): string {
  let error = redactForReport(r.error ?? '');
  let message = (r.message ?? '').trim();
  const make = () => link(reportTitle(r, error, message), reportBody(r, error, message));
  let url = make();
  // Encoding can triple a character's length; cut in proportion, at least 40 characters a step.
  // The error goes first, then the user's message.
  const cut = (text: string) => {
    const keep = Math.max(0, text.length - Math.max(40, Math.ceil((url.length - MAX_REPORT_URL) / 3)));
    return keep > 0 ? `${text.slice(0, keep).trimEnd()}…` : '';
  };
  while (url.length > MAX_REPORT_URL && error.length > 0) { error = cut(error); url = make(); }
  while (url.length > MAX_REPORT_URL && message.length > 0) { message = cut(message); url = make(); }
  return url;
}
