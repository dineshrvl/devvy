import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { displayTex, LATEX_SAMPLE, latexPreview, readGroup, readMacros, segment, stripComments } from './_latex';

describe('latex preview', () => {
  it('reads groups, comments and macros', () => {
    expect(readGroup('{a{b}c}d', 0)).toEqual({ body: 'a{b}c', end: 7 });
    expect(stripComments('a % note\n50\\% off')).toBe('a \n50\\% off');
    expect(readMacros('\\newcommand{\\R}{\\mathbb{R}}\n\\renewcommand\\vec[1]{\\mathbf{#1}}\n\\DeclareMathOperator{\\rank}{rank}\n\\def\\half{\\frac12}'))
      .toEqual({ '\\R': '\\mathbb{R}', '\\vec': '\\mathbf{#1}', '\\rank': '\\operatorname{rank}', '\\half': '\\frac12' });
  });
  it('finds display maths in every form', () => {
    const segs = segment('text $$a$$ more \\[b\\] and \\begin{align*}c&=d\\end{align*} x \\begin{verbatim}\n$raw$\n\\end{verbatim}');
    expect(segs.filter((s) => s.kind === 'display')).toEqual([{ kind: 'display', tex: 'a' }, { kind: 'display', tex: 'b' }, { kind: 'display', tex: 'c&=d', env: 'align*' }]);
    expect(segs.find((s) => s.kind === 'verbatim')).toEqual({ kind: 'verbatim', value: '$raw$' });
    expect(displayTex({ kind: 'display', tex: 'x \\label{eq:1}', env: 'equation' })).toBe('\\begin{equation}x\\end{equation}');
    expect(displayTex({ kind: 'display', tex: 'a', env: 'multline' })).toBe('\\begin{gathered}a\\end{gathered}');
  });
  it('renders the sample document', () => {
    const p = latexPreview(LATEX_SAMPLE, katex);
    expect(p).toMatchObject({ mathBlocks: 3, inlineMath: 4, hasDocument: true });
    expect(p.html).toContain('<h1 class="dv-tex-title">A Short Note on Series</h1>');
    expect(p.html).toContain('Ada Lovelace');
    expect(p.html).toContain('<h2>Introduction</h2>');
    expect(p.html).toContain('<strong>Basel problem</strong>');
    expect(p.html).toContain('<em>surprises</em>');
    expect(p.html.match(/class="katex-display"/g)).toHaveLength(3);
    expect(p.html).toMatch(/<ul><li>The first identity is Euler's formula\.<\/li><li>The second/);
    expect(p.html).not.toMatch(/dv-tex-error|@@DV|\\section|documentclass|usepackage/);
  });
  it('shows a readable error for broken maths and keeps going', () => {
    const p = latexPreview('Fine $x^2$ and broken $\\frac{1}{$ here. \\[ \\badcommand \\]', katex);
    expect(p.html).toContain('dv-tex-error');
    expect(p.html).toContain('class="katex"');
    expect(p.hasDocument).toBe(false);
  });
  it('escapes HTML in the source', () => {
    const p = latexPreview('<img src=x onerror=alert(1)> \\textbf{<b>} $a<b$', katex);
    expect(p.html).not.toContain('<img');
    expect(p.html).toContain('&lt;img');
  });
  it('keeps formulas inside lists and handles nested lists', () => {
    const p = latexPreview('\\begin{enumerate}\\item One \\[x=1\\] \\item Two \\begin{itemize}\\item Deep\\end{itemize}\\end{enumerate} 5\\% of \\$10', katex);
    expect(p.html).toMatch(/^<ol><li>.*katex-display.*<\/li><li>(<p>)?Two(<\/p>)?\s*<ul><li>Deep<\/li><\/ul><\/li><\/ol>/s);
    expect(p.html).toContain('5% of $10');
  });
});
