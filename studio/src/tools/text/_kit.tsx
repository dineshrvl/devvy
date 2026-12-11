/** Small pieces shared by the custom views in the text and data packs. */
import { lazy, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, IconButton } from '~/components/ui';
import { openFile, refForDropped, saveFile, saveFileAs, saveSupport, type FileRef, type FileType, type OpenedFile } from '~/platform/files';
import { askConfirm } from '~/components/ask';

export const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
export const CodeDiff = lazy(() => import('~/workbench/CodeEditor').then((m) => ({ default: m.CodeDiff })));

export const MAX_SAVED = 400_000;
/** Keys whose value was too large to keep, so the note is shown once and again only after it fitted in between. */
const tooBig = new Set<string>();
/**
 * React state kept in localStorage under a `devvy:` key. A value too large to keep is held in memory only,
 * and the user is told once that it will not survive closing the tab.
 */
export function usePersisted<T>(key: string, initial: T, start?: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    // A tab opened from a saved item (or a copy of a tab) starts from its state instead of the last one on this device.
    if (start !== undefined) return start;
    try { const raw = localStorage.getItem(key); return raw === null ? initial : (JSON.parse(raw) as T); } catch { return initial; }
  });
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      try {
        const raw = JSON.stringify(value);
        if (raw.length <= MAX_SAVED) { localStorage.setItem(key, raw); tooBig.delete(key); return; }
        // An older, smaller copy would come back on the next visit as if it were current, so it goes.
        localStorage.removeItem(key);
        if (!tooBig.has(key)) {
          tooBig.add(key);
          toast.message('This text is too large to keep between visits', { description: `It is over ${Math.round(MAX_SAVED / 1000)} kB, so it stays only while this tab is open. Save it to a file to keep it.` });
        }
      } catch {
        if (!tooBig.has(key)) { tooBig.add(key); toast.message('This text could not be kept between visits', { description: 'The browser storage is full or not available. Save it to a file to keep it.' }); }
      }
    }, 300);
    return () => clearTimeout(timer.current);
  }, [key, value]);
  return [value, setValue];
}

/** Button that opens a file picker and hands back the chosen file. */
export function FileButton({ label = 'Open a file', icon = 'FolderOpen', accept, onFile }: { label?: string; icon?: string; accept?: string; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept={accept} className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <IconButton label={label} icon={icon} onClick={() => ref.current?.click()} />
    </>
  );
}

export async function readClipboard(): Promise<string | null> {
  try { return await navigator.clipboard.readText(); } catch { return null; }
}

/** Debounced copy of a value, so heavy work does not run on every keystroke. */
export function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// ---------------------------------------------------------------------------------------------
// Documents on disk: Open, Save (in place), Save As, with an unsaved-changes mark.


export interface DocFile {
  ref: FileRef | null;
  /** File name to show: the opened file, or the suggested name for a document not saved yet. */
  name: string;
  dirty: boolean;
  /** 'download' where the platform cannot write files in place. */
  support: 'in-place' | 'download';
  /** Ask for a file and hand it to `onOpen`. Asks first when there are unsaved changes. */
  open(): Promise<void>;
  /** Take a dropped or picked File as the current document (it can be saved with Save As). */
  adopt(file: File): Promise<void>;
  save(): Promise<boolean>;
  saveAs(): Promise<boolean>;
  /** Forget the file: the document becomes a new, unsaved one. Returns false when the user keeps their changes. */
  detach(): Promise<boolean>;
  /** True when it is fine to replace the document (nothing unsaved, or the user agreed to lose it). */
  mayDiscard(): Promise<boolean>;
  /** Mark the present content as what is on disk. */
  markSaved(): void;
  /** Put on the view's root element: Ctrl/Cmd+S saves, with Shift it is Save As, Ctrl/Cmd+O opens. */
  onKeyDown(e: React.KeyboardEvent): void;
}

/**
 * Ties a view's document to a real file. `version` is anything that changes when the document changes (the text
 * itself, or a counter for large data); `getData` produces the bytes to write in the file's own format.
 */
export function useDocFile(o: {
  types: FileType[];
  version: unknown;
  getData: () => string | Blob | Uint8Array | Promise<string | Blob | Uint8Array>;
  onOpen: (file: OpenedFile['file'], ref: FileRef) => void | Promise<void>;
  suggestedName: string;
}): DocFile {
  const [ref, setRef] = useState<FileRef | null>(null);
  const [savedVersion, setSavedVersion] = useState<unknown>(o.version);
  // After a file is opened the document changes on a later render; that first new version is the clean one.
  const adoptNext = useRef(false);
  const latest = useRef(o);
  latest.current = o;
  useEffect(() => { if (adoptNext.current) { adoptNext.current = false; setSavedVersion(o.version); } }, [o.version]);
  const dirty = !adoptNext.current && savedVersion !== o.version;
  const support = saveSupport();

  // The browser's own "leave site?" prompt, only while a document has unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const name = ref?.name ?? o.suggestedName;
  const mayDiscard = useCallback(async () => !dirty || askConfirm({ title: `"${name}" has changes that are not saved. Discard them?`, confirmLabel: 'Discard', danger: true }), [dirty, name]);
  const take = useCallback(async (file: File, r: FileRef) => {
    // The file is attached only once it has been read successfully, so a bad file leaves the document as it was.
    try { await latest.current.onOpen(file, r); }
    catch (e) { toast.error(`${file.name} could not be opened: ${String((e as Error)?.message ?? e)}`); return; }
    adoptNext.current = true;
    setRef(r);
    // When the opened content equals the present content no new version arrives, so settle here too.
    setTimeout(() => { if (adoptNext.current) { adoptNext.current = false; setSavedVersion(latest.current.version); } }, 0);
  }, []);
  const open = useCallback(async () => {
    if (!(await mayDiscard())) return;
    try { const f = await openFile(latest.current.types); if (f) await take(f.file, f.ref); }
    catch (e) { toast.error(`The file could not be opened: ${String((e as Error)?.message ?? e)}`); }
  }, [mayDiscard, take]);
  const adopt = useCallback(async (file: File) => { if (await mayDiscard()) await take(file, refForDropped(file)); }, [mayDiscard, take]);
  const write = useCallback(async (as: boolean) => {
    try {
      const cur = latest.current;
      const version = cur.version;
      const data = await cur.getData();
      const next = as || !ref ? await saveFileAs(ref?.name ?? cur.suggestedName, data, cur.types) : await saveFile(ref, data, cur.types, cur.suggestedName);
      if (!next) return false;
      setRef(next); setSavedVersion(version);
      toast.success(next.writable ? `Saved ${next.name}` : `Downloaded ${next.name}`);
      return true;
    } catch (e) { toast.error(`Not saved: ${String((e as Error)?.message ?? e)}`); return false; }
  }, [ref]);
  const save = useCallback(() => write(false), [write]);
  const saveAs = useCallback(() => write(true), [write]);
  const detach = useCallback(async () => { if (!(await mayDiscard())) return false; adoptNext.current = true; setRef(null); setTimeout(() => { if (adoptNext.current) { adoptNext.current = false; setSavedVersion(latest.current.version); } }, 0); return true; }, [mayDiscard]);
  const markSaved = useCallback(() => setSavedVersion(latest.current.version), []);
  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); e.stopPropagation(); void write(e.shiftKey); }
    else if (k === 'o' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); void open(); }
  }, [write, open]);
  return { ref, name, dirty, support, open, adopt, save, saveAs, detach, mayDiscard, markSaved, onKeyDown };
}

/** File name with an unsaved-changes dot, and the Open / Save / Save As buttons. */
export function DocFileBar({ doc, disabled }: { doc: DocFile; disabled?: boolean }) {
  const download = doc.support === 'download';
  return (
    <div className="flex min-w-0 items-center gap-1">
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-fg-muted" title={doc.ref?.path ?? (doc.ref ? doc.name : 'Not saved to a file yet')}>
        <span className="truncate font-medium text-fg">{doc.name}</span>
        {doc.dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-label="Unsaved changes" title="Unsaved changes" />}
      </span>
      <IconButton label="Open a file (Ctrl/Cmd+O)" icon="FolderOpen" onClick={() => void doc.open()} />
      <Button variant="ghost" disabled={disabled} onClick={() => void doc.save()} title={download ? 'This browser cannot write files in place, so Save downloads a copy' : 'Save to the file (Ctrl/Cmd+S)'}>
        {download ? 'Download' : 'Save'}
      </Button>
      {!download && <Button variant="ghost" disabled={disabled} onClick={() => void doc.saveAs()} title="Save to a new file (Ctrl/Cmd+Shift+S)">Save As</Button>}
    </div>
  );
}
