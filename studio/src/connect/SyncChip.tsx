/** Status chip and sync button for a linked document. Drop it into a tool's header. */
import { useSyncExternalStore } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { toast } from 'sonner';
import { Button, Icon, Select, Switch } from '~/components/ui';
import { cn } from '~/lib/util';
import { ConflictDialog, type ConflictChoice } from './ConflictDialog';
import { ago, type DocumentLink } from './link';
import { openDialog } from './mount';
import { PROVIDER_LABEL, STATE_LABEL, type SyncResult, type SyncState } from './types';
import { askConfirm } from '~/components/ask';

const TONE: Record<SyncState, string> = {
  in_sync: 'text-ok', new: 'text-fg-muted', local_changes: 'text-info', remote_changes: 'text-info', conflict: 'text-warn',
  reconnect: 'text-danger', remote_missing: 'text-danger', local_missing: 'text-danger', error: 'text-danger',
};
const ICON: Record<SyncState, string> = {
  in_sync: 'CloudCheck', new: 'Cloud', local_changes: 'CloudUpload', remote_changes: 'CloudDownload', conflict: 'TriangleAlert',
  reconnect: 'CloudOff', remote_missing: 'CloudOff', local_missing: 'FileX', error: 'CloudAlert',
};
const INTERVALS = [{ value: '0', label: 'Off' }, { value: '60', label: 'Every minute' }, { value: '300', label: 'Every 5 minutes' }, { value: '900', label: 'Every 15 minutes' }, { value: '3600', label: 'Every hour' }];
const DONE: Partial<Record<SyncResult['state'], string>> = {
  pushed: 'Sent your changes to the cloud', pulled: 'Fetched changes from the cloud', merged: 'Merged your changes with the cloud', in_sync: 'Already in sync',
  kept_local: 'The cloud version was replaced with yours', kept_remote: 'Took the cloud version', saved_copy: 'Took the cloud version and saved yours as a copy',
};

/** Sync a linked document and walk the user through a conflict if there is one. Returns the final result. */
export async function syncWithDialog(link: DocumentLink): Promise<SyncResult> {
  let r = await link.sync();
  while (r.state === 'conflict' && r.conflict) {
    const choice = await openDialog<ConflictChoice | null>((close) => <ConflictDialog name={r.link.local.name} conflict={r.conflict!} onClose={close} />);
    if (!choice) return r;
    r = await link.resolve(choice.strategy, { choices: choice.choices });
  }
  return r;
}

export function SyncChip({ link, className }: { link: DocumentLink; className?: string }) {
  const snap = useSyncExternalStore(link.subscribe, link.getSnapshot);
  const l = snap.link;
  const state = l.state;
  const run = async () => {
    try {
      const r = await syncWithDialog(link);
      if (DONE[r.state]) toast.success(DONE[r.state]!);
      else if (r.state !== 'conflict' && r.message) toast.error(r.message);
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <span className={cn('inline-flex items-center gap-1', className)} data-sync-state={state}>
      <Popover.Root>
        <Popover.Trigger asChild>
          <button type="button" className={cn('inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-raised px-2 text-xs hover:bg-hover', TONE[state])}
            aria-label={`Cloud sync: ${STATE_LABEL[state]}`}>
            <Icon name={snap.busy ? 'RefreshCw' : ICON[state]} size={13} className={snap.busy ? 'animate-spin' : undefined} />
            <span>{snap.busy ? 'Syncing' : STATE_LABEL[state]}</span>
            {l.paused && <span className="text-fg-subtle">· paused</span>}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={6} className="z-[75] w-[300px] space-y-3 rounded-xl bg-raised p-3 text-xs text-fg shadow-pop">
            <div>
              <div className="font-medium">{l.remote_name}</div>
              <div className="text-fg-subtle">{PROVIDER_LABEL[l.provider]}{l.mode === 'gsheet' ? ' · Google Sheet' : ''} · last synced {ago(l.last_synced)}</div>
            </div>
            {(snap.error || l.last_error) && <div className="text-danger">{snap.error || l.last_error}</div>}
            <div className="flex items-center justify-between gap-2"><span>Sync automatically</span>
              <Select className="w-[150px]" value={String(l.auto.interval)} onChange={(v) => void link.settings({ interval: Number(v) })}
                choices={INTERVALS.some((i) => i.value === String(l.auto.interval)) ? INTERVALS : [...INTERVALS, { value: String(l.auto.interval), label: `Every ${l.auto.interval} s` }]} /></div>
            <div className="flex items-center justify-between"><span>Sync when I save</span><Switch checked={l.auto.on_save} onChange={(v) => void link.settings({ on_save: v })} /></div>
            <div className="flex items-center justify-between"><span>Pause automatic sync</span><Switch checked={l.paused} onChange={(v) => void link.settings({ paused: v })} /></div>
            <p className="text-fg-subtle">Sync is not live co-editing: other people's changes appear here at the next sync.</p>
            <div className="flex flex-wrap gap-1.5">
              {l.remote_url && <Button onClick={() => window.open(l.remote_url!, '_blank', 'noopener,noreferrer')}><Icon name="ExternalLink" size={13} />Open in browser</Button>}
              <Button variant="danger" onClick={() => { void askConfirm({ title: 'Stop syncing this document?', body: 'The document and the cloud file both stay as they are.', confirmLabel: 'Stop syncing' }).then((ok) => { if (ok) void link.unlink().then(() => toast.success('Link removed')); }); }}>
                <Icon name="Unlink" size={13} />Unlink</Button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Button onClick={() => void run()} disabled={snap.busy} aria-label="Sync now"><Icon name="RefreshCw" size={13} />Sync</Button>
    </span>
  );
}
