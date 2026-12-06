/**
 * JSON diff worker for Smart JSON Diff and JSON Compare. Parsing, aligning, diffing and
 * building patches and reports all happen here, so the page stays responsive on large files.
 *
 * in:  { type: 'compare', id, left, right, options, view: { align, sortKeys, cap, rows }, names }
 *        left / right are strings or File/Blob objects (read here, not on the page)
 *      { type: 'export', id, format }      'patch' | 'merge' | 'csv' | 'text' | 'html' | 'diffs'
 *      { type: 'transform', id, side, op, text }   op: 'format' | 'minify' | 'sort'
 * out: { type: 'progress', id, phase }
 *      { type: 'result', id, payload } | { type: 'export', id, format, text, note } | { type: 'transform', id, side, text }
 *      { type: 'error', id, message }
 */
import {
  diffJson, detectKeys, alignForView, lineLocator, jsonPatch, mergePatch, mergePatchIsLossy,
  diffsToCsv, textReport, htmlReport, preview, parseJsonOrLines, sortKeysDeep,
} from './jsonDiff.js';

/* eslint-disable no-restricted-globals */

let last = null; // what the last comparison produced, kept for exports

const read = async (src) => (typeof src === 'string' ? src : src.text());
const progress = (id, phase) => self.postMessage({ type: 'progress', id, phase });

async function compare({ id, left, right, options, view = {}, names = {} }) {
  const t0 = performance.now();
  progress(id, 'Reading');
  const leftText = await read(left), rightText = await read(right);
  if (!leftText.trim()) throw new Error('The left side is empty.');
  if (!rightText.trim()) throw new Error('The right side is empty.');
  progress(id, 'Parsing left');
  const rawLeft = parseJsonOrLines(leftText, 'Left');
  progress(id, 'Parsing right');
  const rawRight = parseJsonOrLines(rightText, 'Right');

  let a = rawLeft, b = rawRight, opts = { ...options };
  if (view.align) {
    progress(id, 'Aligning records');
    const keys = opts.arrays === 'key' ? detectKeys(rawLeft, rawRight, opts) : {};
    const how = { sortKeys: view.sortKeys !== false, sortArrays: opts.arrays !== 'index' };
    a = alignForView(rawLeft, keys, how);
    b = alignForView(rawRight, keys, how);
  }

  progress(id, 'Comparing');
  let lastTick = 0;
  opts.onProgress = (n) => { const now = performance.now(); if (now - lastTick > 200) { lastTick = now; progress(id, `Comparing (${n.toLocaleString()} values)`); } };
  const result = diffJson(a, b, opts);

  const cap = view.cap ?? 4_000_000;
  const showText = leftText.length <= cap && rightText.length <= cap;
  let leftView = null, rightView = null;
  let locL = null, locR = null;
  if (showText) {
    progress(id, 'Preparing the view');
    leftView = JSON.stringify(a, null, 2);
    rightView = JSON.stringify(b, null, 2);
    if (leftView.length > cap * 3 || rightView.length > cap * 3) { leftView = null; rightView = null; }
    else { locL = lineLocator(a); locR = lineLocator(b); }
  }

  const rowCap = view.rows ?? 50_000;
  const rows = [];
  for (let i = 0; i < result.diffs.length && i < rowCap; i++) {
    const d = result.diffs[i];
    rows.push({
      i, op: d.op, label: d.label, field: d.field,
      l: d.op === 'moved' ? `position ${d.from}` : preview(d.left), r: d.op === 'moved' ? `position ${d.to}` : preview(d.right),
      ll: locL && d.op !== 'added' ? locL(d.pl) : 0,
      rl: locR && d.op !== 'removed' ? locR(d.pr) : 0,
      // an added or removed value has no line on the other side: point at its parent there
      lp: locL && d.op === 'added' ? locL(d.pl.slice(0, -1)) : 0,
      rp: locR && d.op === 'removed' ? locR(d.pr.slice(0, -1)) : 0,
    });
  }

  last = { id, rawLeft, rawRight, result, names };
  self.postMessage({
    type: 'result', id,
    payload: {
      summary: result.summary, byField: result.byField.slice(0, 2000), fieldCount: result.byField.length, keys: result.keys,
      truncated: result.truncated, rows, rowsCapped: result.diffs.length > rows.length,
      leftView, rightView, viewSkipped: !leftView,
      sizes: { left: leftText.length, right: rightText.length },
      elapsed: Math.round(performance.now() - t0),
    },
  });
}

function exportAs({ id, format }) {
  if (!last) throw new Error('Run a comparison first.');
  const { rawLeft, rawRight, result, names } = last;
  let text = '', note = '';
  if (format === 'patch') text = JSON.stringify(jsonPatch(rawLeft, rawRight), null, 2);
  else if (format === 'merge') {
    const p = mergePatch(rawLeft, rawRight);
    text = p === undefined ? '{}' : JSON.stringify(p, null, 2);
    const rootArray = Array.isArray(rawLeft) || Array.isArray(rawRight);
    if (rootArray) note = 'The root is an array, so the merge patch replaces the whole document.';
    else if (mergePatchIsLossy(rawRight)) note = 'The right side contains null values. A merge patch reads null as "remove this key", so applying it will not reproduce those nulls. Use JSON Patch for an exact result.';
  } else if (format === 'csv') text = diffsToCsv(result.diffs);
  else if (format === 'text') text = textReport(result, names);
  else if (format === 'html') text = htmlReport(result, names);
  else if (format === 'diffs') text = JSON.stringify(result.diffs.map((d) => ({ change: d.op, path: d.label, left: d.left, right: d.right, ...(d.op === 'moved' ? { from: d.from, to: d.to } : {}) })), null, 2);
  else throw new Error(`Unknown export format: ${format}`);
  self.postMessage({ type: 'export', id, format, text, note });
}

async function transform({ id, side, op, text }) {
  const src = await read(text);
  const v = parseJsonOrLines(src, 'This side');
  const out = op === 'minify' ? JSON.stringify(v) : JSON.stringify(op === 'sort' ? sortKeysDeep(v) : v, null, 2);
  self.postMessage({ type: 'transform', id, side, text: out });
}

self.onmessage = async (e) => {
  const msg = e.data || {};
  try {
    if (msg.type === 'compare') await compare(msg);
    else if (msg.type === 'export') exportAs(msg);
    else if (msg.type === 'transform') await transform(msg);
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, for: msg.type, side: msg.side, format: msg.format, message: err?.message || String(err) });
  }
};
