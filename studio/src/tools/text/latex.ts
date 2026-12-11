import { defineTool } from '~/core/types';

export default defineTool({
  id: 'latex-studio', name: 'LaTeX Editor', category: 'text', icon: 'Sigma',
  description: 'Write LaTeX with two engines. Preview engine (fast, common LaTeX): latex.js on this device, live as you type, with a PDF download printed by the browser engine. Full TeX engine: Tectonic on the Devvy backend, real TeX with every package, a log with clickable errors and the compiled PDF.',
  keywords: ['tex', 'maths', 'equation', 'katex', 'pdf'],
  view: () => import('./_LatexView'),
  savesState: true,
  // Compile and the preview-engine PDF download send the source (and attached files) to the backend.
  usesBackendWhenAvailable: true,
  help: {
    summary: 'A LaTeX editor with a preview. LaTeX is a typesetting language used for scientific papers, theses and anything with a lot of mathematics: you write text with commands such as \\section{...} and formulas between dollar signs, and it produces a laid-out document. The screen has two engines. The Preview engine redraws the page on this device as you type. The Full TeX engine builds the real PDF on the Devvy backend.',
    steps: [
      'Type or paste LaTeX on the left, open a .tex file, or press Sample for a starting document.',
      'Watch the Preview engine on the right while you write. It is a quick approximation of the page.',
      'Press Compile (Ctrl/Cmd+Enter) to build the PDF with the Full TeX engine. It appears on the right and can be downloaded.',
      'If the build fails, the Log lists the problems. Click one to jump to its line in the editor.',
      'If the document reads other files (pictures, a .bib bibliography, a .sty style file), attach them with the paperclip button before compiling.',
    ],
    notes: [
      'The Preview engine is latex.js, not real TeX. It covers common LaTeX and does not run packages. Unsupported document classes are shown in the article style, and items it leaves out, such as the bibliography, are named in the toolbar after "not shown".',
      'When the Preview engine cannot read the document it says why and shows the text and formulas only. The document may still compile correctly with the Full TeX engine.',
      'The Full TeX engine is Tectonic running on the Devvy backend. Compile sends the source and the attached files there. If the backend is not running or has no TeX engine, only the preview is available.',
      'The first compile can take a minute or two while Tectonic downloads the TeX files it needs. Later compiles are much faster.',
      'Shell commands inside the document are turned off, so packages that run external programs do not work.',
      '"Download PDF (preview engine)" prints the preview through the backend browser engine. It sends the previewed document to the backend, and needs the backend but not TeX, and it looks like the preview, not like a real TeX build.',
      'Attached files are not saved with the document. Attach them again after reopening the screen.',
      'The source is saved on this device as you type. Use Save to write it to a .tex file.',
    ] },
  aliases: [{ id: 'latex-editor', name: 'LaTeX editor', keywords: ['tex editor', 'equation editor', 'compile latex'] }],
});
