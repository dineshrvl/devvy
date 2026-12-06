/**
 * Automatic sync: links with an interval are synced on a timer, and links with "on save" are
 * synced when their document is saved. Conflicts are never resolved automatically; they are
 * reported and wait for the user.
 */
import { toast } from 'sonner';
import { connectApi } from './client';
import { useConnect } from './store';
import type { SyncLink, SyncResult } from './types';

type DocSync = () => Promise<SyncResult>;
/** Documents open in the app sync through their owner, which holds the content. */
const documents = new Map<string, DocSync>();
const lastRun = new Map<string, number>();
const reported = new Map<string, string>();
const running = new Set<string>();
let timer: ReturnType<typeof setInterval> | null = null;

export function registerDocument(linkId: string, sync: DocSync): () => void {
  documents.set(linkId, sync);
  return () => { if (documents.get(linkId) === sync) documents.delete(linkId); };
}

/** Links whose interval has elapsed. A link held by the app is due only while its document is open. */
export function dueLinks(links: SyncLink[], now: number, last: Map<string, number> = lastRun, open: { has(id: string): boolean } = documents): SyncLink[] {
  return links.filter((l) => {
    if (l.paused || !(l.auto?.interval > 0)) return false;
    if (l.local.kind === 'app' && !open.has(l.id)) return false;
    if (l.state === 'conflict' || l.state === 'reconnect' || l.state === 'remote_missing' || l.state === 'local_missing') return false;
    const since = last.get(l.id) ?? (l.last_checked ? Date.parse(l.last_checked) : 0);
    return now - since >= l.auto.interval * 1000;
  });
}

function report(r: SyncResult) {
  const key = `${r.state}:${r.link.last_checked ?? ''}`;
  const name = r.link.local.name;
  if (r.state === 'conflict' && reported.get(r.link.id) !== 'conflict') toast.warning(`${name}: changed here and in the cloud. Open its sync menu to choose what to keep.`);
  else if ((r.state === 'reconnect' || r.state === 'remote_missing' || r.state === 'local_missing') && reported.get(r.link.id) !== r.state) toast.error(`${name}: ${r.message}`);
  reported.set(r.link.id, r.state === 'conflict' || r.state === 'reconnect' || r.state === 'remote_missing' || r.state === 'local_missing' ? r.state : key);
}

/** Sync one link now (used by the timer and by save hooks). Resolves to null when it could not run. */
export async function runLink(link: SyncLink, api = connectApi, now = Date.now()): Promise<SyncResult | null> {
  if (running.has(link.id)) return null;
  running.add(link.id);
  lastRun.set(link.id, now);
  try {
    const doc = documents.get(link.id);
    if (link.local.kind === 'app' && !doc) return null;
    const r = doc ? await doc() : await api.linkSync(link.id);
    useConnect.getState().setLink(r.link);
    report(r);
    return r;
  } catch {
    return null;      // offline or the backend is down: try again at the next interval
  } finally {
    running.delete(link.id);
  }
}

export async function tick(now = Date.now(), api = connectApi): Promise<number> {
  const due = dueLinks(useConnect.getState().links, now);
  for (const link of due) await runLink(link, api, now);
  return due.length;
}

/** Call after a linked document was saved. Syncs it if the link has "sync on save" turned on. */
export async function notifySaved(linkId: string, api = connectApi): Promise<SyncResult | null> {
  const link = useConnect.getState().links.find((l) => l.id === linkId);
  if (!link || link.paused || !link.auto?.on_save) return null;
  return runLink(link, api);
}

export function startAutoSync(tickMs = 15_000): () => void {
  if (!timer) timer = setInterval(() => { void tick(); }, tickMs);
  return stopAutoSync;
}
export function stopAutoSync() { if (timer) { clearInterval(timer); timer = null; } }

/** Load the links once at start-up and run the timer if there is anything to sync. */
export async function bootAutoSync() {
  await useConnect.getState().refreshLinks();
  if (useConnect.getState().links.length) startAutoSync();
  useConnect.subscribe((s) => { if (s.links.length) startAutoSync(); });
}

export function _resetAutoSync() { documents.clear(); lastRun.clear(); reported.clear(); running.clear(); stopAutoSync(); }
