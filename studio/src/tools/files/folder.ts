import { defineTool } from '~/core/types';

export default defineTool({
  id: 'folder-analysis', name: 'Folder Analyzer', category: 'files', icon: 'FolderTree',
  description: 'Pick a folder to see what takes up space: a size tree, the largest files, counts by file type, and files with identical content (hashed in a background worker with progress).',
  keywords: ['disk usage', 'folder size', 'directory', 'space'],
  view: () => import('./_FolderView'),
  savesState: true,
  help: {
    summary: 'Shows what is inside a folder and what takes up the space. Pick a folder to get four views: a size tree, the largest files, a count by file type, and files with identical content. "File size analyzer" opens it on the size tree, for finding what fills a disk. "Folder inspector" opens it on the By type tab, for counting how many files of each kind a folder holds.',
    steps: [
      'Choose a folder or drop one on the screen. Your browser may ask you to confirm before the files are listed.',
      'Size tree: open folders to follow the space down to the subfolders and files that use it. Each row shows its share of its parent.',
      'Largest files: the 200 biggest files in the folder and its subfolders.',
      'By type: the number of files and total size for each file extension.',
      'Duplicates: press Scan to find files with exactly the same content.',
      'Type in the filter box to narrow every view to paths containing that text, for example .png or src/.',
    ],
    notes: [
      'Nothing is changed or deleted. The screen only reports; clean up in your file manager.',
      'Only names and sizes are read, except in the duplicate scan, which reads the content of files that share a size and compares them by SHA-256 fingerprint. Names do not matter for duplicates.',
      'Sizes are the sizes of the file contents. The space used on disk can be a little different.',
      'Very large folders are trimmed for display: a folder shows its 300 largest children and the tree shows at most 5,000 rows. The totals still count everything.',
      'Each view can be copied or downloaded as CSV for a spreadsheet.',
      'The list is a snapshot. Choose the folder again to pick up changes.',
    ] },
  aliases: [
    { id: 'file-size-analyzer', name: 'File size analyzer', keywords: ['disk usage', 'largest files', 'what takes up space'] },
    { id: 'folder-inspector', name: 'Folder inspector', keywords: ['count files by type', 'extensions', 'folder contents'] },
  ],
});
