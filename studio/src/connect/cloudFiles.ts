/** Cloud files as documents: what `platform/files.ts` calls for Open from cloud, Save to cloud and Save on a cloud `FileRef`. */
import type { FileRef, FileType, OpenedFile } from '~/platform/files';
import { connectApi, isConflict, type ConnectApi } from './client';
import { rememberRecent } from './CloudBrowser';
import type { CloudAccount, CloudFile, CloudLocation } from './types';

type Data = Uint8Array | Blob | string;
const toBytes = async (data: Data): Promise<Uint8Array> =>
  (typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data);
const mimeFor = (name: string, types: FileType[]) => types.find((t) => t.extensions.includes(name.split('.').pop()?.toLowerCase() ?? ''))?.mime ?? 'application/octet-stream';

export function cloudRef(account: Pick<CloudAccount, 'id' | 'provider'>, file: CloudFile, name = file.name): FileRef {
  const cloud: CloudLocation = { provider: account.provider, account: account.id, id: file.id, name: file.name, revision: file.revision, webUrl: file.web_url, parentId: file.parent_id, native: file.native };
  // A Google Doc or Slides file can be downloaded as a converted copy but not written back; a Sheet can.
  const writable = file.can_edit && (!file.native || file.native === 'gsheet');
  return { name, handle: cloud, writable, cloud };
}

export interface CloudDeps { api?: ConnectApi; pick?: typeof import('./dialogs').pickCloudFile; askSaveConflict?: typeof import('./dialogs').askSaveConflict }
const dialogs = () => import('./dialogs');

export async function openFromCloud(types: FileType[] = [], deps: CloudDeps = {}): Promise<OpenedFile | null> {
  const api = deps.api ?? connectApi;
  const choice = await (deps.pick ?? (await dialogs()).pickCloudFile)({ mode: 'open', types });
  if (!choice || choice.mode !== 'open') return null;
  const opened = await api.open(choice.account.id, choice.file.id, choice.exportAs);
  rememberRecent(choice.account.id, opened.file);
  return { ref: cloudRef(choice.account, opened.file, opened.name), bytes: opened.bytes, file: new File([opened.bytes as BlobPart], opened.name, { type: mimeFor(opened.name, types) }) };
}

/** Ask where in the cloud to save, then upload. Returns the ref of the new cloud file, or null when cancelled. */
export async function saveToCloud(ref: FileRef | null | undefined, data: Data, types: FileType[] = [], suggestedName = 'untitled', deps: CloudDeps = {}): Promise<FileRef | null> {
  const api = deps.api ?? connectApi;
  const name = ref?.name ?? suggestedName;
  const choice = await (deps.pick ?? (await dialogs()).pickCloudFile)({ mode: 'save', types, suggestedName: name, allowGoogleSheet: /\.(xlsx|csv|tsv)$/i.test(name) });
  if (!choice || choice.mode !== 'save') return null;
  const bytes = await toBytes(data);
  let file: CloudFile;
  if (choice.asGoogleSheet) file = (await api.sheetsPush(choice.account.id, { data: bytes, name: choice.name }, { parent: choice.parent })).file;
  else if (choice.replace) file = await api.update(choice.account.id, choice.replace.id, bytes);      // the user confirmed replacing it
  else file = await api.upload(choice.account.id, choice.parent, choice.name, bytes);
  rememberRecent(choice.account.id, file);
  return cloudRef(choice.account, file, choice.asGoogleSheet ? choice.name : file.name);
}

const copyName = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? `${name.slice(0, i)} (my copy)${name.slice(i)}` : `${name} (my copy)`; };

/**
 * Save back to the cloud file behind `ref`. The revision the document was opened at is sent as a
 * precondition: if someone changed the file since, nothing is overwritten and the user chooses
 * between replacing it, saving a copy next to it, or cancelling (null).
 */
export async function saveCloudFile(ref: FileRef, data: Data, deps: CloudDeps = {}): Promise<FileRef | null> {
  const api = deps.api ?? connectApi;
  const cloud = ref.cloud!;
  const bytes = await toBytes(data);
  const write = (ifRevision: string | null) => (cloud.native === 'gsheet'
    ? api.sheetsPush(cloud.account, { data: bytes, name: ref.name }, { id: cloud.id, ifRevision }).then((r) => r.file)
    : api.update(cloud.account, cloud.id, bytes, ifRevision));
  const done = (file: CloudFile): FileRef => { const next = { ...cloud, revision: file.revision, name: file.name }; return { ...ref, handle: next, cloud: next }; };
  try {
    return done(await write(cloud.revision));
  } catch (e) {
    if (!isConflict(e)) throw e;
    const choice = await (deps.askSaveConflict ?? (await dialogs()).askSaveConflict)(cloud.name, e.current?.modified ?? null);
    if (choice === 'overwrite') return done(await write(null));
    if (choice === 'copy') {
      const name = copyName(ref.name);
      const file = cloud.native === 'gsheet'
        ? (await api.sheetsPush(cloud.account, { data: bytes, name })).file
        : await api.upload(cloud.account, cloud.parentId ?? null, name, bytes);
      return cloudRef({ id: cloud.account, provider: cloud.provider }, file, cloud.native === 'gsheet' ? name : file.name);
    }
    return null;
  }
}
