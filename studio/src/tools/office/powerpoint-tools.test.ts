import { describe, expect, it } from 'vitest';
import tool from './powerpoint-tools';
import { splitPlan } from './_powerpointToolsRun';
import { buildArranged } from './_PptxSlidesView';
import { asFile, filesOf, part, run, RED_PNG } from './_testkit';
import { dump, makeDeck, partNames, partText, problems } from './_pptxTestkit';
import { buildPattern, imageSize, openDeck, readSlides, relTarget, replaceAcross } from './_pptx';
import { readProps } from './_ooxml';

const titles = async (b: Blob) => (await readSlides(await openDeck(b))).map((s) => s.title);
const notes = async (b: Blob) => (await readSlides(await openDeck(b))).map((s) => s.notes);
const kv = (o: Parameters<typeof part>[0], label: string) => part(o, 'kv').rows.find((r) => r.label === label)?.value;
const OTHER = '## Alpha\n\n- one\n\nNotes: alpha notes\n\n## Beta\n\n![p](red.png)\n';

describe('arrange without changes', () => {
  it('keeps sections when the slide list is unchanged and drops them when it changes', async () => {
    const JSZip = (await import('jszip')).default;
    const z = await JSZip.loadAsync(new Uint8Array(await (await makeDeck()).arrayBuffer()));
    const pres = (await z.file('ppt/presentation.xml')!.async('string')).replace('</p:presentation>', '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="Intro" id="{11111111-1111-1111-1111-111111111111}"><p14:sldIdLst/></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>');
    z.file('ppt/presentation.xml', pres);
    const deck = new Blob([await z.generateAsync({ type: 'uint8array' }) as BlobPart]);
    const n = (await titles(deck)).length;
    const same = await buildArranged(deck, Array.from({ length: n }, (_, i) => i));
    expect(await partText(same, 'ppt/presentation.xml')).toContain('sectionLst');
    const moved = await buildArranged(deck, [1, 0, ...Array.from({ length: n - 2 }, (_, i) => i + 2)]);
    expect(await partText(moved, 'ppt/presentation.xml')).not.toContain('sectionLst');
  });
});

describe('merge, split and arrange', () => {
  it('merges decks keeping each design, notes and pictures', async () => {
    const a = await makeDeck(), b = await makeDeck(OTHER, 'dark', 'other.pptx'), c = await makeDeck('## Gamma\n\ntext\n', 'warm', 'third.pptx', '4:3');
    const out = await run(tool, 'pptx-merge', { files: [a, b, c] });
    const [f] = filesOf(out);
    await dump(f.blob, 'merged.pptx');
    expect(f.filename).toBe('deck-merged.pptx');
    expect(await problems(f.blob)).toEqual([]);
    expect(await titles(f.blob)).toEqual(['Roadmap', 'Shipped', 'Numbers', 'Next', 'Alpha', 'Beta', 'Gamma']);
    expect((await notes(f.blob))[4]).toBe('alpha notes');
    const pres = (await partText(f.blob, 'ppt/presentation.xml'))!;
    expect(pres.match(/<p:sldMasterId\b/g)).toHaveLength(3);
    expect(pres.match(/<p:notesMasterId\b/g)).toHaveLength(1);
    // The dark deck's background came along with its layouts.
    const layouts = (await partNames(f.blob)).filter((n) => /^ppt\/slideLayouts\/.*_d2\.xml$/.test(n));
    expect(layouts.length).toBeGreaterThan(0);
    expect((await Promise.all(layouts.map((n) => partText(f.blob, n)))).some((x) => x!.includes('111827'))).toBe(true);
    expect((await readSlides(await openDeck(f.blob)))[5].images).toHaveLength(1);
    expect(kv(out, 'Slides in the merged deck')).toBe('7');
    expect(kv(out, 'third.pptx')).toBe('1 slide (different slide size)');
    expect(kv(out, 'Warning')).toMatch(/slide size/);
    // Splitting the merged deck again leaves each part with only the design it uses.
    const parts = filesOf(await run(tool, 'pptx-split', { file: [asFile(f.blob, 'm.pptx')] }, { how: 'ranges', ranges: '1-4\n5-6' }));
    for (const p of parts) { expect(await problems(p.blob)).toEqual([]); expect((await partText(p.blob, 'ppt/presentation.xml'))!.match(/<p:sldMasterId\b/g)).toHaveLength(1); }
    expect(await titles(parts[1].blob)).toEqual(['Alpha', 'Beta']);
    expect((await Promise.all((await partNames(parts[1].blob)).filter((n) => /slideLayouts\/[^/]+\.xml$/.test(n)).map((n) => partText(parts[1].blob, n)))).some((x) => x!.includes('111827'))).toBe(true);
    await expect(run(tool, 'pptx-merge', { files: [a] })).rejects.toThrow(/idle: Add at least 2 files/);
  });

  it('splits into one file per slide and by ranges, dropping what a part does not use', async () => {
    const deck = await makeDeck();
    const each = filesOf(await run(tool, 'pptx-split', { file: [deck] }, { how: 'each' }));
    expect(each.map((f) => f.filename)).toEqual(['deck-slide-1.pptx', 'deck-slide-2.pptx', 'deck-slide-3.pptx', 'deck-slide-4.pptx']);
    for (const f of each) expect(await problems(f.blob)).toEqual([]);
    expect(await titles(each[1].blob)).toEqual(['Shipped']);
    expect((await notes(each[1].blob))[0]).toBe('Start with the demo.');
    const media = async (b: Blob) => (await partNames(b)).filter((n) => n.startsWith('ppt/media/')).length;
    expect([await media(each[0].blob), await media(each[2].blob)]).toEqual([0, 1]);
    expect((await partNames(each[0].blob)).filter((n) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(n))).toEqual(['ppt/slides/slide1.xml', 'ppt/notesSlides/notesSlide1.xml']);

    const ranges = filesOf(await run(tool, 'pptx-split', { file: [deck] }, { how: 'ranges', ranges: '1-2\n4, 3' }));
    expect(ranges.map((f) => f.filename)).toEqual(['deck-slides-1-2.pptx', 'deck-slides-part-2.pptx']);
    expect(await titles(ranges[1].blob)).toEqual(['Next', 'Numbers']);
    await dump(ranges[1].blob, 'split.pptx');
    expect(await splitPlan(5, 'every', 2, '')).toEqual([[0, 1], [2, 3], [4]]);
    await expect(run(tool, 'pptx-split', { file: [deck] }, { how: 'ranges', ranges: '9' })).rejects.toThrow(/slide/i);
    await expect(run(tool, 'pptx-split', { file: [deck] }, { how: 'ranges', ranges: '' })).rejects.toThrow(/one file per line/);
  });

  it('reorders, duplicates and deletes slides', async () => {
    const deck = await makeDeck();
    const out = await buildArranged(deck, [2, 1, 1, 0]);
    await dump(out, 'arranged.pptx');
    expect(await problems(out)).toEqual([]);
    expect(await titles(out)).toEqual(['Numbers', 'Shipped', 'Shipped', 'Roadmap']);
    expect(await notes(out)).toEqual(['Mention Acme Ltd twice. Acme Ltd likes that.', 'Start with the demo.', 'Start with the demo.', '']);
    const names = await partNames(out);
    // The deleted slide and its notes are gone; the copy has its own slide and notes parts.
    expect(names.filter((n) => /^ppt\/slides\/[^/]+\.xml$/.test(n))).toHaveLength(4);
    expect(names.filter((n) => /^ppt\/notesSlides\/[^/]+\.xml$/.test(n))).toHaveLength(4);
    expect(names).not.toContain('ppt/slides/slide4.xml');
    const again = await buildArranged(out, [3, 2, 1, 0, 0]);
    expect(await problems(again)).toEqual([]);
    expect(await titles(again)).toEqual(['Roadmap', 'Shipped', 'Shipped', 'Numbers', 'Numbers']);
    await expect(buildArranged(deck, [])).rejects.toThrow(/at least one slide/);
    await expect(buildArranged(deck, [7])).rejects.toThrow(/out of range/);
    expect(relTarget('ppt/slides/slide1.xml', 'ppt/media/a.png')).toBe('../media/a.png');
    expect(relTarget('ppt/presentation.xml', 'ppt/slides/slide9.xml')).toBe('slides/slide9.xml');
  });
});

describe('find and replace', () => {
  it('replaces across formatting runs and keeps the formatting', async () => {
    const deck = await makeDeck();
    const out = await run(tool, 'pptx-find-replace', { file: [deck] }, { find: 'new search with', replace: 'Better lookup and', notes: true });
    const [f] = filesOf(out);
    expect(await problems(f.blob)).toEqual([]);
    const slides = await readSlides(await openDeck(f.blob));
    expect(slides[1].paras[0].text).toBe('Better lookup and filters');
    const xml = (await partText(f.blob, 'ppt/slides/slide2.xml'))!;
    // The bold run is still there (now empty of the replaced word) and so is the run after it.
    expect(xml).toMatch(/<a:t>Better lookup and<\/a:t>/);
    expect(xml).toMatch(/b="1"/);
    expect(part(out, 'table').rows).toEqual([[2, 'Slide', 1], ['Total', '', 1]]);
  });
  it('replaces in notes, with regular expressions, whole words and case', async () => {
    const deck = await makeDeck();
    const out = await run(tool, 'pptx-find-replace', { file: [deck] }, { find: '(Acme) Ltd', replace: '$1 Group', regex: true, case: true, notes: true });
    expect((await notes(filesOf(out)[0].blob))[2]).toBe('Mention Acme Group twice. Acme Group likes that.');
    expect(part(out, 'table').rows).toEqual([[3, 'Speaker notes', 2], ['Total', '', 2]]);
    await expect(run(tool, 'pptx-find-replace', { file: [deck] }, { find: 'Acme', replace: 'x', notes: false })).rejects.toThrow(/was not found/);
    await expect(run(tool, 'pptx-find-replace', { file: [deck] }, { find: '(', replace: 'x', regex: true })).rejects.toThrow(/not a valid regular expression/);
    await expect(run(tool, 'pptx-find-replace', { file: [deck] }, { find: '' })).rejects.toThrow(/idle: Enter the text to find/);
    const literal = await run(tool, 'pptx-find-replace', { file: [deck] }, { find: '14 s', replace: '$1 (fast)', notes: false });
    expect((await readSlides(await openDeck(filesOf(literal)[0].blob)))[2].tables[0][1][1]).toBe('$1 (fast)');
  });
  it('maps matches back onto runs', () => {
    expect(replaceAcross(['Hello ', 'wor', 'ld', '!'], /world/g, 'there', true)).toEqual({ texts: ['Hello ', 'there', '', '!'], count: 1 });
    expect(replaceAcross(['aa', 'a'], /a/g, 'b', true)).toEqual({ texts: ['bb', 'b'], count: 3 });
    expect(replaceAcross(['x1', '2y'], /(\d)(\d)/g, '$2$1', false)).toEqual({ texts: ['x21', 'y'], count: 1 });
    expect(replaceAcross(['abc'], /z/g, 'q', true).count).toBe(0);
    expect('a cat concat'.replace(buildPattern('cat', { wholeWord: true }), 'dog')).toBe('a dog concat');
    expect('A.b a+b'.replace(buildPattern('a.b', {}), 'x')).toBe('x a+b');
  });
});

describe('numbers, watermark, size', () => {
  it('adds live slide numbers, a footer and a date, replaces them on a second run and removes them', async () => {
    const deck = await makeDeck();
    const out = await run(tool, 'pptx-slide-numbers', { file: [deck] }, { number: 'right', numberFormat: '{n} / {total}', footer: 'Acme & Co', footerAt: 'center', date: 'auto', dateAt: 'left', skipFirst: true, size: 14, color: '#ff0000' });
    const [f] = filesOf(out);
    await dump(f.blob, 'numbered.pptx');
    expect(await problems(f.blob)).toEqual([]);
    expect(kv(out, 'Slide numbers added')).toBe('3');
    const first = (await partText(f.blob, 'ppt/slides/slide1.xml'))!, second = (await partText(f.blob, 'ppt/slides/slide2.xml'))!;
    expect(first).not.toContain('Devvy');
    expect(second).toMatch(/name="Devvy Slide Number"/);
    expect(second).toMatch(/<a:fld[^>]*type="slidenum">.*?<a:t>2<\/a:t><\/a:fld>.*?<a:t> \/ 4<\/a:t>/s);
    expect(second).toContain('<a:t>Acme &amp; Co</a:t>');
    expect(second).toMatch(/type="datetime1"/);
    expect(second).toContain('sz="1400"');
    expect(second).toContain('FF0000');
    // The slide's own text is untouched by the added boxes.
    expect((await readSlides(await openDeck(f.blob)))[1].title).toBe('Shipped');

    const again = await run(tool, 'pptx-slide-numbers', { file: [asFile(f.blob, 'n.pptx')] }, { number: 'left', footer: '', date: 'none', skipFirst: false });
    const x = (await partText(filesOf(again)[0].blob, 'ppt/slides/slide2.xml'))!;
    expect(x.match(/name="Devvy /g)).toHaveLength(1);
    expect(kv(again, 'Earlier boxes from this tool replaced or removed')).toBe('9');
    const none = await run(tool, 'pptx-slide-numbers', { file: [asFile(filesOf(again)[0].blob, 'n.pptx')] }, { number: 'none', footer: '', date: 'none' });
    expect(await partText(filesOf(none)[0].blob, 'ppt/slides/slide2.xml')).not.toContain('Devvy');
    await expect(run(tool, 'pptx-slide-numbers', { file: [deck] }, { number: 'none', footer: '', date: 'none' })).rejects.toThrow(/Nothing to add/);
  });

  it('adds a text watermark and a logo, and takes them off again', async () => {
    const deck = await makeDeck();
    const marked = await run(tool, 'pptx-watermark', { file: [deck] }, { kind: 'text', text: 'DRAFT <1>', opacity: 30, angle: -45, behind: true, color: '#336699' });
    const [f] = filesOf(marked);
    expect(await problems(f.blob)).toEqual([]);
    const xml = (await partText(f.blob, 'ppt/slides/slide3.xml'))!;
    expect(xml).toMatch(/<p:grpSpPr>.*?<\/p:grpSpPr><p:sp[^>]*><p:nvSpPr><p:cNvPr id="\d+" name="Devvy Watermark"/s);
    expect(xml).toContain('rot="18900000"');
    expect(xml).toMatch(/<a:srgbClr val="336699"><a:alpha val="30000"\/>/);
    expect(xml).toContain('DRAFT &lt;1&gt;');
    expect(kv(marked, 'Slides watermarked')).toBe('4');

    const logo = await run(tool, 'pptx-watermark', { file: [asFile(f.blob, 'm.pptx')], image: [asFile(RED_PNG, 'logo.png', 'image/png')] }, { kind: 'image', position: 'top-right', width: 10, opacity: 100, skipFirst: true });
    const [g] = filesOf(logo);
    await dump(g.blob, 'watermarked.pptx');
    expect(await problems(g.blob)).toEqual([]);
    expect((await partNames(g.blob)).filter((n) => n.includes('devvy-logo'))).toEqual(['ppt/media/devvy-logo.png']);
    const s2 = (await partText(g.blob, 'ppt/slides/slide2.xml'))!;
    expect(s2).toMatch(/name="Devvy Logo"/);
    expect(s2).toMatch(/name="Devvy Watermark"/);
    // 10% of a 12192000-wide slide, square picture, 2.5% margin from the top right corner.
    expect(s2).toMatch(/<a:off x="10668000" y="304800"\/><a:ext cx="1219200" cy="1219200"\/>/);
    expect(await partText(g.blob, 'ppt/slides/slide1.xml')).not.toContain('Devvy Logo');
    expect(kv(logo, 'Slides with the logo')).toBe('3');

    const clean = await run(tool, 'pptx-watermark', { file: [asFile(g.blob, 'm.pptx')] }, { kind: 'remove' });
    expect(kv(clean, 'Removed')).toBe('7 shapes');
    expect(await partText(filesOf(clean)[0].blob, 'ppt/slides/slide2.xml')).not.toContain('Devvy');
    await expect(run(tool, 'pptx-watermark', { file: [deck] }, { kind: 'image' })).rejects.toThrow(/idle: Add the logo picture/);
    await expect(run(tool, 'pptx-watermark', { file: [deck], image: [asFile('nope', 'x.png')] }, { kind: 'image' })).rejects.toThrow(/PNG, JPEG or GIF/);
    await expect(run(tool, 'pptx-watermark', { file: [deck] }, { kind: 'remove' })).rejects.toThrow(/no watermark or logo/);
  });

  it('changes the slide size and scales shapes and text to fit', async () => {
    const deck = await makeDeck();
    const before = (await partText(deck, 'ppt/slides/slide2.xml'))!;
    const box = (xml: string) => { const m = /name="Text 1".*?<a:off x="(\d+)" y="(\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\/>/s.exec(xml)!; return m.slice(1).map(Number); };
    const [x, y, cx, cy] = box(before);
    const out = await run(tool, 'pptx-resize', { file: [deck] }, { preset: '4:3', content: 'fit' });
    const [f] = filesOf(out);
    await dump(f.blob, 'resized.pptx');
    expect(await problems(f.blob)).toEqual([]);
    const d = await openDeck(f.blob);
    expect([d.width, d.height]).toEqual([9144000, 6858000]);
    expect((await partText(f.blob, 'ppt/presentation.xml'))!).toMatch(/<p:sldSz cx="9144000" cy="6858000" type="screen4x3"\/>/);
    // 16:9 to 4:3 scales by 0.75 and centres vertically: (6858000 - 6858000 * 0.75) / 2 = 857250.
    const after = (await partText(f.blob, 'ppt/slides/slide2.xml'))!;
    expect(box(after)).toEqual([Math.round(x * 0.75), Math.round(y * 0.75 + 857250), Math.round(cx * 0.75), Math.round(cy * 0.75)]);
    expect(after).toContain('sz="1500"');
    expect(kv(out, 'Old size')).toMatch(/^13\.33 x 7\.50 in/);

    const keep = await run(tool, 'pptx-resize', { file: [deck] }, { preset: 'custom', w: 25.4, h: 25.4, content: 'keep' });
    const k = await openDeck(filesOf(keep)[0].blob);
    expect([k.width, k.height]).toEqual([9144000, 9144000]);
    expect(box((await partText(filesOf(keep)[0].blob, 'ppt/slides/slide2.xml'))!)).toEqual([x, y, cx, cy]);
    const tall = await openDeck(filesOf(await run(tool, 'pptx-resize', { file: [deck] }, { preset: 'a4', portrait: true, content: 'stretch' }))[0].blob);
    expect([tall.width, tall.height]).toEqual([7560000, 10692000]);
    await expect(run(tool, 'pptx-resize', { file: [deck] }, { preset: '16:9' })).rejects.toThrow(/already has that slide size/);
    await expect(run(tool, 'pptx-resize', { file: [deck] }, { preset: 'custom', w: 1, h: 10 })).rejects.toThrow(/between 1 and 56 inches/);
  });
});

describe('notes, metadata, media, text, compression', () => {
  it('removes speaker notes completely', async () => {
    const deck = await makeDeck();
    const out = await run(tool, 'pptx-remove-notes', { file: [deck] });
    const [f] = filesOf(out);
    expect(await problems(f.blob)).toEqual([]);
    expect(await notes(f.blob)).toEqual(['', '', '', '']);
    expect((await partNames(f.blob)).filter((n) => n.includes('notesSlide'))).toEqual([]);
    expect(await partText(f.blob, '[Content_Types].xml')).not.toContain('notesSlide');
    expect(kv(out, 'Of which held text')).toBe('2');
    expect(await titles(f.blob)).toEqual(['Roadmap', 'Shipped', 'Numbers', 'Next']);
    await expect(run(tool, 'pptx-remove-notes', { file: [asFile(f.blob, 'n.pptx')] })).rejects.toThrow(/no speaker notes/);
  });

  it('clears author and company', async () => {
    const { markdownToSlides, buildDeck } = await import('./_pptxBuild');
    const r = await buildDeck(await markdownToSlides('## A\n\ntext\n', { splitLevel: 2, notesMarker: 'Notes:' }), { theme: 'clean', ratio: '16:9', slideNumbers: true, title: 'Secret plan', author: 'Ada Lovelace' });
    const src = asFile(r.bytes, 'm.pptx');
    expect((await readProps((await openDeck(src)).zip)).creator).toBe('Ada Lovelace');
    const out = await run(tool, 'pptx-remove-metadata', { file: [src] }, { comments: true, thumbnail: true });
    const [f] = filesOf(out);
    expect(await problems(f.blob)).toEqual([]);
    const props = await readProps((await openDeck(f.blob)).zip);
    expect([props.creator, props.title, props.lastModifiedBy, props.company]).toEqual(['', '', '', '']);
    expect(kv(out, 'Properties cleared')).toMatch(/creator/);
    expect(kv(out, 'Preview thumbnail')).toBe('There was none');
    expect(await titles(f.blob)).toEqual(['A']);
  });

  it('extracts media and text', async () => {
    const deck = await makeDeck();
    const media = await run(tool, 'pptx-extract-media', { file: [deck] });
    const files = filesOf(media);
    expect(files).toHaveLength(1);
    expect(imageSize(new Uint8Array(await files[0].blob.arrayBuffer()))?.type).toBe('png');
    expect(part(media, 'table').rows[0].slice(1)).toEqual(['image', '70 B', '1 x 1', '3']);
    await expect(run(tool, 'pptx-extract-media', { file: [await makeDeck('## T\n\nx\n')] })).rejects.toThrow(/no pictures or media/);
    const text = await run(tool, 'pptx-extract-text', { file: [deck] }, { notes: true });
    const rows = part(text, 'table').rows;
    expect(rows[0]).toEqual([1, 'Title', '', 'Roadmap']);
    expect(rows).toContainEqual([2, 'Bullet', 1, 'Fast on big folders']);
    expect(rows).toContainEqual([3, 'Table row', '', 'Sync | 14 s']);
    expect(rows).toContainEqual([2, 'Notes', '', 'Start with the demo.']);
    expect((await run(tool, 'pptx-extract-text', { file: [deck] }, { notes: false }) as { rows: unknown[][] }).rows.some((r) => r[1] === 'Notes')).toBe(false);
  });

  it('compresses through the backend when it is running and says so', async () => {
    const deck = await makeDeck();
    const smaller = new Blob([new Uint8Array(100)]);
    let sent: FormData | null = null, path = '';
    const out = await run(tool, 'pptx-compress-images', { file: [deck] }, { dpi: '96', quality: 60, pngToJpeg: true }, {}, { health: async () => true, blob: async (p: string, form: FormData) => { path = p; sent = form; return smaller; } });
    expect(path).toBe('/studio/office/pptx/compress');
    expect([sent!.get('dpi'), sent!.get('quality'), sent!.get('png_to_jpeg'), (sent!.get('file') as File).name]).toEqual(['96', '60', 'true', 'deck.pptx']);
    expect(filesOf(out)[0].blob.size).toBe(100);
    expect(filesOf(out)[0].filename).toBe('deck-compressed.pptx');
    expect(kv(out, 'Engine')).toMatch(/backend/);
    expect(kv(out, 'Saved')).toMatch(/%\)$/);
  });
  it('every mode has help, and modes that upload say so', () => {
    for (const m of tool.modes!) { expect(m.help?.summary, m.id).toBeTruthy(); expect(m.help!.notes?.length, m.id).toBeGreaterThan(0); }
    expect(tool.modes!.find((m) => m.id === 'pptx-compress-images')!.usesBackendWhenAvailable).toBe(true);
    expect(new Set(tool.modes!.map((m) => m.id)).size).toBe(tool.modes!.length);
  });
});
