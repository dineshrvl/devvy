import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import tool from './image-to-text';
import { engines, layoutText, parseTsv, tidy, wordsToTable, type OcrEngine } from './_imageOcr';
import { runMode } from '~/core/runner';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const img = (name = 'shot.png') => new File([PNG], name, { type: 'image/png' });
const HEAD = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
/** A TSV word row: 10 px per character, 20 px tall. */
const w = (text: string, left: number, top: number, line = 1, conf = 90) => `5\t1\t1\t1\t${line}\t1\t${left}\t${top}\t${text.length * 10}\t20\t${conf}\t${text}`;
// A two-column price list under a title, with a gap after the title.
const TSV = [HEAD, '1\t1\t0\t0\t0\t0\t0\t0\t500\t200\t-1\t', w('Prices', 0, 0), w('Tea', 0, 60, 2), w('1.50', 200, 60, 2), w('Green', 0, 90, 3, 80), w('tea', 60, 90, 3, 80), w('2.00', 200, 90, 3, 80)].join('\n');

function fakeEngine(kind: OcrEngine['kind'], languages = ['eng']): OcrEngine & { calls: { lang: string; psm: number; pdf: boolean }[] } {
  const calls: { lang: string; psm: number; pdf: boolean }[] = [];
  return {
    kind, languages, calls,
    async recognise(_image, o) {
      calls.push(o);
      let pdf: Uint8Array | undefined;
      if (o.pdf) { const d = await PDFDocument.create(); d.addPage([100, 100]); pdf = await d.save(); }
      return { text: 'Prices\n\nTea 1.50\nGreen tea 2.00\n\f', tsv: TSV, pdf };
    },
  };
}

async function run(opt: Record<string, unknown>, files: File[] = [img()]) {
  const mode = tool.modes![0];
  const r = await runMode(mode, { input: {}, opt: { lang: 'eng', psm: '3', engine: 'auto', ...opt }, files: { file: files } }, [], { json: async () => ({}) } as never, new AbortController().signal);
  if (r.error) throw new Error(r.error);
  return r.output!;
}
const part = (o: any, title: string) => o.parts.find((p: any) => p.title === title)?.output;

afterEach(() => { vi.restoreAllMocks(); });

describe('word table helpers', () => {
  it('reads words from TSV, skipping other levels and empty words', () => {
    const ws = parseTsv(TSV);
    expect(ws.map((x) => x.text)).toEqual(['Prices', 'Tea', '1.50', 'Green', 'tea', '2.00']);
    expect(ws[2]).toMatchObject({ left: 200, top: 60, width: 40, height: 20, conf: 90 });
  });

  it('keeps the layout: columns line up and gaps become blank lines', () => {
    expect(layoutText(parseTsv(TSV))).toBe('Prices\n\nTea                 1.50\nGreen tea           2.00');
  });

  it('rebuilds a table from where the words are', () => {
    expect(wordsToTable(parseTsv(TSV))).toEqual([['Prices', ''], ['Tea', '1.50'], ['Green tea', '2.00']]);
  });

  it('tidies Tesseract text', () => { expect(tidy('a  \n\n\n\nb\f')).toBe('a\n\nb'); });
});

describe('Image to text', () => {
  it('uses the Devvy engine when it runs and has the language', async () => {
    const e = fakeEngine('engine', ['eng', 'deu']);
    vi.spyOn(engines, 'engine').mockResolvedValue(e);
    const device = vi.spyOn(engines, 'device');
    const out = await run({ psm: '6', table: true });
    expect(device).not.toHaveBeenCalled();
    expect(e.calls).toEqual([{ lang: 'eng', psm: 6, pdf: false }]);
    expect(part(out, 'Text').value).toBe('Prices\n\nTea 1.50\nGreen tea 2.00');
    expect(part(out, 'Table')).toMatchObject({ columns: ['Column 1', 'Column 2'], rows: [['Prices', ''], ['Tea', '1.50'], ['Green tea', '2.00']], filename: 'shot.csv' });
    expect(part(out, 'Notes').rows.find((r: any) => r.label === 'Read by').value).toBe('Tesseract on the Devvy engine');
  });

  it('falls back to this device without the engine, and reads several pictures into one text, table and PDF', async () => {
    vi.spyOn(engines, 'engine').mockResolvedValue(null);
    const e = fakeEngine('device');
    const device = vi.spyOn(engines, 'device').mockResolvedValue(e);
    const out = await run({ layout: true, table: true, pdf: true }, [img('a.png'), img('b.png'), new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    expect(device).toHaveBeenCalledWith('eng');
    expect(e.calls).toHaveLength(2);
    expect(part(out, 'Text').value).toContain('--- a.png ---\nPrices\n\nTea                 1.50');
    expect(part(out, 'Table').columns).toEqual(['File', 'Column 1', 'Column 2']);
    expect(part(out, 'Table').rows).toHaveLength(6);
    const pdf = await PDFDocument.load(new Uint8Array(await part(out, 'PDF').files[0].blob.arrayBuffer()));
    expect(pdf.getPageCount()).toBe(2);
    expect(part(out, 'Files').rows.map((r: any[]) => r[1])).toEqual(['Read', 'Read', 'Skipped: not a PNG, JPEG, WebP, BMP or GIF picture']);
    expect(part(out, 'Notes').rows.find((r: any) => r.label === 'Read by').hint).toBe('Nothing was uploaded.');
  });

  it('says when the engine lacks a language instead of reading it wrongly on the device', async () => {
    vi.spyOn(engines, 'engine').mockResolvedValue(fakeEngine('engine', ['eng']));
    const device = vi.spyOn(engines, 'device');
    await expect(run({ lang: 'fra' })).rejects.toThrow(/no data for French/);
    expect(device).not.toHaveBeenCalled();
  });

  it('passes on why the device cannot read, and refuses files that are not pictures', async () => {
    vi.spyOn(engines, 'engine').mockResolvedValue(null);
    vi.spyOn(engines, 'device').mockRejectedValue(new Error('On this device only English can be read.'));
    await expect(run({ lang: 'deu' })).rejects.toThrow('On this device only English can be read.');
    await expect(run({}, [new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' })])).rejects.toThrow(/not a picture/);
    await expect(run({ engine: 'engine' })).rejects.toThrow(/not running/);
  });

  it('can run in bulk, keeping the text', () => {
    expect(tool.modes![0].bulk).toMatchObject({ input: 'files', target: 'file', keep: ['Text'] });
  });
});
