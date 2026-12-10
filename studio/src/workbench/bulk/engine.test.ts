import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { bulkPlan } from '~/core/bulk';
import { findEntry } from '~/core/registry';
import { withDefaults } from '~/core/runner';
import type { Mode } from '~/core/types';
import { api } from '~/platform/api';
import {
  autoMap, Batch, coerce, decompose, defaultTemplate, detectHeader, fileNames, readSheet, resultColumns, resultSheet, runItem, splitPasted, summarySheet,
  targetsOf, templateProblems, type Item, type ItemResult, type Source,
} from './engine';
import { csvBlob, xlsxBlob, zipBlob, combinedPdf } from './export';

const modeOf = (id: string): Mode => { const e = findEntry(id)!; return (e.mode ?? e.tool.modes!.find((m) => m.id === id))!; };

/** Run a mode in bulk over items the way the screen does, and return the results. */
async function bulk(id: string, items: Item[], o: { map?: Record<string, Source | null>; opt?: Record<string, unknown>; source?: 'rows' | 'files'; columns?: string[] } = {}) {
  const mode = modeOf(id);
  const plan = bulkPlan(mode)!;
  const map = o.map ?? autoMap(mode, plan, o.columns ?? Object.keys(items[0]?.row ?? {}));
  // An alias (camel-case) opens its mode with some options set, as the store does when it opens a tab.
  const single = { input: {}, opt: withDefaults(mode, { ...findEntry(id)?.opt, ...o.opt } as never), files: {} };
  const b = new Batch(items.length, (i, signal) => runItem({ mode, plan, map, single, item: items[i], source: o.source ?? 'rows', vars: [], api, signal, keep: plan.keep }), 4);
  await b.run();
  return { b, mode, plan, map };
}
const rowsOf = (list: Record<string, string>[]): Item[] => list.map((row, i) => ({ n: i + 1, row }));

describe('reading rows', () => {
  it('reads a pasted list, pasted CSV and cells copied from a sheet', async () => {
    expect(await splitPasted('a@x.com\nb@y.org\n\n')).toEqual([['a@x.com'], ['b@y.org']]);
    expect(await splitPasted('name\tqty\nPen\t2')).toEqual([['name', 'qty'], ['Pen', '2']]);
    expect(await splitPasted('name,qty\n"Pen, blue",2')).toEqual([['name', 'qty'], ['Pen, blue', '2']]);
    // Commas that are not in every line are part of the values.
    expect(await splitPasted('Smith, John\nJane Doe')).toEqual([['Smith, John'], ['Jane Doe']]);
    const s = await readSheet('27AAPFU0939F1ZV\n29AAGCB7383J1Z4');
    expect(s).toMatchObject({ columns: ['Value'], header: false });
    expect(s.rows).toHaveLength(2);
  });

  it('detects a header row', () => {
    expect(detectHeader([['email'], ['a@x.com']])).toBe(true);
    expect(detectHeader([['a@x.com'], ['b@x.com']])).toBe(false);
    expect(detectHeader([['Alice'], ['Bob']])).toBe(false);
    expect(detectHeader([['Price', 'Qty'], ['10', '2'], ['12.5', '3']])).toBe(true);
    expect(detectHeader([['Monthly rent'], ['1200']])).toBe(true);
    expect(detectHeader([['principal', 'years'], ['x', 'y']], ['principal'])).toBe(true);
    expect(detectHeader([['10', '2'], ['12', '3']])).toBe(false);
  });

  it('reads CSV, TSV and Excel files, with a sheet picker', async () => {
    const csv = await readSheet(new File(['﻿name,amount\nA,10\nB,20\n'], 'list.csv'));
    expect(csv).toMatchObject({ columns: ['name', 'amount'], header: true });
    expect(csv.rows[1]).toEqual({ name: 'B', amount: '20' });
    const tsv = await readSheet(new File(['sku\tqty\n001\t3\n'], 'list.tsv'));
    expect(tsv.rows[0]).toEqual({ sku: '001', qty: '3' });
    const xlsx = await xlsxBlob([{ name: 'First', columns: ['a'], rows: [['1']] }, { name: 'Second', columns: ['code', 'name'], rows: [['007', 'Bond']] }]);
    const file = new File([xlsx], 'book.xlsx');
    expect(await readSheet(file)).toMatchObject({ sheets: ['First', 'Second'], sheet: 'First', columns: ['a'] });
    const second = await readSheet(file, { sheet: 'Second' });
    expect(second.rows).toEqual([{ code: '007', name: 'Bond' }]);
    const json = await readSheet(new File([JSON.stringify([{ id: 1, tags: ['x'] }])], 'rows.json'));
    expect(json.rows[0]).toEqual({ id: '1', tags: '["x"]' });
  });
});

describe('mapping columns', () => {
  it('matches columns to fields by name, and puts the first column left in the main field', () => {
    const emi = modeOf('emi-calculator');
    const map = autoMap(emi, bulkPlan(emi)!, ['Loan ID', 'Amount', 'Rate', 'Months']);
    expect(map).toMatchObject({ amount: { col: 'Amount' }, rate: { col: 'Rate' }, months: { col: 'Months' } });
    const camel = modeOf('camel-case');
    expect(autoMap(camel, bulkPlan(camel)!, ['Heading'])).toEqual({ src: { col: 'Heading' } });
    // A choice made by hand stays, even "the same for every row".
    expect(autoMap(emi, bulkPlan(emi)!, ['Amount'], { amount: null })).toEqual({ amount: null });
  });

  it('turns cells into option values', () => {
    const vat = targetsOf(modeOf('vat-calculator'));
    const amount = vat.find((t) => t.id === 'amount')!, dir = vat.find((t) => t.id === 'dir')!;
    expect(coerce(amount, '1,234.50')).toBe(1234.5);
    expect(coerce(amount, '1.234,50')).toBe(1234.5);
    expect(coerce(amount, '₹ 999')).toBe(999);
    expect(() => coerce(amount, 'abc')).toThrow(/not a number/);
    expect(coerce(dir, String((dir.spec as { choices: { label: string }[] }).choices[1].label).toUpperCase())).toBe((dir.spec as { choices: { value: string }[] }).choices[1].value);
    expect(() => coerce(dir, 'sideways')).toThrow(/is not one of/);
    const hmac = targetsOf(modeOf('hash-generator')).find((t) => t.id === 'hmac')!;
    expect(coerce(hmac, 'Yes')).toBe(true);
    expect(coerce(hmac, '')).toBe(false);
    expect(() => coerce(hmac, 'maybe')).toThrow(/yes or no/);
  });
});

describe('running in bulk', () => {
  it('adds text results as columns and keeps every original column', async () => {
    const items = rowsOf([{ id: '1', title: 'hello world' }, { id: '2', title: 'Bulk mode rocks' }, { id: '3', title: '' }]);
    const { b } = await bulk('camel-case', items, { map: { src: { col: 'title' } } });
    expect(b.counts).toMatchObject({ ok: 2, skipped: 1, error: 0 });
    const sheet = resultSheet(items, ['id', 'title'], b.results, [], undefined);
    expect(sheet.columns).toEqual(['id', 'title', 'Result', 'Status', 'Error', 'Output files']);
    expect(sheet.rows[0]).toEqual(['1', 'hello world', 'helloWorld', 'Done', '', '']);
    expect(sheet.rows[2][3]).toBe('Skipped');
  });

  it('validates a list: the outcome and the normalised value are columns, errors stay per row', async () => {
    const items = rowsOf([{ GSTIN: '27AAPFU0939F1ZV' }, { GSTIN: '27AAPFU0939F1ZX' }, { GSTIN: '29AAGCB7383J1Z4' }]);
    const { b } = await bulk('gstin-validator', items);
    const sheet = resultSheet(items, ['GSTIN'], b.results, []);
    expect(sheet.columns.slice(0, 4)).toEqual(['GSTIN', 'Result', 'Outcome', 'Details']);
    expect(sheet.rows.map((r) => r[2])).toEqual(['Valid', 'Not valid', 'Valid']);
  });

  it('runs a calculator per row from its columns, and names a constant headline after itself', async () => {
    const items = rowsOf([{ amount: '1000', rate: '10' }, { amount: '250', rate: '5' }, { amount: 'lots', rate: '5' }]);
    const { b } = await bulk('simple-interest', items, { opt: { years: 2 } });
    expect(b.counts).toMatchObject({ ok: 2, error: 1 });
    expect(b.results[2]!.message).toMatch(/not a number/);
    const rc = resultColumns(b.results);
    const head = rc.rename.get('Result');
    expect(head && head !== 'Result').toBe(true);
    const sheet = resultSheet(items, ['amount', 'rate'], b.results, []);
    expect(sheet.columns[2]).toBe(head);
    expect(sheet.rows[0][2]).toMatch(/200/);
  });

  it('keeps only the parts asked for: SHA-256 of each row', async () => {
    const items = rowsOf([{ text: 'abc' }]);
    const { b, plan } = await bulk('hash-generator', items);
    const keep = (n: string) => !plan.keep || plan.keep.includes(n);
    const sheet = resultSheet(items, ['text'], b.results, [], keep);
    expect(sheet.columns).toEqual(['text', 'SHA-256', 'Status', 'Error', 'Output files']);
    expect(sheet.rows[0][1]).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('makes files per row, named from a template, de-duplicated and safe', async () => {
    const items = rowsOf([{ sku: 'A/1', name: 'Pen' }, { sku: 'A/1', name: 'Pen' }, { sku: 'B:2', name: 'Ink' }]);
    const { b } = await bulk('barcode-2d', items, { map: { value: { col: 'sku' } }, opt: { type: 'qrcode' } });
    expect(b.counts.ok).toBe(3);
    const svg = b.results.map((r) => r!.files.filter((f) => f.part === 'SVG'));
    expect(svg[0]).toHaveLength(1);
    const names = fileNames(items, b.results.map((r) => ({ ...r!, files: r!.files.filter((f) => f.part === 'SVG') })), '{name}-{sku}.svg');
    expect(names.flat()).toEqual(['Pen-A-1.svg', 'Pen-A-1-2.svg', 'Ink-B-2.svg']);
    expect(templateProblems('{name}-{nope}', ['name'])).toEqual(['nope']);
    expect(defaultTemplate('rows', ['SKU', 'qty'])).toBe('{n}-{SKU}');
  });

  it('runs a file mode on each file, and reads files as text for text tools', async () => {
    const files = [new File(['{"b":1,"a":[1,2]}'], 'one.json'), new File(['not json'], 'two.json'), new File(['[{"x":1}]'], 'three.json')];
    const items = files.map((file, i) => ({ n: i + 1, file }));
    const { b } = await bulk('json-sort-keys', items, { source: 'files' });
    expect(b.counts).toMatchObject({ ok: 2, error: 1 });
    expect(await b.results[0]!.files[0].blob.text()).toMatch(/"a"[\s\S]*"b"/);
    const names = fileNames(items, b.results, '{file}-sorted');
    expect(names[0][0]).toMatch(/^one-sorted\.json$/);
    const summary = summarySheet(items, b.results, names);
    expect(summary.rows.map((r) => r[2])).toEqual(['Done', 'Failed', 'Done']);
  });
});

describe('the queue', () => {
  const ok = (): ItemResult => ({ status: 'ok', fields: [], files: [], ms: 0 });
  it('runs a few at a time, keeps going past errors and retries the failed ones', async () => {
    let live = 0, most = 0, calls = 0;
    const fail = new Set([2, 5]);
    const b = new Batch(10, async (i) => {
      calls++; live++; most = Math.max(most, live);
      await new Promise((r) => setTimeout(r, 2));
      live--;
      if (fail.has(i)) throw new Error(`row ${i} broke`);
      return ok();
    }, 3);
    await b.run();
    expect(most).toBe(3);
    expect(b.counts).toMatchObject({ ok: 8, error: 2, done: 10 });
    expect(b.results[2]!.message).toBe('row 2 broke');
    fail.clear();
    await b.retryFailed();
    expect(calls).toBe(12);
    expect(b.counts).toMatchObject({ ok: 10, error: 0 });
  });

  it('pauses, resumes and cancels', async () => {
    let gate!: () => void;
    const first = new Promise<void>((r) => { gate = r; });
    const b = new Batch(6, async (i) => { if (i === 0) await first; return ok(); }, 1);
    const done = b.run();
    b.pause();
    gate();
    await new Promise((r) => setTimeout(r, 10));
    expect(b.state).toBe('paused');
    expect(b.counts.done).toBe(1);
    b.resume();
    await done;
    expect(b.counts.done).toBe(6);

    const c = new Batch(100, async () => { await new Promise((r) => setTimeout(r, 1)); return ok(); }, 2);
    const run = c.run();
    await new Promise((r) => setTimeout(r, 8));
    c.cancel();
    await run;
    expect(c.state).toBe('cancelled');
    expect(c.counts.done).toBeLessThan(100);
    await c.rest();
    expect(c.counts.done).toBe(100);
  });
});

describe('outputs', () => {
  it('takes a result apart into columns and files', () => {
    const png = new Blob(['x'], { type: 'image/png' });
    const d = decompose({ kind: 'multi', parts: [
      { title: 'PNG', output: { kind: 'image', blob: png, filename: 'code.png' } },
      { title: 'Details', output: { kind: 'kv', rows: [{ label: 'Size', value: '512' }] } },
      { title: 'Rows', output: { kind: 'table', columns: ['a'], rows: [[1], [2]] } },
    ] }, 'column');
    expect(d.files.map((f) => [f.part, f.name])).toEqual([['PNG', 'code.png'], ['Rows', 'table.csv']]);
    expect(d.fields).toEqual([['Size', '512'], ['Rows (rows)', '2']]);
    expect(decompose({ kind: 'code', value: 'x', language: 'json' }, 'file').files[0].name).toBe('output.json');
  });

  it('writes a ZIP a file at a time, and one combined PDF', async () => {
    const zip = await zipBlob([{ name: 'a.txt', blob: new Blob(['hello']) }, { name: 'b/c.png', blob: new Blob([new Uint8Array([1, 2, 3])]) }, { name: 'empty.txt', blob: new Blob([]) }]);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(strFromU8(files['a.txt'])).toBe('hello');
    expect([...files['b/c.png']]).toEqual([1, 2, 3]);
    expect(files['empty.txt']).toHaveLength(0);
    const { PDFDocument } = await import('pdf-lib');
    const one = await PDFDocument.create(); one.addPage(); one.addPage();
    const pdf = new Blob([await one.save() as BlobPart]);
    const r = await combinedPdf([{ name: 'x.pdf', blob: pdf }, { name: 'y.pdf', blob: pdf }, { name: 'notes.txt', blob: new Blob(['x']) }]);
    expect(r).toMatchObject({ pages: 4, skipped: 1 });
    expect([...new Uint8Array(await csvBlob({ columns: ['a'], rows: [['é']] }).arrayBuffer())].slice(0, 3)).toEqual([0xef, 0xbb, 0xbf]);
  });
});
