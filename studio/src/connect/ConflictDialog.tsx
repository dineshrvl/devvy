/** The choice a user makes when a document changed both here and in the cloud. Nothing is overwritten until they choose. */
import { useMemo, useState } from 'react';
import { Button, Icon } from '~/components/ui';
import { Modal, Note } from './mount';
import type { CellConflict, ConflictInfo, Resolution } from './types';

export interface ConflictChoice { strategy: Resolution; choices?: Record<string, 'local' | 'remote'> }

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'unknown time');
const side = (c: CellConflict, which: 'local' | 'remote' | 'base') => c[which]?.text ?? (which === 'base' ? '' : '(empty)');
const where = (c: CellConflict) => (c.kind === 'sheet' ? `Sheet "${c.sheet}"` : `${c.sheet} · ${c.cell}${c.kind === 'format' ? ' (format)' : ''}`);

export function ConflictDialog({ name, conflict, onClose }: { name: string; conflict: ConflictInfo; onClose: (choice: ConflictChoice | null) => void }) {
  const merge = conflict.can_merge ? conflict.merge : undefined;
  const [choices, setChoices] = useState<Record<string, 'local' | 'remote'>>({});
  const listed = merge?.conflicts ?? [];
  const hidden = (merge?.total ?? 0) - listed.length;
  const chosen = useMemo(() => listed.filter((c) => choices[c.id]).length, [listed, choices]);
  const all = (v: 'local' | 'remote') => setChoices(Object.fromEntries(listed.map((c) => [c.id, v])));
  const canMerge = !!merge && hidden === 0 && chosen === listed.length;

  return (
    <Modal title={`Conflict: ${name}`} onClose={() => onClose(null)} width="min(820px,94vw)"
      footer={<>
        <Button variant="ghost" onClick={() => onClose(null)}>Decide later</Button>
        <Button onClick={() => onClose({ strategy: 'save_copy' })}><Icon name="Copy" size={13} />Take cloud, save mine as a copy</Button>
        <Button onClick={() => onClose({ strategy: 'keep_remote' })}><Icon name="CloudDownload" size={13} />Keep cloud version</Button>
        <Button onClick={() => onClose({ strategy: 'keep_local' })}><Icon name="CloudUpload" size={13} />Keep my version</Button>
        {merge && <Button variant="primary" disabled={!canMerge} onClick={() => onClose({ strategy: 'merge', choices })}><Icon name="GitMerge" size={13} />Merge</Button>}
      </>}>
      <div className="space-y-3 p-4 text-xs">
        <p className="text-fg-muted">
          This document was changed here and in the cloud since the last sync. Nothing has been overwritten.
          The cloud copy ({conflict.remote_name}) was last changed {when(conflict.remote_modified)}
          {conflict.local_modified ? `; your copy ${when(conflict.local_modified)}` : ''}.
        </p>
        {conflict.stale && <Note tone="warn">The cloud file changed again while you were deciding. The list below is up to date.</Note>}
        {!merge && <Note>This kind of file cannot be merged. Keep one version, or take the cloud version and save yours as a separate copy.</Note>}
        {merge && (<>
          <Note>
            {merge.auto_local + merge.auto_remote} change{merge.auto_local + merge.auto_remote === 1 ? '' : 's'} to different cells merge on their own
            ({merge.auto_local} of yours, {merge.auto_remote} from the cloud). {merge.total} {merge.total === 1 ? 'place was' : 'places were'} changed on both sides:
            choose which to keep for each, then press Merge.
          </Note>
          {merge.warnings.map((w) => <Note key={w} tone="warn">{w}</Note>)}
          <div className="flex items-center gap-2">
            <Button onClick={() => all('local')}>Use mine for all</Button>
            <Button onClick={() => all('remote')}>Use cloud for all</Button>
            <span className="ml-auto text-fg-subtle">{chosen} of {listed.length} chosen</span>
          </div>
          <div className="overflow-hidden rounded-lg border border-line">
            <table className="w-full border-collapse text-left">
              <thead className="bg-raised text-2xs uppercase tracking-wide text-fg-subtle">
                <tr><th className="px-2 py-1.5 font-medium">Where</th><th className="px-2 py-1.5 font-medium">Was</th><th className="px-2 py-1.5 font-medium">Mine</th><th className="px-2 py-1.5 font-medium">Cloud</th></tr>
              </thead>
              <tbody>
                {listed.map((c) => (
                  <tr key={c.id} className="border-t border-line align-top" data-conflict={c.id}>
                    <td className="whitespace-nowrap px-2 py-1.5 font-mono text-fg-muted">{where(c)}</td>
                    <td className="max-w-[160px] truncate px-2 py-1.5 text-fg-subtle" title={side(c, 'base')}>{side(c, 'base')}</td>
                    {(['local', 'remote'] as const).map((s) => (
                      <td key={s} className="px-2 py-1">
                        <label className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 ${choices[c.id] === s ? 'border-accent/60 bg-accent/10' : 'border-transparent hover:bg-hover'}`}>
                          <input type="radio" name={c.id} aria-label={`${where(c)}: keep ${s === 'local' ? 'mine' : 'cloud'}`} checked={choices[c.id] === s} onChange={() => setChoices({ ...choices, [c.id]: s })} />
                          <span className="max-w-[200px] truncate font-mono" title={side(c, s)}>{side(c, s)}</span>
                        </label>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hidden > 0 && <Note tone="warn">{hidden} more conflicting cells are not listed. With this many, keep one version whole instead of merging cell by cell.</Note>}
        </>)}
        <p className="text-fg-subtle">Keep my version replaces the cloud copy (the provider keeps its own version history). Keep cloud version replaces what is open here; a backup of your version is kept with the app's data.</p>
      </div>
    </Modal>
  );
}

/** Save found that the cloud file had changed since it was opened. */
export function SaveConflictDialog({ name, modified, onClose }: { name: string; modified: string | null; onClose: (choice: 'overwrite' | 'copy' | null) => void }) {
  return (
    <Modal title={`${name} changed in the cloud`} onClose={() => onClose(null)} width="min(520px,94vw)"
      footer={<>
        <Button variant="ghost" onClick={() => onClose(null)}>Cancel</Button>
        <Button onClick={() => onClose('copy')}><Icon name="Copy" size={13} />Save mine as a copy</Button>
        <Button variant="danger" onClick={() => onClose('overwrite')}><Icon name="CloudUpload" size={13} />Replace the cloud version</Button>
      </>}>
      <div className="space-y-2 p-4 text-xs text-fg-muted">
        <p>Someone changed this file in the cloud ({when(modified)}) after you opened it. It was not saved, so nothing has been overwritten.</p>
        <p>Save yours as a separate copy next to it, or replace the cloud version with yours. To see the other changes first, cancel and open the file again.</p>
      </div>
    </Modal>
  );
}
