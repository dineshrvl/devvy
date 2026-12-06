import { describe, expect, it } from 'vitest';
import { firstHeading, formatMarkdown, formatTable, headings, htmlDocument, htmlToMd, markdownToc, mdToHtml, slugify } from './_md';
import { markdownToPdf, textToPdf } from './_pdf';
import { MD_SAMPLE } from './markdown';

describe('markdown conversion', () => {
  it('renders Markdown to HTML and removes unsafe HTML', async () => {
    const html = await mdToHtml('# Hi\n\n**bold** <script>alert(1)</script><img src=x onerror=alert(1)>\n\n| a | b |\n|--|--|\n| 1 | 2 |\n\n- [x] done');
    expect(html).toContain('<h1>Hi</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<table>');
    expect(html).toContain('type="checkbox"');
    expect(html).not.toMatch(/<script|onerror/);
    expect(await mdToHtml('<script>x</script>', { sanitize: false })).toContain('<script>');
    expect(await mdToHtml('a\nb', { breaks: true })).toContain('<br>');
  });
  it('wraps a fragment in a full page', () => {
    const doc = htmlDocument('<p>x</p>', 'A <b> title');
    expect(doc).toMatch(/^<!doctype html>/);
    expect(doc).toContain('<title>A &lt;b&gt; title</title>');
  });
  it('turns HTML into Markdown, including tables and strikethrough', async () => {
    const md = await htmlToMd('<h2>Title</h2><p>A <strong>b</strong> <em>c</em> <del>d</del> <a href="https://x.io">link</a></p><ul><li>one</li><li>two</li></ul><table><tr><th>P</th><th>Price</th></tr><tr><td>Solo</td><td>$5</td></tr></table><pre><code>npm i</code></pre><script>bad()</script>');
    expect(md).toContain('## Title');
    expect(md).toContain('A **b** _c_ ~~d~~ [link](https://x.io)');
    expect(md).toMatch(/-\s+one\n-\s+two/);
    expect(md).toContain('| P    | Price |\n| ---- | ----- |\n| Solo | $5    |');
    expect(md).toContain('```\nnpm i\n```');
    expect(md).not.toContain('bad()');
  });
});

describe('markdown table of contents', () => {
  const doc = '# Guide\n\n## Set up\n\n```\n# not a heading\n```\n\n### Step *one*\n\n## Set up\n\nUnderlined\n---\n\n## C++ & more!';
  it('finds headings and skips code blocks', () => {
    expect(headings(doc).map((h) => [h.level, h.text, h.slug])).toEqual([
      [1, 'Guide', 'guide'], [2, 'Set up', 'set-up'], [3, 'Step one', 'step-one'], [2, 'Set up', 'set-up-1'], [2, 'Underlined', 'underlined'], [2, 'C++ & more!', 'c--more']]);
    expect(slugify('Hello, World!')).toBe('hello-world');
    expect(firstHeading('intro\n\n## The `Title`')).toBe('The Title');
  });
  it('builds nested lists', () => {
    expect(markdownToc(doc, { max: 3 }).split('\n').slice(0, 3)).toEqual(['- [Guide](#guide)', '  - [Set up](#set-up)', '    - [Step one](#step-one)']);
    expect(markdownToc(doc, { min: 2, max: 2, style: 'numbers', links: false })).toBe('1. Set up\n2. Set up\n3. Underlined\n4. C++ & more!');
    expect(markdownToc('no headings')).toBe('');
  });
});

describe('markdown formatter', () => {
  it('lines up tables', () => {
    expect(formatTable(['|a|long header|c|', '|:-|:-:|-:|', '|1|2|333333|'])).toEqual([
      '| a   | long header |      c |',
      '| :-- | :---------: | -----: |',
      '| 1   |      2      | 333333 |']);
  });
  it('tidies a messy document and leaves code alone', () => {
    const out = formatMarkdown(MD_SAMPLE);
    expect(out).toContain('# Project Notes\n\nA short');
    expect(out).toContain('\n\n## Getting started\n\n- Install the app\n- Open a file\n    - Any text file works\n1) First step\n2) Second step\n');
    expect(out).toContain('| Tool      | Runs on | Speed |\n| :-------- | :-----: | ----: |\n| Formatter | Device  | 12 ms |');
    expect(out).toContain('```js\nconst greet = (name) => `Hello, ${name}`;\n```');
    expect(out).toContain('- [x] Write the notes');
    expect(out.endsWith('- [ ] Share them\n')).toBe(true);
    expect(formatMarkdown(out)).toBe(out);
  });
  it('applies the chosen markers', () => {
    expect(formatMarkdown('+ a\n+ b\n\n\n\n***\n3. x\n7. y', { bullet: '*', numbering: 'ones' })).toBe('* a\n* b\n\n---\n\n1. x\n1. y\n');
    expect(formatMarkdown('text  \nnext   ')).toBe('text  \nnext  \n');
    expect(formatMarkdown('---\ntitle: x\n---\n#Head')).toBe('---\ntitle: x\n---\n\n# Head\n');
  });
});

describe('pdf export', () => {
  const head = async (b: Blob) => new TextDecoder('latin1').decode(new Uint8Array(await b.arrayBuffer()).slice(0, 8));
  it('makes a text PDF and adds pages as needed', async () => {
    const one = await textToPdf('Hello world\n\n    indented line', { pageNumbers: true });
    expect(await head(one.blob)).toMatch(/^%PDF-1\./);
    expect(one.pages).toBe(1);
    const long = await textToPdf(Array.from({ length: 200 }, (_, i) => `Line ${i} ${'word '.repeat(30)}`).join('\n'), { size: 'a5', margin: 15 });
    expect(long.pages).toBeGreaterThan(5);
    const wide = await textToPdf('x'.repeat(1000), { size: 'letter', landscape: true, font: 'courier' });
    expect(wide.pages).toBe(1);
  });
  it('makes a PDF from Markdown and counts characters it cannot draw', async () => {
    const r = await markdownToPdf(MD_SAMPLE + '\n\n1. one\n   - nested **bold** item\n2. two\n\n---\n\n~~gone~~ ![alt](x.png) \u65E5\u672C', { fontSize: 11 });
    expect(await head(r.blob)).toMatch(/^%PDF-1\./);
    expect(r.pages).toBe(1);
    expect(r.replaced).toBe(2);
    expect(r.blob.size).toBeGreaterThan(1500);
  });
  it('refuses margins that leave no room', async () => {
    await expect(textToPdf('x', { size: 'a5', margin: 80 })).rejects.toThrow(/margins leave no room/);
  });
});
