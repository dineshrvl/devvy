import { describe, expect, it } from 'vitest';
import tool from './word-tools';
import { NS } from './_ooxml';
import { forgetBackend } from './_kit';
import { asFile, filesOf, part, run, RED_PNG } from './_testkit';
import { docXml, mammothHtml, mammothText, p, paragraphs, picPara, rawDocx, SECT, STYLES, unzip, W, withPicture } from './_wordTestkit';
import { buildPattern, expand, fieldRuns, textWatermarkXml } from './_wordEdit';

const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const f = (b: Uint8Array, name = 'doc.docx') => asFile(b, name);
const HDR = (text: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="${W}"><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:hdr>`;
const HDR_CT = '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>';
const withHeader = (body: string, header: string) => rawDocx(body, { sect: SECT(11906, 16838, '<w:headerReference w:type="default" r:id="rId5"/>'), docRels: `<Relationship Id="rId5" Type="${T}header" Target="header1.xml"/>`, parts: { 'word/header1.xml': HDR(header) }, types: HDR_CT });
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:nsid w:val="11111111"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
const NUM_CT = '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>';
const li = (t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
const listed = (body: string, o: Parameters<typeof rawDocx>[1] = {}) => ({ ...o, docRels: `<Relationship Id="rId7" Type="${T}numbering" Target="numbering.xml"/>${o.docRels ?? ''}`, parts: { 'word/numbering.xml': NUMBERING, ...(o.parts ?? {}) }, types: NUM_CT + (o.types ?? '') });

describe('plain text of headers', () => {
  it('reads a header part that wraps its w:hdr once, not every alternative', async () => {
    const { Pkg, docxText } = await import('./_word');
    const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
    const hdr = `<w:hdr>${p('Confidential')}</w:hdr>`;
    const bytes = await rawDocx(p('Body text'), { parts: { 'word/header1.xml': `<?xml version="1.0" encoding="UTF-8"?><mc:AlternateContent xmlns:mc="${MC}" xmlns:w="${W}"><mc:Choice Requires="w14">${hdr}</mc:Choice><mc:Fallback>${hdr}</mc:Fallback></mc:AlternateContent>` } });
    const text = await docxText(await Pkg.open(bytes), { headers: true });
    expect(text.match(/Confidential/g)).toHaveLength(1);
    expect(text).toContain('Body text');
  });
});

describe('merge', () => {
  it('keeps each document\'s styles, lists, pictures and page setup', async () => {
    const a = await rawDocx(p('Alpha title', 'Heading1') + li('a1') + p('Alpha body'), listed(''));
    const b = await withPicture(p('Beta title', 'Heading1') + li('b1') + p('Beta body'), listed('', { styles: STYLES('Georgia', 'AA0000'), sect: SECT(16838, 11906) }));
    const c = await rawDocx(p('Gamma'));
    const out = await run(tool, 'docx-merge', { files: [f(a, 'a.docx'), f(b, 'b.docx'), f(c, 'c.docx')] });
    const file = filesOf(out)[0];
    expect(file.filename).toBe('a-merged.docx');
    expect((await paragraphs(file.blob)).filter(Boolean)).toEqual(['Alpha title', 'a1', 'Alpha body', 'Beta title', 'b1', 'Beta body', 'Gamma']);
    const z = await unzip(file.blob);
    const doc = await docXml(file.blob);
    // three sections: A4 portrait, A4 landscape, A4 portrait
    const sizes = Array.from(doc.getElementsByTagNameNS(W, 'pgSz')).map((s) => s.getAttributeNS(W, 'w'));
    expect(sizes).toEqual(['11906', '16838', '11906']);
    // B's heading style differs, so it is kept under a new name and B's heading points at it
    const styles = await z.file('word/styles.xml')!.async('string');
    expect(styles).toContain('w:styleId="Heading1m2"');
    expect(styles).toContain('AA0000');
    const ps = Array.from(doc.getElementsByTagNameNS(W, 'p'));
    const styleOf = (text: string) => ps.find((x) => x.textContent === text)!.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val');
    expect(styleOf('Alpha title')).toBe('Heading1');
    expect(styleOf('Beta title')).toBe('Heading1m2');
    // B's different default font travels with its renamed Normal style
    expect(styleOf('Beta body')).toBe('Normalm2');
    expect(styles).toMatch(/w:styleId="Normalm2"[\s\S]*?Georgia/);
    expect(styleOf('Gamma')).toBeUndefined();
    // list numbering is separate per document
    const numOf = (text: string) => ps.find((x) => x.textContent === text)!.getElementsByTagNameNS(W, 'numId')[0].getAttributeNS(W, 'val');
    expect(numOf('a1')).toBe('1');
    expect(numOf('b1')).toBe('2');
    const numbering = await docXml(file.blob, 'word/numbering.xml');
    expect(numbering.getElementsByTagNameNS(W, 'num')).toHaveLength(2);
    expect(numbering.getElementsByTagNameNS(W, 'abstractNum')).toHaveLength(2);
    // the picture came across with a working relationship
    expect(z.file('word/media/m2_image1.png')).toBeTruthy();
    const rid = doc.getElementsByTagNameNS(NS.a, 'blip')[0].getAttributeNS(NS.r, 'embed')!;
    expect(await z.file('word/_rels/document.xml.rels')!.async('string')).toMatch(new RegExp(`Id="${rid}"[^>]*Target="media/m2_image1.png"`));
    expect(await mammothHtml(file.blob)).toContain('<img');
    expect(part(out, 'kv').rows.find((r) => r.label === 'Merged on')!.value).toBe('This device');
  });

  it('page-break mode uses the first document\'s setup and one style set', async () => {
    const a = await rawDocx(p('A', 'Heading1'));
    const b = await rawDocx(p('B', 'Heading1'), { styles: STYLES('Georgia', 'AA0000'), sect: SECT(16838, 11906) });
    const file = filesOf(await run(tool, 'docx-merge', { files: [f(a), f(b)] }, { separator: 'page', styles: 'first' }))[0];
    const doc = await docXml(file.blob);
    expect(doc.getElementsByTagNameNS(W, 'sectPr')).toHaveLength(1);
    expect(Array.from(doc.getElementsByTagNameNS(W, 'br')).filter((x) => x.getAttributeNS(W, 'type') === 'page')).toHaveLength(1);
    expect(await (await unzip(file.blob)).file('word/styles.xml')!.async('string')).not.toContain('AA0000');
    expect(await mammothText(file.blob)).toMatch(/A\s+B/);
  });

  it('uses the backend when it answers', async () => {
    const a = await rawDocx(p('A')), b = await rawDocx(p('B'));
    let seen: FormData | null = null;
    forgetBackend();
    const out = await run(tool, 'docx-merge', { files: [f(a), f(b)] }, {}, {}, { health: async () => true, blob: async (path: string, form: FormData) => { expect(path).toBe('/studio/office/word/merge'); seen = form; return new Blob(['x']); } });
    expect(seen!.getAll('files')).toHaveLength(2);
    expect(seen!.get('separator')).toBe('section');
    expect(part(out, 'kv').rows[1].value).toContain('backend');
    forgetBackend();
  });
});

describe('split', () => {
  it('at headings, each piece keeping only its own pictures', async () => {
    const src = await withPicture(p('Intro text') + p('One', 'Heading1') + p('one body') + p('Sub', 'Heading2') + p('Two', 'Heading1') + p('two body'));
    const out = await run(tool, 'docx-split', { file: [f(src, 'book.docx')] });
    const files = filesOf(out);
    expect(files.map((x) => x.filename)).toEqual(['book-1.docx', 'book-2-One.docx', 'book-3-Two.docx']);
    expect((await paragraphs(files[1].blob)).filter(Boolean)).toEqual(['One', 'one body', 'Sub']);
    expect((await docXml(files[1].blob)).getElementsByTagNameNS(W, 'sectPr')).toHaveLength(1);
    // the picture is at the end of the document, so only the last piece carries it
    expect((await unzip(files[1].blob)).file('word/media/image1.png')).toBeNull();
    expect((await unzip(files[2].blob)).file('word/media/image1.png')).toBeTruthy();
    expect(await mammothText(files[2].blob)).toContain('two body');
    const deeper = filesOf(await run(tool, 'docx-split', { file: [f(src, 'book.docx')] }, { level: '2' }));
    expect(deeper).toHaveLength(4);
  });
  it('at page breaks, and says so when there is nothing to split at', async () => {
    const src = await rawDocx(p('Page one') + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + p('Page two') + `<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Page three</w:t></w:r></w:p>`);
    const files = filesOf(await run(tool, 'docx-split', { file: [f(src)] }, { how: 'page', zip: true }));
    expect(files).toHaveLength(1);
    const z = await unzip(files[0].blob);
    expect(Object.keys(z.files)).toEqual(['doc-1.docx', 'doc-2.docx', 'doc-3.docx']);
    expect((await paragraphs(await z.file('doc-2.docx')!.async('uint8array'))).filter(Boolean)).toEqual(['Page two']);
    await expect(run(tool, 'docx-split', { file: [f(await rawDocx(p('plain')))] })).rejects.toThrow(/No headings/);
  });
});

describe('find and replace', () => {
  const split = `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Dear Ac</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>me L</w:t></w:r><w:r><w:t xml:space="preserve">td, hello acme ltd</w:t></w:r></w:p>`;
  it('matches across runs, keeps every run\'s formatting and reaches headers', async () => {
    const src = await withHeader(split + p('Nothing here'), 'Acme Ltd confidential');
    const out = await run(tool, 'docx-find-replace', { file: [f(src)] }, { find: 'Acme Ltd', replace: 'Globex plc' });
    const file = filesOf(out)[0];
    expect((await paragraphs(file.blob))[0]).toBe('Dear Globex plc, hello Globex plc');
    const doc = await docXml(file.blob);
    const runs = Array.from(doc.getElementsByTagNameNS(W, 'p')[0].getElementsByTagNameNS(W, 'r'));
    expect(runs.map((r) => r.textContent)).toEqual(['Dear Globex plc', '', ', hello Globex plc']);
    expect(runs[0].getElementsByTagNameNS(W, 'b')).toHaveLength(1);
    expect(runs[1].getElementsByTagNameNS(W, 'i')).toHaveLength(1);
    expect((await paragraphs(file.blob, 'word/header1.xml'))[0]).toBe('Globex plc confidential');
    expect(part(out, 'kv').rows[0]).toEqual({ label: 'Replacements made', value: '3' });
    expect(part(out, 'table').rows.map((r) => r[0])).toEqual(['Body', 'Body', 'Header']);
  });
  it('match case, whole words, regex groups, dry run and extra pairs', async () => {
    const src = await withHeader(split, 'Acme Ltd');
    const cased = filesOf(await run(tool, 'docx-find-replace', { file: [f(src)] }, { find: 'Acme Ltd', replace: 'X', matchCase: true, headers: false }))[0];
    expect((await paragraphs(cased.blob))[0]).toBe('Dear X, hello acme ltd');
    expect((await paragraphs(cased.blob, 'word/header1.xml'))[0]).toBe('Acme Ltd');
    const dates = await rawDocx(p('Due 31/12/2024 and 01/02/2025; cat concatenate'));
    const re = filesOf(await run(tool, 'docx-find-replace', { file: [f(dates)] }, { find: '(\\d{2})/(\\d{2})/(\\d{4})', replace: '$3-$2-$1', regex: true, pairs: 'cat => dog' , wholeWord: false }))[0];
    expect((await paragraphs(re.blob))[0]).toBe('Due 2024-12-31 and 2025-02-01; dog condogenate');
    const whole = filesOf(await run(tool, 'docx-find-replace', { file: [f(dates)] }, { find: 'cat', replace: 'dog', wholeWord: true }))[0];
    expect((await paragraphs(whole.blob))[0]).toContain('dog concatenate');
    const dry = await run(tool, 'docx-find-replace', { file: [f(dates)] }, { find: 'cat', replace: 'dog', dry: true });
    expect(filesOf(dry)).toHaveLength(0);
    expect(part(dry, 'kv').rows[0]).toEqual({ label: 'Matches found', value: '2' });
    await expect(run(tool, 'docx-find-replace', { file: [f(dates)] }, { find: '(', regex: true })).rejects.toThrow(/not a valid regular expression/);
    expect(buildPattern('a.b', {}).test('aXb')).toBe(false);
    expect(expand('$1-$&-$$-$<y>', Object.assign(['ab', 'a'], { groups: { y: 'Z' } }) as never)).toBe('a-ab-$-Z');
  });
});

const REVIEWED = `<w:p><w:r><w:t xml:space="preserve">Keep </w:t></w:r><w:del w:id="1" w:author="Ann Lee" w:date="2024-05-01T10:00:00Z"><w:r><w:delText>old</w:delText></w:r></w:del><w:ins w:id="2" w:author="Bob Ray" w:date="2024-05-02T10:00:00Z"><w:r><w:t>new</w:t></w:r></w:ins><w:r><w:rPr><w:b/><w:rPrChange w:id="3" w:author="Ann Lee" w:date="2024-05-03T10:00:00Z"><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr><w:t xml:space="preserve"> styled</w:t></w:r></w:p>` +
  `<w:p><w:pPr><w:rPr><w:del w:id="4" w:author="Ann Lee"/></w:rPr></w:pPr><w:r><w:t>First half</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve"> second half</w:t></w:r></w:p>` +
  `<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>Commented text</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>` +
  `<w:tbl><w:tr><w:trPr><w:ins w:id="5" w:author="Bob Ray"/></w:trPr><w:tc><w:p><w:ins w:id="6" w:author="Bob Ray"><w:r><w:t>new row</w:t></w:r></w:ins></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>old row</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;
const COMMENTS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="${W}"><w:comment w:id="0" w:author="Cy Dee" w:date="2024-06-01T09:00:00Z" w:initials="CD"><w:p><w:r><w:t>Please check this</w:t></w:r></w:p></w:comment></w:comments>`;
const reviewed = () => rawDocx(REVIEWED, { parts: { 'word/comments.xml': COMMENTS, 'word/settings.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="${W}"><w:trackRevisions/><w:rsids><w:rsid w:val="00AB12CD"/></w:rsids></w:settings>` }, docRels: `<Relationship Id="rId3" Type="${T}comments" Target="comments.xml"/><Relationship Id="rId4" Type="${T}settings" Target="settings.xml"/>`, types: '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' });

describe('review marks', () => {
  it('lists comments with their anchor and every tracked change', async () => {
    const out = await run(tool, 'docx-comments-changes', { file: [f(await reviewed())] });
    expect(part(out, 'table', 'Comments').rows).toEqual([[1, 'Cy Dee', '2024-06-01T09:00:00Z', 'Please check this', 'Commented text', '', '']]);
    const changes = part(out, 'table', 'Tracked changes').rows.map((r) => [r[1], r[2], r[4]]);
    expect(changes).toEqual(expect.arrayContaining([['Deletion', 'Ann Lee', 'old'], ['Insertion', 'Bob Ray', 'new'], ['Formatting', 'Ann Lee', ' styled'], ['Paragraph break deleted', 'Ann Lee', 'First half'], ['Row inserted', 'Bob Ray', 'new row']]));
    expect(part(out, 'kv').rows.find((r) => r.label === 'People')!.value).toBe('Cy Dee, Ann Lee, Bob Ray');
  });
  it('accept all keeps the edited text and turns tracking off', async () => {
    const out = await run(tool, 'docx-accept-changes', { file: [f(await reviewed())] });
    const file = filesOf(out)[0];
    expect((await paragraphs(file.blob)).filter(Boolean)).toEqual(['Keep new styled', 'First half second half', 'Commented text', 'new row', 'old row']);
    const z = await unzip(file.blob);
    const xml = await z.file('word/document.xml')!.async('string');
    expect(xml).not.toMatch(/w:ins |w:del |rPrChange|delText/);
    expect(xml).toContain('<w:b/>');
    expect(await z.file('word/settings.xml')!.async('string')).not.toContain('trackRevisions');
    expect(part(out, 'kv').rows[0].value).toBe('6');
    expect(await mammothText(file.blob)).toContain('First half second half');
  });
  it('reject all restores the original text and formatting', async () => {
    const file = filesOf(await run(tool, 'docx-accept-changes', { file: [f(await reviewed())] }, { action: 'reject' }))[0];
    expect((await paragraphs(file.blob)).filter(Boolean)).toEqual(['Keep old styled', 'First half', ' second half', 'Commented text', 'old row']);
    const xml = await (await unzip(file.blob)).file('word/document.xml')!.async('string');
    expect(xml).not.toMatch(/w:ins |w:del |rPrChange|delText|<w:b\/>/);
    expect(xml).toContain('<w:i/>');
    await expect(run(tool, 'docx-accept-changes', { file: [f(await rawDocx(p('clean')))] })).rejects.toThrow(/no tracked changes/);
  });
  it('removes comments with their parts and references', async () => {
    const file = filesOf(await run(tool, 'docx-remove-comments', { file: [f(await reviewed())] }))[0];
    const z = await unzip(file.blob);
    expect(z.file('word/comments.xml')).toBeNull();
    expect(await z.file('[Content_Types].xml')!.async('string')).not.toContain('comments');
    expect(await z.file('word/_rels/document.xml.rels')!.async('string')).not.toContain('comments');
    expect(await z.file('word/document.xml')!.async('string')).not.toMatch(/comment/);
    expect(await mammothText(file.blob)).toContain('Commented text');
  });
  it('removes personal metadata', async () => {
    const out = await run(tool, 'docx-remove-metadata', { file: [f(await reviewed())] });
    const z = await unzip(filesOf(out)[0].blob);
    const core = await z.file('docProps/core.xml')!.async('string');
    expect(core).not.toMatch(/Ada Lovelace|Grace Hopper|Quarterly report/);
    expect(core).toContain('2024-01-02T03:04:05Z');
    const xml = await z.file('word/document.xml')!.async('string');
    expect(xml).not.toMatch(/Ann Lee|Bob Ray|2024-05/);
    expect(xml).toContain('w:author="Author"');
    expect(await z.file('word/comments.xml')!.async('string')).not.toContain('Cy Dee');
    expect(await z.file('word/settings.xml')!.async('string')).not.toContain('00AB12CD');
    const rows = part(out, 'kv').rows;
    expect(rows[0].value).toContain('creator');
    expect(rows[1]).toEqual({ label: 'Reviewer names replaced', value: '3' });
    const strict = await run(tool, 'docx-remove-metadata', { file: [f(await reviewed())] }, { comments: true, accept: true });
    const z2 = await unzip(filesOf(strict)[0].blob);
    expect(z2.file('word/comments.xml')).toBeNull();
    expect(await z2.file('word/document.xml')!.async('string')).not.toContain('>old<');
  });
});

describe('compare', () => {
  it('marks changed, added and removed paragraphs and exports tracked changes', async () => {
    const a = await rawDocx(p('The quick brown fox') + p('Stays the same') + p('This one is removed entirely'));
    const b = await rawDocx(p('The quick red fox jumps') + p('Stays  the same') + p('A brand new closing paragraph'));
    const out = await run(tool, 'docx-compare', { a: [f(a, 'v1.docx')], b: [f(b, 'v2.docx')] });
    const html = part(out, 'html').html;
    expect(html).toContain('<del>brown</del>');
    expect(html).toContain('<ins>red</ins>');
    expect(html).toContain('<p class="same">Stays  the same</p>');
    expect(html).toContain('<p class="del"><del>This one is removed entirely</del></p>');
    const rows = part(out, 'kv').rows;
    expect(rows.find((r) => r.label === 'Paragraphs changed')!.value).toBe('1');
    expect(rows.find((r) => r.label === 'Paragraphs added')!.value).toBe('1');
    expect(rows.find((r) => r.label === 'Paragraphs removed')!.value).toBe('1');
    expect(part(out, 'table').rows[0].slice(1, 6)).toEqual(['Changed', 1, 1, 'brown', 'red ... jumps']);
    const word = filesOf(out)[0];
    expect(word.filename).toBe('v2-tracked-changes.docx');
    const xml = await (await unzip(word.blob)).file('word/document.xml')!.async('string');
    expect(xml).toMatch(/<w:del [^>]*>.*?<w:delText[^>]*>brown<\/w:delText>/s);
    expect(xml).toMatch(/<w:ins [^>]*>.*?<w:t[^>]*>red<\/w:t>/s);
    // accepting the tracked changes of the export gives the revised text
    const accepted = filesOf(await run(tool, 'docx-accept-changes', { file: [asFile(word.blob, 'c.docx')] }))[0];
    expect((await paragraphs(accepted.blob)).filter(Boolean)).toEqual(['The quick red fox jumps', 'Stays  the same', 'A brand new closing paragraph']);
    const same = await run(tool, 'docx-compare', { a: [f(a)], b: [f(a)] });
    expect(part(same, 'kv').rows[0].value).toBe('The text of the two documents is the same');
  });
});

describe('page furniture', () => {
  it('adds a text watermark to a new header, and replaces it on a second run', async () => {
    const out = await run(tool, 'docx-watermark', { file: [f(await rawDocx(p('Body')))] }, { text: 'DRAFT & "final"' });
    const file = filesOf(out)[0];
    const z = await unzip(file.blob);
    const doc = await docXml(file.blob);
    const ref = doc.getElementsByTagNameNS(W, 'headerReference')[0];
    expect(ref.getAttributeNS(W, 'type')).toBe('default');
    expect(doc.getElementsByTagNameNS(W, 'sectPr')[0].firstElementChild).toBe(ref);
    const rels = await z.file('word/_rels/document.xml.rels')!.async('string');
    const target = new RegExp(`Id="${ref.getAttributeNS(NS.r, 'id')}"[^>]*Target="(header\\d+\\.xml)"`).exec(rels)![1];
    const hdr = await docXml(file.blob, `word/${target}`);
    const shape = hdr.getElementsByTagNameNS(NS.v, 'shape')[0];
    expect(shape.getAttribute('id')).toBe('PowerPlusWaterMarkObject1');
    expect(shape.getAttribute('style')).toContain('rotation:315');
    expect(hdr.getElementsByTagNameNS(NS.v, 'textpath')[1].getAttribute('string')).toBe('DRAFT & "final"');
    expect(await z.file('[Content_Types].xml')!.async('string')).toContain(`/word/${target}`);
    expect(await mammothText(file.blob)).toContain('Body');
    const again = filesOf(await run(tool, 'docx-watermark', { file: [asFile(file.blob, 'd.docx')] }, { text: 'FINAL', diagonal: false }))[0];
    const hdr2 = await docXml(again.blob, `word/${target}`);
    expect(hdr2.getElementsByTagNameNS(NS.v, 'shape')).toHaveLength(1);
    expect(hdr2.getElementsByTagNameNS(NS.v, 'shape')[0].getAttribute('style')).not.toContain('rotation');
    expect(textWatermarkXml({ text: 'X', sizePt: 72 }, { width: 11906, height: 16838, left: 1440, right: 1440, top: 1440, bottom: 1440 })).toContain('height:72.0pt');
  });
  it('adds a picture watermark to an existing header', async () => {
    const out = await run(tool, 'docx-watermark', { file: [f(await withHeader(p('Body'), 'Running head'))], image: [asFile(RED_PNG, 'logo.png', 'image/png')] }, { width: 50, opacity: 30 });
    const z = await unzip(filesOf(out)[0].blob);
    expect(z.file('word/media/watermark1.png')).toBeTruthy();
    expect(await z.file('word/_rels/header1.xml.rels')!.async('string')).toContain('media/watermark1.png');
    const hdr = await z.file('word/header1.xml')!.async('string');
    expect(hdr).toContain('Running head');
    expect(hdr).toContain('behindDoc="1"');
    expect(hdr).toContain('amt="30000"');
    await expect(run(tool, 'docx-watermark', { file: [f(await rawDocx(p('x')))] }, { text: ' ' })).rejects.toThrow(/Enter the watermark text/);
  });
  it('writes page numbers as live fields in three positions', async () => {
    const src = await withHeader(p('Body'), 'Old header');
    const out = await run(tool, 'docx-header-footer', { file: [f(src, 'memo.docx')] }, { footerL: '{filename}', footerC: 'Page {page} of {pages}', footerR: '{title}', headerC: 'Internal', skipFirst: true });
    const file = filesOf(out)[0];
    const z = await unzip(file.blob);
    const doc = await docXml(file.blob);
    const sect = doc.getElementsByTagNameNS(W, 'sectPr')[0];
    const refs = Array.from(sect.children).filter((c) => /Reference$/.test(c.localName)).map((c) => `${c.localName}:${c.getAttributeNS(W, 'type')}`).sort();
    expect(refs).toEqual(['footerReference:default', 'footerReference:even', 'footerReference:first', 'headerReference:default', 'headerReference:even', 'headerReference:first']);
    expect(sect.getElementsByTagNameNS(W, 'titlePg')).toHaveLength(1);
    const rels = await z.file('word/_rels/document.xml.rels')!.async('string');
    const footRef = Array.from(sect.children).find((c) => c.localName === 'footerReference' && c.getAttributeNS(W, 'type') === 'default')!;
    const footPath = new RegExp(`Id="${footRef.getAttributeNS(NS.r, 'id')}"[^>]*Target="([^"]+)"`).exec(rels)![1];
    const footer = await z.file(`word/${footPath}`)!.async('string');
    expect(footer).toContain(' PAGE ');
    expect(footer).toContain(' NUMPAGES ');
    expect(footer).toContain('memo.docx');
    expect(footer).toContain('Quarterly report');
    expect(footer).toContain('w:val="center" w:pos="4513"');
    expect(footer).toContain('w:val="right" w:pos="9026"');
    // the old header is no longer referenced; the new one says Internal
    const headRef = Array.from(sect.children).find((c) => c.localName === 'headerReference' && c.getAttributeNS(W, 'type') === 'default')!;
    const headPath = new RegExp(`Id="${headRef.getAttributeNS(NS.r, 'id')}"[^>]*Target="([^"]+)"`).exec(rels)![1];
    expect(await z.file(`word/${headPath}`)!.async('string')).toContain('Internal');
    expect(headPath).not.toBe('header1.xml');
    // append mode keeps the old header text
    const kept = filesOf(await run(tool, 'docx-header-footer', { file: [f(src)] }, { footerC: '', headerR: 'v2', mode: 'append' }))[0];
    const h = await (await unzip(kept.blob)).file('word/header1.xml')!.async('string');
    expect(h).toContain('Old header');
    expect(h).toContain('v2');
    expect(fieldRuns('a {PAGE} b', '')).toContain('fldCharType="begin"');
    expect(await mammothText(file.blob)).toContain('Body');
  });
  it('changes page size, orientation and margins in every section', async () => {
    const two = `<w:p><w:pPr>${SECT(12240, 15840)}</w:pPr></w:p>` + p('second');
    const out = await run(tool, 'docx-page-setup', { file: [f(await rawDocx(p('first') + two, { sect: SECT(15840, 12240) }))] }, { size: 'A4', margins: 'narrow' });
    const doc = await docXml(filesOf(out)[0].blob);
    const sz = Array.from(doc.getElementsByTagNameNS(W, 'pgSz')).map((s) => [s.getAttributeNS(W, 'w'), s.getAttributeNS(W, 'h'), s.getAttributeNS(W, 'orient')]);
    expect(sz).toEqual([['11906', '16838', null], ['16838', '11906', 'landscape']]);
    expect(Array.from(doc.getElementsByTagNameNS(W, 'pgMar')).map((m) => m.getAttributeNS(W, 'left'))).toEqual(['720', '720']);
    expect(part(out, 'kv').rows[0].value).toBe('2');
    const land = await run(tool, 'docx-page-setup', { file: [f(await rawDocx(p('x')))] }, { orientation: 'landscape' });
    expect(part(land, 'kv').rows[1].value).toBe('297 mm x 210 mm (landscape)');
    const custom = await run(tool, 'docx-page-setup', { file: [f(await rawDocx(p('x')))] }, { size: 'custom', width: 100, height: 200, margins: 'custom', top: 10, bottom: 10, left: 5, right: 5 });
    expect(part(custom, 'kv').rows[2].value).toBe('10 mm, 5 mm, 10 mm, 5 mm');
  });
  it('extracts embedded pictures', async () => {
    const out = await run(tool, 'docx-extract-images', { file: [f(await withPicture(p('x') + picPara('rId9', 2)))] });
    expect(filesOf(out).map((x) => x.filename)).toEqual(['image1.png']);
    expect(part(out, 'table').rows[0]).toEqual(['image1.png', 'PNG', '1 x 1', RED_PNG.length]);
    await expect(run(tool, 'docx-extract-images', { file: [f(await rawDocx(p('x')))] })).rejects.toThrow(/no embedded pictures/);
  });
});
