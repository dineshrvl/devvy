import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import tool from './forms';
import fillTool from './form-fill';
import { changedValues, dateFormatOf, exportValues, fillAndSave, formatDate, listFields, parseDate, parseValues } from './_forms';
import { asFile, filesOf, makeForm, reload, run } from './_testkit';

describe('pdf forms', () => {
  it('lists every field with its type, rules and place on the page', async () => {
    const fields = listFields(await PDFDocument.load(await makeForm()));
    expect(fields.map((f) => [f.name, f.kind])).toEqual([['Name', 'text'], ['Code', 'text'], ['Notes', 'text'], ['Born', 'text'], ['Agree', 'checkbox'], ['Plan', 'radio'], ['Country', 'dropdown'], ['Total', 'text'], ['Likes', 'list']]);
    const by = Object.fromEntries(fields.map((f) => [f.name, f]));
    expect(by.Name.required).toBe(true);
    expect(by.Notes.multiline).toBe(true);
    expect(by.Code.maxLength).toBe(4);
    expect(by.Born.dateFormat).toBe('dd/mm/yyyy');
    expect(by.Total.readOnly).toBe(true);
    expect(by.Plan.options).toEqual(['Free', 'Pro']);
    expect(by.Plan.boxes).toHaveLength(2);
    expect(by.Likes.multiple).toBe(true);
    // Name sits 500 pt above the bottom of a 600 pt page and is 20 pt tall: 80 pt below the top.
    // pdf-lib draws a 1 pt border around the size asked for, so the box is half a point larger each way.
    expect(by.Name.boxes[0]).toEqual({ page: 0, x: 49.5, y: 79.5, w: 201, h: 21 });
  });
  it('places fields on a rotated page as the reader sees them', async () => {
    const fields = listFields(await PDFDocument.load(await makeForm({ rotate: 90 })));
    const b = fields.find((f) => f.name === 'Name')!.boxes[0];
    // Turned 90 degrees clockwise the page is 600 wide and 400 tall; the field runs down the page.
    expect([b.x, b.y, b.w, b.h]).toEqual([499.5, 49.5, 21, 201]);
  });
  it('fills each kind of field and reads the values back', async () => {
    const values = { Name: 'Ada Lovelace', Notes: 'Line one\nLine two', Agree: true, Plan: 'Pro', Country: 'Japan', Likes: ['Maths', 'Chess'], Born: '09/03/2026' };
    const { bytes, result } = await fillAndSave(await PDFDocument.load(await makeForm()), values);
    expect(result.filled.sort()).toEqual(Object.keys(values).sort());
    expect(result.skipped).toEqual([]);
    const back = exportValues(listFields(await PDFDocument.load(bytes)));
    expect(back).toEqual({ ...values, Code: '', Total: '42' });
  });
  it('explains what it could not fill and leaves those fields alone', async () => {
    const { bytes, result } = await fillAndSave(await PDFDocument.load(await makeForm()), { Code: 'TOOLONG', Plan: 'Gold', Total: '99', Missing: 'x', Country: 'Mars', Name: 'Ok' });
    expect(result.filled).toEqual(['Name']);
    expect(Object.fromEntries(result.skipped.map((s) => [s.name, s.reason]))).toEqual({
      Code: 'The text is longer than the field allows (4 characters).', Plan: '"Gold" is not one of its options: Free, Pro.', Total: 'The field is read-only.',
      Missing: 'There is no field with this name.', Country: '"Mars" is not one of its options: India, France, Japan.' });
    expect(exportValues(listFields(await PDFDocument.load(bytes))).Total).toBe('42');
    const forced = await fillAndSave(await PDFDocument.load(await makeForm()), { Total: '99' }, { allowReadOnly: true });
    expect(exportValues(listFields(await PDFDocument.load(forced.bytes))).Total).toBe('99');
  });
  it('flattens: no fields are left and the answer is page content', async () => {
    const { bytes } = await fillAndSave(await PDFDocument.load(await makeForm()), { Name: 'Flat Name', Agree: true }, { flatten: true });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getForm().getFields()).toEqual([]);
    expect(doc.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });
  it('reads and writes dates in the pattern a form asks for', () => {
    expect(formatDate('2026-03-09', 'dd/mm/yyyy')).toBe('09/03/2026');
    expect(formatDate('2026-03-09', 'm/d/yy')).toBe('3/9/26');
    expect(formatDate('2026-03-09', 'mmm d, yyyy')).toBe('Mar 9, 2026');
    expect(formatDate('2026-03-09', 'd-mmmm-yyyy')).toBe('9-March-2026');
    expect(formatDate('2026-03-09', 'm/d/yy HH:MM')).toBe('3/9/26');
    expect(parseDate('09/03/2026', 'dd/mm/yyyy')).toBe('2026-03-09');
    expect(parseDate('Mar 9, 2026', 'mmm d, yyyy')).toBe('2026-03-09');
    expect(parseDate('3/9/26', 'm/d/yy')).toBe('2026-03-09');
    expect(parseDate('not a date', 'dd/mm/yyyy')).toBe('');
    expect(parseDate('40/13/2026', 'dd/mm/yyyy')).toBe('');
    expect(dateFormatOf('AFDate_FormatEx("yyyy-mm-dd");')).toBe('yyyy-mm-dd');
    expect(dateFormatOf('AFDate_Format(2);')).toBe('mm/dd/yy');
    expect(dateFormatOf('AFNumber_Format(2, 0, 0, 0, "", true);')).toBeUndefined();
  });
  it('accepts JSON objects and name/value lists, and rejects anything else plainly', () => {
    expect(parseValues('{"a": "x", "b": true, "c": 3, "d": ["p", "q"], "e": null}')).toEqual({ a: 'x', b: true, c: '3', d: ['p', 'q'], e: null });
    expect(parseValues('[{"name": "a", "value": "x"}, {"name": "b"}]')).toEqual({ a: 'x', b: null });
    expect(() => parseValues('{oops')).toThrow(/not valid JSON/);
    expect(() => parseValues('"text"')).toThrow(/JSON object/);
    expect(() => parseValues('{"a": {"nested": 1}}')).toThrow(/value for "a"/);
  });
  it('knows which values differ from the form', async () => {
    const fields = listFields(await PDFDocument.load(await makeForm()));
    expect(changedValues(fields, { Name: '', Agree: false, Total: '42', Plan: 'Pro', Likes: [] })).toEqual({ Plan: 'Pro' });
  });

  it('lists fields as a table in the inspect mode', async () => {
    const out: any = await run(tool, 'pdf-form-fields', { file: [asFile(await makeForm())] });
    const table = out.parts[0].output;
    expect(table.columns).toEqual(['Name', 'Type', 'Value', 'Options', 'Rules', 'Page', 'Position (pt)', 'Tooltip']);
    expect(table.rows[0]).toEqual(['Name', 'Text', '', '', 'required', 1, '50, 80, 201, 21', '']);
    expect(table.rows.find((r: any[]) => r[0] === 'Plan').slice(1, 4)).toEqual(['Radio buttons', '', 'Free | Pro']);
    expect(table.rows.find((r: any[]) => r[0] === 'Born')[4]).toBe('date dd/mm/yyyy');
    expect(out.parts[1].output.rows[0]).toEqual({ label: 'Fields', value: '9' });
    const none: any = await run(tool, 'pdf-form-fields', { file: [asFile(await (await PDFDocument.create().then((d) => { d.addPage(); return d; })).save())] });
    expect(none.rows[0].value).toBe('No form fields');
  });
  it('exports values as JSON and fills from JSON through the modes', async () => {
    const mode = tool.modes!.find((m) => m.id === 'pdf-form-import')!;
    const res: any = await mode.run({ input: { values: '{"Name": "Grace", "Agree": "yes", "Nope": 1}' }, files: { file: [asFile(await makeForm(), 'app.pdf')] }, opt: {}, api: {} as never, signal: new AbortController().signal });
    const file = filesOf(res)[0];
    expect(file.filename).toBe('app-filled.pdf');
    expect(res.parts[1].output.rows[0].value).toBe('2 of 3 given');
    expect(res.parts[1].output.rows[1]).toEqual({ label: 'Not filled: Nope', value: 'There is no field with this name.' });
    const exported: any = await run(tool, 'pdf-form-export', { file: [new File([file.blob], 'app-filled.pdf')] });
    expect(JSON.parse(exported.value)).toMatchObject({ Name: 'Grace', Agree: true, Plan: '', Likes: [] });
    expect(exported.filename).toBe('app-filled-fields.json');
    const flat: any = await mode.run({ input: { values: '{"Name": "Grace"}' }, files: { file: [asFile(await makeForm(), 'app.pdf')] }, opt: { flatten: true }, api: {} as never, signal: new AbortController().signal });
    expect(filesOf(flat)[0].filename).toBe('app-flattened.pdf');
    expect((await reload(filesOf(flat)[0])).getForm().getFields()).toHaveLength(0);
  });
  it('has help on every mode and on the fill screen', () => {
    for (const m of tool.modes!) expect(m.help?.summary, m.id).toBeTruthy();
    expect(fillTool.help?.summary).toBeTruthy();
    expect(fillTool.aliases!.map((a) => a.id)).toEqual(['pdf-fill-form', 'pdf-flatten-form']);
    expect(fillTool.view).toBeTypeOf('function');
  });
});
