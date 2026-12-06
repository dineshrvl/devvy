/** Sync links whose local side is a file on disk (desktop app). The backend reads and writes the file itself. */
import { connectApi, type ConnectApi } from './client';
import { useConnect } from './store';
import type { ConflictInfo, LinkSpec, Resolution, SyncLink, SyncResult } from './types';

export type AskConflict = (name: string, conflict: ConflictInfo) => Promise<{ strategy: Resolution; choices?: Record<string, 'local' | 'remote'> } | null>;

/** Sync a file link now. On a conflict the user is asked (nothing is overwritten until they choose); cancelling leaves the conflict in place. */
export async function syncFileLink(link: SyncLink, opts: { api?: ConnectApi; ask?: AskConflict; direction?: 'both' | 'pull' | 'push' } = {}): Promise<SyncResult> {
  const api = opts.api ?? connectApi;
  let r = await api.linkSync(link.id, undefined, opts.direction ?? 'both');
  if (r.state === 'retry') r = await api.linkSync(link.id, undefined, opts.direction ?? 'both');
  for (let round = 0; r.state === 'conflict' && r.conflict && round < 5; round++) {
    const ask = opts.ask ?? (await import('./dialogs')).askConflict;
    const choice = await ask(r.link.local.name, r.conflict);
    if (!choice) break;
    r = await api.linkResolve(link.id, choice.strategy, { choices: choice.choices, remoteRevision: r.conflict.remote_revision });
  }
  useConnect.getState().setLink(r.link);
  return r;
}

/** Link a file on disk to a cloud file (or upload it as a new one). */
export async function createFileLink(spec: LinkSpec, api: ConnectApi = connectApi): Promise<SyncResult> {
  const r = await api.createLink(spec);
  useConnect.getState().setLink(r.link);
  return r;
}

export const OUTCOME: Partial<Record<SyncResult['state'], string>> = {
  linked: 'Linked', pushed: 'Sent local changes to the cloud', pulled: 'Fetched changes from the cloud', merged: 'Merged local and cloud changes', in_sync: 'Already in sync',
  kept_local: 'The cloud version was replaced with the local one', kept_remote: 'Took the cloud version', saved_copy: 'Took the cloud version and saved the local one as a copy',
  conflict: 'Conflict: nothing was changed', retry: 'The cloud file changed while syncing. Sync again.',
};
