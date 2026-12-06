/**
 * Linking a document that is open in a tool to a cloud file, and keeping the two in sync.
 * This is the API a document tool (SheetVue, an editor) uses:
 *
 *   const binding: DocumentBinding = {
 *     name: 'Budget.xlsx',
 *     getContent: () => writeXlsx(currentWorkbook),            // bytes in the format of `name`
 *     applyContent: (bytes) => loadWorkbook(bytes),            // replace what is open
 *   };
 *   const link = await DocumentLink.fromCloud(binding, { account, remoteId });   // open a cloud file (loads it)
 *   const link = await DocumentLink.toCloud(binding, { account, parent, asGoogleSheet });   // put the open document in the cloud
 *   const link = await DocumentLink.attach(savedLinkId, binding);                 // after a restart
 *
 *   await link.sync();      // push, pull or merge; resolves to a SyncResult. state === 'conflict' needs a choice:
 *   await link.resolve('merge', { choices });   // or 'keep_local' | 'keep_remote' | 'save_copy'
 *
 *   <SyncChip link={link} />   // status, a sync button, last-synced time, pause, and the conflict dialog
 *
 * Sync is not live co-editing: changes made by other people arrive at the next sync.
 */
import { connectApi, b64ToBytes, type ConnectApi } from './client';
import { registerDocument } from './autosync';
import { useConnect } from './store';
import type { ConflictInfo, Resolution, SyncLink, SyncResult } from './types';

export interface DocumentBinding {
  /** File name of the document; its extension decides the format (.xlsx, .csv and .tsv merge cell by cell). */
  name: string;
  /** A stable id of the document inside the tool, stored on the link so it can be found again. */
  doc?: string;
  /** The document's current content, in the format of `name`. */
  getContent(): Promise<Uint8Array> | Uint8Array;
  /**
   * Replace the open document with `bytes` (after a pull, a merge, or keeping the cloud version).
   * Throw to refuse: the link then stays as it was and nothing is lost.
   */
  applyContent(bytes: Uint8Array, why: { reason: 'linked' | 'pulled' | 'merged' | 'kept_remote' | 'saved_copy' }): Promise<void> | void;
  /** Optional: receive the local version when the user chose "save mine as a copy". Defaults to a Save As dialog. */
  saveCopy?(bytes: Uint8Array, suggestedName: string): Promise<void> | void;
}

export interface LinkSnapshot {
  link: SyncLink;
  busy: boolean;
  /** Set while a conflict is waiting for a decision. */
  conflict: ConflictInfo | null;
  error: string | null;
}

export class DocumentLink {
  private listeners = new Set<() => void>();
  private snapshot: LinkSnapshot;
  private unregister: () => void;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(link: SyncLink, readonly binding: DocumentBinding, private api: ConnectApi) {
    this.snapshot = { link, busy: false, conflict: null, error: null };
    this.unregister = registerDocument(link.id, () => this.sync());
    useConnect.getState().setLink(link);
  }

  get id() { return this.snapshot.link.id; }
  getSnapshot = (): LinkSnapshot => this.snapshot;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };

  /** Open a cloud file into the tool: downloads it, hands it to `applyContent`, and links it. */
  static async fromCloud(binding: DocumentBinding, target: { account: string; remoteId: string; sheet?: string }, api: ConnectApi = connectApi): Promise<DocumentLink> {
    const r = await api.createLink({ account: target.account, local: { kind: 'app', name: binding.name, doc: binding.doc }, initial: 'pull', remote_id: target.remoteId, sheet: target.sheet });
    const link = new DocumentLink(r.link, binding, api);
    try { await link.finish(r); } catch (e) { await link.unlink().catch(() => undefined); throw e; }
    return link;
  }

  /** Put the open document in the cloud as a new file (or a new Google Sheet), or over an existing file with `replace`. */
  static async toCloud(binding: DocumentBinding, target: { account: string; parent?: string | null; name?: string; asGoogleSheet?: boolean; replace?: string }, api: ConnectApi = connectApi): Promise<DocumentLink> {
    const content = await binding.getContent();
    const r = await api.createLink({ account: target.account, local: { kind: 'app', name: binding.name, doc: binding.doc }, initial: 'push',
      parent: target.parent, name: target.name, as_gsheet: target.asGoogleSheet, remote_id: target.replace }, content);
    return new DocumentLink(r.link, binding, api);
  }

  /** Re-attach to a link made earlier (keep `link.id` with the document's saved state). */
  static async attach(linkId: string, binding: DocumentBinding, api: ConnectApi = connectApi): Promise<DocumentLink> {
    return new DocumentLink(await api.link(linkId), binding, api);
  }

  private set(patch: Partial<LinkSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    if (patch.link) useConnect.getState().setLink(patch.link);
    this.listeners.forEach((fn) => fn());
  }

  /** One operation at a time per document. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => {
      this.set({ busy: true, error: null });
      try { return await fn(); }
      catch (e) { this.set({ error: (e as Error).message }); throw e; }
      finally { this.set({ busy: false }); }
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Take a result from the backend: load new content into the tool and confirm it, hand over a copy, record the state. */
  private async finish(r: SyncResult): Promise<SyncResult> {
    if (r.copy_b64 && r.copy_name) {
      const bytes = b64ToBytes(r.copy_b64);
      if (this.binding.saveCopy) await this.binding.saveCopy(bytes, r.copy_name);
      else { const { saveFileAs } = await import('~/platform/files'); await saveFileAs(r.copy_name, bytes); }
    }
    let link = r.link;
    if (r.content_b64 !== undefined && r.pending) {
      const reason = (['linked', 'pulled', 'merged', 'kept_remote', 'saved_copy'] as const).find((x) => x === r.state) ?? 'pulled';
      await this.binding.applyContent(b64ToBytes(r.content_b64), { reason });
      // Only now does the backend treat this content as the document's: a failed load never counts as synced.
      link = await this.api.linkAck(link.id, r.pending);
    }
    this.set({ link, conflict: r.state === 'conflict' ? r.conflict ?? null : null });
    return { ...r, link };
  }

  /** Compare with the cloud without changing anything. */
  status(deep = false): Promise<SyncResult> {
    return this.run(async () => {
      const r = await this.api.linkStatus(this.id, await this.binding.getContent(), deep);
      this.set({ link: r.link });
      return r;
    });
  }

  /**
   * Sync now. Sends local changes, fetches cloud changes, and merges spreadsheets when different
   * cells changed on each side. When the result's state is 'conflict' nothing was changed on either side.
   */
  sync(direction: 'both' | 'pull' | 'push' = 'both'): Promise<SyncResult> {
    return this.run(async () => {
      let r = await this.api.linkSync(this.id, await this.binding.getContent(), direction);
      if (r.state === 'retry') r = await this.api.linkSync(this.id, await this.binding.getContent(), direction);
      return this.finish(r);
    });
  }

  /** Decide a conflict. For 'merge', `choices` maps each conflict id to 'local' or 'remote' (or pass `default`). */
  resolve(strategy: Resolution, opts: { choices?: Record<string, 'local' | 'remote'>; default?: 'local' | 'remote' } = {}): Promise<SyncResult> {
    return this.run(async () => this.finish(await this.api.linkResolve(this.id, strategy, {
      ...opts, remoteRevision: this.snapshot.conflict?.remote_revision, content: await this.binding.getContent(),
    })));
  }

  /** Pause or resume automatic sync, set the interval in seconds (0 turns it off; the minimum is 30), or sync on save. */
  async settings(s: { paused?: boolean; interval?: number; on_save?: boolean }): Promise<SyncLink> {
    const link = await this.api.linkSettings(this.id, s);
    this.set({ link });
    return link;
  }

  /** Tell the link the document was just saved; syncs when "sync on save" is on. */
  async saved(): Promise<SyncResult | null> {
    const { link } = this.snapshot;
    return link.auto.on_save && !link.paused ? this.sync() : null;
  }

  /** Remove the link. The open document and the cloud file both stay as they are. */
  async unlink(): Promise<void> {
    this.unregister();
    await this.api.linkDelete(this.id);
    useConnect.getState().removeLink(this.id);
  }

  /** Stop tracking (the tool closed the document). The link itself is kept for `attach`. */
  dispose() { this.unregister(); this.listeners.clear(); }
}

/** The link a tool made earlier for one of its documents, if any. */
export function findLinkForDocument(doc: string, links: SyncLink[] = useConnect.getState().links): SyncLink | undefined {
  return links.find((l) => l.local.kind === 'app' && l.local.doc === doc);
}

/** "3 minutes ago" for a last-synced time. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  if (s < 3600) return `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'} ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hour${Math.round(s / 3600) === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString();
}
