import { describe, expect, it } from 'vitest';
import { afterAll, afterEach, vi } from 'vitest';
import tool, { docxToPdfMode, pptxToPdfMode, backendState, browserGap, ENGINES, fallbackReason, HTML_VIEW_LIMIT, htmlParts, libreOfficeGap, esc, flowBlocks, flowToHtml, imageCss, pagesToHtml, placeImage, textToHtml } from './convert';
import { cssToPt, docxPrintCss, renderDocx, renderPptx, slidePrintCss } from './_office';
import { blocksToPdf, findCut, htmlToBlocks } from './_docx';
import { PAGE_SIZES } from './_pages';
// Word and PowerPoint to PDF are now modes of Word Convert and PowerPoint Convert; the code stays here.
const office = { ...tool, modes: [docxToPdfMode, pptxToPdfMode] };
import { allStreams, asFile, filesOf, hex, makeDocx, makePptx, reload, run, RED_PNG } from './_testkit';

// docx-preview measures tab stops on a 500 ms timer (refreshTabStops); let it run while the test DOM
// still exists, or it throws "document is not defined" after the file ends and fails the whole run.
afterAll(async () => { await new Promise((r) => setTimeout(r, 700)); });

describe('convert helpers', () => {
  it('places images inside a page', () => {
    expect(placeImage(100, 50, 200, 200, 'contain')).toEqual({ x: 0, y: 50, width: 200, height: 100 });
    expect(placeImage(100, 50, 200, 200, 'cover')).toEqual({ x: -100, y: 0, width: 400, height: 200 });
    expect(placeImage(100, 50, 200, 200, 'actual')).toEqual({ x: 50, y: 75, width: 100, height: 50 });
    expect(placeImage(400, 50, 200, 200, 'actual')).toEqual({ x: 0, y: 87.5, width: 200, height: 25 });
    expect(placeImage(100, 50, 200, 300, 'stretch')).toEqual({ x: 0, y: 0, width: 200, height: 300 });
  });
  it('writes positioned and flowing HTML with escaped text', () => {
    expect(esc('<a href="x">&')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;');
    const html = pagesToHtml('T<1>', [{ width: 100, height: 200, items: [{ str: 'a < b', x: 10, y: 20, height: 12, width: 30 }, { str: '  ', x: 0, y: 0, height: 1, width: 1 }] }]);
    expect(html).toContain('<title>T&lt;1&gt;</title>');
    expect(html).toContain('<span data-w="30.0" style="left:10.0pt;top:20.0pt;font-size:12.0pt">a &lt; b</span>');
    expect(html.match(/<span /g)!.length).toBe(1);
    expect(textToHtml('Doc', ['one\ntwo\n\nthree'])).toContain('<p>one<br>two</p>\n<p>three</p>');
  });
  it('keeps pictures, weight and style in positioned HTML', () => {
    // A 40 x 20 px picture drawn 80 px wide and 40 px tall with its top left corner at (10, 30).
    const img = { src: 'data:image/png;base64,AAAA', width: 40, height: 20, matrix: [80, 0, 0, -40, 10, 70] };
    expect(imageCss(img)).toBe('width:40px;height:20px;transform:matrix(2,0,0,2,10,30)');
    const html = pagesToHtml('T', [{ width: 100, height: 200, images: [img], items: [{ str: 'Bold', x: 1, y: 2, height: 10, width: 0, bold: true, italic: true, family: 'serif' }] }]);
    expect(html).toContain('<img alt="" src="data:image/png;base64,AAAA" style="width:40px;height:20px;transform:matrix(2,0,0,2,10,30)">');
    expect(html).toMatch(/font-family:Georgia[^>]*;font-weight:700;font-style:italic">Bold/);
    // With a page picture behind, the separate pictures are left out and the text is transparent.
    const exact = pagesToHtml('T', [{ width: 100, height: 200, background: 'data:image/jpeg;base64,BBBB', images: [img], items: [{ str: 'x', x: 1, y: 2, height: 10, width: 5 }] }]);
    expect(exact).not.toContain('AAAA');
    expect(exact).toContain('color:transparent');
  });
  it('rebuilds headings and paragraphs for the article layout', () => {
    const line = (str: string, y: number, height = 10, x = 50, extra = {}) => ({ str, x, y, height, width: str.length * height * 0.5, ...extra });
    const items = [
      line('Annual Report', 40, 20), line('First line of a para-', 80), line('graph that continues.', 92), line('A new paragraph', 130), line('bold', 130, 10, 140, { bold: true }),
      line('<script>', 160),
    ];
    const blocks = flowBlocks(items);
    expect(blocks.map((b) => b.kind)).toEqual(['h1', 'p', 'p', 'p']);
    expect((blocks[1] as any).html).toBe('First line of a paragraph that continues.');
    expect((blocks[2] as any).html).toBe('A new paragraph <strong>bold</strong>');
    expect((blocks[3] as any).html).toBe('&lt;script&gt;');
    const html = flowToHtml('Doc', [{ width: 400, height: 600, items, images: [{ src: 'data:image/png;base64,AAAA', width: 10, height: 10, matrix: [100, 0, 0, -50, 0, 200] }] }]);
    // The picture sits 150 px (112.5 pt) from the top, between the two paragraphs.
    expect(html.indexOf('<figure>')).toBeGreaterThan(html.indexOf('continues.'));
    expect(html.indexOf('<figure>')).toBeLessThan(html.indexOf('A new paragraph'));
    expect(html).toContain('<h1>Annual Report</h1>');
  });
  it('finds a white row to cut a page image at', () => {
    const w = 4, h = 10, data = new Uint8ClampedArray(w * h * 4).fill(255);
    for (const y of [7, 8, 9]) data[(y * w + 1) * 4] = 0;
    expect(findCut(data, w, h, 9, 5)).toBe(6);
    expect(findCut(data, w, h, 9, 1)).toBe(9);
  });
});

describe('document layout engine', () => {
  const html = '<h1>Title</h1><p>Hello <strong>bold</strong> and <em>italic</em> <a href="https://x.test">link</a>.</p>'
    + '<ul><li>First<ul><li>Nested</li></ul></li><li>Second</li></ul><ol start="3"><li>Third</li></ol>'
    + '<table><tr><th>Name</th><th>Qty</th></tr><tr><td>Bolt</td><td>12</td></tr></table><p style="text-align:center">Centred</p>';
  it('turns HTML into blocks', () => {
    const b = htmlToBlocks(html);
    expect(b.map((x) => x.kind)).toEqual(['text', 'text', 'text', 'text', 'text', 'text', 'table', 'text']);
    const texts = b.filter((x) => x.kind === 'text') as any[];
    expect(texts[0].size).toBe(22);
    expect(texts[1].runs.map((r: any) => [r.text, !!r.bold, !!r.italic, !!r.link])).toEqual([['Hello ', false, false, false], ['bold', true, false, false], [' and ', false, false, false], ['italic', false, true, false], [' ', false, false, false], ['link', false, false, true], ['.', false, false, false]]);
    expect(texts.slice(2, 6).map((t) => [t.prefix, t.indent, t.runs.map((r: any) => r.text).join('')])).toEqual([['•', 1, 'First'], ['•', 2, 'Nested'], ['•', 1, 'Second'], ['3.', 1, 'Third']]);
    expect(texts[6].align).toBe('center');
    const table = b.find((x) => x.kind === 'table') as any;
    expect(table.rows.map((r: any) => r.map((c: any) => c.runs[0].text))).toEqual([['Name', 'Qty'], ['Bolt', '12']]);
    expect(table.rows[0][0].head).toBe(true);
  });
  it('lays blocks out as real text and paginates', async () => {
    const { doc, replaced } = await blocksToPdf(htmlToBlocks(html), { pageSize: PAGE_SIZES.A4, margin: 56 });
    expect(replaced).toBe(0);
    expect(doc.getPageCount()).toBe(1);
    const s = allStreams(await reload({ blob: new Blob([(await doc.save()) as unknown as BlobPart]) }));
    for (const word of ['Title', 'bold', 'Nested', 'Bolt', 'Centred']) expect(s).toContain(hex(word));
    const long = await blocksToPdf(htmlToBlocks(Array.from({ length: 120 }, (_, i) => `<p>Paragraph ${i} ${'word '.repeat(30)}</p>`).join('')), { pageSize: PAGE_SIZES.A4, margin: 56 });
    expect(long.doc.getPageCount()).toBeGreaterThan(3);
  });
  it('counts characters the built-in fonts cannot draw', async () => {
    const r = await blocksToPdf(htmlToBlocks('<p>Café “quoted” — 日本</p>'), { pageSize: PAGE_SIZES.A4, margin: 56 });
    expect(r.replaced).toBe(2);
  });
  it('breaks a word that is wider than the page', async () => {
    const r = await blocksToPdf(htmlToBlocks(`<p>${'x'.repeat(400)}</p>`), { pageSize: PAGE_SIZES.A6, margin: 30 });
    expect(r.doc.getPageCount()).toBe(1);
    expect(allStreams(r.doc).length).toBeGreaterThanOrEqual(0);
  });
});

describe('convert modes', () => {
  it('builds a PDF from images with page size and margins', async () => {
    const png = asFile(RED_PNG, 'b.png', 'image/png'), png2 = asFile(RED_PNG, 'a.png', 'image/png');
    const a4 = await reload(filesOf(await run(tool, 'images-to-pdf', { files: [png, png2] }, { size: 'A4', orient: 'landscape', fit: 'contain', margin: 10 }))[0]);
    expect(a4.getPageCount()).toBe(2);
    expect([Math.round(a4.getPage(0).getWidth()), Math.round(a4.getPage(0).getHeight())]).toEqual([842, 595]);
    const own = await reload(filesOf(await run(tool, 'images-to-pdf', { files: [png] }, { size: 'image', margin: 0 }))[0]);
    expect([own.getPage(0).getWidth(), own.getPage(0).getHeight()]).toEqual([0.75, 0.75]);
    await expect(run(tool, 'images-to-pdf', { files: [asFile(Uint8Array.of(1, 2, 3), 'x.png', 'image/png')] })).rejects.toThrow(/x\.png could not be read as an image/);
  });
  it('rejects decks that only LibreOffice can read, with a clear message', async () => {
    await expect(run(office, 'pptx-to-pdf', { file: [asFile(Uint8Array.of(1), 'old.ppt', 'application/vnd.ms-powerpoint')] }, { engine: 'auto' })).rejects.toThrow(/need LibreOffice.*save the presentation as \.pptx/);
    // With no backend at all the message must not blame a missing LibreOffice install.
    const offline = run(office, 'pptx-to-pdf', { file: [asFile(Uint8Array.of(1), 'deck.pptx')] }, { engine: 'libreoffice' });
    await expect(offline).rejects.toThrow(/backend is not running, so LibreOffice could not be reached\. Nothing was converted\. Start the backend/);
    await expect(offline).rejects.not.toThrow(/not installed/);
    await expect(run(office, 'pptx-to-pdf', { file: [asFile(Uint8Array.of(1), 'old.ppt', 'application/vnd.ms-powerpoint')] }, { engine: 'auto' })).rejects.toThrow(/backend is not running.*Start the backend, or save the presentation as \.pptx/);
    await expect(run(office, 'pptx-to-pdf', { file: [asFile(Uint8Array.of(1, 2, 3), 'deck.pptx')] }, { engine: 'auto' })).rejects.toThrow(/could not be read as a PowerPoint|No slides could be read/);
  });
  it('rejects files that are not .docx before doing any work', async () => {
    await expect(run(office, 'docx-to-pdf', { file: [asFile(Uint8Array.of(1), 'old.doc', 'application/msword')] }, { engine: 'device' })).rejects.toThrow(/\.docx/);
  });
});

/** A backend that is running, with or without LibreOffice and a browser engine. */
const backend = (has: { libreoffice: boolean; browser: boolean }) => ({ base: 'http://backend.test', json: async (_m: string, path: string) => {
  if (path === '/studio/html/engine') return { available: has.browser };
  if (path === '/studio/office/status') return { libreoffice: has.libreoffice };
  throw new Error('404 Not Found');
} });

describe('Word and PowerPoint rendering', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const PDF = new Blob([Uint8Array.of(37, 80, 68, 70, 45)], { type: 'application/pdf' });
  /** A backend whose browser engine answers, recording what it was asked to print. */
  const engine = (calls: any[]) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response(PDF, { status: 200 }); }));
    return backend({ libreoffice: false, browser: true });
  };

  it('reads CSS lengths and writes print rules', () => {
    expect(cssToPt('612pt')).toBe(612);
    expect(cssToPt('96px')).toBe(72);
    expect(cssToPt('8.5in')).toBe(612);
    expect(Math.round(cssToPt('210mm') * 100) / 100).toBe(595.28);
    expect(cssToPt('auto')).toBe(0);
    const css = docxPrintCss([{ width: 612, height: 792 }, { width: 792, height: 612 }, { width: 612, height: 792 }]);
    expect(css).toContain('@page{size:612pt 792pt;margin:0}');
    expect(css).toContain('@page devvy1{size:792pt 612pt;margin:0}');
    expect(css).toContain('section.docx[data-devvy-page="devvy1"]{page:devvy1}');
    expect(css).toContain('box-decoration-break:clone');
    const slides = slidePrintCss(960, 540, 4 / 3);
    expect(slides).toContain('@page{size:960pt 540pt;margin:0}');
    expect(slides).toContain('transform:scale(1.3333)');
  });
  it('renders a .docx to print-ready pages with every script kept as text', async () => {
    const r = await renderDocx(new Blob([await makeDocx() as unknown as BlobPart]));
    try {
      expect(r.pages.length).toBe(2);
      expect(r.sizes).toEqual([{ width: 612, height: 792 }, { width: 612, height: 792 }]);
      expect(r.html).toContain('Annual report');
      expect(r.html).toContain('日本語のテキスト');
      expect(r.html).toContain('नमस्ते');
      expect(r.html).toContain('Second page text');
      expect(r.html).toContain('@page{size:612pt 792pt;margin:0}');
      expect(r.html).toContain('data-devvy-page="devvy0"');
      expect(r.html).not.toContain('blob:');
      expect(r.html.match(/min-height: 791\.25pt/g)!.length).toBe(2);
      expect(document.body.contains(r.host)).toBe(true);
    } finally { r.dispose(); }
    expect(document.body.contains(r.host)).toBe(false);
    await expect(renderDocx(new Blob([Uint8Array.of(1, 2, 3)]))).rejects.toThrow(/could not be read as a Word document/);
  });
  it('renders a .pptx to one sheet per slide at the deck size', async () => {
    const r = await renderPptx(new Blob([await makePptx() as unknown as BlobPart]));
    try {
      expect(r.pages.length).toBe(2);
      expect(r.sizes[0]).toEqual({ width: 960, height: 540 });
      expect(r.html).toContain('@page{size:960pt 540pt;margin:0}');
      expect(r.html.match(/class="devvy-slide"/g)!.length).toBe(2);
      expect(r.html).toContain('Quarterly results');
      expect(r.html).toContain('Zweite Folie: Größe');
    } finally { r.dispose(); }
    await expect(renderPptx(new Blob([Uint8Array.of(1, 2, 3)]))).rejects.toThrow(/PowerPoint|No slides/);
  });
  it('prints Word through the browser engine and says so', async () => {
    const calls: any[] = [];
    const out: any = await run(office, 'docx-to-pdf', { file: [asFile(await makeDocx(), 'report.docx')] }, { engine: 'auto', render: 'image' }, engine(calls));
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe('http://backend.test/api/studio/html/to-pdf');
    expect(calls[0].body.use_css_page).toBe(true);
    expect(calls[0].body.javascript).toBe(false);
    expect(calls[0].body.html).toContain('Second page text');
    expect(filesOf(out)[0].filename).toBe('report.pdf');
    expect(out.parts[1].output.rows[0]).toEqual({ label: 'Converted with', value: ENGINES.browser });
    expect(document.querySelectorAll('.docx-wrapper').length).toBe(0);
  });
  it('prints PowerPoint through the browser engine, one slide per sheet', async () => {
    const calls: any[] = [];
    const out: any = await run(office, 'pptx-to-pdf', { file: [asFile(await makePptx(), 'deck.pptx')] }, { engine: 'auto' }, engine(calls));
    expect(calls[0].body.use_css_page).toBe(true);
    expect(calls[0].body.html).toContain('@page{size:960pt 540pt;margin:0}');
    expect(filesOf(out)[0].filename).toBe('deck.pdf');
    expect(out.parts[1].output.rows).toEqual([{ label: 'Converted with', value: ENGINES.browser }, { label: 'Pages rendered', value: '2' },
      { label: 'Why this method', value: "LibreOffice is not installed where the Devvy backend runs, so the backend's browser engine was used instead." }]);
  });
  it('falls back to selectable re-flowed text on this device when asked', async () => {
    const out: any = await run(office, 'docx-to-pdf', { file: [asFile(await makeDocx(), 'report.docx')] }, { engine: 'device', render: 'text', size: 'A4', margin: 20 });
    const doc = await reload(filesOf(out)[0]);
    expect(allStreams(doc)).toContain(hex('Annual report'));
    expect(out.parts[1].output.rows[0].value).toContain('Re-flowed on this device');
  });
  it('says so when the browser engine was asked for and is not there', async () => {
    await expect(run(office, 'docx-to-pdf', { file: [asFile(await makeDocx(), 'report.docx')] }, { engine: 'browser' })).rejects.toThrow(/backend is not running, so its browser engine could not be reached\. Nothing was converted\. Start the backend/);
  });
});

describe('telling the three backend situations apart', () => {
  const ctx = (api: unknown) => ({ api: api as never, signal: new AbortController().signal });
  const down = { json: async () => { throw new Error('Backend not connected. Start the Devvy backend to use this tool.'); } };
  it('reads offline, no LibreOffice and no browser engine as different states', async () => {
    expect(await backendState(ctx(down))).toEqual({ up: false, libreoffice: false, browser: false });
    expect(await backendState(ctx(backend({ libreoffice: false, browser: true })))).toEqual({ up: true, libreoffice: false, browser: true });
    expect(await backendState(ctx(backend({ libreoffice: true, browser: false })))).toEqual({ up: true, libreoffice: true, browser: false });
    // An older backend without the office status route still counts as running, and its capabilities list is used.
    const older = { json: async (_m: string, path: string) => { if (path === '/studio/capabilities') return { tools: { soffice: true } }; throw new Error('404 Not Found'); } };
    expect(await backendState(ctx(older))).toEqual({ up: true, libreoffice: true, browser: false });
  });
  it('words each situation differently', () => {
    const off = { up: false, libreoffice: false, browser: false }, noLo = { up: true, libreoffice: false, browser: true }, noBrowser = { up: true, libreoffice: true, browser: false }, bare = { up: true, libreoffice: false, browser: false };
    expect(libreOfficeGap(off)).toMatch(/not running/); expect(libreOfficeGap(off)).not.toMatch(/not installed/);
    expect(libreOfficeGap(noLo)).toBe('The Devvy backend is running, but LibreOffice is not installed on that machine.');
    expect(libreOfficeGap(noBrowser)).toBe('');
    expect(browserGap(off)).toMatch(/not running/);
    expect(browserGap(noBrowser)).toMatch(/running, but it has no browser engine/);
    expect(browserGap(noLo)).toBe('');
    expect(fallbackReason(off, 'device')).toMatch(/^The Devvy backend is offline.*converted on this device instead/);
    expect(fallbackReason(noLo, 'browser')).toMatch(/LibreOffice is not installed.*browser engine was used instead/);
    expect(fallbackReason(bare, 'device')).toBe('LibreOffice is not installed where the Devvy backend runs, and it has no browser engine (Google Chrome or Chromium) installed. The file was converted on this device instead.');
    expect(fallbackReason({ ...noBrowser, libreofficeError: 'LibreOffice could not convert this file.' }, 'device')).toMatch(/could not convert this file.*no browser engine.*on this device instead/);
    expect(fallbackReason({ up: true, libreoffice: true, browser: true }, 'browser')).toBe('');
  });
  it('stops with the situation that applies when a method is asked for by name', async () => {
    const deck = async () => ({ file: [asFile(await makePptx(), 'deck.pptx')] }), doc = async () => ({ file: [asFile(await makeDocx(), 'report.docx')] });
    await expect(run(office, 'pptx-to-pdf', await deck(), { engine: 'libreoffice' }, backend({ libreoffice: false, browser: true }))).rejects.toThrow(/backend is running, but LibreOffice is not installed on that machine\. Nothing was converted\. Install LibreOffice/);
    await expect(run(office, 'docx-to-pdf', await doc(), { engine: 'libreoffice' }, down)).rejects.toThrow(/backend is not running/);
    await expect(run(office, 'docx-to-pdf', await doc(), { engine: 'browser' }, backend({ libreoffice: true, browser: false }))).rejects.toThrow(/backend is running, but it has no browser engine .* Nothing was converted\. Install Chrome or Chromium/);
    await expect(run(office, 'pptx-to-pdf', { file: [asFile(Uint8Array.of(1), 'old.ppt', 'application/vnd.ms-powerpoint')] }, { engine: 'auto' }, backend({ libreoffice: false, browser: true }))).rejects.toThrow(/backend is running, but LibreOffice is not installed.*Install LibreOffice \(Windows: winget/);
  });
  it('says in the Notes why Best available ended up on this device', async () => {
    const rows = async (api: unknown) => ((await run(office, 'docx-to-pdf', { file: [asFile(await makeDocx(), 'report.docx')] }, { engine: 'auto', render: 'text', size: 'A4', margin: 20 }, api as never)) as any).parts[1].output.rows;
    const offline = await rows(down);
    expect(offline[0].value).toContain('Re-flowed on this device');
    expect(offline.find((r: any) => r.label === 'Why this method').value).toMatch(/backend is offline/);
    const bare = await rows(backend({ libreoffice: false, browser: false }));
    expect(bare.find((r: any) => r.label === 'Why this method').value).toMatch(/LibreOffice is not installed.*no browser engine/);
    // A method picked by hand needs no explanation.
    const device = ((await run(office, 'docx-to-pdf', { file: [asFile(await makeDocx(), 'report.docx')] }, { engine: 'device', render: 'text', size: 'A4', margin: 20 })) as any).parts[1].output.rows;
    expect(device.some((r: any) => r.label === 'Why this method')).toBe(false);
  });
});

describe('PDF to HTML downloads', () => {
  const text = async (o: any): Promise<string> => (o.kind === 'html' ? o.source : o.kind === 'code' ? o.value : new TextDecoder().decode(await o.files[0].blob.arrayBuffer()));
  it('gives the complete file from every tab that can download, however large', async () => {
    const picture = `<img src="data:image/png;base64,${'QUJD'.repeat(Math.ceil(HTML_VIEW_LIMIT / 4) + 500)}">`;
    const big = `<!doctype html><html><body>${picture}<p>end</p></body></html>`;
    expect(big.length).toBeGreaterThan(HTML_VIEW_LIMIT);
    const parts = htmlParts(big, 'scan.html');
    expect(parts.map((p) => p.title)).toEqual(['Preview', 'HTML', 'File']);
    for (const p of parts.filter((x) => x.output.kind !== 'kv')) expect(await text(p.output), p.title).toBe(big);
    // The code view is the only thing capped, it says so, and it offers no shortened file to download.
    expect(parts[1].output.kind).toBe('kv');
    expect((parts[1].output as any).rows[0].hint).toMatch(/Nothing is cut from the file/);
    expect(JSON.stringify(parts.map((p) => (p.output.kind === 'kv' ? p.output : null)))).not.toContain('data:...');
  });
  it('shows the source for a page of ordinary size', async () => {
    const small = '<!doctype html><html><body><img src="data:image/png;base64,AAAA"><p>x</p></body></html>';
    const parts = htmlParts(small, 'a.html');
    expect(parts[1].output).toEqual({ kind: 'code', language: 'html', value: small, filename: 'a.html' });
    for (const p of parts) expect(await text(p.output)).toBe(small);
  });
});
