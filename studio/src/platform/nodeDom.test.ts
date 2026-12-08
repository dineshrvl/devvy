// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { installNodeDom, NEEDS_APP } from './nodeDom';
import { findMode } from '~/workflows/findMode';
import { runMode, withDefaults } from '~/core/runner';
import { api } from './api';
import { sampleFile } from '~/workflows/contract.samples';
import { stripHtml } from '~/tools/text/clean';

installNodeDom();

const run = async (slug: string, files: Record<string, File[]> = {}, input: Record<string, string> = {}) => {
  const { mode } = findMode(slug)!;
  return runMode(mode, { input, files, opt: withDefaults(mode) }, [], api, new AbortController().signal);
};
const textOf = (o: any): string => o.kind === 'code' ? o.value : o.kind === 'multi' ? o.parts.map((p: any) => textOf(p.output)).join('\n') : o.kind === 'table' ? JSON.stringify(o.rows) : '';

describe('XML without a page (workflow runner, headless API)', () => {
  it('parses and serialises XML, with the newer DOM methods the tools use', () => {
    const doc = new DOMParser().parseFromString('<w:doc xmlns:w="urn:w"><w:p id="a">One</w:p><w:p class="x y">Two<w:b/></w:p></w:doc>', 'application/xml');
    const root = doc.documentElement;
    expect(root.children.length).toBe(2);
    expect(root.firstElementChild!.nextElementSibling!.textContent).toBe('Two');
    expect(doc.querySelectorAll('w\\:p').length).toBe(2);
    expect(doc.querySelector('w\\:p[id="a"]')!.textContent).toBe('One');
    expect(doc.querySelector('w\\:doc > w\\:p.y w\\:b')).not.toBeNull();
    expect(doc.querySelector('w\\:b')!.closest('w\\:doc')).toBe(root);
    expect([...root.attributes].map((a) => a.name)).toEqual(['xmlns:w']);
    root.firstElementChild!.remove();
    root.append('end');
    expect(new XMLSerializer().serializeToString(doc)).toBe('<w:doc xmlns:w="urn:w"><w:p class="x y">Two<w:b/></w:p>end</w:doc>');
  });

  it('reports XML that is not well-formed the way a browser does', () => {
    const doc = new DOMParser().parseFromString('<a><b></a>', 'application/xml');
    expect(doc.getElementsByTagName('parsererror').length).toBe(1);
  });

  it('refuses HTML with a plain "needs the app" message instead of parsing it wrongly', () => {
    expect(() => new DOMParser().parseFromString('<p>x', 'text/html')).toThrow(NEEDS_APP);
  });

  it('runs Word, PowerPoint and Excel tools as the app does', async () => {
    const docx = await run('docx-to-text', { file: [await sampleFile('.docx')] });
    expect(docx.error).toBeUndefined();
    expect(textOf(docx.output)).toContain('Annual report');
    const pptx = await run('pptx-to-text', { file: [await sampleFile('.pptx')] });
    expect(pptx.error).toBeUndefined();
    expect(textOf(pptx.output)).toContain('Quarterly results');
    const xlsx = await run('xlsx-to-csv', { file: [await sampleFile('.xlsx')] });
    expect(xlsx.error).toBeUndefined();
    expect(textOf(xlsx.output)).toContain('Ada,36,London');
  });

  it('markdown to HTML says plainly that it needs the app', async () => {
    const r = await run('markdown-to-html', {}, { src: '# Hi' });
    expect(r.error).toContain(NEEDS_APP);
  });

  it('strips HTML to text without a page', () => {
    expect(stripHtml('<head><title>t</title></head><style>p{}</style><p>Hello&nbsp;<b>world</b> &amp; you</p><table><tr><td>a</td><td>b</td></tr></table><script>x()</script>'))
      .toBe('Hello world & you\n\na\tb');
  });
});
