/**
 * A host a preview frame was blocked from loading (lib/frameHtml.ts reports it). The app offers to
 * add it to devvy.previewHosts, which the editor extension builds the webview's content policy
 * from (extension/src/html.ts, previewHosts.ts). The editor's validation of what it accepts is
 * mirrored here so the app only offers hosts the setting can actually hold.
 */

/** What the blocked resource was for, from the violated policy directive. */
export interface BlockedResource {
  /** The origin to allow, as devvy.previewHosts stores it (https, or http on this computer). */
  host: string;
  kind: 'script' | 'style' | 'font' | 'media' | 'connect';
}

const KINDS: [RegExp, BlockedResource['kind']][] = [
  [/^script-src/, 'script'],
  [/^style-src/, 'style'],
  [/^font-src/, 'font'],
  [/^media-src/, 'media'],
  [/^connect-src/, 'connect'],
];

/** The origin a setting entry or blocked URL names: https anywhere, http only on this computer. */
function allowableHost(url: URL): string | undefined {
  if (url.username || url.password) return undefined;
  if (!url.hostname || url.hostname.includes('*')) return undefined;
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return undefined;
  return url.origin;
}

/** A `__devvyCspBlocked` message from a preview frame, if it names a host the setting can allow. */
export function blockedResource(data: unknown): BlockedResource | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const m = data as { __devvyCspBlocked?: unknown; uri?: unknown; directive?: unknown };
  if (m.__devvyCspBlocked !== true || typeof m.uri !== 'string' || typeof m.directive !== 'string') return undefined;
  const directive = m.directive;
  const kind = KINDS.find(([re]) => re.test(directive))?.[1];
  if (!kind) return undefined;
  let url: URL;
  try {
    url = new URL(m.uri);
    // A blocked WebSocket is allowed by its http(s) origin: connect-src gets the ws(s) partner too.
    if (url.protocol === 'wss:') url = new URL(url.href.replace(/^wss:/, 'https:'));
    else if (url.protocol === 'ws:') url = new URL(url.href.replace(/^ws:/, 'http:'));
  } catch { return undefined; }
  const host = allowableHost(url);
  return host ? { host, kind } : undefined;
}
