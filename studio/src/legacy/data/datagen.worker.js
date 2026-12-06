/**
 * Data Generator worker: builds the rows and the output file off the page thread.
 *
 * in:  { type: 'generate', id, mode: 'fields' | 'schema', fields, schema, count, seed, locale, format, opts, previewRows }
 * out: { type: 'progress', id, done, total }
 *      { type: 'done', id, blob, preview, previewRows, rows, bytes, elapsed, columns }
 *      { type: 'error', id, message }
 */
import { createRowGenerator, createSchemaGenerator, createWriter, columnsOf, columnKinds, flatten, EXCEL_MAX_ROWS } from './datagen.js';

/* eslint-disable no-restricted-globals */

export const EXCEL_PRACTICAL_ROWS = 250_000;
const CHUNK_CHARS = 2_000_000;
const PREVIEW_CHARS = 400_000;

async function generate(m) {
  const t0 = performance.now();
  const count = Math.max(1, Math.min(Math.floor(Number(m.count) || 1), 1_000_000));
  const { allFakers } = await import('@faker-js/faker');
  const faker = allFakers[m.locale] || allFakers.en;
  const hasSeed = m.seed !== '' && m.seed !== null && m.seed !== undefined && Number.isFinite(Number(m.seed));
  if (hasSeed) faker.seed(Number(m.seed)); else faker.seed();
  // Relative dates are measured from the start of today (UTC), so a seed repeats within the day.
  const now = new Date(); now.setUTCHours(0, 0, 0, 0);
  faker.setDefaultRefDate(now);

  let make;
  if (m.mode === 'schema') {
    let schema;
    try { schema = JSON.parse(m.schema); } catch (e) { throw new Error(`The schema is not valid JSON: ${e.message}`); }
    make = createSchemaGenerator(schema, { faker, now });
  } else {
    let compile;
    if ((m.fields || []).some((f) => f.type === 'formula')) {
      const math = await import('mathjs');
      compile = (expr) => { const code = math.compile(expr); return (scope) => code.evaluate({ ...scope }); };
    }
    make = createRowGenerator(m.fields || [], { faker, compile, now });
  }

  const format = m.format || 'json';
  if (format === 'xlsx' && count > EXCEL_PRACTICAL_ROWS) throw new Error(`Excel output is limited to ${EXCEL_PRACTICAL_ROWS.toLocaleString()} rows here (a sheet holds at most ${EXCEL_MAX_ROWS.toLocaleString()}, and building it needs a lot of memory). Use CSV for more rows.`);

  // The first rows decide the columns of the flat formats.
  const headCount = Math.min(count, 200);
  const head = [];
  for (let i = 0; i < headCount; i++) head.push(make(i));
  const columns = columnsOf(head);
  const opts = { ...(m.opts || {}), kinds: columnKinds(columns, head, m.mode === 'schema' ? [] : m.fields) };

  const previewCount = Math.min(count, m.previewRows || 100);
  const previewFormat = format === 'xlsx' ? 'csv' : format;
  const pw = createWriter(previewFormat, columns, opts);
  let preview = pw.head();
  for (let i = 0; i < previewCount && preview.length < PREVIEW_CHARS; i++) preview += pw.row(head[i], i);
  preview += pw.tail();
  if (preview.length > PREVIEW_CHARS) preview = preview.slice(0, PREVIEW_CHARS);

  let last = performance.now();
  const tick = (done) => { const n = performance.now(); if (n - last > 120) { last = n; self.postMessage({ type: 'progress', id: m.id, done, total: count }); } };

  let blob;
  if (format === 'xlsx') {
    const XLSX = await import('xlsx');
    const cell = (v) => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v).slice(0, 32767) : typeof v === 'string' && v.length > 32767 ? v.slice(0, 32767) : v);
    const aoa = [columns];
    for (let i = 0; i < count; i++) {
      const f = flatten(i < headCount ? head[i] : make(i));
      aoa.push(columns.map((c) => cell(f[c])));
      if ((i & 1023) === 0) tick(i);
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = columns.map((c) => ({ wch: Math.min(40, Math.max(10, c.length + 2)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, String(opts.table || 'Data').replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Data');
    blob = new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  } else {
    const w = createWriter(format, columns, opts);
    const parts = [];
    let buf = [w.head()], size = 0;
    for (let i = 0; i < count; i++) {
      const s = w.row(i < headCount ? head[i] : make(i), i);
      buf.push(s); size += s.length;
      if (size > CHUNK_CHARS) { parts.push(new Blob(buf)); buf = []; size = 0; }
      if ((i & 1023) === 0) tick(i);
    }
    buf.push(w.tail());
    parts.push(new Blob(buf));
    blob = new Blob(parts, { type: m.mime || 'text/plain' });
  }
  self.postMessage({ type: 'done', id: m.id, blob, preview, previewRows: previewCount, previewFormat, rows: count, bytes: blob.size, columns, elapsed: Math.round(performance.now() - t0) });
}

self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.type !== 'generate') return;
  try { await generate(m); } catch (err) { self.postMessage({ type: 'error', id: m.id, message: err?.message || String(err) }); }
};
