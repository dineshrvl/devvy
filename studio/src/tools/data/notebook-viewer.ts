import { defineTool } from '~/core/types';

export default defineTool({
  id: 'notebook-viewer', name: 'Notebook Viewer', category: 'data', icon: 'NotebookText',
  description: 'Read a Jupyter notebook (.ipynb) without Jupyter: markdown, highlighted code and outputs (tables, charts, images, errors), with code and outputs shown or hidden, and export to HTML, PDF or a script.',
  keywords: ['jupyter', 'ipynb', 'notebook', 'jupyter notebook', 'ipython', 'colab', 'nbconvert', 'notebook to html', 'notebook to pdf', 'ipynb to pdf',
    'ipynb to html', 'ipynb to py', 'view notebook', 'data science', 'pandas'],
  view: () => import('./_NotebookView'),
  savesState: true,
  help: {
    summary: 'Opens a Jupyter notebook the way Jupyter shows it, so you can read one you were sent, or turn it into a report, without installing Python. Nothing in the notebook runs.',
    steps: [
      'Open or drop an .ipynb file, or try the sample. In VS Code, right-click a notebook and choose Open With, Devvy Notebook Viewer.',
      'Markdown cells are rendered, code cells are highlighted with their In [n] number, and outputs appear below them: printed text, tables, charts and images, and errors with their traceback.',
      'Use the Code and Outputs switches to hide the code (a report for readers) or the outputs (just the code). In/Out hides the cell numbers.',
      'HTML saves the notebook as it is shown, as one file. PDF prints it with page numbers. Script saves the code cells as a .py file, with the markdown as comments.',
    ],
    notes: [
      'The notebook is shown in a sandboxed frame: scripts in the notebook or in its HTML outputs never run, and HTML outputs are cleaned (no scripts, forms or frames). Interactive widgets and JavaScript charts (Plotly, Bokeh) need a running notebook: their picture is shown if the notebook saved one, otherwise a note.',
      'Images from the internet in markdown cells are not loaded, so opening a notebook never contacts another site. Images attached to cells or produced by the code are shown.',
      'LaTeX math is shown as written ($x^2$), not typeset.',
      'PDF: with the Devvy engine running (desktop app or VS Code), a browser engine prints it with selectable text. Without it the pages are drawn on this device as pictures.',
      'Notebook formats 4 and 3 are read. Files over 200 MB are not opened.',
    ],
  },
});
