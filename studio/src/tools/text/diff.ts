import { defineTool } from '~/core/types';

export default defineTool({
  id: 'text-compare', name: 'Text Diff', category: 'text', icon: 'Diff',
  description: 'Compare two texts side by side or inline, count the changes and copy a unified diff.',
  keywords: ['compare', 'difference', 'changes', 'patch'],
  view: () => import('./_DiffView'),
  help: {
    summary: 'Shows exactly what changed between two versions of a text. Put the older version on the left and the newer one on the right: added and removed lines are highlighted, with the changed words picked out. "Text diff" opens it for plain text and "Markdown diff" opens the same screen with Markdown colouring for comparing two versions of a .md file.',
    steps: [
      'Paste, type, drop or open the first version under Original and the second under Changed.',
      'Read the Differences pane below. Its header counts the lines and words added and removed and gives a rough "% alike" figure.',
      'Choose a layout: Side by side, Inline (one column, with removed and added lines one after the other) or Unified diff.',
      'Use Copy diff or .patch to take the changes away in unified diff format, the text format used by Git and the patch command.',
    ],
    notes: [
      '"Ignore case" and "Ignore spacing" apply to the counts and to the unified diff only. The side-by-side and inline views always highlight every difference.',
      '"Ignore spacing" treats lines as equal when they differ only in the amount of white space or in spaces at the ends.',
      'The comparison is line by line. A paragraph typed as one long line counts as one changed line even if a single word differs.',
      '"% alike" is the share of lines that are the same in both versions.',
      'Word counts are skipped when the two texts together are longer than 400,000 characters.',
      'Markdown diff compares the Markdown source, not the rendered page. The text and Markdown screens keep their own separate pair of texts.',
      'Both texts are saved on this device and are still there when you come back. Texts over about 400,000 characters are kept only while the app stays open.',
      'Swap exchanges the two sides. Hide inputs gives the comparison the whole screen.',
    ] },
  aliases: [
    { id: 'text-diff', name: 'Text diff', keywords: ['compare text', 'difference'] },
    { id: 'markdown-diff', name: 'Markdown diff', keywords: ['compare markdown', 'md'] },
  ],
});
