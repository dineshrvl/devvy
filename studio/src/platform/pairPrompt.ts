/**
 * The desktop app's side of pairing (backend/pairing.py): when a website asks to use Devvy on this
 * computer, ask the user with a native dialog that shows the website and the code the page shows.
 * Nothing is allowed without the user's click. The VS Code extension does the same with a VS Code
 * notification (extension/src/pairPrompt.ts) when the desktop app is not running.
 *
 * Also: the list of connected websites, for Settings (desktop app and VS Code).
 */
import { backendUrl } from './api';

export interface PairRequest { id: string; code: string; origin: string; label: string; created: number }
export interface PairedSite { id: string; origin: string; label: string; created: number; last_used: number }

/** The question, in the words both prompts use. */
export function promptText(r: Pick<PairRequest, 'origin' | 'code' | 'label'>): { title: string; message: string } {
  const host = r.origin.replace(/^https?:\/\//, '');
  return {
    title: `${host} wants to use Devvy on this computer`,
    message: `${host} wants to use Devvy on this computer: run requests, gRPC, SSH, Docker, scripts and heavy tools from this computer, with your saved connections.\n\n`
      + `Website: ${r.origin}\nBrowser: ${r.label}\nCode: ${r.code}\n\n`
      + 'Allow only if the website shows the same code and you just asked for this. You can disconnect it at any time in Settings.',
  };
}

export interface PrompterDeps {
  fetch: typeof fetch;
  base: () => string;
  /** Show the question; true for Allow. */
  ask: (r: PairRequest) => Promise<boolean>;
  owner: 'desktop' | 'vscode';
  sleep?: (ms: number) => Promise<void>;
}

/** One round: wait (long poll) for requests and answer each. Returns how many were answered. */
export async function promptOnce(d: PrompterDeps, asked: Set<string>, waitS = 25): Promise<number> {
  const r = await d.fetch(`${d.base()}/api/pair/admin/pending?owner=${d.owner}&wait=${waitS}`);
  if (!r.ok) throw new Error(`pending: ${r.status}`);
  const { requests } = (await r.json()) as { requests: PairRequest[] };
  let n = 0;
  for (const req of requests ?? []) {
    if (asked.has(req.id)) continue;
    asked.add(req.id);
    let allow = false;
    try { allow = await d.ask(req); } catch { allow = false; }
    await d.fetch(`${d.base()}/api/pair/admin/decide`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: req.id, allow }),
    }).catch(() => undefined);
    n++;
  }
  return n;
}

/** Keep answering for the life of the app. A failed round waits a little (engine restarting). */
export async function runPrompter(d: PrompterDeps, stop: { stopped: boolean } = { stopped: false }): Promise<void> {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)));
  const asked = new Set<string>();
  while (!stop.stopped) {
    try { await promptOnce(d, asked); } catch { await sleep(5000); }
  }
}

async function nativeAsk(r: PairRequest): Promise<boolean> {
  const { title, message } = promptText(r);
  try {
    // The window may be hidden in the tray: bring it forward so the question is seen.
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const w = getCurrentWindow();
    await w.show().catch(() => undefined);
    await w.unminimize().catch(() => undefined);
    await w.setFocus().catch(() => undefined);
  } catch { /* no window API: the dialog still shows */ }
  const { ask } = await import('@tauri-apps/plugin-dialog');
  return ask(message, { title, kind: 'warning', okLabel: 'Allow', cancelLabel: 'Deny' });
}

let started = false;
/** In the desktop app: answer pairing requests with a native dialog. */
export function startDesktopPrompter(): void {
  if (started) return;
  started = true;
  void runPrompter({ fetch: (i, n) => fetch(i, n), base: backendUrl, ask: nativeAsk, owner: 'desktop' });
}

/** Connected websites, for Settings (needs the engine key: desktop app and VS Code only). */
export async function listPaired(): Promise<PairedSite[]> {
  const r = await fetch(`${backendUrl()}/api/pair/admin/tokens`);
  if (!r.ok) throw new Error(r.status === 404 ? 'This engine is older than website connections. Restart it to update.' : `${r.status} ${r.statusText}`);
  return ((await r.json()) as { tokens: PairedSite[] }).tokens;
}

export async function revokePaired(id: string): Promise<void> {
  const r = await fetch(`${backendUrl()}/api/pair/admin/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!r.ok && r.status !== 404) throw new Error(`${r.status} ${r.statusText}`);
}
