import { describe, expect, it } from 'vitest';
import type { MetadataTags } from 'mediabunny';
import { readTags, writeTags } from './_device';
import { TONE_FLAC, TONE_M4A, TONE_MP3, TONE_OGG } from './_fixtures';
import { EMPTY_FORM, familyOf, ffmpegTags, FIELDS, formFromProbeTags, formFromTags, formProblem, guessFromName, imageMime, nameFromTags, otherTags, tagsFromForm, type TagForm } from './_tags';
import tool from './audio-tags';

const form = (over: Partial<TagForm> = {}): TagForm => ({ ...EMPTY_FORM, ...over });
const blob = (b: Uint8Array) => new Blob([b as BlobPart]);
const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9), PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0);

describe('the tag form', () => {
  it('fills from the tags read out of a file', () => {
    const tags: MetadataTags = { title: 'Song', artist: 'Band', album: 'LP', albumArtist: 'Various', trackNumber: 3, tracksTotal: 12, discNumber: 1, genre: 'Jazz', comment: 'hi', date: new Date(Date.UTC(1999, 4, 20)), raw: { TCOM: 'Writer', TDRC: '1999-05-20' } };
    expect(formFromTags(tags, 'mp3')).toEqual({ title: 'Song', artist: 'Band', album: 'LP', albumArtist: 'Various', year: '1999-05-20', track: '3', trackTotal: '12', disc: '1', discTotal: '', genre: 'Jazz', composer: 'Writer', comment: 'hi' });
    expect(formFromTags({ date: new Date(Date.UTC(2001, 0, 1)), raw: { DATE: '2001' } }, 'flac').year).toBe('2001');            // a bare year stays a bare year
    expect(formFromTags({ date: new Date(Date.UTC(2001, 0, 1)) }, 'mp4').year).toBe('2001');
    expect(formFromTags({ raw: { composer: 'lower case key' } }, 'ogg').composer).toBe('lower case key');
    expect(formFromTags({}, 'mp3')).toEqual(EMPTY_FORM);
    expect([familyOf('mp3'), familyOf('mp4'), familyOf('mov'), familyOf('flac'), familyOf('ogg'), familyOf('wav')]).toEqual(['id3', 'mp4', 'mp4', 'vorbis', 'vorbis', 'other']);
    expect(FIELDS.map((f) => f.id).sort()).toEqual(Object.keys(EMPTY_FORM).sort());
  });
  it('checks the year and the numbers before saving', () => {
    expect(formProblem(form({ year: '1999', track: '3', trackTotal: '12' }))).toBe('');
    expect(formProblem(form({ year: '99' }))).toMatch(/four digits/); expect(formProblem(form({ year: '1999-13-40' }))).toMatch(/does not exist/); expect(formProblem(form({ year: '1999-05' }))).toBe('');
    expect(formProblem(form({ track: 'three' }))).toBe('Track must be a whole number.'); expect(formProblem(form({ track: '13', trackTotal: '12' }))).toMatch(/higher than the number of tracks/);
    expect(formProblem(form({ disc: '3', discTotal: '2' }))).toMatch(/number of discs/);
    expect(() => tagsFromForm(form({ year: 'x' }), {}, 'mp3')).toThrow(/four digits/);
  });
  it('builds the tags to write: changed fields, removed fields, and everything else carried over', () => {
    const original: MetadataTags = { title: 'Old', artist: 'Old artist', lyrics: 'la la', images: [{ data: JPEG, mimeType: 'image/jpeg', kind: 'coverFront' }],
      raw: { TIT2: 'Old', TPE1: 'Old artist', TCOM: 'Old writer', TDRC: '1990', TSSE: 'Lavf', TXXX: { REPLAYGAIN_TRACK_GAIN: '-6 dB' } } };
    const out = tagsFromForm(form({ title: ' New ', year: '2005', track: '2', composer: 'New writer' }), original, 'mp3');
    expect(out.title).toBe('New'); expect(out.artist).toBeUndefined();                                // emptied: removed, not written blank
    expect(out.trackNumber).toBe(2); expect(out.tracksTotal).toBeUndefined(); expect(out.date).toBeUndefined();
    expect(out.raw).toEqual({ TSSE: 'Lavf', TXXX: { REPLAYGAIN_TRACK_GAIN: '-6 dB' }, TDRC: '2005', TCOM: 'New writer' });   // owned keys dropped, the rest kept
    expect(out.lyrics).toBe('la la'); expect(out.images).toEqual(original.images); expect(out.creationTime).toBeNull();
    expect(tagsFromForm(form({ year: '2005-06-07' }), {}, 'mp4').date?.toISOString()).toBe('2005-06-07T00:00:00.000Z');
    expect(tagsFromForm(form({ year: '2005' }), {}, 'mp4').raw).toEqual({ '©day': '2005' });
    expect(tagsFromForm(form({ composer: 'X' }), { raw: { vendor: 'someone', title: 'lower' } }, 'flac').raw).toEqual({ COMPOSER: 'X' });
    expect(tagsFromForm(form({ title: 'T' }), { raw: { whatever: 'x' } }, 'wav').raw).toBeUndefined();                           // unknown tag system: only the plain fields
  });
  it('keeps, replaces or removes the cover', () => {
    const original: MetadataTags = { images: [{ data: JPEG, mimeType: 'image/jpeg', kind: 'coverFront' }, { data: PNG, mimeType: 'image/png', kind: 'coverBack' }] };
    expect(tagsFromForm(form(), original, 'mp3', { action: 'keep' }).images).toHaveLength(2);
    expect(tagsFromForm(form(), original, 'mp3', { action: 'remove' }).images).toEqual([original.images![1]]);                   // the back cover is not what "Remove" is about
    expect(tagsFromForm(form(), {}, 'mp3', { action: 'remove' }).images).toBeUndefined();
    const swapped = tagsFromForm(form(), original, 'mp3', { action: 'replace', data: PNG, mimeType: 'image/png', name: 'new.png' }).images!;
    expect(swapped.map((i) => [i.kind, i.mimeType])).toEqual([['coverFront', 'image/png'], ['coverBack', 'image/png']]); expect(swapped[0].name).toBe('new.png');
    expect([imageMime(JPEG), imageMime(PNG), imageMime(Uint8Array.of(0x47, 0x49, 0x46, 0x38))]).toEqual(['image/jpeg', 'image/png', null]);
  });
  it('speaks ffmpeg for the backend, and reads ffprobe back', () => {
    expect(ffmpegTags(form({ title: 'T', track: '3', trackTotal: '12', disc: '1', albumArtist: 'VA', year: '1999' }))).toEqual({ title: 'T', artist: '', album: '', album_artist: 'VA', date: '1999', track: '3/12', disc: '1', genre: '', composer: '', comment: '' });
    expect(ffmpegTags(form({ trackTotal: '12' })).track).toBe('');                                    // a total without a number means nothing
    expect(formFromProbeTags({ TITLE: 'T', artist: 'A', track: '03/12', DISCNUMBER: '1', date: '1999-05-20T00:00:00Z', album_artist: 'VA', TRACKTOTAL: '9' }))
      .toMatchObject({ title: 'T', artist: 'A', track: '3', trackTotal: '12', disc: '1', year: '1999-05-20', albumArtist: 'VA' });
    expect(formFromProbeTags()).toEqual(EMPTY_FORM);
  });
  it('lists the tags it does not edit, guesses from file names and names files from tags', () => {
    expect(otherTags({ raw: { TIT2: 'x', TSSE: 'Lavf', TXXX: { A: 'b' }, PRIV: new Uint8Array(4), USLT: ['a', 'b'] } }, 'mp3')).toEqual([{ key: 'TSSE', value: 'Lavf' }, { key: 'TXXX', value: '{"A":"b"}' }, { key: 'PRIV', value: '4 bytes' }, { key: 'USLT', value: 'a; b' }]);
    expect(otherTags({ raw: { x: 'y' } }, 'wav')).toEqual([]);
    expect(guessFromName('03 - The Band - A Song.mp3')).toEqual({ track: '3', artist: 'The Band', title: 'A Song' });
    expect(guessFromName('The_Band - A Song - Live.flac')).toEqual({ artist: 'The Band', title: 'A Song - Live' });
    expect(guessFromName('07 Intro.m4a')).toEqual({ track: '7', title: 'Intro' }); expect(guessFromName('1999.mp3')).toEqual({ title: '1999' }); expect(guessFromName('recording.wav')).toEqual({ title: 'recording' });
    expect(nameFromTags(form({ artist: 'AC/DC', title: 'T.N.T.?' }), 'mp3')).toBe('ACDC - T.N.T..mp3');
    expect(nameFromTags(form({ title: 'Intro', track: '7' }), 'flac', 'track-title')).toBe('07 Intro.flac'); expect(nameFromTags(form(), 'ogg')).toBe('untitled.ogg');
  });
});

describe('tags written into real files on this device', () => {
  it('changes some fields, removes one, and keeps what it does not edit, in every supported format', async () => {
    for (const [name, bytes] of [['mp3', TONE_MP3()], ['m4a', TONE_M4A()], ['flac', TONE_FLAC()], ['ogg', TONE_OGG()]] as const) {
      const read = (await readTags(blob(bytes)))!;
      const f = formFromTags(read.tags, read.container);
      expect(f.title, name).toBe('Old title');
      const next = { ...f, title: 'New title', artist: '', album: 'Album', year: '1987', track: '4', trackTotal: '9', genre: 'Rock', composer: 'A. Writer' };
      const out = await writeTags(blob(bytes), tagsFromForm(next, read.tags, read.container, { action: 'replace', data: JPEG, mimeType: 'image/jpeg' }));
      const back = (await readTags(out))!;
      const again = formFromTags(back.tags, back.container);
      expect(again, name).toMatchObject({ title: 'New title', artist: '', album: 'Album', year: '1987', track: '4', trackTotal: '9', genre: 'Rock', composer: 'A. Writer' });
      expect(back.tags.images?.[0].mimeType, name).toBe('image/jpeg'); expect(back.tags.images?.[0].data.length, name).toBe(JPEG.length);
      if (name === 'mp3') expect(otherTags(back.tags, back.container).map((t) => t.key), name).toContain('TSSE');                // the encoder note the file came with is still there
      // Removing the cover and every field leaves a file with no title and no picture, and the same audio.
      const bare = (await readTags(await writeTags(out, tagsFromForm(EMPTY_FORM, back.tags, back.container, { action: 'remove' }))))!;
      expect(formFromTags(bare.tags, bare.container), name).toMatchObject({ title: '', album: '', year: '', track: '', composer: '' });
      expect(bare.tags.images ?? [], name).toEqual([]); expect(bare.codec, name).toBe(read.codec); expect(Math.abs(bare.duration - read.duration), name).toBeLessThan(0.12);
    }
  });
});

describe('Audio Tag Editor screen', () => {
  it('is a custom screen that explains every job it covers', () => {
    expect(tool.id).toBe('audio-tag-editor'); expect(tool.view).toBeTypeOf('function'); expect(tool.usesBackendWhenAvailable).toBe(true); expect(tool.needsBackend).toBeUndefined();
    expect(tool.aliases!.map((a) => a.id)).toEqual(['id3-tag-editor', 'cover-art-editor']);
    const text = JSON.stringify(tool.help);
    for (const word of ['cover', 'MP3', 'M4A', 'FLAC', 'Ogg', 'Save As', 'never re-encoded', 'Backend (ffmpeg)']) expect(text, word).toContain(word);
  });
});
