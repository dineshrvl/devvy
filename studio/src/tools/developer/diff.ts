import { defineTool } from '~/core/types';

export default defineTool({
  id: 'diff-tool', name: 'Diff', category: 'developer', icon: 'GitCompare',
  description: 'Compare two texts side by side or inline with word or character highlighting. Ignore case, whitespace or blank lines, copy single changes across to merge, export a unified patch, and see added, changed and removed lines in a summary. The JSON-aware option ignores key order and formatting. Large texts are compared in the background.',
  help: {
    summary: 'Shows exactly what differs between two versions of a text: which lines were added, removed or changed, with the changed words highlighted. Use it to compare two drafts, two config files, two API responses or two versions of code.',
    steps: [
      'Put the first version in Original and the second in Changed: type, paste, drop a file or open one.',
      'Read the Differences panel below. Red is only in the original, green only in the changed text. Choose Side by side, Inline (one column) or Summary (three lists: removed, changed, added).',
      'Use the up and down arrows in the toolbar to step from one change to the next.',
      'To merge, use the two small arrows on a change: the right arrow copies the original block into the changed text, the left arrow copies the changed block into the original.',
      'Copy or download the result as a unified patch, the format used by git and the patch command.',
    ],
    notes: [
      'To compare JSON (the "JSON diff" tool), turn on JSON-aware. Both sides are parsed, their keys sorted and the text re-indented before comparing, so key order and formatting are not reported as changes. Both sides must be valid JSON. Array order still counts.',
      'With JSON-aware on, merging a change replaces both sides with the sorted, re-indented JSON.',
      'Whitespace, Ignore case and Ignore blank lines decide what counts as a difference. "No differences with these options" means the texts differ only in ways you chose to ignore.',
      'The comparison is by line. A paragraph moved to another place shows as removed in one place and added in another.',
      'Large texts are compared in the background and stopped after 30 seconds if the two sides have very little in common. Compare smaller sections in that case.',
      'The Summary lists show at most the first 2,000 lines of each kind.',
      'Both texts and your settings are remembered in this browser for next time, unless together they are longer than about 400,000 characters. Use Clear to remove them.',
    ],
  },
  keywords: ['compare', 'difference', 'patch', 'changes', 'text compare', 'merge', 'unified diff', 'word diff', 'ignore whitespace'],
  view: () => import('./_DiffView'),
  aliases: [
    { id: 'diff-checker', name: 'Diff checker', keywords: ['compare text', 'text diff', 'compare files'] },
    { id: 'json-diff', name: 'JSON diff', keywords: ['compare json', 'json compare'] },
  ],
});
