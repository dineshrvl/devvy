/**
 * VS Code's side of pairing (backend/pairing.py, docs/guide/web-app-local.md): when a website asks
 * to use Devvy on this computer and the desktop app is not running, ask the user with a modal
 * VS Code notification that shows the website and the code the page shows. Nothing is allowed
 * without the user's click. The engine prefers the desktop app's prompt when both are running.
 *
 * This file does not import vscode: the extension passes in how to ask (extension.ts), so the
 * prompt path is unit-tested on its own.
 */
import { engineFetch } from './engineUtil';
import { SERVERS } from './publicServers';

export interface PairRequest { id: string; code: string; origin: string; label: string; created: number }
export interface PairedSite { id: string; origin: string; label: string; created: number; last_used: number }
export interface Conn { url: string; key?: string }

export function promptText(r: Pick<PairRequest, 'origin' | 'code' | 'label'>): string {
  const host = r.origin.replace(/^https?:\/\//, '');
  return `${host} wants to use Devvy on this computer: run requests, gRPC, SSH, Docker, scripts and heavy tools from this computer, with your saved connections.`
    + ` Website: ${r.origin} (${r.label}). Code: ${r.code}. Allow only if the website shows the same code and you just asked for this.`;
}

export interface PrompterDeps {
  /** The engine in use now, or undefined (then nothing is asked: the engine refuses requests itself). */
  conn: () => Conn | undefined;
  /** Show the question; resolves to 'Allow', 'Deny' or undefined (dismissed: Deny). */
  ask: (message: string, req: PairRequest) => Thenable<string | undefined> | Promise<string | undefined>;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

/** One long-poll round: answer each new request. Returns how many were answered. */
export async function promptOnce(d: PrompterDeps, asked: Set<string>, waitS = 25): Promise<number> {
  const c = d.conn();
  if (!c?.key) { await (d.sleep ?? defaultSleep)(5000); return 0; }
  const r = await engineFetch(`${c.url}/api/pair/admin/pending?owner=vscode&wait=${waitS}`, c.key, {}, d.fetch);
  if (!r.ok) throw new Error(`pending: ${r.status}`);
  const { requests } = (await r.json()) as { requests?: PairRequest[] };
  let n = 0;
  for (const req of requests ?? []) {
    if (asked.has(req.id)) continue;
    asked.add(req.id);
    let pick: string | undefined;
    try { pick = await d.ask(promptText(req), req); } catch { pick = undefined; }
    const allow = pick === 'Allow';
    d.log?.(`website ${req.origin} asked to connect: ${allow ? 'allowed' : 'denied'}`);
    await engineFetch(`${c.url}/api/pair/admin/decide`, c.key, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: req.id, allow }),
    }, d.fetch).catch(() => undefined);
    n++;
  }
  return n;
}

const defaultSleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

/** Keep answering until stopped. A failed round (engine restarting, older engine) waits a little. */
export function startPrompter(d: PrompterDeps): { dispose(): void } {
  const stop = { stopped: false };
  const asked = new Set<string>();
  void (async () => {
    while (!stop.stopped) {
      try { await promptOnce(d, asked); } catch { await (d.sleep ?? defaultSleep)(10_000); }
    }
  })();
  return { dispose() { stop.stopped = true; } };
}

/** Connected websites, for the "Connected websites" command. */
export async function listPaired(c: Conn, f?: typeof fetch): Promise<PairedSite[]> {
  const r = await engineFetch(`${c.url}/api/pair/admin/tokens`, c.key, {}, f);
  if (!r.ok) throw new Error(r.status === 404 ? 'This engine is older than website connections: restart it.' : `${r.status} ${r.statusText}`);
  return ((await r.json()) as { tokens: PairedSite[] }).tokens;
}

export async function revokePaired(c: Conn, id: string, f?: typeof fetch): Promise<void> {
  const r = await engineFetch(`${c.url}/api/pair/admin/tokens/${encodeURIComponent(id)}`, c.key, { method: 'DELETE' }, f);
  if (!r.ok && r.status !== 404) throw new Error(`${r.status} ${r.statusText}`);
}

/**
 * Can the Devvy web app find this engine? Reads engine.json's pair_port (backend/engine.py): a
 * number when the engine listens on a discovery port (47700-47702), null when every one of them
 * was taken (or pairing is off), missing for an engine older than website pairing. Returns a
 * sentence for the log and the Connected Websites command, or undefined when all is well.
 */
export function pairPortProblem(engineJson: string | undefined): string | undefined {
  let j: Record<string, unknown>;
  try { j = JSON.parse(engineJson ?? ''); } catch { return undefined; }
  if (!j || typeof j !== 'object') return undefined;
  if (typeof j.pair_port === 'number') return undefined;
  // The open-source line has no web app to connect (publicServers.ts): nothing to report.
  if (!SERVERS.webApp) return undefined;
  if (!('pair_port' in j)) return `This Devvy engine is older than website connections, so ${SERVERS.webAppName} cannot find it. Restart the engine to update it (Devvy: Restart the engine).`;
  return 'The Devvy web app cannot find this engine: ports 47700-47702 on 127.0.0.1 are in use by other programs (or website connections are turned off with DEVVY_PAIR=0). Close the program using them and restart the engine.';
}
