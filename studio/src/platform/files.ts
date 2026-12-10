/**
 * Real files on disk: open a document, save it back to the same file, save it as a new one.
 *
 * - Desktop app (Tauri): native open and save dialogs, direct file reads and writes.
 * - Chromium browsers: the File System Access API, so Save writes back to the opened file.
 * - Other browsers: Open uses a file picker and Save downloads a copy (the browser decides where).
 *
 * Tools keep the returned `FileRef` and pass it back to `saveFile` for Cmd/Ctrl+S.
 *
 * - Inside an editor (the VS Code extension): the editor's dialogs, and Save writes back to the file
 *   the editor opened. The handle is the editor's id for the file, `{ host: id }`.
 *
 * Cloud files (Google Drive, OneDrive, SharePoint, Dropbox) are a kind of `FileRef` too:
 * `openFromCloud` and `saveToCloud` show the cloud file browser, and `saveFile` on a ref that has
 * `cloud` set writes back to that cloud file. If the file changed in the cloud since it was opened,
 * `saveFile` does not overwrite it: the user is asked, and null is returned if they cancel.
 */
import { toast } from 'sonner';
import { download } from '~/lib/util';
import type { CloudLocation } from '~/connect/types';
import { inHost, request as hostRequest, type HostFile } from './host';

import { isMobile } from './surface';

export interface FileType { description: string; extensions: string[]; mime?: string }
export interface FileRef {
  name: string;
  /** Full path on the desktop app; undefined in browsers, which never reveal paths. */
  path?: string;
  /** Opaque handle used to write back. Absent when the platform can only download. */
  handle?: unknown;
  /** True when `saveFile` will overwrite this file in place. */
  writable: boolean;
  /** Set for a file that lives in a connected cloud account. */
  cloud?: CloudLocation;
}
export interface OpenedFile { ref: FileRef; bytes: Uint8Array; file: File }

/** The desktop app (Tauri on a computer). The Android and iOS apps are Tauri too, but are the mobile edition: no engine, no desktop dialogs. */
export const isDesktop = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && !isMobile();
/** A page shown inside a frame from another site (an embed, a preview pane) may not open the pickers. */
const inCrossOriginFrame = (): boolean => {
  try { return window.top !== window && !window.top?.location.href; } catch { return true; }
};
const hasFsAccess = (): boolean => typeof window !== 'undefined' && 'showOpenFilePicker' in window && 'showSaveFilePicker' in window && !inCrossOriginFrame();
/** The browser refused the picker (a cross-site frame, a policy): fall back to upload and download. */
const isRefused = (e: unknown) => ['SecurityError', 'NotAllowedError'].includes((e as Error)?.name);
/**
 * Save could not ask where to write, so the file was downloaded instead: say so, and offer to open
 * the app in its own window, where Save writes back to the file. Work is not carried over to the
 * new window (the browser keeps a framed page's storage apart), hence the copy downloaded first.
 */
function suggestOwnWindow(name: string) {
  toast.info(`Saved a copy of ${name} to your downloads.`, {
    description: 'This page is shown inside another site, so the browser will not open its Save window here. Open Devvy in a full window to save files in place.',
    duration: 15000,
    action: { label: 'Open in a full window ↗', onClick: () => { window.open(ownWindowUrl(), '_blank', 'noopener'); } },
  });
}
/** This page's address with the tool on screen in it, so the new window opens that tool (the address alone opens the home screen). */
export function ownWindowUrl(): string {
  const url = new URL(window.location.href);
  const tool = activeTool();
  if (tool) url.searchParams.set('tool', tool);
  return url.toString();
}
/** The tool on screen. The app store registers this; importing the store here would pull the whole app into the first download. */
let activeTool: () => string | undefined = () => undefined;
export function setActiveToolLookup(fn: () => string | undefined): void { activeTool = fn; }

/** What Save can do here, so tools can label the button honestly. */
export function saveSupport(): 'in-place' | 'download' {
  return inHost() || isDesktop() || hasFsAccess() ? 'in-place' : 'download';
}

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
const mimeFor = (name: string, types: FileType[]) => {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return types.find((t) => t.extensions.includes(ext))?.mime ?? 'application/octet-stream';
};
const pickerTypes = (types: FileType[]) => types.map((t) => ({
  description: t.description,
  accept: { [t.mime ?? 'application/octet-stream']: t.extensions.map((e) => `.${e}`) },
}));
const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

/** A file the editor handed over, as an opened file that Save writes back to. */
export function fromHostFile(f: HostFile, types: FileType[] = []): OpenedFile {
  return { ref: { name: f.name, handle: { host: f.id }, writable: f.writable }, bytes: f.bytes, file: new File([f.bytes as BlobPart], f.name, { type: mimeFor(f.name, types) }) };
}
const hostHandle = (ref: FileRef | null | undefined): string | undefined => {
  const h = ref?.handle as { host?: unknown } | undefined;
  return h && typeof h === 'object' && typeof h.host === 'string' ? h.host : undefined;
};

/** Ask the user for a file and read it. Resolves to null when they cancel. */
export async function openFile(types: FileType[] = []): Promise<OpenedFile | null> {
  if (inHost()) {
    const f = await hostRequest<HostFile | null>('openDialog', { types });
    return f ? fromHostFile(f, types) : null;
  }
  if (isDesktop()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readFile } = await import('@tauri-apps/plugin-fs');
    const path = await open({ multiple: false, directory: false, filters: types.map((t) => ({ name: t.description, extensions: t.extensions })) });
    if (!path || Array.isArray(path)) return null;
    const bytes = await readFile(path);
    const name = baseName(path);
    return { ref: { name, path, handle: path, writable: true }, bytes, file: new File([bytes], name, { type: mimeFor(name, types) }) };
  }
  if (hasFsAccess()) {
    try {
      const [handle] = await (window as any).showOpenFilePicker({ multiple: false, types: types.length ? pickerTypes(types) : undefined });
      const file: File = await handle.getFile();
      return { ref: { name: file.name, handle, writable: true }, bytes: new Uint8Array(await file.arrayBuffer()), file };
    } catch (e) { if (isAbort(e)) return null; if (!isRefused(e)) throw e; }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (types.length) input.accept = types.flatMap((t) => t.extensions.map((e) => `.${e}`)).join(',');
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      resolve({ ref: { name: file.name, writable: false }, bytes: new Uint8Array(await file.arrayBuffer()), file });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Wrap a file the user dropped or pasted, so it can be saved with Save As later. */
export function refForDropped(file: File): FileRef { return { name: file.name, writable: false }; }

/**
 * Write `data` back to the file behind `ref`. When the platform cannot write in place this
 * falls through to `saveFileAs`. Returns the ref that now represents the saved file, or null
 * if the user cancelled.
 */
export async function saveFile(ref: FileRef | null | undefined, data: Uint8Array | Blob | string, types: FileType[] = [], suggestedName = 'untitled'): Promise<FileRef | null> {
  if (ref?.cloud && ref.writable) return (await import('~/connect/cloudFiles')).saveCloudFile(ref, data);
  const hostId = hostHandle(ref);
  if (hostId && ref?.writable) {
    await hostRequest('write', { id: hostId, bytes: await toBytes(data) });
    return ref;
  }
  if (!ref?.writable || !ref.handle) return saveFileAs(ref?.name ?? suggestedName, data, types);
  const bytes = await toBytes(data);
  if (isDesktop()) {
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    try {
      await writeFile(ref.handle as string, bytes);
    } catch (e) {
      if (!isScopeError(e)) throw e;
      return pickAgainToSave(ref, bytes, types);
    }
    return ref;
  }
  const handle = ref.handle as any;
  if ((await handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted' && (await handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted') {
    throw new Error('Permission to write this file was not given. Use Save As to choose a location.');
  }
  const w = await handle.createWritable();
  await w.write(bytes);
  await w.close();
  return ref;
}

/**
 * The desktop app may only read and write files the user picked in its open and save dialogs. The
 * picks are remembered across restarts (the persisted-scope plugin in src-tauri), but a pick can
 * still be missing: one made before that existed, the remembered list removed, or the file moved.
 * The file-system plugin then refuses with "forbidden path ... not allowed on the scope".
 */
export const isScopeError = (e: unknown): boolean =>
  /forbidden path|not allowed on the scope|not allowed by the scope/i.test(String((e as Error)?.message ?? e));

/**
 * Save could not write to a file picked in an earlier session: instead of an error, offer
 * "Pick the file again", which opens the Save window at that file (picking it grants access again)
 * and writes there. Resolves to the new ref, or null if the user lets the notice go or cancels.
 */
function pickAgainToSave(ref: FileRef, bytes: Uint8Array, types: FileType[]): Promise<FileRef | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (r: FileRef | null) => { if (!settled) { settled = true; resolve(r); } };
    toast.info(`Devvy needs your OK again to save ${ref.name}.`, {
      description: 'The app can only change files you picked in it. Pick the file again to save to it.',
      duration: 30000,
      action: {
        label: 'Pick the file again',
        onClick: () => {
          settled = true;
          desktopSaveAs(ref.path ?? (ref.handle as string) ?? ref.name, bytes, types).then(resolve, (e) => { toast.error(`Could not save ${ref.name}: ${(e as Error)?.message ?? e}`); resolve(null); });
        },
      },
      onDismiss: () => done(null),
      onAutoClose: () => done(null),
    });
  });
}

async function desktopSaveAs(defaultPath: string, bytes: Uint8Array, types: FileType[]): Promise<FileRef | null> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const { writeFile } = await import('@tauri-apps/plugin-fs');
  const path = await save({ defaultPath, filters: types.map((t) => ({ name: t.description, extensions: t.extensions })) });
  if (!path) return null;
  await writeFile(path, bytes);
  return { name: baseName(path), path, handle: path, writable: true };
}

/** Ask where to save, then write. Returns the new ref, or null if the user cancelled. */
export async function saveFileAs(suggestedName: string, data: Uint8Array | Blob | string, types: FileType[] = []): Promise<FileRef | null> {
  const bytes = await toBytes(data);
  if (inHost()) {
    const f = await hostRequest<{ id: string; name: string } | null>('saveAs', { suggestedName, bytes, types });
    return f ? { name: f.name, handle: { host: f.id }, writable: true } : null;
  }
  if (isDesktop()) return desktopSaveAs(suggestedName, bytes, types);
  let refused = false;
  if (hasFsAccess()) {
    try {
      const handle = await (window as any).showSaveFilePicker({ suggestedName, types: types.length ? pickerTypes(types) : undefined });
      const w = await handle.createWritable();
      await w.write(bytes);
      await w.close();
      return { name: handle.name, handle, writable: true };
    } catch (e) { if (isAbort(e)) return null; if (!isRefused(e)) throw e; refused = true; }
  }
  download(new Blob([bytes as BlobPart], { type: mimeFor(suggestedName, types) }), suggestedName);
  if (refused || inCrossOriginFrame()) suggestOwnWindow(suggestedName);
  return { name: suggestedName, writable: false };
}

/** True when the ref points at a file in a connected cloud account. */
export const isCloudRef = (ref: FileRef | null | undefined): boolean => !!ref?.cloud;

/**
 * Ask the user for a file in a connected cloud account and read it. Google Docs, Sheets and Slides
 * are converted to the first of `types` they can become (a Sheet to .xlsx, and so on).
 * Resolves to null when they cancel.
 */
export async function openFromCloud(types: FileType[] = []): Promise<OpenedFile | null> {
  return (await import('~/connect/cloudFiles')).openFromCloud(types);
}

/**
 * Ask where in the cloud to save (account, folder, name), then upload `data` as a new file.
 * Returns the ref of the cloud file, which `saveFile` then keeps writing to, or null if cancelled.
 */
export async function saveToCloud(ref: FileRef | null | undefined, data: Uint8Array | Blob | string, types: FileType[] = [], suggestedName = 'untitled'): Promise<FileRef | null> {
  return (await import('~/connect/cloudFiles')).saveToCloud(ref, data, types, suggestedName);
}

async function toBytes(data: Uint8Array | Blob | string): Promise<Uint8Array> {
  if (typeof data === 'string') return new TextEncoder().encode(data);
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  return data;
}

export const FILE_TYPES = {
  excel: { description: 'Excel workbook', extensions: ['xlsx'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  excelAny: { description: 'Spreadsheets', extensions: ['xlsx', 'xlsm', 'xls', 'ods', 'csv', 'tsv'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  csv: { description: 'CSV', extensions: ['csv'], mime: 'text/csv' },
  tsv: { description: 'TSV', extensions: ['tsv'], mime: 'text/tab-separated-values' },
  json: { description: 'JSON', extensions: ['json'], mime: 'application/json' },
  markdown: { description: 'Markdown', extensions: ['md', 'markdown'], mime: 'text/markdown' },
  text: { description: 'Text', extensions: ['txt'], mime: 'text/plain' },
  html: { description: 'HTML', extensions: ['html', 'htm'], mime: 'text/html' },
  latex: { description: 'LaTeX', extensions: ['tex'], mime: 'application/x-tex' },
  pdf: { description: 'PDF', extensions: ['pdf'], mime: 'application/pdf' },
  png: { description: 'PNG image', extensions: ['png'], mime: 'image/png' },
} satisfies Record<string, FileType>;
