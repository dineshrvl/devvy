import { Idle, type Mode } from '~/core/types';

/** Compare two files: a mode of File Inspector (it was the File Compare screen, `file-comparison`). */
export const compareMode: Mode = {
  id: 'file-compare', name: 'Compare two files', live: true,
  description: 'Check whether two files are identical, see where they first differ, and view a text diff.',
  keywords: ['diff', 'identical', 'checksum', 'binary compare'],
  view: () => import('./_CompareView'),
  help: {
    summary: 'Tells you whether two files are exactly the same, byte for byte, and if not, where they first differ. Use it to check that a copy, download or backup matches the original, or to see what changed between two versions of a text file.',
    steps: [
      'Drop or choose a file under File A and another under File B. The comparison starts at once.',
      'Read the verdict: identical or different, with the position of the first difference.',
      'Check the table for the size, SHA-256 checksum, detected type and modified date of each file.',
      'For two text files, read the diff below, side by side or inline. For other files, the bytes around the first difference are shown in hexadecimal.',
    ],
    notes: [
      '"Identical" means every byte matches. The file names and dates play no part.',
      'SHA-256 is a fingerprint of the content. Matching values on both sides confirm the files are the same; you can also compare one against a checksum published by a download site.',
      'The text diff appears only when both files are text and each is 3 MB or smaller. Larger or binary files get the hex view.',
      'Formats such as Word, PDF and images are binary. Two documents that look the same can differ in many bytes, and the hex view will not show the difference in a readable way.',
      'Files of any size work. They are read in pieces on this device and never loaded whole.',
      'Copy report puts the verdict, sizes and checksums on the clipboard as text.',
    ] },
  run: () => { throw new Idle('Compare two files works on its own screen and cannot run as a step.'); },
};
