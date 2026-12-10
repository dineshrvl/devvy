/// <reference lib="webworker" />
// Data Profiler off the main thread: read the file (or text) and profile it, so a large file never
// freezes the page. Messages: in {id, file?, text?, sheet?, options}; out {id, type: progress|done|error}.
import { profileTable, type ProfileOptions } from './_profile';
import { tableFromFile, tableFromText } from './_tableFile';

self.onmessage = async (e: MessageEvent<{ id: number; file?: File; text?: string; sheet?: string; options?: ProfileOptions }>) => {
  const { id, file, text, sheet, options } = e.data;
  try {
    const table = file ? await tableFromFile(file, sheet) : tableFromText(text ?? '');
    let last = 0;
    const profile = profileTable(table, options, (share) => {
      const now = Date.now();
      if (now - last > 100) { last = now; postMessage({ id, type: 'progress', share }); }
    });
    postMessage({ id, type: 'done', profile, preview: { columns: table.columns, rows: table.rows.slice(0, 200) } });
  } catch (err) {
    postMessage({ id, type: 'error', message: (err as Error)?.message || 'The data could not be read.' });
  }
};
