/**
 * Forms the app sends to the Devvy licence server (backend/licensing) when the user presses Send:
 * "Request a tool", email updates about new tools, and the teams waitlist. Nothing here runs on
 * its own: every call is the direct result of a submit button.
 *
 * The server answers CORS for any origin on these paths only (licensing/app.py OPEN_FORM_PATHS), so
 * the VS Code webview, the desktop app and the web app can all post to it. The webview's CSP already
 * allows the licence server (extension/src/html.ts DIRECT_HOSTS).
 *
 * The open-source line has no such server (platform/publicServers.ts): FORMS_HERE is false, the
 * forms are not shown, and "Request a tool" opens a prefilled GitHub issue instead.
 */
import { HOSTED } from './hosted';
import { inHost } from './host';
import { isDesktop } from './files';
import { SERVERS } from './servers';

export const LICENSING_API = SERVERS.licenceApi;
/** False in the open-source line: there is no server to send a form to. */
export const FORMS_HERE = !!LICENSING_API;
export const SUPPORT_EMAIL = SERVERS.supportEmail;
export const DISCORD_URL = 'https://discord.gg/N4AWwxfkE';

export type AppSource = 'vscode' | 'desktop' | 'web';
/** Which app sent a form: the VS Code extension, the desktop app, or the web app. */
export function appSource(): AppSource {
  if (inHost()) return 'vscode';
  if (isDesktop()) return 'desktop';
  return HOSTED ? 'web' : 'desktop';
}

/** POST a form. Throws an Error with the server's message (or a plain one) when it is not accepted. */
export async function postForm(path: 'requests' | 'updates/subscribe' | 'contact', body: Record<string, unknown>): Promise<void> {
  if (!FORMS_HERE) throw new Error('This build of Devvy sends no forms.');
  let r: Response;
  try {
    r = await fetch(`${LICENSING_API}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Could not reach ${SERVERS.formsName}. Check the connection and try again.`);
  }
  if (!r.ok) {
    const d = await r.json().catch(() => ({})) as { detail?: unknown };
    throw new Error(typeof d.detail === 'string' ? d.detail : 'It was not accepted. Please check the fields and try again.');
  }
}

/** The same tool request as an email, for when the server cannot be reached. */
export function requestMailto(tool: string, detail: string, plan: string, email = ''): string {
  const body = [`Tool: ${tool}`, `Plan: ${plan}`, ...(email ? [`Reply to: ${email}`] : []), '', 'What it should do:', detail].join('\n');
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Tool request: ${tool}`)}&body=${encodeURIComponent(body)}`;
}
