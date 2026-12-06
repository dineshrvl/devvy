/** File type detection from content (magic numbers), independent of the file name. */
import { looksLikeText } from './_bytes';
import { listZip } from './_zip';

export type Group = 'image' | 'video' | 'audio' | 'archive' | 'document' | 'font' | 'executable' | 'text' | 'data';
export interface Detected { label: string; mime: string; ext: string; group: Group; signature?: string }

type Sig = [offset: number, hex: string, label: string, mime: string, ext: string, group: Group];
/** Fixed signatures. `??` in the hex matches any byte. Longer and more specific entries come first. */
const SIGNATURES: Sig[] = [
  [0, '89504e470d0a1a0a', 'PNG image', 'image/png', 'png', 'image'],
  [0, 'ffd8ff', 'JPEG image', 'image/jpeg', 'jpg', 'image'],
  [0, '474946383761', 'GIF image', 'image/gif', 'gif', 'image'],
  [0, '474946383961', 'GIF image', 'image/gif', 'gif', 'image'],
  [0, '424d', 'BMP image', 'image/bmp', 'bmp', 'image'],
  [0, '49492a00', 'TIFF image', 'image/tiff', 'tif', 'image'],
  [0, '4d4d002a', 'TIFF image', 'image/tiff', 'tif', 'image'],
  [0, '00000100', 'Windows icon', 'image/x-icon', 'ico', 'image'],
  [0, '38425053', 'Photoshop document', 'image/vnd.adobe.photoshop', 'psd', 'image'],
  [0, '0000000c6a502020', 'JPEG 2000 image', 'image/jp2', 'jp2', 'image'],
  [0, 'ff0a', 'JPEG XL image', 'image/jxl', 'jxl', 'image'],
  [0, '0000000c4a584c200d0a870a', 'JPEG XL image', 'image/jxl', 'jxl', 'image'],
  [0, '25504446', 'PDF document', 'application/pdf', 'pdf', 'document'],
  [0, '7b5c727466', 'Rich Text document', 'application/rtf', 'rtf', 'document'],
  [0, 'd0cf11e0a1b11ae1', 'Microsoft Office document (97-2003)', 'application/x-ole-storage', 'doc', 'document'],
  [0, '2521', 'PostScript', 'application/postscript', 'ps', 'document'],
  [0, '1f8b', 'GZIP archive', 'application/gzip', 'gz', 'archive'],
  [0, '425a68', 'BZIP2 archive', 'application/x-bzip2', 'bz2', 'archive'],
  [0, 'fd377a585a00', 'XZ archive', 'application/x-xz', 'xz', 'archive'],
  [0, '377abcaf271c', '7-Zip archive', 'application/x-7z-compressed', '7z', 'archive'],
  [0, '526172211a07', 'RAR archive', 'application/vnd.rar', 'rar', 'archive'],
  [0, '28b52ffd', 'Zstandard archive', 'application/zstd', 'zst', 'archive'],
  [0, '04224d18', 'LZ4 archive', 'application/x-lz4', 'lz4', 'archive'],
  [257, '7573746172', 'TAR archive', 'application/x-tar', 'tar', 'archive'],
  [0, '4d534346', 'Windows cabinet', 'application/vnd.ms-cab-compressed', 'cab', 'archive'],
  [0, '213c617263683e0a', 'Unix archive or Debian package', 'application/x-archive', 'ar', 'archive'],
  [0, 'edabeedb', 'RPM package', 'application/x-rpm', 'rpm', 'archive'],
  [0, '494433', 'MP3 audio', 'audio/mpeg', 'mp3', 'audio'],
  [0, 'fffb', 'MP3 audio', 'audio/mpeg', 'mp3', 'audio'],
  [0, 'fff3', 'MP3 audio', 'audio/mpeg', 'mp3', 'audio'],
  [0, 'fff2', 'MP3 audio', 'audio/mpeg', 'mp3', 'audio'],
  [0, 'fff1', 'AAC audio', 'audio/aac', 'aac', 'audio'],
  [0, 'fff9', 'AAC audio', 'audio/aac', 'aac', 'audio'],
  [0, '664c6143', 'FLAC audio', 'audio/flac', 'flac', 'audio'],
  [0, '4f676753', 'Ogg media', 'audio/ogg', 'ogg', 'audio'],
  [0, '4d546864', 'MIDI audio', 'audio/midi', 'mid', 'audio'],
  [0, '2321414d52', 'AMR audio', 'audio/amr', 'amr', 'audio'],
  [0, '464c5601', 'Flash video', 'video/x-flv', 'flv', 'video'],
  [0, '000001ba', 'MPEG video', 'video/mpeg', 'mpg', 'video'],
  [0, '000001b3', 'MPEG video', 'video/mpeg', 'mpg', 'video'],
  [0, '774f4646', 'WOFF font', 'font/woff', 'woff', 'font'],
  [0, '774f4632', 'WOFF2 font', 'font/woff2', 'woff2', 'font'],
  [0, '4f54544f', 'OpenType font', 'font/otf', 'otf', 'font'],
  [0, '0001000000', 'TrueType font', 'font/ttf', 'ttf', 'font'],
  [0, '74746366', 'TrueType collection', 'font/collection', 'ttc', 'font'],
  [0, '7f454c46', 'ELF executable', 'application/x-elf', 'elf', 'executable'],
  [0, '4d5a', 'Windows executable', 'application/vnd.microsoft.portable-executable', 'exe', 'executable'],
  [0, 'cffaedfe', 'Mach-O executable (64-bit)', 'application/x-mach-binary', 'macho', 'executable'],
  [0, 'cefaedfe', 'Mach-O executable (32-bit)', 'application/x-mach-binary', 'macho', 'executable'],
  [0, 'cafebabe', 'Java class or Mach-O universal binary', 'application/java-vm', 'class', 'executable'],
  [0, '0061736d', 'WebAssembly module', 'application/wasm', 'wasm', 'executable'],
  [0, '6465780a', 'Android DEX', 'application/vnd.android.dex', 'dex', 'executable'],
  [0, '53514c69746520666f726d6174203300', 'SQLite database', 'application/vnd.sqlite3', 'sqlite', 'data'],
  [0, '50415231', 'Apache Parquet', 'application/vnd.apache.parquet', 'parquet', 'data'],
  [0, '4f626a01', 'Apache Avro', 'application/avro', 'avro', 'data'],
  [0, '4c0000000114020000', 'Windows shortcut', 'application/x-ms-shortcut', 'lnk', 'data'],
  [0, '62706c697374', 'Binary property list', 'application/x-bplist', 'plist', 'data'],
  [0, '1a45dfa3', 'Matroska video', 'video/x-matroska', 'mkv', 'video'],
];

const hexOf = (b: Uint8Array, start: number, n: number) => { let s = ''; for (let i = start; i < Math.min(b.length, start + n); i++) s += b[i].toString(16).padStart(2, '0'); return s; };
const ascii = (b: Uint8Array, start: number, n: number) => { let s = ''; for (let i = start; i < Math.min(b.length, start + n); i++) s += String.fromCharCode(b[i]); return s; };
function matches(b: Uint8Array, offset: number, hex: string): boolean {
  if (b.length < offset + hex.length / 2) return false;
  for (let i = 0; i < hex.length; i += 2) { const h = hex.slice(i, i + 2); if (h !== '??' && b[offset + i / 2] !== parseInt(h, 16)) return false; }
  return true;
}
const d = (label: string, mime: string, ext: string, group: Group, signature?: string): Detected => ({ label, mime, ext, group, signature });

function riff(b: Uint8Array): Detected | null {
  if (ascii(b, 0, 4) !== 'RIFF' || b.length < 12) return null;
  const kind = ascii(b, 8, 4), sig = 'RIFF....' + kind;
  if (kind === 'WEBP') return d('WebP image', 'image/webp', 'webp', 'image', sig);
  if (kind === 'WAVE') return d('WAV audio', 'audio/wav', 'wav', 'audio', sig);
  if (kind === 'AVI ') return d('AVI video', 'video/x-msvideo', 'avi', 'video', sig);
  return d('RIFF container', 'application/octet-stream', 'riff', 'data', sig);
}
function isoMedia(b: Uint8Array): Detected | null {
  if (ascii(b, 4, 4) !== 'ftyp' || b.length < 12) return null;
  const brand = ascii(b, 8, 4), sig = `ftyp ${brand.trim()}`;
  const brands = brand + ascii(b, 16, Math.min(64, Math.max(0, ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) - 16)));
  if (/avif|avis/.test(brand)) return d('AVIF image', 'image/avif', 'avif', 'image', sig);
  if (/heic|heix|hevc|heim|heis/.test(brand) || (/mif1|msf1/.test(brand) && /heic|heix/.test(brands))) return d('HEIC image', 'image/heic', 'heic', 'image', sig);
  if (/mif1|msf1/.test(brand)) return /avif/.test(brands) ? d('AVIF image', 'image/avif', 'avif', 'image', sig) : d('HEIF image', 'image/heif', 'heif', 'image', sig);
  if (brand === 'qt  ') return d('QuickTime video', 'video/quicktime', 'mov', 'video', sig);
  if (brand === 'M4A ' || brand === 'M4B ') return d('MPEG-4 audio', 'audio/mp4', 'm4a', 'audio', sig);
  if (brand === 'M4V ') return d('MPEG-4 video', 'video/x-m4v', 'm4v', 'video', sig);
  if (brand.startsWith('3g')) return d('3GPP video', 'video/3gpp', '3gp', 'video', sig);
  if (brand === 'crx ') return d('Canon raw image', 'image/x-canon-cr3', 'cr3', 'image', sig);
  return d('MPEG-4 video', 'video/mp4', 'mp4', 'video', sig);
}
function zip(b: Uint8Array): Detected | null {
  if (!matches(b, 0, '504b0304') && !matches(b, 0, '504b0506') && !matches(b, 0, '504b0708')) return null;
  const sig = '50 4b 03 04';
  let names: string[] = [];
  try { names = listZip(b).map((e) => e.name); } catch { /* truncated sample: fall back to the start of the file */ }
  const head = ascii(b, 0, 65536);
  const has = (s: string) => names.some((n) => n === s || n.startsWith(s)) || head.includes(s);
  if (head.startsWith('mimetype', 30)) {
    // The content starts after the name and any extra field, whose length is at offset 28 of the local header.
    const m = head.slice(38 + (b[28] | (b[29] << 8)), 38 + (b[28] | (b[29] << 8)) + 82);
    if (m.startsWith('application/epub+zip')) return d('EPUB e-book', 'application/epub+zip', 'epub', 'document', sig);
    if (m.startsWith('application/vnd.oasis.opendocument.text')) return d('OpenDocument text', 'application/vnd.oasis.opendocument.text', 'odt', 'document', sig);
    if (m.startsWith('application/vnd.oasis.opendocument.spreadsheet')) return d('OpenDocument spreadsheet', 'application/vnd.oasis.opendocument.spreadsheet', 'ods', 'document', sig);
    if (m.startsWith('application/vnd.oasis.opendocument.presentation')) return d('OpenDocument presentation', 'application/vnd.oasis.opendocument.presentation', 'odp', 'document', sig);
  }
  if (has('[Content_Types].xml')) {
    if (has('word/')) return d('Word document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'document', sig);
    if (has('xl/')) return d('Excel workbook', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'document', sig);
    if (has('ppt/')) return d('PowerPoint presentation', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx', 'document', sig);
  }
  if (has('AndroidManifest.xml')) return d('Android package', 'application/vnd.android.package-archive', 'apk', 'archive', sig);
  if (has('META-INF/MANIFEST.MF')) return d('Java archive', 'application/java-archive', 'jar', 'archive', sig);
  return d('ZIP archive', 'application/zip', 'zip', 'archive', sig);
}
function text(b: Uint8Array): Detected | null {
  let enc = 'UTF-8', body = b;
  if (matches(b, 0, 'efbbbf')) body = b.subarray(3);
  else if (matches(b, 0, 'fffe') || matches(b, 0, 'feff')) enc = 'UTF-16';
  if (!b.length || !looksLikeText(b)) return null;
  const sample = enc === 'UTF-16' ? new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b.subarray(2, 4098)) : new TextDecoder().decode(body.subarray(0, 4096));
  const s = sample.trimStart(), low = s.slice(0, 600).toLowerCase();
  const t = (label: string, mime: string, ext: string, group: Group = 'text') => d(`${label} (${enc})`, mime, ext, group);
  if (low.startsWith('<?xml') || low.startsWith('<svg')) {
    if (/<svg[\s>]/.test(sample.toLowerCase())) return t('SVG image', 'image/svg+xml', 'svg', 'image');
    if (/<!doctype html|<html[\s>]/.test(low)) return t('HTML document', 'text/html', 'html');
    return t('XML document', 'application/xml', 'xml');
  }
  if (/^<!doctype html|^<html[\s>]/.test(low)) return t('HTML document', 'text/html', 'html');
  if (s.startsWith('#!')) {
    const line = s.split('\n', 1)[0];
    if (/python/.test(line)) return t('Python script', 'text/x-python', 'py');
    if (/node|deno|bun/.test(line)) return t('JavaScript script', 'text/javascript', 'js');
    return t('Shell script', 'application/x-sh', 'sh');
  }
  if (s.startsWith('-----BEGIN ')) return t('PEM encoded key or certificate', 'application/x-pem-file', 'pem');
  if (low.startsWith('begin:vcard')) return t('vCard contact', 'text/vcard', 'vcf');
  if (low.startsWith('begin:vcalendar')) return t('iCalendar file', 'text/calendar', 'ics');
  if (/^[{[]/.test(s) && b.length <= 8_000_000) {
    try { JSON.parse(new TextDecoder(enc === 'UTF-16' ? (b[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8').decode(enc === 'UTF-16' ? b.subarray(2) : body)); return t('JSON data', 'application/json', 'json'); } catch { /* not JSON */ }
  }
  return t('Plain text', 'text/plain', 'txt');
}

/** Identifies a file from its bytes. Pass the whole file when possible; the first 64 KB is enough for most types. Returns null when nothing matches. */
export function detectType(b: Uint8Array): Detected | null {
  const special = riff(b) ?? isoMedia(b) ?? zip(b);
  if (special) return special;
  if (matches(b, 0, '1a45dfa3')) {
    return /webm/.test(ascii(b, 0, 64)) ? d('WebM video', 'video/webm', 'webm', 'video', '1a 45 df a3') : d('Matroska video', 'video/x-matroska', 'mkv', 'video', '1a 45 df a3');
  }
  if (matches(b, 0, '2521') && ascii(b, 0, 4) !== '%!PS') return text(b);
  if (matches(b, 0, '424d') && b.length >= 6) {
    // "BM" also starts ordinary text. A bitmap stores its own length in the next four bytes.
    const len = b[2] | (b[3] << 8) | (b[4] << 16) | (b[5] << 24);
    if (len !== b.length && looksLikeText(b)) return text(b);
  }
  for (const [offset, hex, label, mime, ext, group] of SIGNATURES) {
    if (matches(b, offset, hex)) {
      if (hex.length <= 4 && group !== 'image' && group !== 'archive' && group !== 'audio' && looksLikeText(b)) continue;
      return d(label, mime, ext, group, (hexOf(b, offset, hex.length / 2).match(/../g) ?? []).join(' ') + (offset ? ` at offset ${offset}` : ''));
    }
  }
  if (b.length > 0x8006 && ascii(b, 0x8001, 5) === 'CD001') return d('ISO disc image', 'application/x-iso9660-image', 'iso', 'archive', 'CD001 at offset 32769');
  return text(b);
}

const SAME: string[][] = [
  ['jpg', 'jpeg', 'jpe', 'jfif'], ['tif', 'tiff'], ['html', 'htm', 'xhtml'], ['mp4', 'm4v', 'm4a', 'm4b', 'mov', '3gp'], ['mpg', 'mpeg'], ['mid', 'midi'], ['ogg', 'oga', 'ogv', 'opus', 'spx'],
  ['mkv', 'mka', 'webm'], ['gz', 'tgz', 'svgz'], ['bz2', 'tbz2', 'tbz'], ['xz', 'txz'], ['exe', 'dll', 'sys', 'scr', 'com', 'ocx'], ['elf', 'so', 'o', 'bin', 'out', ''], ['macho', 'dylib', 'o', 'bundle', ''],
  ['doc', 'xls', 'ppt', 'msi', 'msg', 'vsd'], ['zip', 'docx', 'xlsx', 'pptx', 'jar', 'apk', 'epub', 'odt', 'ods', 'odp', 'war', 'ear', 'ipa', 'xpi', 'crx', 'kmz', 'vsix', 'nupkg', 'whl', 'cbz', 'aar', 'sketch', 'pages', 'numbers', 'key'],
  ['jar', 'war', 'ear', 'aar'], ['sqlite', 'sqlite3', 'db', 'db3'], ['ps', 'eps', 'ai'], ['pdf', 'ai'], ['heic', 'heif', 'hif'], ['ar', 'deb', 'a', 'lib'], ['class', 'dylib', 'bundle', 'o', ''],
  ['pem', 'crt', 'cer', 'key', 'pub', 'csr'], ['xml', 'xsd', 'xsl', 'xslt', 'rss', 'atom', 'plist', 'kml', 'gpx', 'svg', 'xhtml', 'config', 'csproj', 'wsdl'], ['json', 'geojson', 'map', 'ipynb', 'webmanifest', 'jsonld', 'har', 'lock', 'topojson'],
  ['sh', 'bash', 'zsh', 'command', 'run', ''], ['py', 'pyw', ''], ['js', 'mjs', 'cjs', ''], ['ics', 'ical', 'ifb'], ['vcf', 'vcard'], ['ico', 'cur'], ['ttf', 'ttc', 'dfont'], ['aac', 'adts'],
];
const BINARY_EXTS = new Set(SIGNATURES.filter((s) => s[5] !== 'text').map((s) => s[4]).concat(['jpeg', 'webp', 'wav', 'avi', 'mp4', 'mov', 'zip', 'docx', 'xlsx', 'pptx', 'heic', 'avif', 'webm', 'iso', 'dll', 'tiff']));

export type ExtCheck = 'match' | 'mismatch' | 'unknown';
/** Whether the extension in the file name agrees with what the content says. */
export function checkExtension(nameExt: string, detected: Detected | null): ExtCheck {
  const ext = nameExt.toLowerCase();
  if (!detected) return 'unknown';
  if (ext === detected.ext || SAME.some((g) => g.includes(ext) && g.includes(detected.ext))) return 'match';
  if (!ext) return 'unknown';
  if (detected.group === 'text' && detected.ext === 'txt') return BINARY_EXTS.has(ext) ? 'mismatch' : 'match';
  return 'mismatch';
}
