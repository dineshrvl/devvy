/** Cloud files through the file service: Open from cloud, Save to cloud, and Save on a cloud FileRef with its conflict flow. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FILE_TYPES, isCloudRef, saveFile } from '~/platform/files';
import { ConnectError, type ConnectApi } from './client';
import { exportFor, matchesTypes, recentFiles } from './CloudBrowser';
import { cloudRef, openFromCloud, saveCloudFile, saveToCloud } from './cloudFiles';
import type { CloudAccount, CloudFile } from './types';

const account = { id: 'dropbox:1', provider: 'dropbox' } as CloudAccount;
const google = { id: 'google:1', provider: 'google' } as CloudAccount;
const file = (over: Partial<CloudFile> = {}): CloudFile => ({ id: 'id:1', name: 'notes.md', kind: 'file', mime: null, size: 3, modified: '2026-01-01T00:00:00Z', revision: 'r1',
  web_url: null, parent_id: '/Docs', path: '/Docs/notes.md', native: null, can_edit: true, export_formats: [], ...over });
const sheet = file({ id: 'g1', name: 'Budget', native: 'gsheet', revision: 'v1', export_formats: ['xlsx', 'csv', 'pdf'] });
const conflict = () => new ConnectError('changed', 409, 'conflict', file({ revision: 'r9', modified: '2026-02-02T00:00:00Z' }));
const text = (b: unknown) => new TextDecoder().decode(b as Uint8Array);

function fakeApi() {
  const api = { open: vi.fn(), upload: vi.fn(), update: vi.fn(), sheetsPush: vi.fn() };
  return { api, asApi: api as unknown as ConnectApi };
}
beforeEach(() => localStorage.clear());

describe('choosing files by type', () => {
  it('matches by extension, and Google files by what they convert to', () => {
    expect(matchesTypes(file({ name: 'a.XLSX' }), [FILE_TYPES.excel])).toBe(true);
    expect(matchesTypes(file({ name: 'a.md' }), [FILE_TYPES.excel])).toBe(false);
    expect(matchesTypes(sheet, [FILE_TYPES.excel])).toBe(true);
    expect(matchesTypes(sheet, [FILE_TYPES.markdown])).toBe(false);
    expect(matchesTypes(file({ kind: 'folder', name: 'Docs' }), [FILE_TYPES.excel])).toBe(true);
    expect(matchesTypes(file(), [])).toBe(true);
    expect(exportFor(sheet, [FILE_TYPES.csv])).toBe('csv');
    expect(exportFor(sheet, [FILE_TYPES.excelAny])).toBe('xlsx');
    expect(exportFor(file(), [FILE_TYPES.excel])).toBeUndefined();
  });
});

describe('open from cloud', () => {
  it('returns the bytes with a ref that remembers the account, file and revision', async () => {
    const { api, asApi } = fakeApi();
    api.open.mockResolvedValue({ file: file(), name: 'notes.md', bytes: new TextEncoder().encode('# hi') });
    const opened = await openFromCloud([FILE_TYPES.markdown], { api: asApi, pick: async () => ({ mode: 'open', account, file: file() }) });
    expect(api.open).toHaveBeenCalledWith('dropbox:1', 'id:1', undefined);
    expect(text(opened!.bytes)).toBe('# hi');
    expect(opened!.file.type).toBe('text/markdown');
    expect(opened!.ref).toMatchObject({ name: 'notes.md', writable: true, cloud: { provider: 'dropbox', account: 'dropbox:1', id: 'id:1', revision: 'r1', parentId: '/Docs' } });
    expect(isCloudRef(opened!.ref)).toBe(true);
    expect(recentFiles()[0]).toMatchObject({ account: 'dropbox:1', id: 'id:1', name: 'notes.md' });
  });
  it('opens a Google Sheet as .xlsx and keeps it writable; a Google Doc is read-only', async () => {
    const { api, asApi } = fakeApi();
    api.open.mockResolvedValue({ file: sheet, name: 'Budget.xlsx', bytes: new Uint8Array([1]) });
    const opened = await openFromCloud([FILE_TYPES.excel], { api: asApi, pick: async () => ({ mode: 'open', account: google, file: sheet, exportAs: 'xlsx' }) });
    expect(api.open).toHaveBeenCalledWith('google:1', 'g1', 'xlsx');
    expect(opened!.ref).toMatchObject({ name: 'Budget.xlsx', writable: true, cloud: { native: 'gsheet' } });
    expect(cloudRef(google, file({ native: 'gdoc' })).writable).toBe(false);
    expect(cloudRef(google, file({ can_edit: false })).writable).toBe(false);
  });
  it('resolves to null when cancelled', async () => {
    const { api, asApi } = fakeApi();
    expect(await openFromCloud([], { api: asApi, pick: async () => null })).toBeNull();
    expect(api.open).not.toHaveBeenCalled();
  });
});

describe('save on a cloud file', () => {
  it('sends the revision it was opened at and keeps the new one', async () => {
    const { api, asApi } = fakeApi();
    api.update.mockResolvedValue(file({ revision: 'r2' }));
    const ref = cloudRef(account, file());
    const saved = await saveCloudFile(ref, '# changed', { api: asApi });
    expect(api.update.mock.calls[0].slice(0, 2)).toEqual(['dropbox:1', 'id:1']);
    expect(text(api.update.mock.calls[0][2])).toBe('# changed');
    expect(api.update.mock.calls[0][3]).toBe('r1');
    expect(saved!.cloud!.revision).toBe('r2');
    api.update.mockResolvedValue(file({ revision: 'r3' }));
    await saveCloudFile(saved!, new Blob(['again']), { api: asApi });
    expect(api.update.mock.calls[1][3]).toBe('r2');
  });

  it('does not overwrite a file that changed in the cloud unless the user says so', async () => {
    const { api, asApi } = fakeApi();
    const ref = cloudRef(account, file());
    const ask = vi.fn();

    api.update.mockRejectedValueOnce(conflict());
    ask.mockResolvedValueOnce(null);
    expect(await saveCloudFile(ref, 'mine', { api: asApi, askSaveConflict: ask })).toBeNull();
    expect(ask).toHaveBeenCalledWith('notes.md', '2026-02-02T00:00:00Z');
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(api.upload).not.toHaveBeenCalled();

    api.update.mockRejectedValueOnce(conflict()).mockResolvedValueOnce(file({ revision: 'r10' }));
    ask.mockResolvedValueOnce('overwrite');
    const forced = await saveCloudFile(ref, 'mine', { api: asApi, askSaveConflict: ask });
    expect(api.update.mock.calls[2][3]).toBeNull();
    expect(forced!.cloud!.revision).toBe('r10');

    api.update.mockRejectedValueOnce(conflict());
    api.upload.mockResolvedValueOnce(file({ id: 'id:2', name: 'notes (my copy).md', revision: 'c1' }));
    ask.mockResolvedValueOnce('copy');
    const copy = await saveCloudFile(ref, 'mine', { api: asApi, askSaveConflict: ask });
    expect(api.upload.mock.calls[0].slice(0, 3)).toEqual(['dropbox:1', '/Docs', 'notes (my copy).md']);
    expect(copy).toMatchObject({ name: 'notes (my copy).md', cloud: { id: 'id:2', revision: 'c1' } });

    api.update.mockRejectedValueOnce(new ConnectError('Dropbox storage is full.', 507, 'quota_exceeded'));
    await expect(saveCloudFile(ref, 'mine', { api: asApi, askSaveConflict: ask })).rejects.toThrow('storage is full');
  });

  it('writes an .xlsx back into a Google Sheet cell by cell, not as a file', async () => {
    const { api, asApi } = fakeApi();
    api.sheetsPush.mockResolvedValue({ file: { ...sheet, revision: 'v2' } });
    const ref = cloudRef(google, sheet, 'Budget.xlsx');
    const saved = await saveCloudFile(ref, new Uint8Array([9]), { api: asApi });
    expect(api.sheetsPush.mock.calls[0][0]).toBe('google:1');
    expect(api.sheetsPush.mock.calls[0][1].name).toBe('Budget.xlsx');
    expect(api.sheetsPush.mock.calls[0][2]).toEqual({ id: 'g1', ifRevision: 'v1' });
    expect(api.update).not.toHaveBeenCalled();
    expect(saved!.cloud!.revision).toBe('v2');
  });

  it('is what saveFile does for a cloud ref', async () => {
    const mod = await import('./cloudFiles');
    const spy = vi.spyOn(mod, 'saveCloudFile').mockResolvedValue(null);
    const ref = cloudRef(account, file());
    await saveFile(ref, 'x', [FILE_TYPES.markdown]);
    expect(spy).toHaveBeenCalledWith(ref, 'x');
    spy.mockRestore();
  });
});

describe('save to cloud', () => {
  it('uploads a new file where the user chose', async () => {
    const { api, asApi } = fakeApi();
    api.upload.mockResolvedValue(file({ id: 'id:9', name: 'report.md', revision: 'n1' }));
    const pick = vi.fn(async () => ({ mode: 'save' as const, account, parent: '/Team', name: 'report.md', asGoogleSheet: false }));
    const ref = await saveToCloud(null, '# report', [FILE_TYPES.markdown], 'report.md', { api: asApi, pick });
    expect(pick).toHaveBeenCalledWith({ mode: 'save', types: [FILE_TYPES.markdown], suggestedName: 'report.md', allowGoogleSheet: false });
    expect(api.upload.mock.calls[0].slice(0, 3)).toEqual(['dropbox:1', '/Team', 'report.md']);
    expect(ref).toMatchObject({ name: 'report.md', writable: true, cloud: { id: 'id:9', revision: 'n1' } });
  });
  it('can make a Google Sheet, replace a chosen file, or be cancelled', async () => {
    const { api, asApi } = fakeApi();
    api.sheetsPush.mockResolvedValue({ file: sheet });
    const asSheet = await saveToCloud({ name: 'Budget.xlsx', writable: false }, new Uint8Array(1), [FILE_TYPES.excel], 'x', { api: asApi,
      pick: async (o) => { expect(o.allowGoogleSheet).toBe(true); return { mode: 'save', account: google, parent: null, name: 'Budget.xlsx', asGoogleSheet: true }; } });
    expect(api.sheetsPush.mock.calls[0][2]).toEqual({ parent: null });
    expect(asSheet).toMatchObject({ name: 'Budget.xlsx', cloud: { native: 'gsheet' } });

    api.update.mockResolvedValue(file({ revision: 'r5' }));
    await saveToCloud(null, 'x', [], 'notes.md', { api: asApi, pick: async () => ({ mode: 'save', account, parent: '/Docs', name: 'notes.md', asGoogleSheet: false, replace: file() }) });
    expect(api.update.mock.calls[0].slice(0, 2)).toEqual(['dropbox:1', 'id:1']);
    expect(api.upload).not.toHaveBeenCalled();

    expect(await saveToCloud(null, 'x', [], 'n.md', { api: asApi, pick: async () => null })).toBeNull();
  });
});
