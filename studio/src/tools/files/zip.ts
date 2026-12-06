import { defineTool } from '~/core/types';
import { listZip, type ZipEntry } from './_zip';
import { NEEDS_PASSWORD, openZip, packZip } from './_zipjs';

export { cleanPath } from './_zipjs';

/** Builds a ZIP from named byte arrays. Level 0 stores without compression; 9 is smallest and slowest. A password seals it with AES-256. */
export async function createZip(items: { name: string; bytes: Uint8Array; modified?: number }[], level: number, folder = '', password = ''): Promise<Uint8Array> {
  const blob = await packZip(items.map((i) => ({ path: i.name, data: i.bytes, modified: i.modified })), { level, folder, password: password || undefined });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Unpacks the entries of a ZIP that pass `want`. Protected entries need the password; a missing or wrong one raises a plain message. */
export async function extractZip(bytes: Uint8Array, want: (e: ZipEntry) => boolean = () => true, password = ''): Promise<{ name: string; bytes: Uint8Array }[]> {
  // The directory listing is checked first so a protected archive is reported before any work is done.
  const wanted = listZip(bytes).filter((e) => !e.directory && want(e));
  if (wanted.some((e) => e.encrypted) && !password) throw new Error(NEEDS_PASSWORD);
  const zip = await openZip(new Blob([bytes as BlobPart]));
  try {
    const out = await zip.extract(new Set(wanted.map((e) => e.name)), { password: password || undefined });
    return Promise.all(out.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.blob.arrayBuffer()) })));
  } finally { await zip.close(); }
}

export default defineTool({
  id: 'zip-tools', name: 'ZIP Archives', category: 'files', icon: 'FileArchive',
  description: 'Create ZIP archives from files and whole folders, with optional AES-256 password protection, and browse or extract any ZIP, including protected ones. Everything is streamed on this device, so large files work.',
  keywords: ['zip', 'unzip', 'compress', 'archive', 'extract', 'password', 'aes', 'encrypted zip'],
  view: () => import('./_ZipView'),
  help: {
    summary: 'Makes and opens ZIP archives. A ZIP archive is one file that holds many files and folders, usually compressed so they take less space. The screen has two tabs. Create packs files and folders into a ZIP, with an optional password ("Create ZIP"). Browse and extract lists what is inside an existing ZIP without unpacking it ("Browse ZIP") and saves all or some of its files ("Extract from ZIP").',
    steps: [
      'To create: on the Create tab, drop files and folders or use Add files and Add folder. Set the archive name and compression, turn on "Protect with a password" if wanted, and press Create ZIP.',
      'To browse: on the Browse and extract tab, drop or choose a ZIP. The list shows each file with its size, compressed size and date. Use the filter box to narrow it, for example *.png or docs/.',
      'To extract: tick the files you want, or none for all of them, then use "Extract to a folder" or "Save as files". Enter the password first if the archive is protected.',
    ],
    notes: [
      'A password hides the contents of the files but not their names. Anyone can still list the file names in a protected ZIP.',
      'AES-256 is the strong choice, but Windows Explorer cannot open AES archives; the recipient needs 7-Zip, WinZip or similar. ZipCrypto opens everywhere and can be broken with modest effort, so use it only when the recipient cannot open AES.',
      'Photos, videos, PDFs and other already-compressed files barely shrink. "Store" skips compression and is fastest for those.',
      'Folders keep their structure inside the archive. "Put everything inside a folder" adds one top-level folder around the contents.',
      '"Extract to a folder" writes the files straight into a folder you pick and keeps the folder structure. It is offered only in browsers that allow writing to folders. "Save as files" downloads each file separately.',
      '"Drop folder paths" saves every extracted file directly into one place, without its folders.',
      'ZIP-based formats such as DOCX, XLSX, EPUB, JAR and APK can be opened too, to look at the files inside them.',
      'Only the index of an archive is read until you extract, and files are streamed, so archives larger than memory work.',
      'The file list can be copied or downloaded as CSV. Other archive formats, such as RAR, 7z and tar.gz, are not supported.',
    ] },
  aliases: [
    { id: 'zip-create', name: 'Create ZIP', keywords: ['compress files', 'make zip', 'zip folder', 'password protect zip', 'encrypted zip'] },
    { id: 'zip-browser', name: 'Browse ZIP', keywords: ['zip viewer', 'list zip', 'inspect zip'] },
    { id: 'zip-tool', name: 'Extract from ZIP', keywords: ['unzip', 'extract zip', 'unpack', 'open password zip'] },
  ],
});
