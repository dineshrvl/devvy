/**
 * Saving outputs of the data tools to real files through the app's file service: a native
 * Save dialog in the desktop app, the browser's save picker in Chromium, a download elsewhere.
 */
import { toast } from 'sonner';
import { FILE_TYPES, openFile, saveFileAs, saveSupport } from '~/platform/files';

export const SAVE_TYPES = {
  json: FILE_TYPES.json, csv: FILE_TYPES.csv, tsv: FILE_TYPES.tsv, xlsx: FILE_TYPES.excel, html: FILE_TYPES.html, text: FILE_TYPES.text,
  ndjson: { description: 'JSON Lines', extensions: ['ndjson', 'jsonl'], mime: 'application/x-ndjson' },
  xml: { description: 'XML', extensions: ['xml'], mime: 'application/xml' },
  yaml: { description: 'YAML', extensions: ['yaml', 'yml'], mime: 'application/yaml' },
  sql: { description: 'SQL script', extensions: ['sql'], mime: 'application/sql' },
  patch: { description: 'Unified diff', extensions: ['patch', 'diff'], mime: 'text/x-diff' },
  jsonAny: { description: 'JSON', extensions: ['json', 'jsonl', 'ndjson', 'txt'], mime: 'application/json' },
  tables: { description: 'Tables', extensions: ['csv', 'tsv', 'txt', 'xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'json', 'jsonl', 'ndjson'], mime: 'text/csv' },
};

/** 'Save As' where a location can be chosen, 'Download' where the browser can only download. */
export const saveVerb = () => (saveSupport() === 'download' ? 'Download' : 'Save As');

/** Ask where to save and write. Resolves to the saved file's ref, or null when cancelled or failed. */
export async function saveOut(name, data, type) {
  try {
    const ref = await saveFileAs(name, data, type ? [type] : []);
    if (ref) toast.success(ref.writable ? `Saved ${ref.name}` : `Downloaded ${ref.name}`);
    return ref;
  } catch (e) {
    toast.error(`Could not save: ${e?.message || e}`);
    return null;
  }
}

/** Ask for a file. Resolves to the File (with its name), or null when cancelled or failed. */
export async function pickFile(type) {
  try { return (await openFile(type ? [type] : []))?.file ?? null; }
  catch (e) { toast.error(`Could not open the file: ${e?.message || e}`); return null; }
}
