import { defineTool } from '~/core/types';

export default defineTool({
  id: 'diff-tool', name: 'Diff', category: 'developer', icon: 'GitCompare',
  description: 'Compare two texts side by side or inline with syntax colours and word or character highlighting, detect moved blocks, and merge three versions with conflict resolution. Ignore case, whitespace or blank lines, copy single changes across to merge, export a unified patch, and see added, changed and removed lines in a summary. The JSON-aware option ignores key order and formatting. Large texts are compared in the background.',
  help: {
    summary: 'Shows exactly what differs between two versions of a text: which lines were added, removed or changed, with the changed words highlighted. Use it to compare two drafts, two config files, two API responses or two versions of code.',
    steps: [
      'Put the first version in Original and the second in Changed: type, paste, drop a file or open one.',
      'Read the Differences panel below. Red is only in the original, green only in the changed text. Choose Side by side, Inline (one column) or Summary (three lists: removed, changed, added).',
      'Use the up and down arrows in the toolbar to step from one change to the next.',
      'To merge, use the two small arrows on a change: the right arrow copies the original block into the changed text, the left arrow copies the changed block into the original.',
      'Copy or download the result as a unified patch, the format used by git and the patch command.',
      'To merge two edits of the same text, choose "3-way merge". Put the common starting version in Base, your edit in Mine and the other edit in Theirs. Changes made on one side only are merged for you; for each conflict choose Accept mine, Accept theirs, both in either order, or Keep base. Copy or download the Result.',
    ],
    notes: [
      '"Markdown diff" opens with Markdown colours and its own pair of texts; "JSON diff" does the same for JSON. Texts kept by the former separate Text Diff screen open here the first time.',
      'To compare JSON (the "JSON diff" tool), turn on JSON-aware. Both sides are parsed, their keys sorted and the text re-indented before comparing, so key order and formatting are not reported as changes. Both sides must be valid JSON. Array order still counts.',
      'With JSON-aware on, merging a change replaces both sides with the sorted, re-indented JSON.',
      'Whitespace, Ignore case and Ignore blank lines decide what counts as a difference. "No differences with these options" means the texts differ only in ways you chose to ignore.',
      'Language sets the syntax colours of the two editors, of the comparison rows (side by side and inline) and of the merge result. It does not change what counts as a difference. Colours in the comparison are left out for a side longer than 400,000 characters and on lines that contain tab characters.',
      'The comparison is by line. With "Moved lines" off, a block moved to another place shows as removed in one place and added in another. With it on, such a block is shown in blue on both sides, and hovering a line says where it went or came from. A block counts as moved when at least two lines with some content, or one long line, were removed and added unchanged; short single lines such as a closing bracket are not paired. The count of moved blocks appears in the toolbar. The patch export is unaffected: a patch has no notion of a move.',
      '3-way merge works by lines, like git: a region that only one side changed, or that both changed identically, is merged automatically, and the header says how many of each. A region both sides changed differently is a conflict. Until you choose, the result holds it between conflict markers (<<<<<<< mine, ||||||| base, =======, >>>>>>> theirs), the same form git writes with its diff3 style, so the text can be finished in any editor. Editing any of the three inputs clears the choices. The Whitespace, Ignore case and JSON-aware options do not apply to the merge.',
      'Large texts are compared in the background and stopped after 30 seconds if the two sides have very little in common. Compare smaller sections in that case.',
      'The Summary lists show at most the first 2,000 lines of each kind.',
      'Both texts and your settings are remembered in this browser for next time, unless together they are longer than about 400,000 characters. Use Clear to remove them.',
    ],
  },
  keywords: ['compare', 'difference', 'patch', 'changes', 'text compare', 'merge', 'unified diff', 'word diff', 'ignore whitespace', 'three-way merge', '3-way', 'diff3', 'conflict', 'moved lines', 'syntax highlighting', 'code diff'],
  view: () => import('./_DiffView'),
  savesState: true,
  aliases: [
    { id: 'diff-checker', name: 'Diff checker', keywords: ['compare text', 'text diff', 'compare files'] },
    { id: 'json-diff', name: 'JSON diff', keywords: ['compare json', 'json compare'] },
    { id: 'text-compare', name: 'Text Diff', keywords: ['compare two texts', 'compare documents', 'what changed'] },
    { id: 'text-diff', name: 'Text diff', keywords: ['compare text', 'difference'] },
    { id: 'markdown-diff', name: 'Markdown diff', keywords: ['compare markdown', 'md'] },
    { id: 'three-way-merge', name: 'Three-way merge', keywords: ['3-way merge', 'diff3', 'merge conflict', 'resolve conflicts', 'base mine theirs', 'kdiff3'] },
  ],
});
