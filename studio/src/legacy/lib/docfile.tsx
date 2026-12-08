/**
 * Open / Save / Save As for a carried-over tool that edits one text document a user keeps
 * (Markdown, code, generated data). Real files through ~/platform/files: native dialogs in
 * the desktop app, write-back in Chromium browsers, a download elsewhere.
 *
 *   const doc = useDocFile({ tabId: tab.tabId, kind: 'markdown', value, onLoad: setValue,
 *                            types: [FILE_TYPES.markdown], suggestedName: 'document.md' });
 *   <DocFileBar doc={doc} />        // name, unsaved dot, Open, Save, Save As, restore banner
 *
 * Cmd/Ctrl+S saves while the tab is the active one. A draft is autosaved to IndexedDB while
 * there are unsaved changes and offered back after a crash or reload.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { toast } from 'sonner';
import { useStore } from '~/state/store';
import { openFile, saveFile, saveFileAs, saveSupport, refForDropped, type FileRef, type FileType } from '~/platform/files';
import { Button, Icon, Tip } from '~/components/ui';
import { cn } from '~/lib/util';
import { deleteDraft, draftId, getDraft, putDraft, type Draft } from './drafts';

export { FILE_TYPES } from '~/platform/files';
export type { FileRef, FileType } from '~/platform/files';

/** True while this tab is the one on screen. */
export function useTabActive(tabId: string): boolean {
  return useStore((s) => s.activeTabId === tabId);
}

/** Run `fn` on Cmd/Ctrl+S (and Shift for Save As) while the tab is active. */
export function useSaveShortcut(active: boolean, onSave: () => void, onSaveAs?: () => void) {
  const save = useRef(onSave); save.current = onSave;
  const saveAs = useRef(onSaveAs); saveAs.current = onSaveAs;
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault(); e.stopPropagation();
      if (e.shiftKey && saveAs.current) saveAs.current(); else save.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active]);
}

/** Ask the browser to warn before the window closes while `dirty` is true. */
export function useUnloadWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

export const saveLabel = () => (saveSupport() === 'download' ? 'Download' : 'Save');

export interface DocFileOptions {
  tabId: string;
  /** Draft namespace, one per tool (and per editor if a tool has two): 'markdown', 'code-left'. */
  kind: string;
  /** Current text of the document. */
  value: string;
  /** Replace the document (file opened, draft restored). */
  onLoad: (text: string, name: string) => void;
  types: FileType[];
  suggestedName: string;
  /** Text of an empty or sample document: it is never treated as unsaved work. */
  pristine?: string;
  /** Whether Cmd/Ctrl+S saves this document (default true). With two documents in a tab, set it on the focused one. */
  shortcut?: boolean;
  /** Files larger than this many bytes are refused, with a message, whether opened or dropped. */
  maxBytes?: number;
}
const mb = (n: number) => `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)} MB`;
/** The message for a file over the size limit, or null when it fits. */
export function tooLarge(name: string, size: number, max?: number): string | null {
  return max !== undefined && size > max ? `${name} is ${mb(size)}. Files over ${mb(max)} are not opened here.` : null;
}

export interface DocFile {
  ref: FileRef | null;
  name: string;
  dirty: boolean;
  /** 'Save' where the file is written in place, 'Download' where the browser can only download. */
  saveLabel: string;
  open: () => Promise<void>;
  /** Load a file dropped on the tool. */
  openDropped: (file: File) => Promise<void>;
  save: () => Promise<boolean>;
  saveAs: () => Promise<boolean>;
  /** Start a new document. */
  reset: (text?: string) => void;
  /** A draft with unsaved changes found for this tab, if any. */
  draft: Draft<string> | null;
  restoreDraft: () => void;
  discardDraft: () => void;
  /** Set while the user is asked whether to drop unsaved changes. */
  confirm: { title: string; proceed: () => void; cancel: () => void } | null;
}

export function useDocFile(o: DocFileOptions): DocFile {
  const { tabId, kind, value, types, suggestedName } = o;
  const id = draftId(kind, tabId);
  const active = useTabActive(tabId);
  const [ref, setRef] = useState<FileRef | null>(null);
  const [saved, setSaved] = useState<string>(value);
  const [draft, setDraft] = useState<Draft<string> | null>(null);
  const [confirm, setConfirm] = useState<DocFile['confirm']>(null);
  const onLoad = useRef(o.onLoad); onLoad.current = o.onLoad;
  const valueRef = useRef(value); valueRef.current = value;
  const refRef = useRef(ref); refRef.current = ref;
  const dirty = value !== saved && value !== (o.pristine ?? '');
  const name = ref?.name ?? suggestedName;

  // A draft left by a crash or reload.
  useEffect(() => {
    let gone = false;
    void getDraft<string>(id).then((d) => {
      if (gone || !d || !d.dirty || typeof d.payload !== 'string') return;
      if (d.ref) setRef(d.ref);
      if (d.payload === valueRef.current) return; // the tab already holds it
      setDraft(d);
    });
    return () => { gone = true; };
  }, [id]);

  // Autosave while there are unsaved changes.
  useEffect(() => {
    if (!dirty) { void deleteDraft(id); return undefined; }
    const t = setTimeout(() => {
      void putDraft<string>({ id, kind, tabId, name: refRef.current?.name ?? suggestedName, savedAt: Date.now(), dirty: true, ref: refRef.current, payload: valueRef.current });
    }, 800);
    return () => clearTimeout(t);
  }, [dirty, value, id, kind, tabId, suggestedName]);

  const guard = useCallback((title: string, action: () => void) => {
    if (valueRef.current === saved || valueRef.current === (o.pristine ?? '')) { action(); return; }
    setConfirm({ title, proceed: () => { setConfirm(null); action(); }, cancel: () => setConfirm(null) });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, o.pristine]);

  const load = useCallback((text: string, r: FileRef | null) => {
    setRef(r); setSaved(text); setDraft(null);
    onLoad.current(text, r?.name ?? suggestedName);
  }, [suggestedName]);

  const open = useCallback(async () => {
    try {
      const f = await openFile(types);
      if (!f) return;
      const big = tooLarge(f.ref.name, f.bytes.length, o.maxBytes);
      if (big) { toast.error(big); return; }
      const text = new TextDecoder().decode(f.bytes);
      guard(`Replace the current document with ${f.ref.name}?`, () => { load(text, f.ref); toast.success(`Opened ${f.ref.name}`); });
    } catch (e) { toast.error(`Could not open the file: ${(e as Error).message}`); }
  }, [types, guard, load, o.maxBytes]);

  const openDropped = useCallback(async (file: File) => {
    const big = tooLarge(file.name, file.size, o.maxBytes);
    if (big) { toast.error(big); return; }
    const text = await file.text();
    guard(`Replace the current document with ${file.name}?`, () => load(text, refForDropped(file)));
  }, [guard, load, o.maxBytes]);

  const finish = useCallback((r: FileRef | null, text: string) => {
    if (!r) return false;
    setRef(r); setSaved(text); void deleteDraft(id);
    toast.success(r.writable ? `Saved ${r.name}` : `Downloaded ${r.name}`);
    return true;
  }, [id]);

  const save = useCallback(async () => {
    const text = valueRef.current;
    try { return finish(await saveFile(refRef.current, text, types, suggestedName), text); }
    catch (e) { toast.error(`Could not save: ${(e as Error).message}`); return false; }
  }, [types, suggestedName, finish]);

  const saveAs = useCallback(async () => {
    const text = valueRef.current;
    try { return finish(await saveFileAs(refRef.current?.name ?? suggestedName, text, types), text); }
    catch (e) { toast.error(`Could not save: ${(e as Error).message}`); return false; }
  }, [types, suggestedName, finish]);

  const reset = useCallback((text = '') => { guard('Discard the unsaved changes?', () => load(text, null)); }, [guard, load]);

  const restoreDraft = useCallback(() => {
    if (!draft) return;
    setRef(draft.ref ?? null); setDraft(null);
    onLoad.current(draft.payload, draft.name);
  }, [draft]);
  const discardDraft = useCallback(() => { setDraft(null); void deleteDraft(id); }, [id]);

  useSaveShortcut(active && o.shortcut !== false, () => { void save(); }, () => { void saveAs(); });
  useUnloadWarning(dirty);

  return useMemo(() => ({ ref, name, dirty, saveLabel: saveLabel(), open, openDropped, save, saveAs, reset, draft, restoreDraft, discardDraft, confirm }),
    [ref, name, dirty, open, openDropped, save, saveAs, reset, draft, restoreDraft, discardDraft, confirm]);
}

/** File name with a dot when there are unsaved changes. */
export function FileName({ name, dirty, path, className }: { name: string; dirty: boolean; path?: string; className?: string }) {
  return (
    <Tip label={dirty ? `${path ?? name}: unsaved changes` : path ?? name}>
      <span className={cn('flex min-w-0 max-w-[260px] items-center gap-1.5 text-xs text-fg', className)} data-testid="doc-name">
        <Icon name="File" size={13} className="shrink-0 text-fg-subtle" />
        <span className="truncate">{name}</span>
        {dirty && <span aria-label="Unsaved changes" data-testid="doc-dirty" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />}
      </span>
    </Tip>
  );
}

/** "You have unsaved changes" dialog. */
export function ConfirmDialog({ open, title, body, confirmLabel = 'Discard changes', onConfirm, onCancel, extra }: {
  open: boolean; title: string; body?: ReactNode; confirmLabel?: string; onConfirm: () => void; onCancel: () => void; extra?: ReactNode;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(v) => { if (!v) onCancel(); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[80] bg-black/50" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[min(420px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-panel p-4 shadow-pop">
          <AlertDialog.Title className="text-[13px] font-medium text-fg">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-1.5 text-xs text-fg-muted">{body ?? 'The changes you made have not been saved to a file.'}</AlertDialog.Description>
          <div className="mt-4 flex justify-end gap-2">
            <AlertDialog.Cancel asChild><Button variant="ghost">Cancel</Button></AlertDialog.Cancel>
            {extra}
            <AlertDialog.Action asChild><Button variant="danger" className="border border-danger/30" onClick={onConfirm}>{confirmLabel}</Button></AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** A strip offering an autosaved draft back. */
export function DraftBanner({ name, savedAt, onRestore, onDiscard }: { name: string; savedAt: number; onRestore: () => void; onDiscard: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-warn/30 bg-warn/10 px-3 py-1 text-xs text-fg" data-testid="draft-banner">
      <Icon name="History" size={13} className="shrink-0 text-warn" />
      <span className="min-w-0 flex-1 truncate">Unsaved changes to {name} from {new Date(savedAt).toLocaleString()} were kept.</span>
      <Button onClick={onRestore}>Restore</Button>
      <Button variant="ghost" onClick={onDiscard}>Discard</Button>
    </div>
  );
}

/**
 * Name, unsaved dot and the Open / Save / Save As buttons for a `useDocFile` document, with its
 * confirm dialog. Put it in the tool's Toolbar; render `<DocFileDraft doc={doc} />` under the
 * toolbar for the restore banner.
 */
export function DocFileBar({ doc, showOpen = true, children }: { doc: DocFile; showOpen?: boolean; children?: ReactNode }) {
  return (
    <>
      <FileName name={doc.name} dirty={doc.dirty} path={doc.ref?.path} />
      {showOpen && <Button onClick={() => { void doc.open(); }}><Icon name="FolderOpen" size={13} />Open</Button>}
      <Tip label={doc.saveLabel === 'Save' ? 'Write back to the opened file' : 'This browser cannot write to files: a copy is downloaded'} keys="Ctrl/Cmd+S">
        <Button onClick={() => { void doc.save(); }}><Icon name={doc.saveLabel === 'Save' ? 'Save' : 'Download'} size={13} />{doc.saveLabel}</Button>
      </Tip>
      {doc.saveLabel === 'Save' && <Button onClick={() => { void doc.saveAs(); }}><Icon name="SaveAll" size={13} />Save As</Button>}
      {children}
      <ConfirmDialog open={!!doc.confirm} title={doc.confirm?.title ?? ''} onConfirm={() => doc.confirm?.proceed()} onCancel={() => doc.confirm?.cancel()} />
    </>
  );
}
export function DocFileDraft({ doc }: { doc: DocFile }) {
  if (!doc.draft) return null;
  return <DraftBanner name={doc.draft.name} savedAt={doc.draft.savedAt} onRestore={doc.restoreDraft} onDiscard={doc.discardDraft} />;
}
