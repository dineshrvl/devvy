/** Characters SheetJS misreads in .xlsx files, put right before it reads them. */
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

const ASTRAL_REF = /&#(?:[xX]0*([0-9a-fA-F]{5,6})|0*(\d{5,7}));/g;
/**
 * SheetJS reads a character written as a numeric reference above U+FFFF (an emoji or a rare CJK
 * character as `&#128512;`, which openpyxl and other XML writers produce) as a different, wrong
 * character. Write those references as the characters themselves before SheetJS reads the file.
 * Files without such references (Excel writes the characters directly) are returned untouched.
 */
export function withAstralCharacters(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return bytes;
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { return bytes; }
  let changed = false;
  for (const [name, data] of Object.entries(files)) {
    if (!/^xl\/(sharedStrings\.xml|worksheets\/[^/]+\.xml|comments[^/]*\.xml)$/.test(name) || !hasCharRef(data)) continue;
    let hit = false;
    const fixed = strFromU8(data).replace(ASTRAL_REF, (m, hex: string | undefined, dec: string | undefined) => {
      const n = hex ? parseInt(hex, 16) : Number(dec);
      if (n <= 0xffff || n > 0x10ffff) return m;
      hit = true;
      return String.fromCodePoint(n);
    });
    if (hit) { files[name] = strToU8(fixed); changed = true; }
  }
  return changed ? zipSync(files) : bytes;
}

/** Whether the XML holds "&#" at all (cheap: nothing is decoded). */
function hasCharRef(data: Uint8Array): boolean {
  for (let i = data.indexOf(0x26); i >= 0 && i < data.length - 1; i = data.indexOf(0x26, i + 1)) if (data[i + 1] === 0x23) return true;
  return false;
}
