import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import JSZip from 'jszip';
import inspector from './office-inspector';
import batch from './office-to-pdf-batch';
import { asFile, part, run, offlineApi } from './_testkit';
import { makeXlsx } from './_excelTestkit';
import { batchKind, outNames, runBatch, type BatchItem } from './_officeBatch';

const CT = (extra = '') => `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/>${extra}</Types>`;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
async function docm(): Promise<File> {
  const z = new JSZip();
  z.file('[Content_Types].xml', CT());
  z.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:rPr><w:rFonts w:ascii="Garamond" w:hAnsi="Garamond"/></w:rPr><w:t>Hello</w:t></w:r></w:p><w:p><w:r><w:rPr><w:rFonts w:ascii="+mn-lt"/></w:rPr><w:t>x</w:t></w:r></w:p></w:body></w:document>`);
  z.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="file:///C:/Users/ada/Templates/evil.dotm" TargetMode="External"/></Relationships>');
  z.file('word/fontTable.xml', `<?xml version="1.0"?><w:fonts ${W}><w:font w:name="Garamond"><w:embedRegular r:id="rId1"/></w:font><w:font w:name="Symbol"/></w:fonts>`);
  z.file('word/vbaProject.bin', new Uint8Array(2000));
  z.file('word/media/image1.png', new Uint8Array(5000));
  z.file('word/embeddings/Workbook1.xlsx', new Uint8Array(300));
  z.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Ada L</dc:creator><cp:lastModifiedBy>Bo</cp:lastModifiedBy></cp:coreProperties>');
  return asFile(await z.generateAsync({ type: 'uint8array' }), 'report.docm');
}
const kvOf = (o: Parameters<typeof part>[0], label: string) => part(o, 'kv').rows.find((r) => r.label === label)?.value;

describe('office file inspector', () => {
  it('flags macros and lists parts, fonts, embedded files and links', async () => {
    const out = await run(inspector, 'office-file-inspector', { file: [await docm()] });
    expect(kvOf(out, 'Kind')).toBe('Word document');
    expect(kvOf(out, 'Macros')).toMatch(/^PRESENT\. This file can run code: VBA macro project \(word\/vbaProject\.bin\); The file declares itself macro-enabled; Macro-enabled file extension \(\.docm\)/);
    expect(kvOf(out, 'Author')).toBe('Ada L');
    expect(kvOf(out, 'External links')).toMatch(/^1 /);
    expect(part(out, 'table', 'Parts').rows[0].slice(0, 2)).toEqual(['word/media/image1.png', 'image/png']);
    expect(part(out, 'table', 'Parts').rows[0][3]).toBe(5000);
    expect(part(out, 'table', 'Size by content').rows.slice(0, 2).map((r) => [r[0], r[3]])).toEqual([['Pictures, audio and video', 5000], ['Macros and custom ribbon', 2000]]);
    expect(part(out, 'table', 'Fonts').rows).toEqual([['Garamond', 2, 'yes'], ['Symbol', 0, 'no']]);
    expect(part(out, 'table', 'Embedded files').rows.map((r) => [r[0], r[1]])).toEqual([['word/media/image1.png', 'Picture'], ['word/embeddings/Workbook1.xlsx', 'Embedded Office file']]);
    expect(part(out, 'table', 'External links').rows).toEqual([['word/document.xml', 'attachedTemplate', 'file:///C:/Users/ada/Templates/evil.dotm']]);
  });
  it('reports a clean workbook as having no macros, and rejects other files', async () => {
    const out = await run(inspector, 'office-file-inspector', { file: [makeXlsx({ A: [['x']] })] });
    expect(kvOf(out, 'Kind')).toBe('Excel workbook');
    expect(kvOf(out, 'Macros')).toBe('None found');
    expect(part(out, 'table', 'Fonts').rows.map((r) => r[0])).toContain('Calibri');
    await expect(run(inspector, 'office-file-inspector', { file: [asFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), 'old.doc')] })).rejects.toThrow(/password protected or in the older binary format/);
    const z = new JSZip(); z.file('readme.txt', 'x');
    await expect(run(inspector, 'office-file-inspector', { file: [asFile(await z.generateAsync({ type: 'uint8array' }), 'a.zip')] })).rejects.toThrow(/not a Word, Excel or PowerPoint file/);
  });
});

describe('office to PDF batch', () => {
  it('names outputs and classifies files', () => {
    expect([batchKind('a.DOCX'), batchKind('b.xls'), batchKind('c.pptm'), batchKind('d.doc')]).toEqual(['word', 'excel', 'powerpoint', null]);
    expect(outNames([new File([], 'report.docx'), new File([], 'report.xlsx'), new File([], 'notes.pptx'), new File([], 'notes.pptx')])).toEqual(['report-docx.pdf', 'report-xlsx.pdf', 'notes-pptx.pdf', 'notes-pptx-2.pdf']);
  });
  it('runs in order, reports progress, keeps going after a failure and can be stopped', async () => {
    const items: BatchItem[] = ['a.docx', 'bad.pptx', 'c.txt', 'd.xlsx'].map((n) => ({ file: new File(['x'], n), status: 'queued' }));
    const seen: string[] = [];
    const convert = async (f: File) => { if (f.name.startsWith('bad')) throw new Error('This file could not be read.'); return { blob: new Blob(['%PDF']), engine: 'test engine' }; };
    await runBatch(items, offlineApi as never, new AbortController().signal, (i, it) => seen.push(`${i}:${it.status}`), convert);
    expect(seen).toEqual(['0:working', '0:done', '1:working', '1:failed', '2:skipped', '3:working', '3:done']);
    expect(items.map((i) => i.outName)).toEqual(['a.pdf', undefined, undefined, 'd.pdf']);
    expect(items[1].note).toBe('This file could not be read.');
    const ctl = new AbortController();
    const again: BatchItem[] = ['a.docx', 'b.docx'].map((n) => ({ file: new File(['x'], n), status: 'queued' }));
    await runBatch(again, offlineApi as never, ctl.signal, () => {}, async () => { ctl.abort(); return { blob: new Blob(['x']), engine: 'e' }; });
    expect(again.map((i) => i.status)).toEqual(['done', 'queued']);
  });
  it('converts a real workbook on this device through the default converter', async () => {
    const items: BatchItem[] = [{ file: makeXlsx({ A: [['Item', 'Qty'], ['Pen', 2]] }, 'stock.xlsx'), status: 'queued' }];
    await runBatch(items, offlineApi as never, new AbortController().signal, () => {});
    expect(items[0].status).toBe('done');
    expect(new TextDecoder().decode(new Uint8Array(await items[0].blob!.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    expect(items[0].note).toMatch(/plain grid/);
  });
  it('mounts, lists added files and shows progress', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const { default: View } = await import('./_OfficeBatchView');
    const host = document.createElement('div'); document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => root.render(createElement(Tooltip.Provider, null, createElement(View, { tabId: 't', fullscreen: false }))));
    expect(host.textContent).toContain('Convert many Office files to PDF');
    const ev = new Event('drop', { bubbles: true }) as Event & { dataTransfer?: unknown };
    ev.dataTransfer = { files: [makeXlsx({ A: [['a'], [1]] }, 'one.xlsx'), new File(['x'], 'old.doc')] };
    act(() => { host.firstElementChild!.dispatchEvent(ev); });
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([expect.stringContaining('one.xlsx'), expect.stringContaining('old.doc')]);
    expect(host.textContent).toContain('Skipped');
    expect(host.textContent).toContain('1 of 2 finished');
    const convert = [...host.querySelectorAll('button')].find((b) => /Convert 1 to PDF/.test(b.textContent ?? ''))!;
    await act(async () => { convert.click(); for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 50)); });
    expect(host.textContent).toContain('2 of 2 finished');
    expect(host.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('2');
    expect(host.textContent).toContain('Done');
    act(() => root.unmount()); host.remove();
    expect(batch.aliases!.length).toBe(3);
  });
});
