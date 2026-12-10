import { describe, expect, it } from 'vitest';
import { extractFootnotes, mdToHtml, prettierMarkdown, printDocument } from './_md';
import { applyFormat } from './_mdedit';
import { highlightRuns, markdownToPdf } from './_pdf';
import { compactPages, hasRealText, tidyOcr } from './_pdfText';
import { DEFAULT_ITERATIONS, FORMAT_ROWS, FORMAT_ROWS_V1, blockKdf, decryptText, encryptText, fromBase64, toBase64 } from './encrypt';
import encryptTool from './encrypt';
import { withDefaults } from '~/core/runner';

describe('markdown rendering', () => {
  it('colours code, numbers footnotes and adds heading anchors', async () => {
    const html = await mdToHtml('# A Title\n\nText[^n] again[^n] and [^missing].\n\n```js\nconst a = 1; // c\n```\n\n```\n[^n] stays\n```\n\n[^n]: The **note**.\n    More of it.\n', { headingIds: true });
    expect(html).toContain('<h1 id="a-title">A Title</h1>');
    expect(html).toContain('<span class="hljs-keyword">const</span>');
    expect(html).toContain('<sup class="footnote-ref"><a href="#fn-1" id="fnref-1">1</a></sup>');
    expect(html).toContain('id="fnref-1-2"');
    expect(html).toContain('[^missing]');
    expect(html).toContain('[^n] stays');
    expect(html).toMatch(/<section class="footnotes">[\s\S]*The <strong>note<\/strong>\.\s+More of it\./);
    expect(extractFootnotes('a[^1]\n\n[^1]: one\n[^2]: unused').notes).toEqual([{ id: '1', text: 'one' }]);
  });
  it('builds a print page with page rules', () => {
    const page = printDocument('<p>x</p>', { title: 'T & <b>', size: 'letter', landscape: true, marginMm: 12, pageNumbers: true, font: 'times' });
    expect(page).toContain('@page{size:Letter landscape;margin:12mm;@bottom-center{content:counter(page) " / " counter(pages)');
    expect(page).toContain('<title>T &amp; &lt;b&gt;</title>');
    expect(page).toContain('Times New Roman');
  });
  it('formats with Prettier and applies the chosen list style', async () => {
    const out = await prettierMarkdown('Title\n===\n\n* a\n* b\n    * c\n\n1. x\n1. y\n\n|a|b|\n|-|-:|\n|1|22|\n\n```js\nconst  x = {a:1}\n```\n', { bullet: '*', numbering: 'sequence' });
    expect(out).toContain('* a\n* b\n  * c');
    expect(out).toContain('1. x\n2. y');
    expect(out).toContain('| a   |   b |\n| --- | --: |\n| 1   |  22 |');
    expect(out).toContain('const x = { a: 1 };');
    expect(await prettierMarkdown('1. x\n2. y\n', { numbering: 'ones' })).toBe('1. x\n1. y\n');
    expect(await prettierMarkdown('a very long line of words here\n', { wrap: 'always', width: 20 })).toBe('a very long line of\nwords here\n');
  });
});

describe('markdown toolbar edits', () => {
  const run = (v: string, s: number, e: number, a: Parameters<typeof applyFormat>[3]) => { const r = applyFormat(v, s, e, a); const out = v.slice(0, r.from) + r.insert + v.slice(r.to); return [out, out.slice(r.selectFrom, r.selectTo)]; };
  it('wraps and unwraps inline marks', () => {
    expect(run('a word b', 2, 6, 'bold')).toEqual(['a **word** b', 'word']);
    expect(run('a **word** b', 4, 8, 'bold')).toEqual(['a word b', 'word']);
    expect(run('x', 1, 1, 'code')).toEqual(['x`code`', 'code']);
  });
  it('makes links, lists and headings', () => {
    expect(run('see docs', 4, 8, 'link')).toEqual(['see [docs](https://)', 'https://']);
    expect(run('https://a.io', 0, 12, 'link')).toEqual(['[link text](https://a.io)', 'link text']);
    expect(run('one\ntwo', 0, 7, 'ol')[0]).toBe('1. one\n2. two');
    expect(run('- one\n- two', 0, 11, 'task')[0]).toBe('- [ ] one\n- [ ] two');
    expect(run('## Title', 3, 3, 'h2')[0]).toBe('Title');
    expect(run('# Title', 3, 3, 'h2')[0]).toBe('## Title');
    expect(run('text', 4, 4, 'table')[0]).toMatch(/^text\n\n\| Column 1 \|/);
  });
});

describe('on-device pdf fallback', () => {
  it('turns highlight markup into coloured runs', () => {
    const runs = highlightRuns('<span class="hljs-keyword">const</span> a = <span class="hljs-string">&quot;s&quot;</span>;');
    expect(runs.map((r) => r.text)).toEqual(['const', ' a = ', '"s"', ';']);
    expect(runs[0].color).toEqual([207, 34, 46]);
    expect(runs[1].color).toBeUndefined();
  });
  it('draws footnotes, code and task lists', async () => {
    const r = await markdownToPdf('# T\n\nNote[^1].\n\n```js\nconst a = 1;\n```\n\n- [x] done\n\n![pic](relative.png)\n\n[^1]: The note.\n');
    expect(r.pages).toBe(1);
    expect(r.blob.size).toBeGreaterThan(800);
    expect(r.missingImages).toBe(1);
  });
});

describe('pdf to text helpers', () => {
  it('tells scans from text pages', () => {
    expect(hasRealText('')).toBe(false);
    expect(hasRealText(' . - ')).toBe(false);
    expect(hasRealText('Invoice 42')).toBe(true);
    expect(tidyOcr('a  \n\n\n\nb\f\n')).toBe('a\n\nb');
    expect(compactPages([1, 2, 3, 5, 8, 9])).toBe('1-3, 5, 8-9');
  });
});

describe('encrypt text format', () => {
  it('uses the current PBKDF2 guidance and still reads older blocks', async () => {
    expect(DEFAULT_ITERATIONS).toBe(600_000);
    expect(FORMAT_ROWS_V1.map((r) => r[0])).toEqual(['0', '4', '8', '24', '36']);
    const old = await encryptText('old', 'p', 310_000);
    expect(old.startsWith('RFZZMQ')).toBe(true);
    expect(blockKdf(old)).toEqual({ kind: 'pbkdf2', iterations: 310_000 });
    expect(await decryptText(old, 'p')).toBe('old');
  }, 20000);
  it('uses Argon2id with OWASP parameters for new blocks and records them in the header', async () => {
    expect(FORMAT_ROWS.map((r) => r[0])).toEqual(['0', '4', '5', '6', '8', '12', '16', '32', '44']);
    const block = await encryptText('new text', 'correct horse');
    expect(block.startsWith('RFZZMg')).toBe(true);
    const raw = fromBase64(block), v = new DataView(raw.buffer);
    expect([raw[4], raw[5], v.getUint16(6), v.getUint32(8), v.getUint32(12)]).toEqual([2, 1, 0, 2, 19456]);
    expect(raw.length).toBe(44 + 8 + 16);
    expect(blockKdf(block)).toEqual({ kind: 'argon2id', lanes: 1, time: 2, memoryKiB: 19456 });
    expect(await decryptText(block, 'correct horse')).toBe('new text');
    await expect(decryptText(block, 'wrong')).rejects.toThrow(/passphrase is wrong/);
    // The recorded settings are authenticated: lowering the memory cost makes decryption fail.
    const weaker = raw.slice(); new DataView(weaker.buffer).setUint32(12, 64);
    await expect(decryptText(toBase64(weaker), 'correct horse')).rejects.toThrow(/passphrase is wrong, or the encrypted text was changed/);
    const unknown = raw.slice(); unknown[4] = 7;
    await expect(decryptText(toBase64(unknown), 'correct horse')).rejects.toThrow(/key derivation function \(number 7\)/);
    // PBKDF2 inside the new block is read too.
    const pb = await encryptText('pb', 'p', { kind: 'pbkdf2', iterations: 1000 });
    expect(blockKdf(pb)).toEqual({ kind: 'pbkdf2', iterations: 1000 });
    expect(await decryptText(pb, 'p')).toBe('pb');
  }, 20000);
  it('the Encrypt mode defaults to Argon2id and documents the format', async () => {
    const mode = encryptTool.modes!.find((m) => m.id === 'encrypt-text')!;
    const run = (opt: Record<string, unknown>) => mode.run({ input: { src: 'hello' }, files: {}, opt: { ...withDefaults(mode), pass: 'four random words here', ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<any>;
    const out = await run({});
    expect(out.parts[0].output.value.startsWith('RFZZMg')).toBe(true);
    const rows = out.parts[1].output.rows as { label: string; value: string }[];
    expect(rows.find((r) => r.label === 'Key from passphrase')!.value).toBe('Argon2id, 19 MiB of memory, 2 passes, 1 lane, 16-byte random salt');
    expect(out.parts[2].output.parts.map((p: any) => p.title)).toEqual(['Byte layout (DVY2)', 'Older layout (DVY1, PBKDF2)', 'How to decrypt elsewhere']);
    expect(out.parts[2].output.parts[2].output.value).toContain('hash_secret_raw(pw, salt, time_cost=cost1, memory_cost=cost2, parallelism=lanes, hash_len=32, type=Type.ID)');
    const legacy = await run({ kdf: 'pbkdf2-600k' });
    expect(legacy.parts[0].output.value.startsWith('RFZZMQ')).toBe(true);
    expect(mode.help!.notes!.join(' ')).toMatch(/Argon2id.*19 MiB of memory, 2 passes/);
  }, 30000);
});
