import { defineTool } from '~/core/types';

export default defineTool({
  id: 'audio-tag-editor', name: 'Audio Tag Editor', category: 'media', icon: 'Tags',
  description: 'Edit the title, artist, album, year, track, genre and cover art stored inside MP3, M4A, FLAC, Ogg and Opus files. Tags are rewritten on this device without re-encoding the audio; other formats go through the backend.',
  keywords: ['id3', 'tags', 'metadata', 'mp3 tag', 'cover art', 'album art', 'artist', 'album', 'vorbis comment', 'm4a tags', 'flac tags', 'tagger'],
  usesBackendWhenAvailable: true,
  help: {
    summary: 'Edits the information stored inside an audio file that players show next to it: title, artist, album, album artist, year, track and disc number, genre, composer, comment and the cover picture. Use it to fix files that show as "Unknown artist", to add missing cover art, or to tidy a music or podcast library.',
    steps: [
      'Press "Open an audio file" (or drop a file on the screen). The tags it has now fill the form and its cover art is shown.',
      'Change the fields. A field you empty is removed from the file. "Fill empty fields from the file name" reads names such as "03 - Artist - Title.mp3".',
      'To change the picture, press Replace under Cover art and choose a JPEG or PNG; Remove takes the picture out.',
      'Press Save (Ctrl or Cmd + S) to write the tags back, or Save As for a new file. The file is read back afterwards, so the form shows what is really in it.',
    ],
    notes: [
      'Tags are text and pictures stored beside the sound inside the file: ID3 tags in MP3, atoms in M4A, Vorbis comments in FLAC, Ogg and Opus.',
      'The audio is never re-encoded. On this device the sound is copied packet for packet into a new file with the new tags, so the quality is untouched and a long file takes about a second.',
      'Save writes back to the same file in the desktop app and in Chrome or Edge when the file was opened with the Open button. A file that was dropped on the screen, and any file in Firefox or Safari, cannot be written in place: Save then asks where to put the tagged copy or downloads it.',
      'Tags this editor does not show (lyrics, replay gain, sort names, encoder notes and so on) are kept as they are and listed under "Other tags in this file".',
      'Year takes a year (1999) or a full date (1999-05-20). A bare year is stored as a bare year.',
      'Cover art must be JPEG or PNG and under 10 MB. It is stored inside the file, so a very large picture makes every copy of the file larger; about 1000 pixels a side is plenty.',
      'Engine: "This device" handles MP3, M4A, FLAC, Ogg and Opus and uploads nothing. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine; it is used for WAV, AIFF, WMA and MKA, and for any file this device cannot read. Through the backend, cover art can be written into MP3, M4A and FLAC only, and other tags are kept only as far as ffmpeg carries them over.',
      'MP3 tags are written as ID3v2. Very old players that read only ID3v1 see nothing unless the file is saved through the backend, which writes both.',
      'One file at a time. There is no undo after Save; keep a copy of files you care about, or use Save As.',
    ],
  },
  view: () => import('./_TagEditorView'),
  savesState: true,
  aliases: [
    { id: 'id3-tag-editor', name: 'ID3 tag editor', keywords: ['mp3 tags', 'id3v2', 'mp3 metadata', 'artist', 'album'] },
    { id: 'cover-art-editor', name: 'Add or change cover art', keywords: ['album art', 'artwork', 'embed cover', 'mp3 cover', 'thumbnail'] },
  ],
});
