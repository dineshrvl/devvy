import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import tool, { PRESETS } from './security';
import { backendCompress, engineLabel, savingRows, targetSize } from './_securityRun';
import { asFile, filesOf, makePdf, reload, run } from './_testkit';

describe('security and size', () => {
  it('downsamples images to the preset resolution but never enlarges them', () => {
    expect(PRESETS.screen.quality).toBeLessThan(PRESETS.print.quality);
    expect([PRESETS.screen.dpi, PRESETS.ebook.dpi, PRESETS.print.dpi]).toEqual([72, 150, 300]);
    // A 3000 x 2000 px photo shown 10 x 6.67 inches is 300 DPI: halved for 150, untouched for 300.
    expect(targetSize(3000, 2000, 720, 480, 150)).toEqual([1500, 1000]);
    expect(targetSize(3000, 2000, 720, 480, 72)).toEqual([720, 480]);
    expect(targetSize(3000, 2000, 720, 480, 300)).toEqual([3000, 2000]);
    expect(targetSize(3000, 2000, 720, 480, 290)).toEqual([3000, 2000]);
    // The same photo shown as a 1 inch thumbnail keeps only what that size needs.
    expect(targetSize(3000, 2000, 72, 48, 150)).toEqual([150, 100]);
  });
  it('reports savings', () => {
    const rows = savingRows(2048, 1024);
    expect(rows[0].value).toBe('50.0%');
    expect(rows.map((r) => r.label)).toEqual(['Saved', 'Before', 'After']);
  });
  it('removes document information and XMP', async () => {
    const src = await PDFDocument.load(await makePdf(1, { title: 'Secret plan' }));
    src.setProducer('Acme Writer'); src.setCreationDate(new Date(2020, 0, 1));
    src.catalog.set(PDFName.of('Metadata'), src.context.register(src.context.stream('<x:xmpmeta>Secret plan</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })));
    const bytes = await src.save({ useObjectStreams: false });
    expect(new TextDecoder('latin1').decode(bytes)).toContain('Secret plan');
    const out: any = await run(tool, 'pdf-remove-metadata', { file: [asFile(bytes)] });
    const file = filesOf(out)[0];
    const clean = await reload(file);
    expect([clean.getTitle(), clean.getAuthor(), clean.getProducer(), clean.getCreationDate()]).toEqual([undefined, undefined, undefined, undefined]);
    expect(clean.catalog.has(PDFName.of('Metadata'))).toBe(false);
    const raw = new TextDecoder('latin1').decode(await (await PDFDocument.load(new Uint8Array(await file.blob.arrayBuffer()), { updateMetadata: false })).save({ useObjectStreams: false }));
    expect(raw).not.toContain('Secret plan');
    expect(raw).not.toContain('Acme Writer');
    expect(out.parts[1].output.rows.map((r: any) => r.label)).toEqual(expect.arrayContaining(['Title', 'Author', 'Producer', 'XMP metadata blocks']));
  });
  it('packs a loosely written file smaller on the device', async () => {
    const loose = await (await PDFDocument.load(await makePdf(30))).save({ useObjectStreams: false });
    const out: any = await run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'device', preset: 'ebook' });
    const file = filesOf(out)[0];
    expect(file.blob.size).toBeLessThan(loose.length);
    expect((await reload(file)).getPageCount()).toBe(30);
    expect(out.parts[1].output.rows[0].label).toBe('Saved');
    expect(out.parts[1].output.rows.find((r: any) => r.label === 'Compressed with').value).toBe('This device');
    expect(out.parts[1].output.rows.find((r: any) => r.label === 'Settings').value).toBe('150 DPI, JPEG quality 70');
  });
  it('uses the backend when it answers and this device when it is not running', async () => {
    const pdfBytes = await makePdf(3);
    const loose = await (await PDFDocument.load(pdfBytes)).save({ useObjectStreams: false });
    const sent: Record<string, string>[] = [];
    const small = new Blob([Uint8Array.of(37, 80, 68, 70)], { type: 'application/pdf' });
    const real = backendCompress.post;
    try {
      backendCompress.post = async (_api, form) => { sent.push({ path: '/studio/pdf/compress', ...Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')) as Record<string, string> }); return { blob: small, engine: 'pypdf+pillow', recompressed: 2, found: 3 }; };
      const viaBackend: any = await run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'auto', preset: 'screen', grayscale: true, strip: true });
      expect(sent).toEqual([{ path: '/studio/pdf/compress', preset: 'screen', grayscale: 'true', strip_metadata: 'true' }]);
      expect(viaBackend.parts[1].output.rows.find((r: any) => r.label === 'Compressed with').value).toBe('Devvy backend (pypdf and Pillow)');
      expect(viaBackend.parts[1].output.rows.find((r: any) => r.label === 'Pictures re-encoded').value).toBe('2 of 3 found');
      await run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'auto', preset: 'custom', dpi: 100, quality: 40 });
      expect(sent[1]).toMatchObject({ preset: 'ebook', dpi: '100', quality: '40' });
      backendCompress.post = async () => { throw new Error('Backend not connected. Start the Devvy backend to use this tool.'); };
      const viaDevice: any = await run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'auto', preset: 'ebook' });
      expect(viaDevice.parts[1].output.rows.find((r: any) => r.label === 'Compressed with').value).toBe('This device');
      await expect(run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'backend', preset: 'ebook' })).rejects.toThrow(/Backend not connected/);
      backendCompress.post = async () => { throw new Error('This PDF is password protected. Enter its current password.'); };
      await expect(run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'auto', preset: 'ebook' })).rejects.toThrow(/password/);
    } finally { backendCompress.post = real; }
  });
  it('names the engine the backend reports instead of assuming pypdf and Pillow', async () => {
    const loose = await (await PDFDocument.load(await makePdf(3))).save({ useObjectStreams: false });
    const small = new Blob([Uint8Array.of(37, 80, 68, 70)], { type: 'application/pdf' });
    const calls: string[] = [];
    const respond = (headers: Record<string, string>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); return new Response(small, { status: 200, headers }); }));
    const withEngine = async (headers: Record<string, string>) => {
      respond(headers);
      const out: any = await run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'backend', preset: 'ebook' }, { base: 'http://backend.test' });
      return out.parts[1].output.rows;
    };
    try {
      const gs = await withEngine({ 'X-Compression-Engine': 'ghostscript', 'X-Images-Recompressed': '4', 'X-Images-Found': '4' });
      expect(calls[0]).toBe('http://backend.test/api/studio/pdf/compress');
      expect(gs.find((r: any) => r.label === 'Compressed with').value).toBe('Devvy backend (Ghostscript)');
      expect(gs.some((r: any) => r.label === 'Pictures re-encoded')).toBe(false);
      const py = await withEngine({ 'X-Compression-Engine': 'pypdf+pillow', 'X-Images-Recompressed': '1', 'X-Images-Found': '4' });
      expect(py.find((r: any) => r.label === 'Compressed with').value).toBe('Devvy backend (pypdf and Pillow)');
      expect(py.find((r: any) => r.label === 'Pictures re-encoded').value).toBe('1 of 4 found');
      const old = await withEngine({});
      expect(old.find((r: any) => r.label === 'Compressed with').value).toBe('Devvy backend (engine not reported)');
      // A backend that cannot be reached is reported the way the rest of the app reports it, so the device fallback still triggers.
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
      await expect(run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'backend', preset: 'ebook' })).rejects.toThrow(/Backend not connected/);
      const fallback: any = await run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'auto', preset: 'ebook' });
      expect(fallback.parts[1].output.rows.find((r: any) => r.label === 'Compressed with').value).toBe('This device');
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'This PDF is password protected.' }), { status: 400 })));
      await expect(run(tool, 'pdf-compress', { file: [asFile(loose)] }, { engine: 'auto', preset: 'ebook' })).rejects.toThrow(/password protected/);
    } finally { vi.unstubAllGlobals(); }
    expect(engineLabel('none').value).toMatch(/no engine made the file smaller/);
    expect(engineLabel('qpdf').value).toBe('Devvy backend (qpdf)');
  });
  it('strips metadata while compressing on the device', async () => {
    const src = await PDFDocument.load(await makePdf(2, { title: 'Secret plan' }));
    const out: any = await run(tool, 'pdf-compress', { file: [asFile(await src.save({ useObjectStreams: false }))] }, { engine: 'device', preset: 'print', strip: true });
    const doc = await reload(filesOf(out)[0]);
    expect(doc.getTitle()).toBeUndefined();
  });
  it('waits for a password before calling the backend', async () => {
    await expect(run(tool, 'pdf-protect', { file: [asFile(await makePdf(1))] }, { user: '' })).rejects.toThrow(/idle: Enter a password/);
    await expect(run(tool, 'pdf-protect', { file: [asFile(await makePdf(1))] }, { user: 'pw' })).rejects.toThrow(/no backend in tests/);
  });
});
