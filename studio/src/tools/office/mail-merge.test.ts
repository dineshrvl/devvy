import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { asFile } from './_testkit';
import { mammothText, p, paragraphs, rawDocx, W, docXml } from './_wordTestkit';
import { autoMap, buildRecords, fileName, fill, inspectTemplate, joinFilled, parseTag, parser, readData, SAMPLE_CSV, sampleTemplate, uniqueNames } from './_mail';
import tool from './mail-merge';

const text = async (b: Uint8Array | Blob) => (await mammothText(b)).replace(/\n+/g, '\n').trim();

describe('data files', () => {
  it('reads CSV with a header row', async () => {
    const d = await readData(asFile(SAMPLE_CSV, 'orders.csv'));
    expect(d.columns).toEqual(['order', 'first_name', 'last_name', 'company', 'date', 'balance', 'currency', 'vip', 'item', 'qty']);
    expect(d.rows).toHaveLength(5);
    expect(d.rows[3].company).toBe('Bombe & Co');
  });
  it('reads JSON arrays, wrapped arrays and single objects', async () => {
    expect((await readData(asFile('[{"a":1},{"a":2,"b":[{"x":1}]}]', 'd.json'))).columns).toEqual(['a', 'b']);
    const wrapped = await readData(asFile('{"people":[{"name":"Ada"}]}', 'd.json'));
    expect(wrapped.rows).toEqual([{ name: 'Ada' }]);
    expect(wrapped.note).toContain('people');
    expect((await readData(asFile('{"name":"Ada"}', 'd.json'))).rows).toHaveLength(1);
    await expect(readData(asFile('[1,2]', 'd.json'))).rejects.toThrow(/array of objects/);
    await expect(readData(asFile('{oops', 'd.json'))).rejects.toThrow(/not valid/);
  });
  it('reads a chosen sheet of a workbook with values as displayed', async () => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['name', 'amount'], ['Ada', 1234.5]]), 'People');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['city'], ['Leeds']]), 'Places');
    wb.Sheets.People.B2.z = '#,##0.00';
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const d = await readData(asFile(bytes, 'd.xlsx'));
    expect(d.sheets).toEqual(['People', 'Places']);
    expect(d.rows).toEqual([{ name: 'Ada', amount: '1,234.50' }]);
    expect((await readData(asFile(bytes, 'd.xlsx'), 'Places')).rows).toEqual([{ city: 'Leeds' }]);
  });
});

describe('template language', () => {
  const get = (tag: string, scope: unknown, ctx: object = {}) => parser(tag).get(scope, { num: 0, ...ctx });
  it('fields, paths, comparisons and filters', () => {
    expect(parseTag('total >= 100 | upper')).toEqual({ path: 'total', op: '>=', right: '100', filters: [{ name: 'upper', arg: undefined }] });
    expect(get('name', { name: 'Ada' })).toBe('Ada');
    expect(get('First Name', { 'First Name': 'Ada' })).toBe('Ada');
    expect(get('user.city', { user: { city: 'Leeds' } })).toBe('Leeds');
    expect(get('.', 'x')).toBe('x');
    expect(get('$index', {}, { scopePathItem: [2] })).toBe(3);
    expect(get('name | upper', { name: 'Ada' })).toBe('ADA');
    expect(get('name | title', { name: "ADA o'neil-smith" })).toBe("Ada O'Neil-Smith");
    expect(get('nick | default:"friend"', {})).toBe('friend');
    expect(get('amount | number:2', { amount: '1234.5' })).toBe('1,234.50');
    expect(get('balance > 500', { balance: '1,250.50' })).toBe(true);
    expect(get('balance > 500', { balance: '320' })).toBe(false);
    expect(get('country == "UK"', { country: 'UK' })).toBe(true);
    expect(get('country == “UK”', { country: 'UK' })).toBe(true);
    expect(get('country != other', { country: 'UK', other: 'FR' })).toBe(true);
    expect(get('missing', {})).toBeUndefined();
    // a comparison on a field missing in an inner scope defers to the outer scope
    expect(get('balance > 500', {}, { num: 1 })).toBeUndefined();
  });
  it('finds the fields and sections of a template and maps them to columns', async () => {
    const info = await inspectTemplate(await sampleTemplate());
    expect(info.fields.sort()).toEqual(['balance', 'company', 'currency', 'date', 'first_name', 'item', 'last_name', 'qty', 'rows', 'vip']);
    expect(info.sections.sort()).toEqual(['balance', 'rows', 'vip']);
    expect(autoMap(['first_name', 'Last Name', 'user.city', 'nope'], ['First Name', 'last_name', 'City'])).toEqual({ first_name: 'First Name', 'Last Name': 'last_name', 'user.city': 'City' });
  });
  it('explains template mistakes', async () => {
    await expect(inspectTemplate(await rawDocx(p('Dear {name')))).rejects.toThrow(/The template has a problem/);
    await expect(inspectTemplate(await rawDocx(p('{#open} never closed')))).rejects.toThrow(/problem/);
    await expect(inspectTemplate(new Uint8Array([1, 2, 3]))).rejects.toThrow(/could not be read/);
  });
});

describe('merging', () => {
  it('fills fields, conditions and loops per record', async () => {
    const tpl = await sampleTemplate();
    const data = await readData(asFile(SAMPLE_CSV, 'orders.csv'));
    const info = await inspectTemplate(tpl);
    const records = buildRecords(data.rows, { mapping: autoMap(info.fields, data.columns), sections: info.sections, groupBy: 'order' });
    expect(records).toHaveLength(3);
    const ada = await text(await fill(tpl, records[0]));
    expect(ada).toBe(['ANALYTICAL ENGINES LTD', '3 March 2025', 'Dear Ada Lovelace,', 'Thank you for your order. Your balance is 1,250.50 GBP.', 'As your balance is over 500, a 5% discount has been applied.',
      'As a priority customer you have free delivery.', 'Items in this order:', '1. Punch cards x 200', '2. Gear set x 4', 'Yours sincerely,', 'Accounts team'].join('\n'));
    const grace = await text(await fill(tpl, records[1]));
    expect(grace).not.toContain('discount');
    expect(grace).toContain('Delivery is charged at the standard rate.');
    expect(grace).toContain('1. Manual x 1');
    expect(grace).toContain('COMPILER WORKS');
  });
  it('maps differently named columns and handles missing values', async () => {
    const tpl = await rawDocx(p('Hello {name}, ref {ref}.'));
    const recs = buildRecords([{ 'Full Name': 'Ada <b> & co' }], { mapping: { name: 'Full Name' }, sections: [] });
    expect(await text(await fill(tpl, recs[0]))).toBe('Hello Ada <b> & co, ref .');
    expect(await text(await fill(tpl, recs[0], { missing: 'keep' }))).toBe('Hello Ada <b> & co, ref {ref}.');
  });
  it('reads templates written with double braces, as many other merge tools write them', async () => {
    const tpl = await rawDocx(p('Hello {{Name}}, you owe {{Amount}}.') + p('{{#vip}}Thank you!{{/vip}}'));
    const info = await inspectTemplate(tpl);
    expect(info.fields.sort()).toEqual(['Amount', 'Name', 'vip']);
    expect(info.delimiters).toEqual({ start: '{{', end: '}}' });
    expect(await text(await fill(tpl, { Name: 'Ada', Amount: '10', vip: true }))).toBe('Hello Ada, you owe 10.\nThank you!');
    expect(await text(await fill(tpl, { Name: 'Ada', vip: false }, { missing: 'keep' }))).toBe('Hello Ada, you owe {{Amount}}.');
  });
  it('fills a tag that Word split across formatting runs', async () => {
    const tpl = await rawDocx(`<w:p><w:r><w:t xml:space="preserve">Dear {fir</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>st_na</w:t></w:r><w:r><w:t>me}!</w:t></w:r></w:p>`);
    expect(await text(await fill(tpl, { first_name: 'Ada' }))).toBe('Dear Ada!');
  });
  it('names files from a pattern and keeps them unique', () => {
    expect(fileName('Letter {last_name} {n}', { last_name: 'O/Neil' }, 4, 'docx')).toBe('Letter O Neil 005.docx');
    expect(fileName('', {}, 0, 'pdf')).toBe('document-001.pdf');
    expect(fileName('{missing}', {}, 1, 'docx')).toBe('document-2.docx');
    expect(uniqueNames(['a.docx', 'A.docx', 'b.docx', 'a.docx'])).toEqual(['a.docx', 'A-2.docx', 'b.docx', 'a-3.docx']);
  });
  it('joins filled documents as sections with page numbers restarting', async () => {
    const tpl = await rawDocx(p('Letter for {name}'));
    const docs = await Promise.all(['Ada', 'Grace', 'Alan'].map((name) => fill(tpl, { name })));
    const joined = await joinFilled(docs, { restartNumbering: true });
    expect((await paragraphs(joined)).filter(Boolean)).toEqual(['Letter for Ada', 'Letter for Grace', 'Letter for Alan']);
    const doc = await docXml(joined);
    const sects = Array.from(doc.getElementsByTagNameNS(W, 'sectPr'));
    expect(sects).toHaveLength(3);
    expect(sects.every((s) => s.getElementsByTagNameNS(W, 'pgNumType')[0]?.getAttributeNS(W, 'start') === '1')).toBe(true);
    expect(await text(joined)).toContain('Letter for Grace');
    const z = await JSZip.loadAsync(new Uint8Array(await joined.arrayBuffer()));
    expect(z.file('word/styles.xml')).toBeTruthy();
  });
  it('is registered as a custom screen with help for every job', () => {
    expect(tool.id).toBe('mail-merge');
    expect(tool.view).toBeTypeOf('function');
    expect(tool.help?.summary).toBeTruthy();
    expect(tool.help!.notes!.join(' ')).toMatch(/\{#/);
  });
});
