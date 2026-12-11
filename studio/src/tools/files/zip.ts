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
  id: 'zip-tools', name: 'Archives (ZIP, 7z, RAR, TAR)', category: 'files', icon: 'FileArchive',
  description: 'Create ZIP, TAR and TAR.GZ archives from files and whole folders (ZIP with optional AES-256 password protection), and browse or extract ZIP, 7z, RAR, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ and ISO archives. Everything happens on this device.',
  keywords: ['zip', 'unzip', 'compress', 'archive', 'extract', 'password', 'aes', 'encrypted zip', '7z', '7-zip', 'rar', 'unrar', 'tar', 'tar.gz', 'tgz', 'untar', 'gzip', 'gunzip', 'bz2', 'xz', 'iso', 'cab', 'libarchive'],
  view: () => import('./_ZipView'),
  savesState: true,
  help: {
    summary: 'Makes and opens archives. An archive is one file that holds many files and folders, usually compressed so they take less space. The screen has two tabs. Create packs files and folders into a ZIP (with an optional password), a TAR or a TAR.GZ ("Create ZIP", "Create TAR"). Browse and extract lists what is inside a ZIP, 7z, RAR, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ or ISO file without unpacking it ("Browse ZIP", "Open 7z", "Open RAR") and saves all or some of its files ("Extract from ZIP", "Extract TAR").',
    steps: [
      'To create: on the Create tab, drop files and folders or use Add files and Add folder. Choose the format (ZIP, TAR or TAR.GZ), set the archive name and compression, turn on "Protect with a password" if wanted (ZIP only), and press Create.',
      'To browse: on the Browse and extract tab, drop or choose an archive. The format is recognised from the file itself, not its name, and shown beside the name. The list shows each file with its size and, where the format records them, its compressed size, date and checksum. Use the filter box to narrow it, for example *.png or docs/.',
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
      'The file list can be copied or downloaded as CSV.',
      'Formats that open: ZIP (and ZIP-based files); TAR; TAR.GZ and .tgz; a single .gz file; 7z; RAR 4 and RAR 5; TAR.BZ2; TAR.XZ; ISO 9660 disc images; and also CAB, CPIO, AR (.deb, .a), XAR and LHA.',
      'ZIP and TAR are read straight from the file, so size is limited only by disk space. TAR.GZ is decompressed on this device first, then read the same way. 7z, RAR, TAR.BZ2, TAR.XZ, ISO and the others are read by libarchive (the library behind bsdtar, compiled to WebAssembly and built into the app). libarchive loads the whole archive into memory, so those formats are limited to 1 GB, show no packed size, date or checksum, and unpack one file at a time.',
      'Passwords: protected ZIP archives (AES and ZipCrypto) open with their password. Encrypted 7z and RAR archives cannot be decrypted, because libarchive has no 7z or RAR decryption; the screen says so when it meets one. If only the contents are encrypted the file names are still listed, and if the names are encrypted too nothing can be read. Use 7-Zip or WinRAR for those.',
      'Not supported: Zstandard archives (.tar.zst, .zst), because this build of libarchive has no Zstandard decoder; and single files compressed with bzip2 or xz that are not TAR archives (.bz2, .xz on their own). Multi-volume RAR sets (.part1.rar) and solid archives larger than memory are also out of reach.',
      'Symbolic links, hard links and device entries inside TAR and other Unix archives are left out, with a note saying how many: a browser cannot create them.',
      'Creating TAR and TAR.GZ: the standard POSIX (ustar) format with extended headers for long or non-English file names, readable by tar, bsdtar, 7-Zip and WinRAR. File dates are kept; all files are stored with mode 644 and folders 755, and owner names are left empty. TAR has no encryption: to protect one, encrypt the finished archive with File Encryption, or make a password-protected ZIP instead. Creating 7z and RAR is not offered.',
    ] },
  aliases: [
    { id: 'zip-create', name: 'Create ZIP', keywords: ['compress files', 'make zip', 'zip folder', 'password protect zip', 'encrypted zip'] },
    { id: 'zip-browser', name: 'Browse ZIP', keywords: ['zip viewer', 'list zip', 'inspect zip'] },
    { id: 'zip-tool', name: 'Extract from ZIP', keywords: ['unzip', 'extract zip', 'unpack', 'open password zip'] },
    { id: 'archive-extractor', name: 'Open 7z, RAR and other archives', keywords: ['7z', '7-zip', 'un7z', 'rar', 'unrar', 'open rar', 'extract 7z', 'iso', 'cab', 'archive viewer'] },
    { id: 'tar-extract', name: 'Extract TAR, TAR.GZ, TAR.BZ2, TAR.XZ', keywords: ['untar', 'tgz', 'tar.gz', 'tar.bz2', 'tar.xz', 'gunzip', 'open tar'] },
    { id: 'tar-create', name: 'Create TAR or TAR.GZ', keywords: ['make tar', 'tarball', 'tgz', 'gzip folder', 'tar.gz'] },
  ],
});
