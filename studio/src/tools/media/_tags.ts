/** The audio tag editor's form and how it maps onto the tags inside MP3 (ID3), M4A, FLAC and Ogg files. Pure. */
import type { MetadataTags } from 'mediabunny';

export interface TagForm {
  title: string; artist: string; album: string; albumArtist: string;
  /** A year ("1999") or a full date ("1999-05-20"). */
  year: string;
  track: string; trackTotal: string; disc: string; discTotal: string;
  genre: string; composer: string; comment: string;
}
export const EMPTY_FORM: TagForm = { title: '', artist: '', album: '', albumArtist: '', year: '', track: '', trackTotal: '', disc: '', discTotal: '', genre: '', composer: '', comment: '' };
export const FIELDS: { id: keyof TagForm; label: string; wide?: boolean; numeric?: boolean; placeholder?: string }[] = [
  { id: 'title', label: 'Title', wide: true }, { id: 'artist', label: 'Artist', wide: true }, { id: 'album', label: 'Album', wide: true }, { id: 'albumArtist', label: 'Album artist', wide: true },
  { id: 'year', label: 'Year', placeholder: '1999 or 1999-05-20' }, { id: 'genre', label: 'Genre' },
  { id: 'track', label: 'Track', numeric: true }, { id: 'trackTotal', label: 'of', numeric: true }, { id: 'disc', label: 'Disc', numeric: true }, { id: 'discTotal', label: 'of', numeric: true },
  { id: 'composer', label: 'Composer', wide: true }, { id: 'comment', label: 'Comment', wide: true },
];

export type TagFamily = 'id3' | 'mp4' | 'vorbis' | 'other';
/** Which tag system a container (as the device engine names it) uses. */
export const familyOf = (container: string): TagFamily => (container === 'mp3' || container === 'adts' ? 'id3' : container === 'mp4' || container === 'mov' ? 'mp4' : container === 'flac' || container === 'ogg' ? 'vorbis' : 'other');

/** The raw keys behind each form field, per tag system. Removing a field means removing all of these. */
const RAW: Record<Exclude<TagFamily, 'other'>, Record<string, string[]>> = {
  id3: { title: ['TIT2'], artist: ['TPE1'], album: ['TALB'], albumArtist: ['TPE2'], year: ['TDRC', 'TYER', 'TDAT', 'TIME'], track: ['TRCK'], disc: ['TPOS'], genre: ['TCON'], composer: ['TCOM'], comment: ['COMM'], cover: ['APIC'] },
  mp4: { title: ['©nam'], artist: ['©ART'], album: ['©alb'], albumArtist: ['aART'], year: ['©day'], track: ['trkn'], disc: ['disk'], genre: ['©gen', 'gnre'], composer: ['©wrt'], comment: ['©cmt'], cover: ['covr'] },
  vorbis: { title: ['TITLE'], artist: ['ARTIST'], album: ['ALBUM'], albumArtist: ['ALBUMARTIST', 'ALBUM ARTIST'], year: ['DATE', 'YEAR'], track: ['TRACKNUMBER', 'TRACKTOTAL', 'TOTALTRACKS'], disc: ['DISCNUMBER', 'DISCTOTAL', 'TOTALDISCS'],
    genre: ['GENRE'], composer: ['COMPOSER'], comment: ['COMMENT', 'DESCRIPTION'], cover: ['METADATA_BLOCK_PICTURE', 'COVERART', 'COVERARTMIME'] },
};
const COMPOSER_KEY: Record<Exclude<TagFamily, 'other'>, string> = { id3: 'TCOM', mp4: '©wrt', vorbis: 'COMPOSER' };
const YEAR_KEY: Record<Exclude<TagFamily, 'other'>, string> = { id3: 'TDRC', mp4: '©day', vorbis: 'DATE' };

const text = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : '');
const rawGet = (raw: MetadataTags['raw'], key: string): string => {
  if (!raw) return '';
  const hit = Object.keys(raw).find((k) => k.toLowerCase() === key.toLowerCase());
  return hit ? text(raw[hit]) : '';
};
const pad = (n: number) => String(n).padStart(2, '0');

/** Fill the form from what was read out of a file. */
export function formFromTags(tags: MetadataTags, container: string): TagForm {
  const fam = familyOf(container);
  // Show the date as it is stored when that is a bare year; otherwise year-month-day.
  const stored = fam === 'other' ? '' : RAW[fam].year.map((k) => rawGet(tags.raw, k)).find(Boolean) ?? '';
  const d = tags.date;
  const year = /^\d{4}$/.test(stored.trim()) ? stored.trim() : d && !isNaN(d.getTime())
    ? (d.getUTCMonth() === 0 && d.getUTCDate() === 1 ? String(d.getUTCFullYear()) : `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`) : stored.slice(0, 10);
  const n = (v: number | undefined) => (v && v > 0 ? String(v) : '');
  return { title: tags.title ?? '', artist: tags.artist ?? '', album: tags.album ?? '', albumArtist: tags.albumArtist ?? '', year,
    track: n(tags.trackNumber), trackTotal: n(tags.tracksTotal), disc: n(tags.discNumber), discTotal: n(tags.discsTotal), genre: tags.genre ?? '',
    composer: fam === 'other' ? '' : rawGet(tags.raw, COMPOSER_KEY[fam]), comment: tags.comment ?? '' };
}

/** Check the form. Returns the first problem, or '' when it can be saved. */
export function formProblem(f: TagForm): string {
  const y = f.year.trim();
  if (y && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(y)) return 'Year must be four digits (1999), optionally followed by a month and day (1999-05-20).';
  if (y.length > 4) { const d = new Date(`${y.length === 7 ? `${y}-01` : y}T00:00:00Z`); if (isNaN(d.getTime())) return 'That date does not exist.'; }
  for (const [label, v] of [['Track', f.track], ['Track total', f.trackTotal], ['Disc', f.disc], ['Disc total', f.discTotal]] as const) {
    if (v.trim() && !/^\d{1,4}$/.test(v.trim())) return `${label} must be a whole number.`;
  }
  if (f.trackTotal.trim() && f.track.trim() && Number(f.track) > Number(f.trackTotal)) return 'The track number is higher than the number of tracks.';
  if (f.discTotal.trim() && f.disc.trim() && Number(f.disc) > Number(f.discTotal)) return 'The disc number is higher than the number of discs.';
  return '';
}

export type CoverChange = { action: 'keep' } | { action: 'remove' } | { action: 'replace'; data: Uint8Array; mimeType: string; name?: string };

/**
 * The tags to write: the form's values, the chosen cover, and every other tag the file already had (replay gain,
 * lyrics, sort names and so on) carried over untouched. An emptied field is removed from the file, not written blank.
 */
export function tagsFromForm(form: TagForm, original: MetadataTags, container: string, cover: CoverChange = { action: 'keep' }): MetadataTags {
  const problem = formProblem(form);
  if (problem) throw new Error(problem);
  const fam = familyOf(container);
  const t = (s: string) => s.trim();
  const num = (s: string) => (t(s) ? Number(t(s)) : undefined);
  const out: MetadataTags = { creationTime: null };
  // Keep what we do not edit (lyrics, description) and the raw tags, minus the ones this form owns.
  if (original.lyrics) out.lyrics = original.lyrics;
  if (original.description) out.description = original.description;
  const raw: NonNullable<MetadataTags['raw']> = {};
  if (fam !== 'other' && original.raw) {
    const owned = new Set(Object.values(RAW[fam]).flat().map((k) => k.toLowerCase()));
    for (const [k, v] of Object.entries(original.raw)) if (!owned.has(k.toLowerCase()) && k.toLowerCase() !== 'vendor') raw[k] = v;
  }
  const set = <K extends keyof MetadataTags>(key: K, value: MetadataTags[K] | undefined | '') => { if (value !== undefined && value !== '') out[key] = value as MetadataTags[K]; };
  set('title', t(form.title)); set('artist', t(form.artist)); set('album', t(form.album)); set('albumArtist', t(form.albumArtist)); set('genre', t(form.genre)); set('comment', t(form.comment));
  set('trackNumber', num(form.track)); set('tracksTotal', num(form.trackTotal)); set('discNumber', num(form.disc)); set('discsTotal', num(form.discTotal));
  const y = t(form.year);
  if (y) {
    // A bare year is stored as a bare year, not as the first of January.
    if (fam !== 'other' && y.length === 4) raw[YEAR_KEY[fam]] = y;
    else out.date = new Date(`${y.length === 7 ? `${y}-01` : y.length === 4 ? `${y}-01-01` : y}T00:00:00Z`);
  }
  if (fam !== 'other' && t(form.composer)) raw[COMPOSER_KEY[fam]] = t(form.composer);
  if (cover.action === 'keep') { if (original.images?.length) out.images = original.images; }
  else if (cover.action === 'replace') out.images = [{ data: cover.data, mimeType: cover.mimeType, kind: 'coverFront', ...(cover.name ? { name: cover.name } : {}) }, ...(original.images ?? []).filter((i) => i.kind !== 'coverFront' && i.kind !== 'unknown')];
  else { const rest = (original.images ?? []).filter((i) => i.kind === 'coverBack'); if (rest.length) out.images = rest; }
  if (Object.keys(raw).length) out.raw = raw;
  return out;
}

/** The same form as ffmpeg `-metadata` names, for the backend. Empty strings remove a tag. */
export function ffmpegTags(form: TagForm): Record<string, string> {
  const t = (s: string) => s.trim();
  const pair = (a: string, b: string) => (t(a) ? (t(b) ? `${t(a)}/${t(b)}` : t(a)) : '');
  return { title: t(form.title), artist: t(form.artist), album: t(form.album), album_artist: t(form.albumArtist), date: t(form.year), track: pair(form.track, form.trackTotal), disc: pair(form.disc, form.discTotal),
    genre: t(form.genre), composer: t(form.composer), comment: t(form.comment) };
}

/** Fill a form from ffprobe's tag names (used when the device cannot read the file and the backend did). */
export function formFromProbeTags(tags: Record<string, string> = {}): TagForm {
  const get = (...names: string[]) => { for (const n of names) { const k = Object.keys(tags).find((x) => x.toLowerCase() === n); if (k && tags[k]) return String(tags[k]); } return ''; };
  const split = (v: string) => { const [a, b] = v.split('/'); return [(a ?? '').trim().replace(/^0+(?=\d)/, ''), (b ?? '').trim().replace(/^0+(?=\d)/, '')]; };
  const [track, trackTotal] = split(get('track', 'tracknumber')), [disc, discTotal] = split(get('disc', 'discnumber'));
  return { title: get('title'), artist: get('artist'), album: get('album'), albumArtist: get('album_artist', 'albumartist'), year: get('date', 'year').slice(0, 10), track, trackTotal: trackTotal || get('tracktotal', 'totaltracks'),
    disc, discTotal: discTotal || get('disctotal', 'totaldiscs'), genre: get('genre'), composer: get('composer'), comment: get('comment', 'description') };
}

/** Tags the file has that the form does not edit, for showing that they are kept. */
export function otherTags(original: MetadataTags, container: string): { key: string; value: string }[] {
  const fam = familyOf(container);
  if (fam === 'other' || !original.raw) return [];
  const owned = new Set(Object.values(RAW[fam]).flat().map((k) => k.toLowerCase()));
  return Object.entries(original.raw).filter(([k]) => !owned.has(k.toLowerCase())).map(([key, v]) => ({ key, value: typeof v === 'string' ? v : Array.isArray(v) ? (typeof v[0] === 'string' ? (v as string[]).join('; ') : `${v.length} binary values`) : v instanceof Uint8Array ? `${v.length} bytes` : v && typeof v === 'object' ? JSON.stringify(v).slice(0, 120) : '' }))
    .filter((r) => r.value);
}

/** Guess tags from a file name such as "03 - Artist - Title.mp3", "Artist - Title.flac" or "03 Title.m4a". Only the parts found are returned. */
export function guessFromName(name: string): Partial<TagForm> {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const out: Partial<TagForm> = {};
  let rest = base;
  const lead = /^(\d{1,3})(?:\s*[-.)]\s*|\s+)(?=\S)/.exec(rest);
  if (lead && Number(lead[1]) > 0 && Number(lead[1]) < 200) { out.track = String(Number(lead[1])); rest = rest.slice(lead[0].length); }
  const parts = rest.split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) { out.artist = parts[0]; out.title = parts.slice(1).join(' - '); } else if (rest.trim()) out.title = rest.trim();
  return out;
}

/** "Artist - Title.ext" (or "03 Title.ext") from the tags, safe to use as a file name. */
export function nameFromTags(form: TagForm, ext: string, pattern: 'artist-title' | 'track-title' = 'artist-title'): string {
  const clean = (s: string) => s.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/^\.+/, '').slice(0, 120);
  const title = clean(form.title) || 'untitled';
  const stem = pattern === 'track-title' && form.track.trim() ? `${form.track.trim().padStart(2, '0')} ${title}` : clean(form.artist) ? `${clean(form.artist)} - ${title}` : title;
  return ext ? `${stem}.${ext}` : stem;
}

/** Genres offered as suggestions (any text is accepted). */
export const GENRES = ['Acoustic', 'Alternative', 'Ambient', 'Audiobook', 'Blues', 'Children\'s', 'Classical', 'Country', 'Dance', 'Disco', 'Electronic', 'Folk', 'Funk', 'Gospel', 'Hip-Hop', 'House', 'Indie', 'Instrumental', 'Jazz', 'Latin', 'Metal',
  'New Age', 'Podcast', 'Pop', 'Punk', 'R&B', 'Rap', 'Reggae', 'Rock', 'Soul', 'Soundtrack', 'Speech', 'Techno', 'Trance', 'World'];

/** Work out a picture's type from its first bytes; cover art must be JPEG or PNG to show everywhere. */
export function imageMime(bytes: Uint8Array): string | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  return null;
}
