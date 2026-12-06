import { describe, expect, it } from 'vitest';
import { LATEX_SAMPLE } from './_latex';
import { prepareLatex, renderLatex } from './_latexjs';

const lines = (s: string) => s.split('\n').length;
const doc = (body: string, pre = '') => `\\documentclass{article}\n${pre}\n\\begin{document}\n${body}\n\\end{document}\n`;

describe('latex preview engine', () => {
  it('keeps the line count through every rewrite', () => {
    const src = doc(String.raw`Text\footnote{A note
over two lines} and \R.
\begin{equation}
  a = b \label{eq:one}
\end{equation}
\begin{align}
  c &= d \\
  e &= f \nonumber \\
  g &= h \label{eq:three}
\end{align}
See \eqref{eq:one} and \ref{eq:three}.
\begin{table}[h]
\centering
\begin{tabular}{l|r}
\toprule
Name & Value \\
\midrule
a & $x^2$ \\
\multicolumn{2}{c}{wide} \\
\bottomrule
\end{tabular}
\caption{Data}\label{tab:d}
\end{table}
Table \ref{tab:d}.
\begin{verbatim}
x = {1} % not a comment
  y_2
\end{verbatim}
`, '\\usepackage{amsmath,graphicx}\n\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\pair}[2]{\n(#1, #2)}');
    const p = prepareLatex(src);
    expect(lines(p.source)).toBe(lines(src));
    expect(p).toMatchObject({ equations: 3, tables: 1, footnotes: 1, macros: 2 });
    expect(p.source).toContain('\\tag{1}');
    expect(p.source).toContain('See (1) and 3.');
    expect(p.source).toContain('Table 1.');
    expect(p.source).toContain('\\usepackage{graphicx}');
    expect(p.source).not.toMatch(/amsmath|newcommand|\\begin\{tabular\}|\\footnote|\\begin\{verbatim\}/);
    expect(p.source).toContain('\\text{Name} & \\text{Value}');
    expect(p.source).toContain('\\texttt{x = \\{1\\} \\% not a comment}');
  });
  it('renders the sample with numbered equations', async () => {
    const r = await renderLatex(LATEX_SAMPLE);
    if (!r.ok) throw new Error(`${r.line}: ${r.message}`);
    expect(r.title).toBe('A Short Note on Series');
    expect(r.body).toContain('Introduction');
    expect(r.body.match(/class="katex-display"/g)!.length).toBe(3);
    expect(r.body).not.toContain('<script');
    expect(r.prepared.equations).toBe(3);
  });
  it('renders tables, footnotes, floats, theorems and code', async () => {
    const r = await renderLatex(doc(String.raw`\section{One}\label{s}
Section \ref{s}, note\footnote{Hello} and H\textsubscript{2}O.
\begin{figure}\centering\includegraphics{a.png}\caption{A picture}\label{f}\end{figure}
Figure \ref{f}. \begin{tabular}{lc}\hline a & b \\ c & d \\ \hline\end{tabular}
\begin{thm}[Euler] $e^{i\pi}=-1$ \end{thm}
\begin{proof} Clear. \end{proof}
\begin{verbatim}
int main() { return 0; }
\end{verbatim}
$$ x = 1 $$ \cite{knuth}`, '\\newtheorem{thm}{Theorem}\n\\usepackage{booktabs}'));
    if (!r.ok) throw new Error(`${r.line}: ${r.message}`);
    expect(r.body).toContain('Figure 1: A picture');
    expect(r.body).toContain('Theorem 1 (Euler).');
    expect(r.body).toContain('int main()');
    expect(r.body).toContain('Hello');
    expect(r.body).toContain('[knuth]');
  });
  it('reports errors on the line the user wrote', async () => {
    const r = await renderLatex(doc('Fine.\n\\begin{align}\n a &= b\n\\end{align}\n\nBad \\nosuchcommand here.'));
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.line).toBe(9); expect(r.message).toMatch(/does not know the command \\nosuchcommand/); }
  });
  it('accepts a fragment without a preamble', async () => {
    const r = await renderLatex('Just $x^2$ and \\textbf{bold}.');
    expect(r.ok).toBe(true);
  });
});
