// Forms the extension sends to the Devvy licence server (backend/licensing) when the user submits
// them: "Request a tool" and email updates. Nothing here runs on its own. Pure: no vscode import.
//
// The open-source line has no such server (publicServers.ts): FORMS_HERE is false, nothing is posted,
// and "Request a tool" opens a prefilled GitHub issue instead (extension.ts).
import { SERVERS } from './publicServers';

export const LICENSING_API = SERVERS.licenceApi;
/** False in the open-source line: there is no server to send a form to. */
export const FORMS_HERE = !!LICENSING_API;
export const SUPPORT_EMAIL = SERVERS.supportEmail;

export interface ToolRequestBody {
  tool: string; detail: string; email: string | null; notify: boolean; plan: string; source: 'vscode'; elapsed_ms: number;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const looksLikeEmail = (s: string): boolean => EMAIL.test(s.trim());

/** What a tool request sends: exactly the text the user typed, their plan, and that it came from VS Code. */
export function toolRequestBody(tool: string, detail: string, email: string, plan: string, elapsedMs: number): ToolRequestBody {
  const e = email.trim();
  return {
    tool: tool.trim().slice(0, 120), detail: detail.trim().slice(0, 1500),
    email: e && looksLikeEmail(e) ? e : null, notify: !!(e && looksLikeEmail(e)),
    plan, source: 'vscode', elapsed_ms: Math.max(1500, elapsedMs),
  };
}

/** The same request as an email, for when the server cannot be reached. */
export function toolRequestMailto(b: ToolRequestBody): string {
  const text = [`Tool: ${b.tool}`, `Plan: ${b.plan}`, ...(b.email ? [`Reply to: ${b.email}`] : []), '', 'What it should do:', b.detail].join('\n');
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Tool request: ${b.tool}`)}&body=${encodeURIComponent(text)}`;
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** POST a form. Throws an Error with the server's message (or a plain one) when it is not accepted. */
export async function postForm(path: 'requests' | 'updates/subscribe' | 'contact', body: object, fetchImpl: Fetch = fetch as unknown as Fetch): Promise<void> {
  if (!FORMS_HERE) throw new Error('This build of Devvy sends no forms.');
  let r;
  try {
    r = await fetchImpl(`${LICENSING_API}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error(`Could not reach ${SERVERS.formsName}.`);
  }
  if (!r.ok) {
    const d = await r.json().catch(() => ({})) as { detail?: unknown };
    throw new Error(typeof d.detail === 'string' ? d.detail : `The server did not accept it (${r.status}).`);
  }
}
