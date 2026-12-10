/**
 * Image to Text's Word and Excel results: the pictures are read exactly as Image to text reads them, then the
 * text becomes a Word document (a heading per picture, a paragraph per block of text) or the words found in
 * rows and columns become a workbook (a sheet per picture). Loaded on first run.
 */
import type { KvRow, Output, RunContext } from '~/core/types';
import { imageToText } from './_imageOcr';

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Split Image to text's text back into one block per picture. */
export function perPicture(text: string, names: string[]): { name: string; text: string }[] {
  if (names.length <= 1) return [{ name: names[0] ?? 'image', text }];
  const out: { name: string; text: string }[] = [];
  const re = /^--- (.+) ---$/gm;
  const marks = [...text.matchAll(re)];
  marks.forEach((m, i) => out.push({ name: m[1], text: text.slice(m.index! + m[0].length, marks[i + 1]?.index ?? text.length).trim() }));
  return out;
}

/** Plain text as HTML paragraphs: blank lines separate paragraphs, single line breaks are kept. */
export function textToHtml(text: string): string {
  return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${escHtml(p).replace(/\n/g, '<br>')}</p>`).join('\n');
}

export async function imageToOffice(ctx: RunContext, wanted: string[], to: 'docx' | 'xlsx'): Promise<Output> {
  const files = ctx.files.file ?? [];
  const read = await imageToText({ ...ctx, opt: { ...ctx.opt, table: to === 'xlsx', pdf: false } }, wanted);
  const parts = read.kind === 'multi' ? read.parts : [];
  const textPart = parts.find((p) => p.title === 'Text')?.output;
  const text = textPart?.kind === 'code' ? textPart.value : '';
  const notes = parts.find((p) => p.title === 'Notes')?.output;
  const rows: KvRow[] = notes?.kind === 'kv' ? notes.rows : [];
  const base = files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : 'images';
  const blocks = perPicture(text, files.map((f) => f.name));

  if (to === 'docx') {
    if (!text.trim()) throw new Error('No text was found in the picture, so no Word document was made.');
    const html = blocks.map((b) => `${blocks.length > 1 ? `<h2>${escHtml(b.name)}</h2>\n` : ''}${textToHtml(b.text)}`).join('\n');
    const { htmlToDocx } = await import('~/tools/office/_wordBuild');
    const r = await htmlToDocx(html, { title: base }, ctx.signal);
    return { kind: 'multi', parts: [
      { title: 'Word', output: { kind: 'files', files: [{ blob: r.blob, filename: `${base}.docx` }] } },
      { title: 'Text', output: { kind: 'code', value: text, filename: `${base}.txt` } },
      { title: 'Notes', output: { kind: 'kv', rows: [...rows, { label: 'Document', value: blocks.length > 1 ? 'A heading per picture, then its paragraphs' : 'A paragraph per block of text', hint: 'Fonts, columns and pictures are not copied; edit the document in Word.' }] } },
    ] };
  }

  const tablePart = parts.find((p) => p.title === 'Table')?.output;
  const table = tablePart?.kind === 'table' ? tablePart : { columns: [], rows: [] as (string | number)[][] };
  if (!table.rows.length) throw new Error('No words were found in the picture, so no workbook was made.');
  const E = await import('~/tools/office/_excel');
  const X = await E.loadXlsx();
  const wb = X.utils.book_new();
  const multi = files.length > 1;
  const groups = new Map<string, string[][]>();
  for (const r of table.rows) {
    const cells = r.map((c) => String(c ?? ''));
    const key = multi ? cells[0] : base;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(multi ? cells.slice(1) : cells);
  }
  const taken: string[] = [];
  for (const [name, grid] of groups) {
    const width = Math.max(...grid.map((r) => r.length));
    const trimmed = grid.map((r) => { const row = [...r]; while (row.length > 1 && !row[row.length - 1] && width) row.pop(); return row; });
    const ws = X.utils.aoa_to_sheet(trimmed.map((r) => r.map((v) => { const c = E.detectCell(v, { numbers: true, dates: false, booleans: false }); return c ? c.v : ''; })));
    const sheet = E.sheetName(name.replace(/\.[^.]+$/, ''), taken);
    taken.push(sheet);
    X.utils.book_append_sheet(wb, ws, sheet);
  }
  const out = X.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { kind: 'multi', parts: [
    { title: 'Excel', output: { kind: 'files', files: [{ blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename: `${base}.xlsx` }] } },
    { title: 'Table', output: { kind: 'table', columns: table.columns, rows: table.rows } },
    { title: 'Notes', output: { kind: 'kv', rows: [...rows, { label: 'Workbook', value: `${groups.size} sheet${groups.size > 1 ? 's' : ''}; columns found from the gaps between words`, hint: 'Numbers become number cells. Check it: merged cells and wrapped text can land in the wrong column.' }] } },
  ] };
}
