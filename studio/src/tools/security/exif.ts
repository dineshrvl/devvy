import { defineTool, type KvRow, type Output } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { cleanImage, detectFormat, dropGroups, exifBytes, listBlocks, parseExif, TAG_GROUPS, type Block, type CleanPolicy, type ExifEdit, type ImageFormat } from './_strip';

/** Metadata blocks as exifr returns them with `mergeOutput: false`: block name to tag map. */
export type Segments = Record<string, Record<string, unknown>>;
export interface TagRow { group: string; tag: string; value: string }

const GROUPS: Record<string, string> = { ifd0: 'Image', ifd1: 'Thumbnail', exif: 'Camera (EXIF)', gps: 'GPS', interop: 'Interoperability', iptc: 'IPTC', xmp: 'XMP', icc: 'Colour profile (ICC)', jfif: 'JFIF', ihdr: 'PNG header', makerNote: 'Maker note', userComment: 'User comment' };
const PARSE = { tiff: true, ifd0: {}, ifd1: true, exif: true, gps: true, interop: true, iptc: true, xmp: true, icc: true, jfif: true, ihdr: true, mergeOutput: false, translateValues: true, reviveValues: true } as const;

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? 'Invalid date' : v.toISOString().replace('T', ' ').replace(/\.000Z$/, ' UTC');
  if (v instanceof Uint8Array || v instanceof ArrayBuffer) { const n = v instanceof ArrayBuffer ? v.byteLength : v.length; return n <= 16 && v instanceof Uint8Array ? [...v].join(' ') : `${n.toLocaleString()} bytes of binary data`; }
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(8)));
  if (Array.isArray(v)) return v.length > 64 ? `${v.length} values` : v.map(formatValue).join(', ');
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return String(v); } }
  return String(v).replace(/\0+$/, '').trim();
}

/** Every tag as a flat row, grouped by the block it came from. */
export function flattenTags(seg: Segments | null | undefined): TagRow[] {
  const rows: TagRow[] = [];
  for (const [group, tags] of Object.entries(seg ?? {})) {
    if (!tags || typeof tags !== 'object' || tags instanceof Uint8Array) { if (tags) rows.push({ group: GROUPS[group] ?? group, tag: group, value: formatValue(tags) }); continue; }
    for (const [tag, value] of Object.entries(tags)) { const s = formatValue(value); if (s !== '') rows.push({ group: GROUPS[group] ?? group, tag, value: s }); }
  }
  return rows;
}

export function exposure(seconds: unknown): string {
  if (typeof seconds !== 'number' || !(seconds > 0)) return '';
  return seconds >= 0.4 ? `${Number(seconds.toFixed(1))} s` : `1/${Math.round(1 / seconds)} s`;
}
export function dms(value: number, positive: string, negative: string): string {
  const a = Math.abs(value), d = Math.floor(a), mFull = (a - d) * 60, m = Math.floor(mFull), s = (mFull - m) * 60;
  return `${d}° ${m}' ${s.toFixed(2)}" ${value >= 0 ? positive : negative}`;
}
export function gpsOf(seg: Segments | null | undefined): { latitude: number; longitude: number; altitude?: number } | null {
  const g = seg?.gps as Record<string, any> | undefined;
  if (!g || typeof g.latitude !== 'number' || typeof g.longitude !== 'number' || !isFinite(g.latitude) || !isFinite(g.longitude)) return null;
  if (Math.abs(g.latitude) > 90 || Math.abs(g.longitude) > 180) return null;
  const alt = typeof g.GPSAltitude === 'number' ? g.GPSAltitude * (g.GPSAltitudeRef === 1 || (g.GPSAltitudeRef as any)?.[0] === 1 ? -1 : 1) : undefined;
  return { latitude: g.latitude, longitude: g.longitude, altitude: alt };
}
export const mapLink = (lat: number, lon: number) => `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=16/${lat.toFixed(6)}/${lon.toFixed(6)}`;

/** The handful of facts most people look for, in plain words. */
export function summarise(seg: Segments | null | undefined): KvRow[] {
  const t: Record<string, any> = Object.assign({}, ...Object.entries(seg ?? {}).filter(([k, v]) => k !== 'ifd1' && v && typeof v === 'object' && !(v instanceof Uint8Array)).map(([, v]) => v));
  const rows: KvRow[] = [];
  const add = (label: string, value: unknown, hint?: string) => { const s = typeof value === 'string' ? value.trim() : formatValue(value); if (s) rows.push({ label, value: s, hint }); };
  const camera = [t.Make, t.Model].filter(Boolean).map(String).map((s) => s.trim());
  add('Camera', camera.length === 2 && camera[1].toLowerCase().startsWith(camera[0].toLowerCase()) ? camera[1] : camera.join(' '));
  add('Lens', t.LensModel ?? t.Lens);
  add('Taken', t.DateTimeOriginal ?? t.CreateDate ?? t.DateTime ?? t.ModifyDate);
  add('Exposure', exposure(t.ExposureTime));
  if (typeof t.FNumber === 'number') add('Aperture', `f/${Number(t.FNumber.toFixed(1))}`);
  add('ISO', t.ISO ?? t.ISOSpeedRatings);
  if (typeof t.FocalLength === 'number') add('Focal length', `${Number(t.FocalLength.toFixed(1))} mm${t.FocalLengthIn35mmFormat ? ` (${t.FocalLengthIn35mmFormat} mm in 35 mm terms)` : ''}`);
  add('Flash', t.Flash);
  const w = t.ExifImageWidth ?? t.ImageWidth ?? t.PixelXDimension, h = t.ExifImageHeight ?? t.ImageHeight ?? t.PixelYDimension;
  if (w && h) add('Dimensions', `${w} x ${h} px`);
  add('Orientation', t.Orientation);
  add('Software', t.Software ?? t.CreatorTool);
  add('Author', t.Artist ?? t.creator ?? t.Byline);
  add('Copyright', t.Copyright ?? t.rights ?? t.CopyrightNotice);
  add('Title', typeof t.title === 'object' ? t.title?.value : t.title ?? t.ObjectName);
  add('Description', typeof t.ImageDescription === 'string' ? t.ImageDescription : typeof t.description === 'object' ? t.description?.value : t.description ?? t.Caption);
  add('Colour profile', t.ProfileDescription);
  const gps = gpsOf(seg);
  if (gps) {
    add('Location', `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}`, 'Decimal degrees: latitude, longitude');
    add('Location (degrees)', `${dms(gps.latitude, 'N', 'S')}, ${dms(gps.longitude, 'E', 'W')}`);
    if (gps.altitude !== undefined) add('Altitude', `${Number(gps.altitude.toFixed(1))} m`);
    add('Map link', mapLink(gps.latitude, gps.longitude), 'Opens the spot on OpenStreetMap');
    add('Google Maps link', `https://www.google.com/maps?q=${gps.latitude.toFixed(6)},${gps.longitude.toFixed(6)}`);
  }
  return rows;
}

export interface Removal { total: number; groups: { group: string; count: number }[]; location: boolean; personal: string[] }
/** What stripping the metadata takes away, with the privacy-relevant tags named. */
export function removalReport(seg: Segments | null | undefined): Removal {
  const rows = flattenTags(seg).filter((r) => r.group !== GROUPS.ihdr && r.group !== GROUPS.jfif);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.group, (counts.get(r.group) ?? 0) + 1);
  const names: [RegExp, string][] = [[/^(Make|Model)$/, 'camera make and model'], [/^(BodySerialNumber|SerialNumber|InternalSerialNumber|LensSerialNumber)$/, 'device serial number'], [/^(DateTimeOriginal|CreateDate|DateTime|ModifyDate)$/, 'date and time taken'],
    [/^(Artist|creator|Byline|OwnerName|CameraOwnerName)$/, 'author or owner name'], [/^(Software|CreatorTool)$/, 'software used'], [/^(Copyright|rights|CopyrightNotice)$/, 'copyright notice'], [/^(LensModel|Lens)$/, 'lens']];
  const personal = names.filter(([re]) => rows.some((r) => re.test(r.tag))).map(([, n]) => n);
  return { total: rows.length, groups: [...counts].map(([group, count]) => ({ group, count })), location: !!gpsOf(seg), personal };
}

/** Reads metadata from an image. Returns null when the file has none or is not a supported image. */
export async function readMetadata(input: Blob | Uint8Array | ArrayBuffer): Promise<Segments | null> {
  const exifr = (await import('exifr')).default;
  const data = input instanceof Blob ? await input.arrayBuffer() : input;
  let seg: Segments | undefined;
  try { seg = (await exifr.parse(data as any, PARSE as any)) as Segments | undefined; }
  catch { return null; }
  if (!seg) return null;
  const clean = Object.fromEntries(Object.entries(seg).filter(([, v]) => v && (typeof v !== 'object' || Object.keys(v).length)));
  return Object.keys(clean).length ? clean : null;
}

const TYPES = 'image/jpeg,image/png,image/webp,image/tiff,image/heic,image/heif,image/avif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.heic,.heif,.avif';
const MIME: Record<ImageFormat, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const ORIENTATIONS = ['', 'Normal', 'Mirrored', 'Rotated 180°', 'Mirrored and rotated 180°', 'Mirrored and rotated 90° left', 'Rotated 90° right', 'Mirrored and rotated 90° right', 'Rotated 90° left'];
const blockTable = (blocks: Block[], filename: string): Output => ({ kind: 'table', filename, columns: ['Block', 'Contents', 'Bytes'], rows: blocks.map((b) => [b.id, b.label, b.bytes]) });
const real = (rows: TagRow[]) => rows.filter((r) => r.group !== GROUPS.ihdr && r.group !== GROUPS.jfif);

/** Tags present in `before` and gone, or changed, in `after`. */
export function tagDiff(before: TagRow[], after: TagRow[]): TagRow[] {
  const left = new Set(after.map((r) => `${r.group}\u0000${r.tag}\u0000${r.value}`));
  return before.filter((r) => !left.has(`${r.group}\u0000${r.tag}\u0000${r.value}`));
}

/** "2026-03-05 14:30" or "2026:03:05 14:30:00" as the EXIF date text, or null when it is not a date. */
export function exifDate(text: string): string | null {
  const m = /^\s*(\d{4})[:/.-](\d{1,2})[:/.-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$/.exec(text);
  if (!m) return null;
  const p = (v: string | undefined, n = 2) => String(v ?? '0').padStart(n, '0');
  return `${m[1]}:${p(m[2])}:${p(m[3])} ${p(m[4])}:${p(m[5])}:${p(m[6])}`;
}

export interface EditRequest { remove?: string; artist?: string; copyright?: string; description?: string; software?: string; taken?: string }
const GROUP_WORDS: Record<string, string> = { gps: 'gps', location: 'gps', camera: 'camera', lens: 'camera', serial: 'camera', dates: 'dates', date: 'dates', time: 'dates', author: 'author', owner: 'author', copyright: 'author', software: 'software', thumbnail: 'thumbnail', preview: 'thumbnail' };
const CONTAINER_WORDS = ['xmp', 'iptc', 'comments', 'profile'];

/** Turns the viewer's edit options into a cleaning policy. Returns null when no change was asked for. */
export function editPolicy(req: EditRequest): CleanPolicy | null {
  const words = (req.remove ?? '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const unknown = words.filter((w) => !GROUP_WORDS[w] && !CONTAINER_WORDS.includes(w) && w !== 'comment' && w !== 'icc');
  if (unknown.length) throw new Error(`"${unknown[0]}" is not a group that can be removed. Use any of: ${[...Object.keys(TAG_GROUPS), ...CONTAINER_WORDS].join(', ')}.`);
  const set: NonNullable<ExifEdit['set']> = [];
  const text = (v: string | undefined, ifd: 'ifd0' | 'exif', tag: number) => { if (v && v.trim()) set.push({ ifd, tag, value: v.trim() }); };
  text(req.artist, 'ifd0', 0x013b); text(req.copyright, 'ifd0', 0x8298); text(req.description, 'ifd0', 0x010e); text(req.software, 'ifd0', 0x0131);
  if (req.taken && req.taken.trim()) {
    const d = exifDate(req.taken);
    if (!d) throw new Error('Write the date as YYYY-MM-DD HH:MM, for example 2026-03-05 14:30.');
    set.push({ ifd: 'exif', tag: 0x9003, value: d }, { ifd: 'exif', tag: 0x9004, value: d }, { ifd: 'ifd0', tag: 0x0132, value: d });
  }
  if (!words.length && !set.length) return null;
  const groups = [...new Set(words.map((w) => GROUP_WORDS[w]).filter(Boolean))];
  return { exif: { ...dropGroups(groups), set }, xmp: words.includes('xmp'), iptc: words.includes('iptc'), comments: words.includes('comments') || words.includes('comment'), icc: words.includes('profile') || words.includes('icc'), vendor: false, trailing: false };
}

export default defineTool({
  id: 'photo-metadata', name: 'Photo Metadata', category: 'security', icon: 'ScanEye',
  description: 'See the hidden data inside a photo, such as camera, date and GPS location, edit or remove chosen parts, and save a clean copy. Removal is lossless: the picture itself is copied byte for byte, never re-encoded.',
  keywords: ['exif', 'gps', 'metadata', 'privacy', 'iptc', 'xmp', 'lossless'],
  modes: [
    { id: 'exif-viewer', name: 'View and edit metadata', description: 'Reads EXIF, GPS, IPTC, XMP, maker and colour profile data, the embedded thumbnail and the file\'s block structure. Fill in an edit option to get a changed copy of a JPEG, PNG or WebP without re-encoding the picture.',
      keywords: ['exif reader', 'photo location', 'camera settings', 'exif editor', 'edit exif'],
      help: {
        summary: 'Shows the hidden information stored inside a photo file, known as metadata or EXIF: the camera or phone that took it, the date and time, the camera settings and often the exact GPS location. Use it to check what a photo gives away before you share it, or to correct the author, copyright, description or date.',
        steps: [
          'Drop or choose a photo. The Summary tab shows the main facts, with the location first if one is stored.',
          'Open All tags for every stored value, or JSON for the same data in a form programs can read.',
          'To change the file, type group names under "Remove these groups" or fill in any of the "Set" options. A new "Edited copy" tab appears with the changed file and a list of what changed.',
        ],
        notes: [
          'Viewing works for JPEG, PNG, WebP, TIFF, HEIC and AVIF. Editing works for JPEG, PNG and WebP only.',
          'Edits never touch the picture itself. Only the metadata blocks are rewritten, so there is no loss of quality. Your original file is not changed; you download a copy.',
          'Groups you can remove: gps, camera, dates, author, software, thumbnail, xmp, iptc, comments, profile. Separate them with commas or spaces.',
          'The same fact is often stored in more than one place. Removing "gps" clears the EXIF location, but a copy can remain in XMP, so add "xmp" as well, or use Remove metadata for a full clean.',
          'The "Set" options write EXIF tags. If the file also has XMP or IPTC with an older author or description, some programs keep showing that one.',
          'Write the date as YYYY-MM-DD HH:MM. It is stored as typed, with no time zone.',
          'Many photos hold a small embedded thumbnail. After cropping or editing in some apps, it can still show the original picture. It is shown in its own tab when present.',
          'The map links open a website in your browser and send it the coordinates. Nothing is sent unless you open a link.',
          'Messaging apps and social networks often remove metadata when you post, but email, cloud links and file transfers usually do not.',
        ] },
      inputs: [{ id: 'file', kind: 'file', accept: TYPES, label: 'Photo', hint: 'JPEG, PNG, WebP, TIFF, HEIC or AVIF' }],
      options: [
        { id: 'remove', label: 'Remove these groups', kind: 'text', placeholder: 'gps, camera, dates', help: `Any of: ${[...Object.keys(TAG_GROUPS), ...CONTAINER_WORDS].join(', ')}. The result appears in the "Edited copy" tab.` },
        { id: 'artist', label: 'Set author', kind: 'text', placeholder: 'Leave empty to keep', help: 'Written to the EXIF Artist tag. An empty box keeps the present value; to delete it, remove the author group.' },
        { id: 'copyright', label: 'Set copyright', kind: 'text', placeholder: 'Leave empty to keep' },
        { id: 'description', label: 'Set description', kind: 'text', placeholder: 'Leave empty to keep' },
        { id: 'taken', label: 'Set date taken', kind: 'text', placeholder: 'YYYY-MM-DD HH:MM', help: 'Replaces the original, digitised and last-modified dates, for example 2026-03-05 14:30. Leave empty to keep them.' },
      ],
      run: async (ctx) => {
        const f = oneFile(ctx);
        const bytes = new Uint8Array(await f.arrayBuffer());
        const format = detectFormat(bytes);
        const policy = editPolicy(ctx.opt as EditRequest);
        if (policy && !format) throw new Error('Editing works on JPEG, PNG and WebP files. This file can only be viewed.');
        const seg = await readMetadata(bytes);
        if (!seg && !policy) return { kind: 'kv', hero: true, rows: [{ label: 'Metadata', value: 'None found', hint: 'This image carries no EXIF, GPS, IPTC or XMP data, or it is not a supported image type.' }, { label: 'File', value: f.name }, { label: 'Size', value: formatBytes(f.size) }] };
        const tags = flattenTags(seg);
        const gps = gpsOf(seg);
        const summary = summarise(seg);
        const head: KvRow = gps ? { label: 'Location stored in this photo', value: `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}`, hint: 'Anyone you send this file to can see where it was taken' }
          : { label: 'Metadata', value: `${tags.length} tag${tags.length === 1 ? '' : 's'}`, hint: 'No GPS location is stored in this photo' };
        const json = JSON.stringify(seg ?? {}, (_, v) => (v instanceof Uint8Array ? `${v.length} bytes` : v && v.type === 'Buffer' ? `${v.data?.length ?? 0} bytes` : v), 2);
        const parts: { title: string; output: Output }[] = [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [head, ...summary.filter((r) => !gps || r.label !== 'Location'), { label: 'File', value: `${f.name} (${formatBytes(f.size)})` }] } },
          { title: `All tags (${tags.length})`, output: { kind: 'table', filename: rename(f.name, '-metadata', 'csv'), columns: ['Group', 'Tag', 'Value'], rows: tags.map((t) => [t.group, t.tag, t.value]) } },
          { title: 'JSON', output: { kind: 'code', language: 'json', value: json, filename: rename(f.name, '-metadata', 'json') } },
        ];
        if (format) {
          try { parts.push({ title: 'File structure', output: blockTable(listBlocks(bytes), rename(f.name, '-structure', 'csv')) }); } catch { /* damaged file: the tags above are still shown */ }
          const thumb = parseExif(exifBytes(bytes) ?? new Uint8Array(0))?.thumbnail;
          if (thumb && thumb[0] === 0xff && thumb[1] === 0xd8) parts.push({ title: 'Embedded thumbnail', output: { kind: 'image', blob: new Blob([thumb as BlobPart], { type: 'image/jpeg' }), filename: rename(f.name, '-thumbnail', 'jpg') } });
        }
        if (policy && format) {
          const res = cleanImage(bytes, policy);
          const after = flattenTags(await readMetadata(res.bytes));
          const gone = tagDiff(real(tags), real(after)), added = tagDiff(real(after), real(tags));
          parts.unshift({ title: 'Edited copy', output: { kind: 'multi', parts: [
            { title: 'File', output: { kind: 'image', blob: new Blob([res.bytes as BlobPart], { type: MIME[format] }), filename: rename(f.name, '-edited') } },
            { title: `Changes (${gone.length + added.length})`, output: { kind: 'table', filename: rename(f.name, '-changes', 'csv'), columns: ['Change', 'Group', 'Tag', 'Value'],
              rows: [...gone.map((t) => ['Removed or replaced', t.group, t.tag, t.value]), ...added.map((t) => ['Written', t.group, t.tag, t.value])] } },
          ] } });
        }
        return { kind: 'multi', parts };
      } },
    { id: 'exif-remover', name: 'Remove metadata', description: 'Saves a clean copy with location, camera details, dates and every other hidden tag removed. Lossless: metadata blocks are cut out of the file and the compressed picture is copied byte for byte, so quality and file layout do not change. The colour profile stays, and a sideways photo keeps only its orientation tag so it still displays upright.',
      keywords: ['strip exif', 'remove gps', 'clean photo', 'privacy', 'lossless'],
      help: {
        summary: 'Makes a copy of a photo with the hidden information taken out: GPS location, camera and phone details, dates, author names and editing history. Use it before posting or sending a photo when you do not want to reveal where, when or with what it was taken.',
        steps: [
          'Drop or choose a JPEG, PNG or WebP photo.',
          'Leave Remove on Everything, or choose "Only what I choose" and tick the groups to take out.',
          'Download the file from the Clean image tab. The Report tab confirms what was removed and re-checks the clean copy.',
        ],
        notes: [
          'The picture is not re-compressed. The metadata blocks are cut out and the image data is copied byte for byte, so quality and dimensions are identical.',
          'With Everything, two things are kept on purpose: the colour profile, so colours do not shift, and the orientation tag of a sideways photo, so it still displays upright. Turn on "Also remove the colour profile" to drop the first.',
          'With "Only what I choose", only GPS location is ticked to start with. XMP and IPTC blocks are left in unless you tick them, and they often repeat the location, dates and author. The Report says when a location is still present.',
          'Only metadata is removed. Anything visible in the picture (faces, street signs, number plates, a screen) is still there.',
          'HEIC, TIFF and AVIF photos cannot be cleaned here. Convert them to JPEG first, or view them with View and edit metadata.',
          'Your original file is not changed. The clean copy has "-clean" added to its name.',
        ] },
      inputs: [{ id: 'file', kind: 'file', accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp', label: 'Photo', hint: 'JPEG, PNG or WebP' }],
      options: [
        { id: 'scope', label: 'Remove', kind: 'select', default: 'all', help: 'Everything is the safe choice for sharing. Choosing lets you keep, for example, the date and copyright while removing the location.', choices: [{ value: 'all', label: 'Everything' }, { value: 'choose', label: 'Only what I choose' }] },
        ...Object.entries(TAG_GROUPS).map(([id, g]) => ({ id: `g_${id}`, label: g.label, kind: 'toggle' as const, default: id === 'gps', showIf: (o: Record<string, any>) => o.scope === 'choose' })),
        { id: 'xmp', label: 'XMP', kind: 'toggle' as const, default: false, showIf: (o: Record<string, any>) => o.scope === 'choose', help: 'XMP often repeats the location, dates and author, and holds editing history.' },
        { id: 'iptc', label: 'IPTC and Photoshop data', kind: 'toggle' as const, default: false, showIf: (o: Record<string, any>) => o.scope === 'choose', help: 'IPTC is the caption, keyword, credit and contact information used by news agencies and photo libraries.' },
        { id: 'comments', label: 'Comments and text chunks', kind: 'toggle' as const, default: false, showIf: (o: Record<string, any>) => o.scope === 'choose', help: 'Free text stored in the file, such as a JPEG comment or the text entries of a PNG. Programs often write their name or settings here.' },
        { id: 'icc', label: 'Also remove the colour profile', kind: 'toggle', default: false, help: 'Off keeps colours exactly as they were. A profile can name the device or software that made it.' },
        { id: 'trailing', label: 'Remove data after the image end', kind: 'toggle', default: true, help: 'Embedded previews, motion-photo video and anything appended to the file. These can carry their own metadata.' },
      ],
      run: async (ctx) => {
        const f = oneFile(ctx);
        const bytes = new Uint8Array(await f.arrayBuffer());
        const format = detectFormat(bytes);
        if (!format) throw new Error('Only JPEG, PNG and WebP images can be cleaned here.');
        const o = ctx.opt;
        const all = o.scope !== 'choose';
        const groups = Object.keys(TAG_GROUPS).filter((g) => o[`g_${g}`]);
        const policy: CleanPolicy = all ? { exif: 'strip', icc: !!o.icc, trailing: o.trailing !== false }
          : { exif: dropGroups(groups), xmp: !!o.xmp, iptc: !!o.iptc, comments: !!o.comments, vendor: false, icc: !!o.icc, trailing: o.trailing !== false };
        const before = await readMetadata(bytes);
        const res = cleanImage(bytes, policy);
        const afterSeg = await readMetadata(res.bytes);
        const beforeTags = real(flattenTags(before)), afterTags = real(flattenTags(afterSeg));
        const removedTags = tagDiff(beforeTags, afterTags);
        const rep = removalReport(before);
        const freed = res.removed.reduce((a, b) => a + b.bytes, 0);
        const left = afterTags.filter((t) => t.group !== GROUPS.icc);
        const hadIcc = res.kept.some((b) => b.kind === 'icc'), droppedIcc = res.removed.some((b) => b.kind === 'icc');
        const rows: KvRow[] = [
          { label: 'Removed', value: res.removed.length ? `${res.removed.length} block${res.removed.length === 1 ? '' : 's'}, ${formatBytes(freed)}` : 'Nothing to remove', hint: res.removed.length ? `${removedTags.length} metadata tag${removedTags.length === 1 ? '' : 's'}` : 'This image had no metadata of the chosen kinds.' },
          { label: 'Picture data', value: 'Copied byte for byte, not re-encoded', hint: 'Quality, dimensions and compression are exactly as in the original' },
          { label: 'GPS location', value: !rep.location ? 'Was not present' : gpsOf(afterSeg) ? 'Still present (not chosen for removal)' : 'Removed' },
        ];
        if (rep.personal.length && all) rows.push({ label: 'Also removed', value: rep.personal.join(', ') });
        rows.push(
          { label: 'Orientation', value: res.orientationKept ? `Kept: ${ORIENTATIONS[res.orientationKept]}` : 'Normal', hint: res.orientationKept ? 'The only tag left, so the picture still displays the right way up' : undefined },
          { label: 'Colour profile', value: droppedIcc ? 'Removed' : hadIcc ? 'Kept, so colours are unchanged' : 'None embedded' },
          { label: 'Check of the clean copy', value: left.length === 0 ? 'No metadata found' : `${left.length} tag${left.length === 1 ? '' : 's'} remain${all ? (res.orientationKept ? ' (orientation and its required EXIF framing)' : '') : ' (not chosen for removal)'}` },
          { label: 'Size', value: `${formatBytes(f.size)} before, ${formatBytes(res.bytes.length)} after` },
        );
        const parts: { title: string; output: Output }[] = [
          { title: 'Clean image', output: { kind: 'image', blob: new Blob([res.bytes as BlobPart], { type: MIME[format] }), filename: rename(f.name, '-clean') } },
          { title: 'Report', output: { kind: 'kv', hero: true, rows } },
        ];
        if (res.removed.length) parts.push({ title: `Removed blocks (${res.removed.length})`, output: blockTable(res.removed, rename(f.name, '-removed-blocks', 'csv')) });
        if (removedTags.length) parts.push({ title: `Removed tags (${removedTags.length})`, output: { kind: 'table', filename: rename(f.name, '-removed-tags', 'csv'), columns: ['Group', 'Tag', 'Value'], rows: removedTags.map((t) => [t.group, t.tag, t.value]) } });
        parts.push({ title: 'Kept blocks', output: blockTable(res.kept, rename(f.name, '-kept-blocks', 'csv')) });
        return { kind: 'multi', parts };
      } },
  ],
});
