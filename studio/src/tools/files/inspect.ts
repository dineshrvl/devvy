import { defineTool, type KvRow, type Output } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { aborted, describeEntropy, extension, hexDump, looksLikeText, pathOf, readBytes, toHex } from './_bytes';
import { createHasher, findDuplicates } from './_hash';
import { checkExtension, detectType, type Detected } from './_detect';
import { compareMode } from './_compare';

/** Above this size only the start of a file is loaded for the preview; hashes still cover every byte. */
const MEMORY_LIMIT = 64_000_000;

export function extensionVerdict(name: string, det: Detected | null): string {
  const ext = extension(name);
  const check = checkExtension(ext, det);
  if (!det) return ext ? `.${ext} (content not recognised, so it cannot be checked)` : 'None';
  if (check === 'match') return ext ? `.${ext} matches the content` : 'None';
  if (check === 'unknown') return `None. This content usually has the extension .${det.ext}`;
  return `.${ext} does not match the content. Files like this usually end in .${det.ext}`;
}

/** Groups items that share a key and returns only groups with more than one member, largest waste first. */
export function groupDuplicates<T extends { hash: string; size: number }>(items: T[]): T[][] {
  const map = new Map<string, T[]>();
  for (const it of items) { const g = map.get(it.hash); if (g) g.push(it); else map.set(it.hash, [it]); }
  return [...map.values()].filter((g) => g.length > 1).sort((a, b) => b[0].size * (b.length - 1) - a[0].size * (a.length - 1));
}

/** Re-bases the offsets of a hex dump taken from a slice that began at `base`. */
export function shiftDump(dump: string, base: number): string {
  return base ? dump.replace(/^[0-9a-f]{8}/gm, (o) => (parseInt(o, 16) + base).toString(16).padStart(8, '0')) : dump;
}

async function imageSize(f: File): Promise<string | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try { const bmp = await createImageBitmap(f); const s = `${bmp.width} x ${bmp.height} px`; bmp.close?.(); return s; } catch { return null; }
}

export default defineTool({
  id: 'file-inspection', name: 'File Inspector', category: 'files', icon: 'FileSearch',
  description: 'Identify files by their content, read hashes and a hex preview, find duplicate files, and compare two files byte for byte with a text diff.',
  keywords: ['magic number', 'mime', 'checksum', 'hex', 'signature', 'diff', 'identical', 'binary compare', 'compare files'],
  modes: [
    { id: 'file-inspector', name: 'Inspect file', description: 'Type by content, size, dates, checksums, entropy and a hex preview of one file. Checksums are computed in chunks in a background worker, so files of many gigabytes work.',
      keywords: ['file info', 'metadata', 'sha256', 'md5', 'hex dump'],
      help: {
        summary: 'Tells you what a file really is and gives its fingerprints. It identifies the type from the content, not the name, and calculates checksums: short codes that change if even one byte of the file changes. Use it to check that a download is intact and genuine, or to look inside an unknown file.',
        steps: [
          'Drop or choose any file.',
          'Read the Summary tab for the detected type, the size and the checksums.',
          'To verify a download, compare the SHA-256 value with the one published by the source. They must match exactly.',
          'Open the Hex tab to see the raw bytes, with the offset on the left and readable characters on the right.',
        ],
        notes: [
          'SHA-256 and SHA-512 are the checksums to rely on. MD5, SHA-1 and CRC-32 (a simple error-detection code) are shown only so you can match older published values; they do not protect against deliberate tampering.',
          'Entropy measures how random the bytes look, from 0 to 8 bits per byte. Plain text sits around 4 to 5. Values near 8 mean compressed or encrypted data.',
          'Files of any size can be checked. Above 64 MB only the start of the file is loaded for type detection and preview, while the checksums still cover every byte.',
          'The type comes from known signatures at the start of the file. A type the tool does not know is reported as unknown binary data, which does not mean the file is damaged.',
          'The Text tab appears for text files and shows at most the first 200,000 bytes.',
          'The "Hex preview starts at" value is rounded down so each line begins on a multiple of 16 for large files.',
        ] },
      inputs: [{ id: 'file', kind: 'file', label: 'File to inspect' }],
      options: [
        { id: 'bytes', label: 'Hex preview length', kind: 'select', default: '512', choices: [{ value: '256', label: '256 bytes' }, { value: '512', label: '512 bytes' }, { value: '4096', label: '4 KB' }, { value: '65536', label: '64 KB' }] },
        { id: 'offset', label: 'Hex preview starts at', kind: 'number', default: 0, min: 0, step: 16, unit: 'byte', help: 'Position in the file, counted in bytes from 0, where the hex preview begins.' },
      ],
      run: async (ctx) => {
        const f = oneFile(ctx);
        // Small files are read whole. Large ones are hashed in chunks in a worker and only their start is loaded.
        const whole = f.size <= MEMORY_LIMIT;
        const bytes = await readBytes(whole ? f : f.slice(0, 1_048_576));
        aborted(ctx.signal);
        const hasher = createHasher();
        let sums;
        try { sums = await hasher.hash(f, ['sha256', 'sha1', 'sha512', 'md5', 'crc32'], undefined, ctx.signal); } finally { hasher.close(); }
        const det = detectType(bytes);
        const h = sums.entropy;
        const rows: KvRow[] = [
          { label: 'Detected type', value: det?.label ?? 'Unknown binary data', hint: 'From the content, not the name' },
          { label: 'Name', value: f.name },
          { label: 'Media type', value: det?.mime ?? 'application/octet-stream' },
          { label: 'Extension', value: extensionVerdict(f.name, det) },
        ];
        if (det?.signature) rows.push({ label: 'Signature', value: det.signature });
        rows.push({ label: 'Size', value: `${formatBytes(f.size)} (${f.size.toLocaleString()} bytes)` });
        const dims = det?.group === 'image' ? await imageSize(f) : null;
        if (dims) rows.push({ label: 'Dimensions', value: dims });
        if (whole && (det?.group === 'text' || (!det && looksLikeText(bytes)))) {
          const txt = new TextDecoder().decode(bytes);
          rows.push({ label: 'Lines', value: (txt ? txt.split('\n').length : 0).toLocaleString() }, { label: 'Line endings', value: /\r\n/.test(txt) ? 'CRLF (Windows)' : /\n/.test(txt) ? 'LF (Unix)' : 'None' });
        }
        rows.push(
          { label: 'Last modified', value: f.lastModified ? new Date(f.lastModified).toLocaleString() : 'Unknown' },
          { label: 'Type reported by the system', value: f.type || 'None' },
          { label: 'Entropy', value: `${h.toFixed(3)} bits per byte`, hint: describeEntropy(h) },
          { label: 'SHA-256', value: sums.hashes.sha256! },
          { label: 'SHA-512', value: sums.hashes.sha512! },
          { label: 'SHA-1', value: sums.hashes.sha1!, hint: 'Legacy. Use only to match a published checksum' },
          { label: 'MD5', value: sums.hashes.md5!, hint: 'Legacy. Use only to match a published checksum' },
          { label: 'CRC-32', value: sums.hashes.crc32! },
        );
        const start = Math.min(Math.max(0, Math.floor(Number(ctx.opt.offset) || 0)), Math.max(0, f.size - 1));
        const want = Number(ctx.opt.bytes) || 512;
        // The preview window is read straight from the file, so any offset works on files of any size.
        const window = whole ? null : await readBytes(f.slice(start - (start % 16), start + want));
        const parts: { title: string; output: Output }[] = [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows } },
          { title: 'Hex', output: { kind: 'code', value: !f.size ? '(empty file)' : window ? shiftDump(hexDump(window, start % 16, want), start - (start % 16)) : hexDump(bytes, start, want), filename: rename(f.name, '-hex', 'txt') } },
        ];
        if (det?.group === 'text' || det?.mime === 'image/svg+xml') {
          const preview = new TextDecoder().decode(bytes.subarray(0, 200_000));
          parts.push({ title: 'Text', output: { kind: 'code', value: preview, language: det.ext === 'json' ? 'json' : det.ext === 'html' ? 'html' : ['xml', 'svg'].includes(det.ext) ? 'xml' : 'plaintext', filename: f.name } });
        }
        return { kind: 'multi', parts };
      } },
    { id: 'file-type-detector', name: 'Detect type', description: 'Tells what a file really is from its first bytes, and whether its extension agrees. Add several files for a table.',
      keywords: ['mime type', 'magic bytes', 'what file is this', 'wrong extension'],
      help: {
        summary: 'Works out what kind of file something is by reading its first bytes, and says whether the file name agrees. Use it on a file with a missing or wrong extension, or to check that an attachment is what its name claims.',
        steps: [
          'Drop one file for a full verdict, or several for a table.',
          'Read the Verdict. "The name is misleading" means the extension does not fit the content.',
        ],
        notes: [
          'Most file formats start with a fixed marker, called a signature or magic number. The tool matches that marker against a list of known formats.',
          'A mismatch is not always a problem, but treat it with care: a program disguised as a picture or document is a common trick.',
          'Formats without a signature, such as plain text and CSV, are recognised by looking at the content, which is less certain. Unknown formats are reported as "Unknown binary data".',
          'Office documents, EPUB books, JAR and APK files are ZIP archives inside. To tell them apart the whole file is read, up to 300 MB; larger ones are reported as plain ZIP.',
          '"Type reported by the system" is what the browser says, which is normally a guess from the extension.',
          'The media type, also called MIME type, is the standard label for a format, such as image/png.',
        ] },
      inputs: [{ id: 'files', kind: 'file', multiple: true, label: 'Files to identify' }],
      run: async (ctx) => {
        const files = manyFiles(ctx);
        const results = [];
        for (const f of files) {
          aborted(ctx.signal);
          // ZIP-based formats are told apart by their entry names, which sit at the end of the file.
          const head = await readBytes(f.slice(0, 65536));
          const bytes = f.size > 65536 && head[0] === 0x50 && head[1] === 0x4b && f.size <= 300_000_000 ? await readBytes(f) : head;
          results.push({ f, det: detectType(bytes), head });
        }
        if (results.length === 1) {
          const { f, det, head } = results[0];
          const check = checkExtension(extension(f.name), det);
          return { kind: 'kv', hero: true, rows: [
            { label: 'Detected type', value: det?.label ?? 'Unknown binary data', hint: det ? undefined : 'No known signature matches the start of this file' },
            { label: 'Media type', value: det?.mime ?? 'application/octet-stream' },
            { label: 'Usual extension', value: det ? `.${det.ext}` : '-' },
            { label: 'Extension in the name', value: extensionVerdict(f.name, det) },
            { label: 'Verdict', value: !det ? 'Could not be identified' : check === 'mismatch' ? 'The name is misleading' : 'The name is consistent with the content' },
            { label: 'Signature', value: det?.signature ?? '-' },
            { label: 'First 16 bytes', value: (toHex(head.subarray(0, 16)).match(/../g) ?? []).join(' ') || '(empty file)' },
            { label: 'Type reported by the system', value: f.type || 'None', hint: 'Usually guessed from the extension' },
            { label: 'Size', value: formatBytes(f.size) },
          ] };
        }
        return { kind: 'table', filename: 'file-types.csv', columns: ['File', 'Detected type', 'Media type', 'Usual extension', 'Extension check', 'Size'],
          rows: results.map(({ f, det }) => {
            const check = checkExtension(extension(f.name), det);
            return [pathOf(f), det?.label ?? 'Unknown', det?.mime ?? 'application/octet-stream', det ? `.${det.ext}` : '', !det ? 'Unknown' : check === 'mismatch' ? 'Mismatch' : check === 'match' ? 'OK' : 'No extension', formatBytes(f.size)];
          }) };
      } },
    { id: 'duplicate-files', name: 'Find duplicates', description: 'Finds files with exactly the same content, whatever they are called. For a whole folder with live progress, use Folder Analyzer.',
      keywords: ['duplicate finder', 'same files', 'dedupe'],
      help: {
        summary: 'Finds files whose content is exactly the same, even when their names differ. Use it to clear out repeated photos, downloads or documents.',
        steps: [
          'Add two or more files.',
          'Read the Summary for the number of extra copies and the space they take.',
          'Open the Duplicates tab. Files with the same group number are identical, so all but one in each group can be deleted.',
        ],
        notes: [
          'Files are compared by size first, then by a SHA-256 fingerprint of the whole content. Names and dates are ignored.',
          'Only exact copies are found. A resized or re-saved photo, or a document with one changed letter, is a different file.',
          'Nothing is deleted. The tool only reports; remove the copies yourself.',
          'For a whole folder, use Folder Analyzer, which scans subfolders and shows progress.',
        ] },
      inputs: [{ id: 'files', kind: 'file', multiple: true, label: 'Files to compare', hint: 'Add two or more files' }],
      run: async (ctx) => {
        const files = manyFiles(ctx, 'files', 2);
        // Files of a unique size cannot be duplicates, so only the rest are hashed: in chunks, in a worker, whatever their size.
        const hasher = createHasher();
        let found;
        try { found = await findDuplicates(files, (f) => f, hasher, undefined, ctx.signal); } finally { hasher.close(); }
        const groups = found.map((g) => g.map((x) => ({ file: x.item, hash: x.hash, size: x.size })));
        const extra = groups.reduce((a, g) => a + g.length - 1, 0);
        const wasted = groups.reduce((a, g) => a + g[0].size * (g.length - 1), 0);
        const summary: Output = { kind: 'kv', hero: true, rows: [
          { label: 'Duplicate files', value: extra.toLocaleString(), hint: extra ? 'Copies that could be removed while keeping one of each' : 'Every file has different content' },
          { label: 'Files checked', value: files.length.toLocaleString() },
          { label: 'Groups of identical files', value: groups.length.toLocaleString() },
          { label: 'Unique files', value: (files.length - extra).toLocaleString() },
          { label: 'Space taken by copies', value: formatBytes(wasted) },
          { label: 'Compared by', value: 'Size first, then SHA-256 of the whole content, read in chunks off the main thread' },
        ] };
        if (!groups.length) return summary;
        return { kind: 'multi', parts: [
          { title: 'Summary', output: summary },
          { title: `Duplicates (${groups.length} groups)`, output: { kind: 'table', filename: 'duplicate-files.csv', columns: ['Group', 'File', 'Size', 'Copies', 'SHA-256'],
            rows: groups.flatMap((g, i) => g.map((x) => [i + 1, pathOf(x.file), formatBytes(x.size), g.length, x.hash])) } },
        ] };
      } },
    compareMode,
  ],
});
