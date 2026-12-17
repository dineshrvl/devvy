import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Icon, IconButton } from '@/kit';
import { ConfirmDialog } from '@/lib/docfile';
import { hostConfig, inHost, request as hostRequest } from '~/platform/host';
import {
  activeSync, exportZip, folderSupport, holdsCollection, importZip, ioFor, linkFolder, loadLink, pickFolder, resumeLink, unlinkFolder,
} from './rest-folder';
import { describeProblems } from './rest-files';

/**
 * The collection's folder of files (docs/guide/git-collections.md): open one, save the collection
 * to one, see which one is linked, or (in the web app) move the same files as a .zip.
 */
export default function RestFolderMenu({ collection }) {
  const support = folderSupport();
  const [open, setOpen] = useState(false);
  const [, setTick] = useState(0);
  const [asking, setAsking] = useState(null);
  const zipInput = useRef(null);
  const refresh = () => setTick((n) => n + 1);

  // Ask the user, as a promise (conflicts come from the sync while the screen is open).
  const ask = (q) => new Promise((resolve) => setAsking({ ...q, resolve }));
  const events = {
    conflict: () => ask({
      title: 'The collection folder changed on disk',
      body: 'Its files changed (a git pull, a branch switch, an edit elsewhere) while the app has changes not written yet. Load the files and drop the app\'s changes, or keep the app\'s version and write it over the files?',
      confirm: 'Load the files', other: 'Keep mine', answers: ['disk', 'mine'],
    }),
    notice: (kind, text) => (kind === 'error' ? toast.error(text, { duration: 9000 }) : kind === 'warning' ? toast.warning(text, { duration: 7000 }) : toast.success(text)),
    changed: refresh,
  };
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const ev = { conflict: () => eventsRef.current.conflict(), notice: (k, t) => eventsRef.current.notice(k, t), changed: () => eventsRef.current.changed() };

  useEffect(() => {
    if (support !== 'folder') return;
    resumeLink(ev).then(refresh, (e) => toast.error(`The collection folder could not be read: ${e.message}`));
    // VS Code: "Open in the API Client" on a collection found in the workspace.
    // Asked again on focus, for an API Client tab that was already open when the offer was accepted.
    if (!(inHost() && hostConfig()?.kind === 'vscode')) return undefined;
    const takePending = () => hostRequest('restFolder', { op: 'pending' }).then((got) => {
      if (got?.root) linkFolder(ioFor('host', got.root), 'open', ev).then(() => { refresh(); toast.success(`Opened the collection in ${got.root}`); }, (e) => toast.error(e.message));
    }, () => {});
    void takePending();
    window.addEventListener('focus', takePending);
    return () => window.removeEventListener('focus', takePending);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const link = activeSync() ? loadLink() : null;
  const count = collection.requests.length;

  const doOpen = async () => {
    setOpen(false);
    try {
      const io = await pickFolder('open');
      if (!io) return;
      if (!(await holdsCollection(io))) {
        const save = await ask({ title: 'This folder holds no collection', body: `There is no devvy.yaml in ${io.root}. Save the app's collection (${count} request${count === 1 ? '' : 's'}) there instead?`, confirm: 'Save it there', answers: [true] });
        if (save) { await linkFolder(io, 'save', ev); toast.success(`Saved the collection to ${io.root}`); }
        return;
      }
      if (count && !(await ask({ title: 'Replace the collection in the app?', body: `The folder's collection replaces the ${count} request${count === 1 ? '' : 's'} in the app now. Save those to a folder or export them first to keep them.`, confirm: 'Open the folder', answers: [true] }))) return;
      await linkFolder(io, 'open', ev);
      toast.success(`Opened the collection in ${io.root}. Changes are written to its files.`);
    } catch (e) { toast.error(`Could not open the folder: ${e.message}`); }
    refresh();
  };
  const doSave = async () => {
    setOpen(false);
    try {
      const io = await pickFolder('save');
      if (!io) return;
      if (await holdsCollection(io) && !(await ask({ title: 'Replace the collection in this folder?', body: `${io.root} already holds a collection. Its files are replaced by the app's collection.`, confirm: 'Replace its files', answers: [true] }))) return;
      await linkFolder(io, 'save', ev, io.root.split(/[\\/]/).filter(Boolean).pop() || 'API collection');
      toast.success(`Saved the collection to ${io.root}. Commit the folder to keep it in git.`);
    } catch (e) { toast.error(`Could not save to the folder: ${e.message}`); }
    refresh();
  };
  const doUnlink = () => { setOpen(false); unlinkFolder(); refresh(); toast.success('The folder is no longer linked. The collection stays in the app.'); };
  const doSync = async () => { setOpen(false); const s = activeSync(); if (s) { await s.poll(); await s.push(); toast.success('In step with the folder.'); } };
  const doExportZip = async () => {
    setOpen(false);
    try {
      const blob = await exportZip(link?.name || 'API collection');
      const { download } = await import('~/lib/util');
      download(blob, 'devvy-collection.zip');
      toast.success('Exported the collection folder as a .zip, without secret values');
    } catch (e) { toast.error(e.message); }
  };
  const doImportZip = async (file) => {
    try {
      if (count && !(await ask({ title: 'Replace the collection in the app?', body: `The .zip's collection replaces the ${count} request${count === 1 ? '' : 's'} in the app now.`, confirm: 'Import', answers: [true] }))) return;
      const got = await importZip(await file.arrayBuffer());
      const warn = got.problems.length ? ` ${describeProblems(got.problems).slice(0, 2).join(' ')}` : '';
      toast.success(`Imported "${got.name}": ${got.requests} request${got.requests === 1 ? '' : 's'}, ${got.environments} environment${got.environments === 1 ? '' : 's'}. Enter secret values in the Variables pane.${warn}`, { duration: 8000 });
    } catch (e) { toast.error(`Could not import the .zip: ${e.message}`); }
  };

  const item = (icon, label, onClick, hint) => (
    <button type="button" onClick={onClick} title={hint} className="flex h-6 w-full items-center gap-1.5 rounded px-1.5 text-left text-fg hover:bg-hover">
      <Icon name={icon} size={12} className="text-fg-subtle" />{label}
    </button>
  );
  const answer = (v) => { const a = asking; setAsking(null); a?.resolve(v); };

  return (
    <>
      <IconButton label={link ? `Collection folder: ${link.root}` : 'Collection folder: keep the collection as files (for git)'} icon="FolderGit2" active={open || !!link} onClick={() => setOpen((o) => !o)} data-testid="rest-folder-button" />
      <ConfirmDialog open={!!asking} title={asking?.title ?? ''} body={asking?.body} confirmLabel={asking?.confirm}
        onCancel={() => answer(asking?.answers.length > 1 ? asking.answers[1] : false)} onConfirm={() => answer(asking?.answers[0])}
        extra={asking?.other ? <Button onClick={() => answer(asking.answers[1])}>{asking.other}</Button> : null} />
      <input ref={zipInput} type="file" accept=".zip,application/zip" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await doImportZip(f); }} />
      {open && (
        <div className="absolute right-2 top-8 z-30 w-72 rounded-lg border border-line bg-raised p-1.5 text-xs shadow-pop" data-testid="rest-folder-menu">
          {link ? (
            <>
              <div className="px-1.5 pb-1 text-2xs text-fg-subtle">Linked folder</div>
              <div className="truncate px-1.5 pb-1.5 font-mono text-2xs text-fg" title={link.root}>{link.root}</div>
              {item('RefreshCw', 'Sync now', doSync, 'Read the folder and write the app\'s changes')}
              {item('Unlink', 'Unlink the folder', doUnlink, 'Stop following the folder; the collection stays in the app')}
            </>
          ) : support === 'folder' ? (
            <>
              {item('FolderOpen', 'Open folder...', doOpen, 'Load a collection folder (for example one in a git repository)')}
              {item('FolderInput', 'Save collection to folder...', doSave, 'Write the collection as files and keep them in step')}
            </>
          ) : null}
          <div className="my-1 h-px bg-line" />
          {item('FileArchive', 'Export folder as .zip', doExportZip)}
          {item('FolderUp', 'Import folder from .zip...', () => { setOpen(false); zipInput.current?.click(); })}
          <div className="px-1.5 pt-1 text-2xs text-fg-subtle">
            {support === 'folder' ? 'One YAML file per request, for pull requests and the devvy CLI in CI. Secret values are never written.' : 'Linking a folder needs the desktop app or VS Code. The .zip holds the same files. Secret values are never written.'}
          </div>
        </div>
      )}
    </>
  );
}
