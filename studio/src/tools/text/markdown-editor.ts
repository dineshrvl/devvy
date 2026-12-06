import { defineTool } from '~/core/types';

export default defineTool({
  id: 'markdown-studio', name: 'Markdown Editor', category: 'text', icon: 'FilePenLine',
  description: 'Write Markdown with a live preview beside it. Export the result as HTML or keep the Markdown file.',
  keywords: ['md', 'preview', 'write', 'readme', 'mermaid'],
  view: () => import('./_MarkdownView'),
  // Export PDF sends the document to the backend's browser engine when the backend is running.
  usesBackendWhenAvailable: true,
  help: {
    summary: 'A writing screen for Markdown, a plain-text way of writing formatted documents (# for a heading, **bold**, - for a list). You type on the left and see the finished page on the right as you go. "Markdown editor" opens it for writing; "Markdown preview" is the same screen used as a viewer: open or paste a .md file such as a README and switch to Preview to read it.',
    steps: [
      'Type in the left pane, or open a file with the folder button (Ctrl/Cmd+O). You can also drop a .md or text file on the editor.',
      'Use the toolbar above the editor for bold, headings, lists, links, tables and code blocks if you do not know the Markdown signs. For bold, italic, strikethrough and inline code, pressing the button again removes it.',
      'Choose Editor, Split or Preview to show one pane or both.',
      'Save the Markdown file (Ctrl/Cmd+S), or use Copy HTML, Export HTML or Export PDF for the finished page.',
    ],
    notes: [
      'The text is saved on this device as you type and is there when you come back. That is separate from saving to a file: a dot beside the file name marks changes not yet written to the file.',
      'In browsers that cannot write to files directly, Save becomes Download and gives you a copy.',
      'The preview supports GitHub-style tables, task lists, strikethrough, footnotes and coloured code. Scripts and unsafe HTML in the document are not run.',
      'Mermaid diagrams: a fenced code block that starts with ```mermaid is drawn as a diagram in the preview and in Copy HTML, Export HTML and Export PDF (as inline SVG, so it stays a vector drawing). If the diagram text has a mistake, a box with the error message and the source appears in its place and the rest of the page is unaffected. The Mermaid library is loaded the first time a document needs it. The Mermaid diagram screen has templates for each diagram type.',
      '"Line breaks" makes every line break start a new line, as chat apps do. Standard Markdown joins lines inside a paragraph.',
      'Dropping a picture on the editor puts it inside the document at the cursor, as a long block of encoded text. A picture of 1.5 MB or more is first scaled down on this device so it stays a reasonable size, and a line above the editor says so. To keep a large picture at full quality, link to it by address instead.',
      'A dropped file that is neither text nor a picture, such as a PDF or a zip file, is refused and the document is left as it was.',
      'Export PDF is printed by the Devvy backend when it is running, which sends the document to it. Writing, the preview and the other exports stay on this device. Otherwise it is drawn on this device with a simpler layout, and characters outside Latin, Greek and Cyrillic show as "?".',
      'Copy HTML gives only the body of the page. Export HTML gives a complete file with styles that opens on its own.',
      'Paste, Sample and New replace the whole document, after asking if there are unsaved changes.',
      'Shortcuts in the editor: Ctrl/Cmd+B bold, I italic, K link, E inline code, Shift+X strikethrough.',
    ] },
  aliases: [
    { id: 'markdown-editor', name: 'Markdown editor', keywords: ['write markdown', 'md editor'] },
    { id: 'markdown-preview', name: 'Markdown preview', keywords: ['render markdown', 'view md', 'readme viewer'] },
  ],
});
