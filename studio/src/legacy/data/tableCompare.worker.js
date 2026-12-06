/**
 * Data Compare worker: reads the two files and compares schema and rows off the page thread.
 *
 * in:  { type: 'load', id, side, file }                     -> { type: 'loaded', id, side, name, tables: [{ name, columns, rows }] }
 *      { type: 'compare', id, left, right, options }         left/right: table name; options: { compareData, keys, ignoreColumns, ignoreCase, ignoreColumnCase, trim, tolerance }
 *                                                            -> { type: 'result', id, payload }
 *      { type: 'export', id, what }                          what: 'schema' | 'changes' | 'onlyLeft' | 'onlyRight' | 'json'  -> { type: 'export', id, what, text }
 *      { type: 'error', id, side?, message }
 */
import { readTables, inferSchema, compareSchemas, compareRows, detectKeyColumns, schemaCsv, changesCsv, rowsCsv } from './tableCompare.js';

/* eslint-disable no-restricted-globals */

const files = { left: null, right: null };
let last = null;
const SHOWN = 500;

async function load({ id, side, file }) {
  const [Papa, XLSX] = await Promise.all([import('papaparse'), import('xlsx')]);
  const tables = await readTables(file, { Papa: Papa.default || Papa, XLSX });
  files[side] = { name: file.name, tables };
  self.postMessage({ type: 'loaded', id, side, name: file.name, tables: tables.map((t) => ({ name: t.name, columns: t.columns, rows: t.rows.length })) });
}

function compare({ id, left, right, options = {} }) {
  const t0 = performance.now();
  const lt = files.left?.tables.find((t) => t.name === left), rt = files.right?.tables.find((t) => t.name === right);
  if (!lt || !rt) throw new Error('Choose a table on both sides.');
  const ls = inferSchema(lt), rs = inferSchema(rt);
  const schema = compareSchemas(ls, rs, options);
  let rows = null;
  if (options.compareData !== false) {
    const wanted = (options.keys || []).filter(Boolean);
    const auto = wanted.length ? [] : detectKeyColumns(lt, rt, ls, rs);
    rows = compareRows(lt, rt, { ...options, keys: wanted.length ? wanted : auto });
    rows.autoKey = !wanted.length && auto.length > 0;
  }
  last = { lt, rt, schema, rows };
  self.postMessage({
    type: 'result', id,
    payload: {
      left: { file: files.left.name, table: lt.name, rows: lt.rows.length, columns: lt.columns },
      right: { file: files.right.name, table: rt.name, rows: rt.rows.length, columns: rt.columns },
      schema,
      rows: rows && {
        keys: rows.keys, missingKeys: rows.missingKeys, autoKey: rows.autoKey, mode: rows.mode, comparedColumns: rows.comparedColumns,
        same: rows.same, changedRows: rows.changed.length, cellChanges: rows.cellChanges, onlyLeftCount: rows.onlyLeft.length, onlyRightCount: rows.onlyRight.length,
        duplicateKeys: rows.duplicateKeys, byColumn: rows.byColumn,
        changed: rows.changed.slice(0, SHOWN), onlyLeft: rows.onlyLeft.slice(0, SHOWN), onlyRight: rows.onlyRight.slice(0, SHOWN), shown: SHOWN,
      },
      elapsed: Math.round(performance.now() - t0),
    },
  });
}

function exportAs({ id, what }) {
  if (!last) throw new Error('Run a comparison first.');
  const { lt, rt, schema, rows } = last;
  let text;
  if (what === 'schema') text = schemaCsv(schema);
  else if (what === 'changes') text = changesCsv(rows);
  else if (what === 'onlyLeft') text = rowsCsv(lt.columns, rows.onlyLeft);
  else if (what === 'onlyRight') text = rowsCsv(rt.columns, rows.onlyRight);
  else if (what === 'json') text = JSON.stringify({ schema: schema.rows.map((r) => ({ column: r.column, status: r.status, leftType: r.left?.type ?? null, rightType: r.right?.type ?? null, notes: r.notes })), data: rows && { keys: rows.keys, same: rows.same, changed: rows.changed, onlyLeft: rows.onlyLeft, onlyRight: rows.onlyRight } }, null, 2);
  else throw new Error(`Unknown export: ${what}`);
  self.postMessage({ type: 'export', id, what, text });
}

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    if (m.type === 'load') await load(m);
    else if (m.type === 'compare') compare(m);
    else if (m.type === 'export') exportAs(m);
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, for: m.type, side: m.side, message: err?.message || String(err) });
  }
};
