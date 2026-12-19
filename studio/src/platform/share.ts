/**
 * Share: links and messages for sharing a tool, Devvy itself, or a result (components/ShareDialog.tsx,
 * and the extension's "Devvy: Share…", extension/src/share.ts).
 *
 * Local-first and private: nothing is sent anywhere until the user picks a place to share it, and the
 * links carry no tracking parameters (no utm_*, no referrer ids). A result shared as a link travels in
 * the URL fragment (platform/shareLink.ts), which browsers never send to the server.
 *
 * Pure: no DOM, no vscode, no `~/` imports (only platform/publicServers.ts, which is pure too), so the
 * extension can import this file as it is.
 *
 * Share URL formats, checked against each platform's documentation on 2026-12-09:
 *  - WhatsApp  https://wa.me/?text=…                       (faq.whatsapp.com, "click to chat": verified)
 *  - Telegram  https://t.me/share/url?url=…&text=…         (core.telegram.org/widgets/share: verified)
 *  - X         https://x.com/intent/tweet?text=…&url=…     (docs.x.com web intent: verified; 280 characters)
 *  - Teams     https://teams.microsoft.com/share?href=…&msgText=…  (learn.microsoft.com documents the
 *              launcher's href and msgText, msgText at most 200 characters; the URL itself is the one the
 *              launcher opens, not documented as such)
 *  - LinkedIn  https://www.linkedin.com/sharing/share-offsite/?url=…  (the docs page shows only the plugin)
 *  - Reddit    https://www.reddit.com/submit?url=…&title=…  (no official page found)
 *  - Email     mailto:?subject=…&body=…                    (RFC 6068: percent-encoded, %20 for spaces)
 *  - Slack has no share URL (docs.slack.dev deep linking: slack://open opens the app, nothing pre-fills a
 *    message): the message is copied and Slack opened. Discord has none either: copied.
 */

import { SERVERS } from './publicServers';

/** The line's home page, and the web app result links open in ('' in the open-source line: no result links). */
export const SITE_URL = SERVERS.home;
export const APP_URL = SERVERS.webApp;

/** Text results up to this many bytes (UTF-8) go in the message itself. */
export const INLINE_LIMIT = 1536;
/** The longest share link (<web app>/open#d=…) offered: long links break in some apps. */
export const MAX_LINK = 8000;
/** The longest mailto: link: some mail apps cut longer ones. */
export const MAX_MAILTO = 2000;
/** The longest link opened for any other target. */
export const MAX_TARGET_URL = 8000;
/** X counts every link as 23 characters, and the post as at most 280. */
export const X_LIMIT = 280;
const X_LINK = 23;
/** Teams: the message before the link, at most 200 characters (learn.microsoft.com). */
export const TEAMS_MSG_LIMIT = 200;
/** Reddit titles: at most 300 characters. */
export const REDDIT_TITLE_LIMIT = 300;

const TOOL_ID = /^[a-z0-9][a-z0-9-]{0,119}$/;
const TEAM_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

/** The tool's page on the website: /tools/<id>/ (website/src/pages/model.ts toolPath). */
export function toolLink(toolId: string): string {
  if (!SERVERS.toolPages) return `${SITE_URL}/`;
  if (!TOOL_ID.test(toolId)) return `${SERVERS.toolPages}/`;
  return `${SERVERS.toolPages}/${toolId}/`;
}

/** Devvy's website, or the page of the user's team (/teams/<id>/) when My team is set. */
export function devvyLink(team?: string | null): string {
  return team && SERVERS.teamPages && TEAM_ID.test(team) ? `${SERVERS.teamPages}/${team}/` : `${SITE_URL}/`;
}

/** The editable message that goes with a tool's link. */
export const toolMessage = (toolName: string) => `I use Devvy's free, offline ${toolName}: it runs on my own device, nothing uploaded.`;
/** The editable message that goes with Devvy's link. */
export const devvyMessage = (teamName?: string | null) => teamName
  ? `Devvy has free, offline tools for ${teamName} teams: they run on your own device, nothing uploaded.`
  : 'Devvy: 900+ free developer and document tools that run offline on your own device. Nothing uploaded.';
/** The message for a result small enough to go in it. */
export const resultMessage = (toolName: string, text: string) => `A result from Devvy's ${toolName}:\n\n${text}`;
/** The message for a result shared as a link. */
export const resultLinkMessage = (toolName: string) => `Open this in Devvy's ${toolName}. It runs on your own device; the data is in the link itself, not on a server.`;

export const byteLength = (s: string): number => new TextEncoder().encode(s).length;
export const fitsInline = (text: string): boolean => byteLength(text) <= INLINE_LIMIT;

export type ShareTarget = 'whatsapp' | 'email' | 'slack' | 'teams' | 'discord' | 'telegram' | 'linkedin' | 'x' | 'reddit' | 'copy';

export interface ShareContent {
  /** The message, as the user left it. */
  text: string;
  /** The link to share (a tool page, Devvy, or a result link). */
  url: string;
  /** For email: the subject line. */
  subject?: string;
}

export type ShareAction =
  /** Open this link (an https share page, mailto: or slack:). */
  | { kind: 'open'; url: string }
  /** Put this on the clipboard; then open `open` if given (Slack's app). */
  | { kind: 'copy'; text: string; open?: string; toast: string }
  /** This target cannot take it (too long); `reason` says why. */
  | { kind: 'unavailable'; reason: string };

export const TARGETS: { id: ShareTarget; name: string; icon: string }[] = [
  { id: 'whatsapp', name: 'WhatsApp', icon: 'MessageCircle' },
  { id: 'email', name: 'Email', icon: 'Mail' },
  { id: 'slack', name: 'Slack', icon: 'Hash' },
  { id: 'teams', name: 'Teams', icon: 'Users' },
  { id: 'discord', name: 'Discord', icon: 'Gamepad2' },
  { id: 'telegram', name: 'Telegram', icon: 'Send' },
  { id: 'linkedin', name: 'LinkedIn', icon: 'BriefcaseBusiness' },
  { id: 'x', name: 'X', icon: 'AtSign' },
  { id: 'reddit', name: 'Reddit', icon: 'MessageSquareShare' },
  { id: 'copy', name: 'Copy link', icon: 'Link' },
];

/** Percent-encode for a query value: encodeURIComponent, which writes spaces as %20 (mailto needs that, not +). */
const enc = encodeURIComponent;

/** The message with the link at the end, unless the message already has it. */
export function withLink(text: string, url: string): string {
  const t = text.trim();
  if (!url || t.includes(url)) return t;
  return t ? `${t}\n${url}` : url;
}

/** The message without the link (for targets that take the link apart). */
const withoutLink = (text: string, url: string) => (url ? text.split(url).join('').trim() : text.trim());

/** Slack's mrkdwn: &, < and > escaped; the link as <url>. A code block stays a ``` block. */
export function slackMessage(text: string, url: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = esc(withoutLink(text, url));
  return url ? (body ? `${body}\n<${url}>` : `<${url}>`) : body;
}

/** Discord's markdown: the message, then the link in <> so it does not unfurl a large card. */
export function discordMessage(text: string, url: string): string {
  const body = withoutLink(text, url);
  return url ? (body ? `${body}\n<${url}>` : `<${url}>`) : body;
}

/** X's length: links count as 23 characters each. */
export function xLength(text: string, url: string): number {
  const noLinks = text.replace(/https?:\/\/\S+/g, () => 'x'.repeat(X_LINK));
  return [...noLinks].length + (url ? 1 + X_LINK : 0);
}

const tooLong = (where: string, limit: string): ShareAction => ({ kind: 'unavailable', reason: `Too long for ${where} (${limit}). Shorten the message, or copy it instead.` });
const capped = (url: string, max = MAX_TARGET_URL): ShareAction => (url.length > max ? { kind: 'unavailable', reason: `The link would be ${url.length.toLocaleString('en-GB')} characters, more than this app takes. Copy the message instead.` } : { kind: 'open', url });

/** What sharing `c` to `target` does: a link to open, or text to copy. Plain links, no tracking parameters. */
export function shareAction(target: ShareTarget, c: ShareContent): ShareAction {
  const { url } = c;
  const text = c.text.trim();
  switch (target) {
    case 'whatsapp': return capped(`https://wa.me/?text=${enc(withLink(text, url))}`);
    case 'email': {
      const subject = (c.subject ?? firstLine(text)).slice(0, 200);
      return capped(`mailto:?subject=${enc(subject)}&body=${enc(withLink(text, url))}`, MAX_MAILTO);
    }
    case 'telegram': {
      const rest = withoutLink(text, url);
      return capped(`https://t.me/share/url?url=${enc(url)}${rest ? `&text=${enc(rest)}` : ''}`);
    }
    case 'teams': {
      const rest = withoutLink(text, url);
      if ([...rest].length > TEAMS_MSG_LIMIT) return tooLong('Teams', `${TEAMS_MSG_LIMIT} characters before the link`);
      return capped(`https://teams.microsoft.com/share?href=${enc(url)}${rest ? `&msgText=${enc(rest)}` : ''}`);
    }
    case 'linkedin': return capped(`https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`);
    case 'x': {
      const rest = withoutLink(text, url);
      if (xLength(rest, url) > X_LIMIT) return tooLong('X', `${X_LIMIT} characters, a link counts as ${X_LINK}`);
      return capped(`https://x.com/intent/tweet?text=${enc(rest)}&url=${enc(url)}`);
    }
    case 'reddit': {
      const title = firstLine(withoutLink(text, url)) || 'Devvy';
      if ([...title].length > REDDIT_TITLE_LIMIT) return tooLong('a Reddit title', `${REDDIT_TITLE_LIMIT} characters`);
      return capped(`https://www.reddit.com/submit?url=${enc(url)}&title=${enc(title)}`);
    }
    case 'slack': return { kind: 'copy', text: slackMessage(text, url), open: 'slack://open', toast: 'Copied — paste in Slack' };
    case 'discord': return { kind: 'copy', text: discordMessage(text, url), toast: 'Copied — paste in Discord' };
    case 'copy': return { kind: 'copy', text: url || text, toast: url ? 'Link copied' : 'Copied' };
  }
}

function firstLine(text: string): string {
  return (text.split('\n').find((l) => l.trim()) ?? '').trim();
}

/** The https hosts a share may open (the extension's host bridge allows these alone, appHost.ts 'openShare'). */
export const SHARE_HOSTS: ReadonlySet<string> = new Set([
  'wa.me', 'teams.microsoft.com', 't.me', 'www.linkedin.com', 'x.com', 'www.reddit.com', ...SERVERS.shareHosts,
]);

/** True for a link a share may open: https on SHARE_HOSTS (no user, no port), mailto:, or slack://open. */
export function isAllowedShareUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length > MAX_TARGET_URL || /[\s\u0000-\u001f]/.test(raw.replace(/%[0-9a-f]{2}/gi, ''))) return false;
  if (raw === 'slack://open') return true;
  if (/^mailto:/i.test(raw)) return raw.length <= MAX_MAILTO && !/^mailto:[^?]*[<>"]/i.test(raw);
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port && SHARE_HOSTS.has(u.hostname);
}
