import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import tool, { toMarkdown, toOutline } from './powerpoint-convert';
import { asFile, filesOf, part, run, RED_PNG, offlineApi } from './_testkit';
import { SAMPLE_MD, dump, makeDeck, partNames, partText, problems } from './_pptxTestkit';
import { openDeck, readSlides, imageSize } from './_pptx';
import { markdownToSlides, outlineToSlides } from './_pptxBuild';
import { pptxToPdfBlob } from './_pptxPdf';

const titles = async (b: Blob) => (await readSlides(await openDeck(b))).map((s) => s.title);

describe('Markdown to PowerPoint', () => {
  it('builds slides with titles, nested bullets, a table, a picture and speaker notes', async () => {
    const out = await run(tool, 'markdown-to-pptx', { images: [asFile(RED_PNG, 'red.png', 'image/png')] }, { theme: 'dark', ratio: '16:9' }, { src: SAMPLE_MD });
    const [f] = filesOf(out);
    expect(f.filename).toBe('Roadmap.pptx');
    await dump(f.blob, 'markdown.pptx');
    expect(await problems(f.blob)).toEqual([]);
    const deck = await openDeck(f.blob);
    const slides = await readSlides(deck);
    expect(slides.map((s) => s.title)).toEqual(['Roadmap', 'Shipped', 'Numbers', 'Next']);
    expect(slides[0].paras.map((p) => p.text)).toEqual(['Spring edition']);
    expect(slides[1].paras).toEqual([
      { text: 'New search with filters', level: 0, bullet: true, numbered: false },
      { text: 'Fast on big folders', level: 1, bullet: true, numbered: false },
      { text: 'Offline mode', level: 0, bullet: true, numbered: false }]);
    expect(slides[1].notes).toBe('Start with the demo.');
    expect(slides[2].tables).toEqual([[['Metric', 'Value'], ['Sync', '14 s']]]);
    expect(slides[2].images).toHaveLength(1);
    expect(slides[3].paras.map((p) => [p.text, p.numbered])).toEqual([['Hire', true], ['Launch', true]]);
    // Bold survives as its own run, and the dark theme colours the background.
    const xml = (await partText(f.blob, deck.slides[1].path))!;
    expect(xml).toMatch(/<a:rPr[^>]*\bb="1"[^>]*>(?:(?!<a:t>).)*<a:t>search<\/a:t>/s);
    const layouts = await Promise.all((await partNames(f.blob)).filter((n) => /^ppt\/slideLayouts\/[^/]+\.xml$/.test(n)).map((n) => partText(f.blob, n)));
    expect(layouts.some((x) => x!.includes('<a:srgbClr val="111827"/>'))).toBe(true);
    expect(part(out, 'kv').rows.find((r) => r.label === 'Slides')!.value).toBe('4');
    expect(part(out, 'kv').rows.some((r) => r.label === 'Pictures not found')).toBe(false);
  });

  it('reports a picture it cannot find, makes 4:3 decks, and splits at rules', async () => {
    const out = await run(tool, 'markdown-to-pptx', {}, { ratio: '4:3', split: '1' }, { src: '# One\n\n## stays\n\n![x](missing.png)\n\n---\n\ntext after a rule\n' });
    const [f] = filesOf(out);
    expect(part(out, 'kv').rows.find((r) => r.label === 'Pictures not found')!.value).toBe('missing.png');
    const deck = await openDeck(f.blob);
    expect([deck.width, deck.height]).toEqual([9144000, 6858000]);
    const slides = await readSlides(deck);
    expect(slides).toHaveLength(2);
    expect(slides[0].paras.map((p) => p.text)).toEqual(['stays', '[picture not found: x]']);
    expect(await problems(f.blob)).toEqual([]);
  });

  it('uses a Markdown file from the files box when the text box is empty, and is idle with neither', async () => {
    const out = await run(tool, 'markdown-to-pptx', { images: [asFile('## From a file\n\n- yes\n', 'talk.md', 'text/markdown')] });
    expect(filesOf(out)[0].filename).toBe('talk.pptx');
    expect(await titles(filesOf(out)[0].blob)).toEqual(['From a file']);
    await expect(run(tool, 'markdown-to-pptx')).rejects.toThrow(/idle/);
  });

  it('parses inline formatting and the notes marker', async () => {
    const s = await markdownToSlides('## T\n\nplain *it* `code` [link](https://example.com)\n\n> quoted\n\nSpeaker: only me\n\n- still notes\n', { splitLevel: 2, notesMarker: 'Speaker:' });
    expect(s).toHaveLength(1);
    const items = (s[0].blocks[0] as { items: { runs: { text: string; italic?: boolean; code?: boolean; link?: string }[]; quote?: boolean }[] }).items;
    expect(items[0].runs.find((r) => r.italic)!.text).toBe('it');
    expect(items[0].runs.find((r) => r.code)!.text).toBe('code');
    expect(items[0].runs.find((r) => r.link)!.link).toBe('https://example.com');
    expect(items[1].quote).toBe(true);
    expect(s[0].notes).toBe('only me\n- still notes');
  });
});

describe('Outline to PowerPoint and back', () => {
  const outline = '1. Quarterly review\n  - Results for spring\n\n2. Highlights\n  - Revenue up 12%\n    - Mostly renewals\n  - Two new markets\n  Notes: Thank the team.\n\n3. Next steps\n  - Hire\n';
  it('round-trips an outline through a deck', async () => {
    const built = await run(tool, 'outline-to-pptx', {}, { theme: 'warm' }, { src: outline });
    const [f] = filesOf(built);
    await dump(f.blob, 'outline.pptx');
    expect(await problems(f.blob)).toEqual([]);
    const text = await run(tool, 'pptx-to-text', { file: [asFile(f.blob, 'o.pptx')] }, { numbers: true, notes: true, tables: true, hidden: true });
    expect(text.kind).toBe('code');
    expect((text as { value: string }).value).toBe(outline);
    expect((text as { filename?: string }).filename).toBe('o-outline.txt');
  });
  it('reads levels from tabs and spaces and drops list marks', () => {
    const s = outlineToSlides('Title\n\t* one\n\t\t2) two\nSecond\n    deep\n');
    expect(s.map((x) => x.title)).toEqual(['Title', 'Second']);
    expect((s[0].blocks[0] as { items: { level: number; runs: { text: string }[] }[] }).items.map((i) => [i.level, i.runs[0].text])).toEqual([[0, 'one'], [1, 'two']]);
    expect((s[1].blocks[0] as { items: { level: number }[] }).items[0].level).toBe(1);
  });
});

describe('PowerPoint to text, Markdown and notes', () => {
  it('writes Markdown with headings, lists, a table, picture links and notes, plus the picture files', async () => {
    const deck = await makeDeck();
    const out = await run(tool, 'pptx-to-markdown', { file: [deck] }, { level: '2', notes: true, images: true, hidden: true });
    const md = part(out, 'code').value;
    expect(md).toContain('## Shipped\n\n- New search with filters\n  - Fast on big folders\n- Offline mode\n\nNotes: Start with the demo.');
    expect(md).toContain('| Metric | Value |\n| --- | --- |\n| Sync | 14 s |');
    expect(md).toMatch(/!\[\]\(media\/[^)]+\.png\)/);
    expect(md).toContain('1. Hire\n2. Launch');
    const pics = filesOf(out);
    expect(pics).toHaveLength(1);
    expect(imageSize(new Uint8Array(await pics[0].blob.arrayBuffer()))).toMatchObject({ width: 1, height: 1, type: 'png' });
    // What it writes can be read back by Markdown to PowerPoint.
    const back = await run(tool, 'markdown-to-pptx', {}, {}, { src: md });
    expect(await titles(filesOf(back)[0].blob)).toEqual(['Roadmap', 'Shipped', 'Numbers', 'Next']);
  });
  it('escapes Markdown marks and numbers untitled slides', () => {
    const md = toMarkdown([{ index: 4, title: '', paras: [{ text: '2 * 3 = 6 #1', level: 0, bullet: false, numbered: false }], tables: [], notes: '', images: [], hidden: false }], { level: 1, notes: true, hidden: true, images: true, marker: 'Notes:' });
    expect(md).toBe('# Slide 5\n\n2 \\* 3 = 6 \\#1\n');
  });
  it('leaves hidden slides out of an outline when asked', () => {
    const slides = [{ index: 0, title: 'A', paras: [], tables: [[['x', 'y']]], notes: 'n', images: [], hidden: false }, { index: 1, title: 'B', paras: [], tables: [], notes: '', images: [], hidden: true }];
    expect(toOutline(slides, { numbers: false, notes: false, hidden: false, tables: true })).toBe('A\n  - x | y\n');
    expect(() => toOutline([slides[1]], { numbers: false, notes: false, hidden: false, tables: true })).toThrow(/hidden/);
  });
  it('collects speaker notes as text, Markdown and a Word document', async () => {
    const deck = await makeDeck();
    const txt = await run(tool, 'pptx-to-notes', { file: [deck] }, { format: 'txt' });
    expect((txt as { value: string }).value).toBe('Slide 2: Shipped\n\nStart with the demo.\n\nSlide 3: Numbers\n\nMention Acme Ltd twice. Acme Ltd likes that.\n');
    const all = await run(tool, 'pptx-to-notes', { file: [deck] }, { format: 'md', empty: true });
    expect((all as { value: string }).value).toContain('## Slide 1: Roadmap\n\n(no notes)');
    const docx = await run(tool, 'pptx-to-notes', { file: [deck] }, { format: 'docx' });
    const [f] = filesOf(docx);
    expect(f.filename).toBe('deck-notes.docx');
    const body = await (await JSZip.loadAsync(new Uint8Array(await f.blob.arrayBuffer()))).file('word/document.xml')!.async('string');
    expect(body).toContain('Slide 2: Shipped');
    expect(body).toContain('Start with the demo.');
    expect(part(docx, 'kv').rows[0].value).toBe('2 of 4');
    await expect(run(tool, 'pptx-to-notes', { file: [await makeDeck('## No notes\n\n- a\n')] }, { format: 'txt' })).rejects.toThrow(/no slide.*speaker notes/i);
  });
  it('explains a file that is not a presentation', async () => {
    await expect(run(tool, 'pptx-to-text', { file: [asFile('hello', 'x.pptx')] })).rejects.toThrow(/could not be read/);
    await expect(run(tool, 'pptx-to-text', { file: [asFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0, 0]), 'old.ppt')] })).rejects.toThrow(/password protected or in the older binary format/);
  });
});

describe('Images to PowerPoint', () => {
  const wide = () => { const b = RED_PNG.slice(); b[19] = 4; return b; }; // header says 4 x 1; only the header is read here
  it('puts one picture on each slide, fitted or cropped to fill', async () => {
    const files = [asFile(RED_PNG, 'b.png', 'image/png'), asFile(RED_PNG, 'a.png', 'image/png')];
    const fit = await run(tool, 'images-to-pptx', { files }, { size: '4:3', mode: 'fit', background: '#112233' });
    const [f] = filesOf(fit);
    await dump(f.blob, 'images.pptx');
    expect(f.filename).toBe('pictures.pptx');
    expect(await problems(f.blob)).toEqual([]);
    const deck = await openDeck(f.blob);
    expect(deck.slides).toHaveLength(2);
    expect(deck.width).toBe(9144000);
    const xml = (await partText(f.blob, deck.slides[0].path))!;
    expect(xml).toContain('112233');
    // A square picture fitted on a 10 x 7.5 in slide is 7.5 in wide and centred.
    expect(xml).toMatch(/<a:off x="1143000" y="0"\/>\s*<a:ext cx="6858000" cy="6858000"\/>/);
    const fill = await run(tool, 'images-to-pptx', { files: [files[0]] }, { size: '16:9', mode: 'fill' });
    const one = filesOf(fill)[0];
    expect(one.filename).toBe('b.pptx');
    const fx = (await partText(one.blob, 'ppt/slides/slide1.xml'))!;
    expect(fx).toMatch(/<a:srcRect l="0" r="0" t="2187\d" b="2187\d"\/>/);
    expect(fx).toMatch(/<a:ext cx="1219\d{4}" cy="6858000"\/>/);
    // The file properties do not name the library that wrote the file.
    const core = (await partText(one.blob, 'docProps/core.xml'))!;
    expect(core).not.toContain('PptxGenJS');
    expect((await partText(one.blob, 'docProps/app.xml'))!).not.toContain('PptxGenJS');
  });
  it('can match the slide to the first picture', async () => {
    const out = await run(tool, 'images-to-pptx', { files: [asFile(wide(), 'w.png', 'image/png')] }, { size: 'match', mode: 'fit' });
    const deck = await openDeck(filesOf(out)[0].blob);
    expect(Math.round((deck.width / deck.height) * 100)).toBe(400);
    expect((await partNames(filesOf(out)[0].blob)).filter((n) => n.startsWith('ppt/media/'))).toHaveLength(1);
  });
});

describe('PowerPoint to PDF engine choice', () => {
  it('uses LibreOffice on the backend when it is installed', async () => {
    const sent: string[] = [];
    const api = { ...offlineApi, json: async () => ({ libreoffice: true }), blob: async (path: string, form: FormData) => { sent.push(path, (form.get('file') as File).name); return new Blob(['%PDF-1.7'], { type: 'application/pdf' }); } };
    const r = await pptxToPdfBlob(await makeDeck(), api as never, new AbortController().signal);
    expect(sent).toEqual(['/studio/office/to-pdf', 'deck.pptx']);
    expect(await r.blob.text()).toBe('%PDF-1.7');
    expect(r.engine).toMatch(/LibreOffice/);
  });
  it('every mode has help and a unique id', () => {
    const ids = tool.modes!.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of tool.modes!) { expect(m.help?.summary, m.id).toBeTruthy(); expect(m.help!.notes?.length, m.id).toBeGreaterThan(0); }
  });
});
