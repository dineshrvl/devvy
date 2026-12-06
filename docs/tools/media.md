# Audio & Video

7 screens, 35 tools. [Back to the index](README.md)

- [Audio Analyser](#audio-analyser)
- [Audio Cutter](#audio-cutter)
- [Audio Editor](#audio-editor)
- [Recorders](#recorders)
- [Sound Generators](#sound-generators)
- [Video Tools](#video-tools)
- [Video Trim & Crop](#video-trim-crop)

## Audio Analyser

Inspect an audio file (codec, tags, cover art, levels and EBU R128 loudness) and draw its waveform or spectrogram as an image.

### Inspector

Search name: `audio-inspector` · runs on the device · updates as you type

Reports what is inside an audio file: length, channels, sample rate, peak and average level, clipping, loudness, and (with the backend) codec, bitrate, tags and cover art. Use it to check a file before publishing it or to find out why it sounds wrong.

1. Add an audio file. It is analysed straight away.
2. Read the Summary tab for the basics and the Loudness tab for how loud it will sound next to other material.
3. With the backend running, look at Tags, Cover art, Streams and Raw ffprobe for what is stored in the file.

- Terms: sample rate is how many measurements of the sound are stored per second. Peak is the highest point of the wave and RMS is its average level, both in dBFS (decibels below the loudest level a file can hold, so 0 is the maximum). LUFS measures how loud the file sounds over its whole length; most streaming services play at about -14 LUFS. True peak (dBTP) includes peaks between samples. DC offset is a constant shift of the wave away from zero, usually from faulty equipment.
- Clipped samples counts samples at or above 99.9% of full scale. More than a handful usually means audible distortion.
- With the backend running: the file is also uploaded to the Devvy backend, where ffprobe reads the codec, bitrate, container, bit depth, tags, chapters and cover art, and ffmpeg takes the loudness reading (EBU R128). It also covers files this device cannot play, although the sample-level rows (peaks, clipping, DC offset) are then left out.
- With the backend offline: everything is measured on this device and nothing is uploaded. You still get duration, levels, clipping and loudness (measured to the same ITU-R BS.1770 standard, usually within a few tenths of the backend figure), but no codec, true bitrate, tags or cover art; a note says so. The sample rate shown is the one this device decoded at, which can differ from the rate stored in the file, except for WAV files where it is read from the header. A file this device cannot play cannot be inspected at all.
- Average bitrate is the file size divided by the duration, so it includes cover art and tags. The Bitrate row from the backend is the audio stream itself.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

### Waveform image

Search name: `audio-waveform` · runs on the device · updates as you type

Draws the waveform of an audio file (the picture of its loudness over time) as a PNG image. Use it for podcast artwork, video thumbnails, documentation, or to see at a glance where a recording is loud, quiet or silent.

- The whole file is drawn across the full width, so a long file shows as a dense band; use a wider image for more detail.
- With a transparent background the PNG can be placed over any colour or picture.
- Pixel density multiplies the image size, capped at 12,000 x 8,000 pixels. The time labels do not grow with it.
- The file is decoded by this device, so it must be a format this device can play. Very long files need a lot of memory.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Image size | One of: 800 x 240, 1200 x 300, 1600 x 400, 1920 x 1080 (HD), 3000 x 600, 3840 x 2160 (4K), Custom | 1200 x 300 |
| Width | Number, from 64 to 8000 (px) | 1600 px |
| Height | Number, from 64 to 4000 (px) | 500 px |
| Pixel density | Multiplies the image size. 2x of 1200 x 300 gives a 2400 x 600 image that looks sharp on high-resolution screens. The result is capped at 12,000 x 8,000 pixels. One of: 1x, 2x (sharper), 3x | 1x |
| Style | True waveform shows the real positive and negative swings. Mirrored envelope draws the loudness symmetrically above and below the centre line. Bars draws the same as separated rounded bars, the look used on podcast and music players. One of: True waveform, Mirrored envelope, Bars | True waveform |
| Wave colour | Colour | #10b981 |
| Transparent background | On or off | Off |
| Background | Colour | #0f1115 |
| One row per channel | Off mixes all channels into one wave. On draws left and right (or more) as separate rows. On or off | Off |
| Time axis | On or off | On |

### Spectrogram image

Search name: `audio-spectrogram` · runs on the device · updates as you type

Draws a spectrogram: a picture with time running left to right, pitch (frequency) running bottom to top, and colour showing how strong each frequency is at each moment. Use it to find hum, hiss and clicks, to see whether a file really contains high frequencies, or to study speech and music.

1. Add an audio file.
2. Pick a frequency scale: logarithmic for music, mel for speech, linear to look at the top of the range.
3. Adjust Window size if notes look smeared (go larger) or fast events look blurred (go smaller).

- All channels are mixed to mono before analysis.
- Frequencies above half the sample rate cannot exist in a file, so that is the highest the picture goes.
- A sharp horizontal cut-off with nothing above it (often near 16 kHz) is a sign the audio was once a low-bitrate MP3 or similar, even if the file is now WAV or FLAC.
- With axes on, the scale on the left is in Hz (k means thousands) and the legend on the right gives the level in dB below full scale.
- The file is decoded by this device, so it must be a format this device can play. Very long files need a lot of memory.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Image size | One of: 800 x 240, 1200 x 300, 1600 x 400, 1920 x 1080 (HD), 3000 x 600, 3840 x 2160 (4K), Custom | 1200 x 300 |
| Width | Number, from 64 to 8000 (px) | 1600 px |
| Height | Number, from 64 to 4000 (px) | 500 px |
| Pixel density | Multiplies the image size. 2x of 1200 x 300 gives a 2400 x 600 image that looks sharp on high-resolution screens. The result is capped at 12,000 x 8,000 pixels. One of: 1x, 2x (sharper), 3x | 1x |
| Frequency scale | Mel follows how pitch is heard and is the usual choice for speech; logarithmic shows musical octaves evenly; linear shows harmonics evenly. One of: Logarithmic (musical), Mel (perceptual), Linear | Logarithmic (musical) |
| Colour map | One of: Magma, Inferno, Viridis, Heat, Greyscale, Greyscale, dark on white (print) | Magma |
| Window size | Larger windows separate pitches better; smaller windows show timing better. One of: 256 samples, 512 samples, 1,024 samples, 2,048 samples, 4,096 samples, 8,192 samples, 16,384 samples | 2,048 samples |
| Window shape | How each slice of audio is faded at its edges before analysis. Hann suits almost everything. Blackman-Harris hides smearing around loud tones at the cost of slightly thicker lines. Rectangular is only useful for test signals. One of: Hann (general use), Hamming, Blackman-Harris (cleanest, widest), Rectangular | Hann (general use) |
| Lowest frequency | 0 starts at the bottom (20 Hz on the logarithmic scale). Number, from 0 to 20000 (Hz) | 0 Hz |
| Highest frequency | 0 shows everything up to half the sample rate. Number, from 0 to 96000 (Hz) | 0 Hz |
| Dynamic range | How far below full level the colour scale reaches. Lower values hide quiet detail and noise; higher values show it. Slider from 40 to 140  dB | 90  dB |
| Axes and level legend | On or off | On |

## Audio Cutter

Trim, fade, strip silence and join audio on a waveform: drag the handles, play the selection, zoom in for exact cuts. Editing happens on this device; save as WAV, MP3, M4A, Opus, OGG or FLAC.

An audio editor built around a picture of the sound (the waveform). It has four tabs: Trim keeps or removes a part of a file, Fade adds a gradual start and end, Silence removes pauses, and Join puts several files together. Editing happens on this device; you choose the file format when you export.

1. Drop an audio file on the screen (or the sound of a video file), then pick a tab.
2. Trim audio: drag the two handles, or drag across the wave, to select a part. Type exact times in Start, End and Length if needed. Choose "Keep it" to save only the selection, or "Cut it out" to remove it and keep the rest.
3. Fade in / out: drag the left handle to where the fade-in should end and the right handle to where the fade-out should begin, or type the lengths in seconds. The line over the wave shows the level; Play lets you hear it.
4. Remove silence: set how quiet counts as silence and how long a pause must last. The pauses that will be cut are shaded on the top wave; the bottom wave is the result.
5. Join audio files: add two or more files, drag them (or use the arrows) into order, and optionally set silence between them or a crossfade, where each file fades into the next.
6. Choose a format under Save as and press Export, then Download.

- When keeping a selection, "Soften the cut edges" adds a very short fade (5 ms by default) at each end so the cut does not click. Set it to 0 for an exact cut, for example when making a loop.
- Remove silence: "Quieter than" is a level in dB below full scale; -40 dB suits most speech, and a noisy recording needs a higher value such as -30. "Leave around cuts" keeps a little of each pause so speech does not sound clipped. If everything is quieter than the level, there is nothing left and a message says so.
- Join: files with different sample rates or channel counts are converted to match the first file. Silence between and Crossfade cannot be used together; setting one clears the other. A crossfade is never longer than half of either file it joins. The joined file is named "joined".
- Switching between Trim, Fade and Silence keeps the same file but does not carry the edit over. To trim and then fade, export the trim and open that file again.
- Saving: WAV is written on this device. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg), so the edited audio is uploaded to it; the quality is the same edit, only the file format differs. If the backend is offline you still get the result, as a 16-bit WAV with a note, and can convert it later.
- Files are decoded by this device, so the format must be one it can play, and the whole file is held in memory uncompressed. Very long recordings (over an hour or so) can be slow or fail.
- There is no undo. Your original file is never changed; every export is a new file.

Also found by searching for: Trim audio (`audio-trimmer`), Fade in / out (`audio-fade`), Remove silence (`remove-silence`), Join audio files (`audio-joiner`).

## Audio Editor

Change volume, normalise loudness, reverse, change speed, pitch and tempo, and convert audio. Results can be saved as WAV, MP3, M4A, Opus, OGG or FLAC.

### Volume

Search name: `audio-volume` · runs on the device · updates as you type

Makes a whole audio file louder or quieter by a fixed number of decibels (dB, the unit for sound level). Use it when a recording is too quiet or too loud throughout.

1. Add an audio file.
2. Set Change: positive values make it louder, negative values quieter.
3. Check the Levels tab: it shows the change that was applied and the loudest peak before and after.

Example:

```
in:  A file whose loudest peak is -3.0 dB, Change +6 dB, "Stop before it clips" on
out: Applied change 3.0 dB, Peak after -0.0 dB
```

The boost is cut back so the loudest peak ends at 99.9% of full scale.

- Clipping is what happens when a sound is pushed past the loudest level a file can hold: the tops of the wave are cut flat and it sounds distorted. With "Stop before it clips" off, the Levels tab tells you if this happened.
- The same change is applied to every moment of the file. To match a loudness standard, use Normalise instead.
- The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg) from a full-precision copy, which takes a little longer because the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so; start the backend and run again for the format you chose.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Change | +6 dB doubles the level, -6 dB halves it. Slider from -30 to 30 dB | 6 dB |
| Stop before it clips | Reduces the boost so the loudest peak stays just under full scale. On or off | On |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Normalise

Search name: `normalize-audio` · runs on the device · press Run

Brings a file to a standard loudness so it plays at the same level as other material, or raises it until its loudest peak reaches a chosen level. Use it before publishing music or a podcast, or to even out files recorded at different levels.

1. Add an audio file.
2. Choose a Method. For Loudness, pick the service you are publishing to, or Custom to enter your own target.
3. Press Run.
4. Read the Loudness or Levels tab to see the measurements before and after.

- LUFS is the unit for how loud something sounds over time (closer to 0 is louder). EBU R128 is the broadcast standard that defines how it is measured. True peak (dBTP) is the highest point of the wave, including between samples. Loudness range (LU) is the difference between the quiet and loud parts.
- Loudness method with the backend running: the file is uploaded to the Devvy backend and processed by ffmpeg loudnorm in two passes. If a single volume change would push peaks past the limit, it adjusts the level over time so the target is still reached. Any file ffmpeg can read works.
- Loudness method with the backend offline: this device measures to the same standard (ITU-R BS.1770) and applies one volume change to the whole file. If that would push the peak past the limit the change is held back, so the result is quieter than the target; a note tells you by how much. The file must be one this device can play. Measuring a long file takes longer here than on the backend.
- Loudest peak and Average level always run on this device and never push the peak past full scale.
- With "Keep the original dynamics" off, the backend always adjusts the level over time, which can change the balance between quiet and loud passages. This switch has no effect when the backend is offline.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg) from a full-precision copy, which takes a little longer because the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so; start the backend and run again for the format you chose.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Method | Loudness matches how loud the file sounds to a listener and is what streaming services use. Loudest peak raises the file until its highest point reaches the target. Average level uses the plain mathematical average (RMS) of the signal. One of: Loudness (EBU R128, LUFS), Loudest peak, Average level (RMS) | Loudness (EBU R128, LUFS) |
| Target | One of: Spotify (-14 LUFS, -1 dBTP), YouTube (-14 LUFS, -1 dBTP), Apple Music (-16 LUFS, -1 dBTP), Podcasts, Apple / Spotify (-16 LUFS, -1 dBTP), Amazon Music (-14 LUFS, -2 dBTP), TIDAL (-14 LUFS, -1 dBTP), Deezer (-15 LUFS, -1 dBTP), Broadcast, EBU R128 (-23 LUFS, -1 dBTP), Broadcast, ATSC A/85 (-24 LKFS, -2 dBTP), Audiobook, ACX (-20 LUFS, -3 dBTP), Custom | Spotify (-14 LUFS, -1 dBTP) |
| Integrated loudness | The loudness of the whole file. Closer to 0 is louder: -14 suits music streaming, -16 podcasts, -23 European broadcast. Slider from -40 to -6  LUFS | -16  LUFS |
| True peak limit | The highest level the wave may reach between samples. -1 dBTP leaves room for MP3 and AAC encoding, which can raise peaks slightly. Slider from -9 to 0  dBTP | -1  dBTP |
| Keep the original dynamics | Applies one steady gain when the peaks allow it. If the target cannot be reached without clipping, loudnorm adjusts the level over time instead. On or off | On |
| Target level | For average level, around -18 to -14 dBFS suits speech and music. The peak is never pushed past full scale. Slider from -30 to 0  dBFS | -1  dBFS |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Reverse

Search name: `reverse-audio` · runs on the device · updates as you type

Plays an audio file backwards, from the last sample to the first. Used for sound effects and for checking recordings for reversed speech.

- The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg) from a full-precision copy, which takes a little longer because the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so; start the backend and run again for the format you chose.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Stereo to mono

Search name: `stereo-to-mono` · runs on the device · updates as you type

Turns a stereo file (separate left and right channels) into mono (one channel). Use it for voice recordings, for a file where only one side has sound, or to halve the size of a WAV.

- "Both channels, mixed" averages left and right. Sounds that are opposite in the two channels cancel out and can become quieter or vanish; if that happens, choose one channel instead.
- Files with more than two channels: the mix uses every channel, "Left" takes the first and "Right" the second.
- The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg) from a full-precision copy, which takes a little longer because the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so; start the backend and run again for the format you chose.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Use | One of: Both channels, mixed, Left channel only, Right channel only | Both channels, mixed |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Speed (tape style)

Search name: `audio-speed` · runs on the device · updates as you type

Plays audio faster or slower the way a tape or record does: the pitch goes up when it is faster and down when it is slower. Use it for "sped up" and "slowed" versions of a song.

Example:

```
in:  A 60 second file, Speed 2x
out: A 30 second file; Details shows Pitch change +12.00 semitones
```

A semitone is one step on a piano keyboard; 12 semitones is one octave.

- To change speed without changing pitch use Tempo (keep pitch). To change pitch without changing length use Pitch (keep length).
- The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg) from a full-precision copy, which takes a little longer because the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so; start the backend and run again for the format you chose.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Speed | To change speed without changing pitch, use the Tempo mode. Slider from 0.25 to 4 x | 1.25 x |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Convert format

Search name: `audio-converter` · runs on the backend · press Run

Converts an audio file to MP3, M4A (AAC), Opus, OGG Vorbis, FLAC or WAV, and can pull the sound out of a video file. Use it when a device or app will not play the format you have, or to make a smaller file.

1. Add an audio or video file.
2. Choose the format under Save as, then a bitrate or quality for MP3, M4A, Opus and OGG, or a bit depth for WAV and FLAC.
3. Press Run.

- Bitrate is how much data is used for each second of sound, in kbps: higher sounds better and makes a larger file. 192 kbps MP3 is fine for most listening. VBR (variable bitrate) lets the encoder use more data on complex passages and less on simple ones.
- MP3, M4A, Opus and OGG are lossy: they discard detail to save space. Converting from one lossy format to another loses a little more each time, and converting a lossy file to FLAC or WAV does not bring the detail back.
- With the backend running: the file is uploaded to the Devvy backend and converted by ffmpeg. All six formats are available, any audio or video file ffmpeg can read is accepted, tags (title, artist and so on) are kept unless you remove them, and long files finish quickly.
- With the backend offline: the result is always a WAV, with a note saying so. It works only for files this device can play, tags are not carried over, and a video file may not open at all. The sample rate and channel choices still apply. If you chose WAV the chosen bit depth is used; otherwise the WAV is 16-bit.
- For a video with several soundtracks, use Extract audio on the Video Tools screen, which lets you pick the track.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka, video/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | MP3 |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |
| Sample rate | How many measurements of the sound are stored per second. 44,100 Hz is CD quality and 48,000 Hz is the video standard. Leave it alone unless something needs a particular rate. One of: Same as source, 22,050 Hz, 32,000 Hz, 44,100 Hz, 48,000 Hz, 88,200 Hz, 96,000 Hz | Same as source |
| Channels | One of: Same as source, Mono, Stereo | Same as source |
| Tags (title, artist, ...) | One of: Keep, Remove | Keep |

### Pitch (keep length)

Search name: `audio-pitch` · runs on the backend · press Run

Raises or lowers the pitch of audio without making it longer or shorter. Use it to move a song into a different key, or to correct a recording that plays slightly sharp or flat.

1. Add an audio or video file.
2. Set Shift in semitones (one semitone is one step on a piano keyboard) and, if needed, Fine tune.
3. Leave Process on "A 15 second preview" and press Run to hear the result.
4. When it sounds right, set Process to "The whole file" and press Run again.

- With the backend running: the file is uploaded and processed by the Rubber Band time-stretcher in ffmpeg, which keeps drums sharp and, with "Keep the character of voices" on, stops voices sounding unnaturally thin or deep. Any file ffmpeg can read works and the result is saved in the format you chose. If the ffmpeg on the machine was built without Rubber Band, a plainer method is used and the Details tab says so.
- With the backend offline: this device uses a simpler method (WSOLA). Voices change character as the pitch moves, large shifts can sound grainy or echoey, the Attacks and voice options are ignored, and a long file takes noticeably longer. The file must be one this device can play, and the result is saved as 16-bit WAV unless you chose WAV. A note in the result tells you this happened.
- Shifts of more than a few semitones sound less natural with either method.
- The preview is 15 seconds from "Preview starts at". The file name of a preview ends in -preview.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka, video/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Shift | 12 semitones is one octave. Slider from -12 to 12  semitones | 2  semitones |
| Fine tune | A cent is one hundredth of a semitone. Use it to correct a recording that is slightly out of tune. Slider from -100 to 100  cents | 0  cents |
| Keep the character of voices | Formant preservation: stops voices sounding like chipmunks or giants when the pitch moves. Needs the backend (Rubber Band). On or off | On |
| Attacks | How the start of each note or drum hit is treated. Crisp keeps hits sharp; Smooth avoids a stuttering sound on sustained material. Used by the backend only. One of: Crisp (drums, most music), Mixed, Smooth (pads, solo voice) | Crisp (drums, most music) |
| Process | Listen to a preview first, then switch to the whole file to export. One of: A 15 second preview, The whole file | A 15 second preview |
| Preview starts at | Number, from 0 (s) | 0 s |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | MP3 |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Tempo (keep pitch)

Search name: `audio-tempo` · runs on the backend · press Run

Makes audio faster or slower without changing its pitch. Use it to fit music to a different tempo, to slow a passage down for practice or transcription, or to shorten a spoken recording.

1. Add an audio or video file.
2. Set Tempo: 1.25x is a quarter faster, 0.5x is half speed.
3. Leave Process on "A 15 second preview" and press Run to hear the result.
4. When it sounds right, set Process to "The whole file" and press Run again.

Example:

```
in:  Tempo 1.25x, Original BPM 120
out: Details shows New tempo 150.0 BPM
```

BPM is beats per minute. The BPM field only adds this line to the result; it does not change the audio.

- With the backend running: the file is uploaded and processed by the Rubber Band time-stretcher in ffmpeg, which keeps drum hits sharp and sustained notes smooth. Any file ffmpeg can read works and the result is saved in the format you chose. If the ffmpeg on the machine was built without Rubber Band, a plainer method is used and the Details tab says so.
- With the backend offline: this device uses a simpler method (WSOLA). Drums can sound doubled and sustained notes can warble, more so the further the tempo is from 1x; the Attacks option is ignored and a long file takes noticeably longer. The file must be one this device can play, and the result is saved as 16-bit WAV unless you chose WAV. A note in the result tells you this happened.
- For the tape effect where pitch follows speed, use Speed (tape style).

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka, video/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Tempo | Slider from 0.25 to 4 x | 1.25 x |
| Original BPM (optional) | Enter the tempo of the source to see the new BPM in the result. Number, from 0 to 400 (BPM) | 0 BPM |
| Attacks | How the start of each note or drum hit is treated. Crisp keeps hits sharp; Smooth avoids a stuttering sound on sustained material. Used by the backend only. One of: Crisp (drums, most music), Mixed, Smooth (pads, solo voice) | Crisp (drums, most music) |
| Process | Listen to a preview first, then switch to the whole file to export. One of: A 15 second preview, The whole file | A 15 second preview |
| Preview starts at | Number, from 0 (s) | 0 s |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | MP3 |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

## Recorders

Record the screen (with system sound where the browser offers it, microphone and a webcam picture in the corner), a webcam or a microphone. Choose devices, count down, pause, trim, and save as recorded or as MP4, MP3 and more through the backend.

Three recorders on one screen. Screen records a display, a window or a browser tab, optionally with system sound, your microphone and your webcam in a corner. Webcam records the camera. Voice records the microphone. Afterwards you can trim the start and end and save in the format you need.

1. Pick Screen, Webcam or Voice at the top left and set the options below it (devices, countdown and so on).
2. Press Start. The browser or system asks for permission; for a screen recording, also choose what to share.
3. After the countdown, recording begins. Use Pause and Resume as needed, then Stop. For a screen recording the browser's own "Stop sharing" button also stops it.
4. Play the recording back. To drop the beginning or end, pause where it should start or stop and press "Start here" or "End here".
5. Choose a format under Save as and press Save.

- Screen recorder: system sound depends on the browser. Chrome and Edge can record the sound of a browser tab (tick the share-audio box in their dialog) and of the whole screen on Windows and ChromeOS. macOS, Firefox and Safari do not offer system sound to web pages; a notice appears when none is being captured. Screen capture is not available in mobile browsers or in the desktop app's built-in view; open Devvy in Chrome, Edge or Firefox on a computer.
- Screen recorder: "Webcam in the corner" draws your camera over the screen picture and is part of the saved video; it cannot be removed afterwards. Its position, size and shape can be changed while recording. The corner picture is shown mirrored.
- Webcam recorder: the preview is mirrored like a mirror by default, but the saved video is not. The camera uses the closest resolution it supports to the one you choose.
- Voice recorder: a live wave shows the level and its bar turns red when the sound is too loud. "Clean up speech" applies echo cancellation, noise suppression and automatic level; turn it off for music.
- Recording itself happens on this device and works without the backend. The file is in the format your browser records, usually WebM (MP4 or M4A in Safari). "As recorded" at full length saves that file untouched and is always available.
- Saving through the backend (MP4, smaller MP4, re-encoded WebM, GIF, MP3, M4A, Opus, FLAC, and any trimmed save except voice WAV) uploads the recording to the Devvy backend, where ffmpeg converts it. This takes extra time and, except for FLAC, re-compresses the recording, but MP4 and MP3 play on devices and apps that reject WebM. GIF has no sound and is 720 pixels wide at 12 frames per second.
- Trimming also needs the backend, except for a voice recording saved as WAV, which is decoded, trimmed and written on this device. There are two ways to trim. "As recorded, not re-encoded" has the backend copy the recorded video and sound as they are, so no quality is lost, but a video can only start on a keyframe: the kept part begins at the keyframe at or before your start point and can be up to a few seconds longer than you marked. For a voice recording the copy is accurate to a few hundredths of a second, and WebM audio is saved as an .opus file. The other formats (MP4, WebM, MP3 and so on) are re-encoded, which costs a little quality and gives a cut that is exact to the frame.
- With the backend offline, converting and trimming fail with a message. Save "As recorded" at full length, or WAV for a voice recording, and convert later.
- A recording is held in memory until you save it. Recording again, pressing Discard or closing the tab loses it. Long screen recordings are large: roughly 60 MB per minute.
- Your choices on this screen are remembered on this device.

Also found by searching for: Screen recorder (`screen-recorder`), Webcam recorder (`webcam-recorder`), Voice recorder (`voice-recorder`).

## Sound Generators

Make binaural beats, telephone dial tones and frequency sweeps on this device. Save as WAV, or as MP3, M4A, Opus, OGG or FLAC through the backend.

### Binaural beats

Search name: `binaural-beats` · runs on the device · updates as you type

Makes a stereo file with a steady tone in the left ear and a slightly higher tone in the right. Through headphones the brain hears the difference as a slow pulsing, called a binaural beat. People use these for relaxation, sleep and focus sessions.

1. Pick a beat from the list, or Custom to enter your own.
2. Set the base tone and the length.
3. Listen through headphones.

Example:

```
in:  Beat Alpha (10 Hz), base tone 200 Hz
out: Left ear 200 Hz, right ear 210 Hz, beat heard 10 Hz; file binaural-200hz-10hz.wav
```

- Headphones are required. Through speakers the two tones mix in the air and you hear an ordinary wobble instead.
- The mood descriptions on the beat list are the traditional labels for those brainwave bands. Evidence that listening changes mood or concentration is mixed; this is not a medical tool.
- The sound fades in and out over one second (less for files shorter than four seconds). Length is limited to 900 seconds (15 minutes).
- Low-bitrate MP3 and similar formats can blur the difference between the ears. Use WAV or FLAC, or a high bitrate.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg), which means the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so.

| Option | What it does | Default |
|---|---|---|
| Beat | One of: Delta, 2 Hz (deep sleep), Theta, 6 Hz (drowsy, meditative), Alpha, 10 Hz (relaxed), Beta, 20 Hz (alert), Gamma, 40 Hz (focused), Custom | Alpha, 10 Hz (relaxed) |
| Beat frequency | Number, from 0.5 to 100 (Hz) | 10 Hz |
| Base tone (left ear) | The pitch you hear. The right ear gets this plus the beat frequency. 100 to 400 Hz is the usual range. Number, from 40 to 1500 (Hz) | 200 Hz |
| Length | Number, from 1 to 900 (s) | 60 s |
| Volume | 100% is the loudest a file can hold. Start low: pure tones sound louder than music at the same setting. Slider from 1 to 100 % | 50 % |
| Sample rate | How many measurements of the sound are stored per second. A file can only hold tones up to half this number, so 44,100 Hz reaches 22,050 Hz, past the limit of human hearing. One of: 44,100 Hz, 48,000 Hz, 96,000 Hz | 44,100 Hz |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### DTMF dial tones

Search name: `dtmf-generator` · runs on the device · updates as you type

Makes the tones a telephone keypad sends when you press its keys. DTMF (dual-tone multi-frequency) plays two fixed pitches at once for each key, which is how phone systems recognise what was dialled. Use it to test phone menus, voicemail systems and decoders, or as a sound effect.

Example:

```
in:  Keys: 1 5 #
out: Three tones. Frequencies tab: 1 = 697 and 1209 Hz, 5 = 770 and 1336 Hz, # = 941 and 1477 Hz
```

File name dtmf-15hash.wav

- Allowed keys are 0 to 9, *, # and the letters A to D (extra keys on some equipment). Spaces, hyphens, brackets, full stops and + are skipped, so a phone number can be pasted as written. Any other character gives an error.
- Up to 500 keys. Phone systems generally need tones and pauses of at least 40 to 50 ms each; the defaults are safely above that.
- Playing the result into a phone microphone works with many systems, but not all.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg), which means the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so.

| Option | What it does | Default |
|---|---|---|
| Keys | Text. Accepts {{variables}}. | 0123 456 789 *# |
| Tone length | Number, from 30 to 2000 (ms) | 120 ms |
| Pause between keys | Number, from 0 to 2000 (ms) | 80 ms |
| Volume | 100% is the loudest a file can hold. Start low: pure tones sound louder than music at the same setting. Slider from 1 to 100 % | 50 % |
| Sample rate | How many measurements of the sound are stored per second. A file can only hold tones up to half this number, so 44,100 Hz reaches 22,050 Hz, past the limit of human hearing. One of: 44,100 Hz, 48,000 Hz, 96,000 Hz | 44,100 Hz |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Frequency sweep

Search name: `frequency-sweep` · runs on the device · updates as you type

Makes a pure tone that glides smoothly from one pitch to another. Use it to test speakers and headphones for rattles and gaps, to find the range of your own hearing, or to measure how a room responds.

- Frequency is measured in hertz (Hz). Human hearing runs from about 20 Hz (deep bass) to 20,000 Hz at best, and less with age.
- Neither frequency can be above half the sample rate (22,050 Hz at 44,100 Hz). Choose a higher sample rate to go further.
- To sweep downwards, set From higher than To.
- Start with a low volume. Loud high tones can damage tweeters and hearing, and many small speakers cannot reproduce the lowest part at all.
- Lossy formats such as MP3 remove the highest frequencies, so use WAV or FLAC for testing.
- Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg), which means the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so.

| Option | What it does | Default |
|---|---|---|
| From | Number, from 1 to 24000 (Hz) | 20 Hz |
| To | Number, from 1 to 24000 (Hz) | 20000 Hz |
| Length | Number, from 0.1 to 600 (s) | 10 s |
| Glide | One of: Logarithmic (equal time per octave), Linear (equal time per Hz) | Logarithmic (equal time per octave) |
| Volume | 100% is the loudest a file can hold. Start low: pure tones sound louder than music at the same setting. Slider from 1 to 100 % | 50 % |
| Sample rate | How many measurements of the sound are stored per second. A file can only hold tones up to half this number, so 44,100 Hz reaches 22,050 Hz, past the limit of human hearing. One of: 44,100 Hz, 48,000 Hz, 96,000 Hz | 44,100 Hz |
| Save as | WAV is written on this device. The other formats are encoded by the Devvy backend (ffmpeg); when it is offline you get a WAV with a note. One of: WAV (lossless, made on this device), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

## Video Tools

Convert, compress, resize, rotate and speed up video; make GIFs, animated WebP, frames and contact sheets; inspect any media file. Runs ffmpeg on the Devvy backend with live progress.

_needs the backend_

### Convert format

Search name: `video-converter` · runs on the backend · press Run

Changes a video into a different file type so it plays where you need it, for example a phone recording in MOV into MP4 for a website, or an MKV into something a television accepts. Presets cover the common targets.

1. Add a video file.
2. Pick a preset. Use "Change the container only" first if the video already plays but the file type is wrong; it is instant and loses nothing.
3. Choose which audio tracks and subtitles to keep.
4. Press Run. The "What was done" tab says whether the video was copied or re-encoded.

- A container (MP4, MKV, MOV, WebM) is the file wrapper. A codec (H.264, H.265, VP9, AV1) is how the picture inside is compressed. Changing only the container copies the picture and sound untouched. Changing the codec re-encodes them, which takes time and loses a little quality.
- Not every codec fits every container: WebM takes only VP9 or AV1 with Opus or Vorbis sound. When a stream does not fit, it is re-encoded and the result tab notes it.
- The Editing preset (ProRes) makes very large files, well over 1 GB per minute at 1080p. It is meant for video editors, not for sharing.
- Quality is given as CRF, a number where lower means better picture and a larger file.
- The codec list shows only what the ffmpeg on the backend machine can encode. The hardware encoder is Apple VideoToolbox, so it is only available when the backend runs on a Mac.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Preset | One of: Change the container only (instant, lossless when the streams fit), Web (MP4, H.264 + AAC, up to 1080p, starts playing at once), Mobile and messaging (MP4, H.264 + AAC, 720p, small), Editing (MOV, ProRes 422 HQ + uncompressed audio, very large), Archive (MKV, H.265 high quality, all tracks and subtitles), WebM (VP9 + Opus), Custom | Web (MP4, H.264 + AAC, up to 1080p, starts playing at once) |
| Container | One of: MP4, MKV (Matroska), MOV (QuickTime), WebM | MP4 |
| Video codec | Automatic copies the video when it already fits the container and nothing else needs changing. One of: Automatic (copy when possible), Copy, never re-encode, H.264 (plays everywhere), H.265 / HEVC (about 40% smaller, slower), AV1 (smallest, slowest to encode), VP9 (WebM), ProRes 422 HQ (editing) | Automatic (copy when possible) |
| Audio codec | The format of the sound inside the file. AAC suits MP4 and MOV, Opus suits WebM and MKV. Automatic copies the sound unchanged when the new container can hold it. One of: Automatic (copy when possible), Copy, AAC, Opus, MP3, FLAC (lossless), Uncompressed PCM | Automatic (copy when possible) |
| Quality | One of: High (CRF 18), Balanced (CRF 23), Small (CRF 28) | Balanced (CRF 23) |
| Limit height | Scales the picture down to this height, keeping its shape. Smaller videos are not enlarged. One of: Keep original, 2160p (4K), 1440p, 1080p, 720p, 480p, 360p | Keep original |
| Frame rate | One of: Keep original, 60 fps, 30 fps, 24 fps, 15 fps | Keep original |
| Audio bitrate | One of: 96 kbps, 128 kbps, 160 kbps, 192 kbps, 256 kbps, 320 kbps | 160 kbps |
| Encoder effort | Slower gives a smaller file at the same quality. One of: Very fast, Fast, Medium, Slow, Very slow (smallest) | Medium |
| Use the hardware encoder | Apple VideoToolbox for H.264 and H.265 on a Mac: several times faster, somewhat larger files. On or off | Off |
| Audio tracks | A video can carry several soundtracks, for example different languages. MP4 players often show only the first. One of: First track, All tracks, Track 2, Track 3, Track 4, Track 5, Track 6, No audio | First track |
| Subtitles | Text subtitles are converted to suit the container. Picture-based subtitles only fit in MKV. One of: Leave out, All tracks, Track 1, Track 2, Track 3, Track 4 | Leave out |
| Tags and chapters | One of: Keep, Remove (title, GPS, device, chapters) | Keep |

### Compress

Search name: `video-compress` · runs on the backend · press Run

Makes a video file smaller, either by choosing how good it should look or by naming the size it must fit under. Use it to get a video under an email, chat or upload limit, or to save disk space.

1. Add a video file.
2. Choose what to aim for: a quality level, or a file size in MB.
3. Optionally lower the resolution or frame rate; both reduce the size a great deal.
4. Press Run. The progress toast shows an estimated size before the full encode, and the Sizes tab shows what was saved.

- CRF is the quality setting used by video encoders: lower numbers look better and make larger files. 18 is hard to tell from the original, 28 is a good balance, 35 is visibly rough.
- H.264 plays on every device. H.265 and AV1 give smaller files at the same quality but take longer to encode and do not play on some older devices and browsers.
- When aiming for a file size, the result lands close to the target with two-pass on. With two-pass off, the hardware encoder or AV1 it can miss by more. A very small target for a long video gives a blocky picture; lower the resolution as well.
- If the source was already heavily compressed the result can come out larger. The Sizes tab says so; choose a lower quality or a smaller resolution.
- The result is MP4, or WebM when the codec is VP9. To choose audio tracks or keep subtitles, use Convert format.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Aim for | One of: A quality level, A file size | A quality level |
| Quality | CRF on the H.264 scale; it is translated for the other codecs so the same label looks about the same. One of: Visually lossless (CRF 18), Very high (CRF 21), High (CRF 23), Good (CRF 26), Balanced, small file (CRF 28), Low (CRF 31), Very low (CRF 35), Custom CRF | Balanced, small file (CRF 28) |
| CRF | Lower looks better and is larger. 18 is visually lossless, 23 high, 28 balanced, 35 rough. Slider from 14 to 45 | 28 |
| Target size | 10 MB suits Discord, 16 MB WhatsApp, 25 MB most email. Number, from 0.1 (MB) | 25 MB |
| Two-pass encode | Analyses the whole video first so the bits go where they are needed and the size lands close to the target. Not used with the hardware encoder or AV1. On or off | On |
| Codec | Only codecs the ffmpeg on this machine can encode are listed. One of: H.264 (plays everywhere), H.265 / HEVC (about 40% smaller, slower), AV1 (smallest, slowest to encode), VP9 (WebM) | H.264 (plays everywhere) |
| Use the hardware encoder | Apple VideoToolbox on a Mac: several times faster, but larger files than the software encoder at the same quality. On or off | Off |
| Resolution | Videos smaller than this are left as they are. One of: Keep original, 2160p (4K), 1440p, 1080p, 720p, 480p, 360p | Keep original |
| Frame rate | Pictures per second. Halving 60 fps to 30 saves a lot of space and is fine for most footage except fast action and games. One of: Keep original, 60 fps, 30 fps, 24 fps, 15 fps | Keep original |
| Encoder effort | Slower presets give a smaller file at the same quality. One of: Very fast, Fast, Medium, Slow, Very slow (smallest) | Medium |
| Audio | One of: 64 kbps, 96 kbps, 128 kbps, 160 kbps, 192 kbps, 256 kbps, Remove the sound | 128 kbps |

### Resize

Search name: `video-resize` · runs on the backend · press Run

Changes the pixel dimensions of a video, for example 4K down to 1080p. Use it to make a smaller file or to match the resolution a platform or screen asks for.

- The presets set the height (720p is 720 pixels high) and work out the width so the picture keeps its shape.
- With Custom, set one of width or height to 0 to keep the shape. If you enter both and they do not match the original shape, the picture is stretched.
- Choosing a size larger than the original enlarges the video. It does not add detail and makes the file bigger.
- The video is re-encoded, so there is a small quality loss. The file keeps its type if it is MP4, MOV, MKV or WebM; anything else becomes MP4.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Size | One of: 2160p (4K), 1440p, 1080p, 720p, 480p, 360p, Custom | 720p |
| Width | Set width or height to 0 to keep the shape. Number, from 0 (px) | 1280 px |
| Height | Number, from 0 (px) | 0 px |

### Rotate / flip

Search name: `video-rotate` · runs on the backend · press Run

Turns a video that plays sideways or upside down, or mirrors it. Typical use: a phone video that was recorded in the wrong orientation.

- Normally the video is re-encoded with the pixels turned, which works in every player but takes time and loses a little quality.
- "Instant, without re-encoding" changes only a note in the file that tells players which way up to show it. It is immediate and lossless, works for MP4 and MOV only, and is not offered for mirroring.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Change | One of: Rotate 90 degrees clockwise, Rotate 90 degrees anticlockwise, Rotate 180 degrees, Mirror left to right, Flip top to bottom | Rotate 90 degrees clockwise |
| Instant, without re-encoding | MP4 and MOV only. Sets the rotation flag that players follow. A few older players and some websites ignore it; leave this off for those. On or off | Off |

### Speed

Search name: `video-speed` · runs on the backend · press Run

Plays a video faster or slower: a time-lapse from a long recording, or slow motion from a short one. Voices and music keep their normal pitch.

- Slowing down repeats existing frames, so it looks less smooth than true slow motion shot at a high frame rate.
- Sound stretched by a large amount (below 0.5x or above 2x) starts to sound artificial. Turn "Keep the sound" off to drop it.
- The video is re-encoded.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Speed | 2x plays twice as fast and halves the length. 0.5x is half-speed slow motion. Slider from 0.25 to 4 x | 2 x |
| Keep the sound | On or off | On |

### Remove sound

Search name: `mute-video` · runs on the backend · press Run

Removes all sound from a video and leaves the picture exactly as it was. Use it before sharing a clip with unwanted background noise or conversation.

- The picture is copied, not re-encoded, so it is fast and loses no quality. Every audio track is removed.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

### Extract audio

Search name: `extract-audio` · runs on the backend · press Run

Saves the sound of a video as an audio file, for example the music from a concert clip or the speech from a recorded meeting.

- "Original track, no re-encode" copies the sound exactly as it is stored, with no quality loss. The file type follows what the video contains, usually M4A for MP4 and MOV files.
- The other choices re-encode the sound. Bitrate is the amount of data per second of sound: 192 kbps MP3 is fine for most uses. FLAC and WAV keep everything but are much larger, and cannot restore quality the video never had.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save as | One of: Original track, no re-encode (lossless), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless), WAV (lossless) | MP3 |
| Bitrate / quality | One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Audio track | Most videos have one soundtrack. Films and screen recordings may have more, for example other languages or a separate microphone track. The Inspector lists them. One of: Track 1, Track 2, Track 3, Track 4, Track 5, Track 6 | Track 1 |

### Video to GIF

Search name: `video-to-gif` · runs on the backend · press Run

Turns part of a video into an animated image that plays by itself with no sound, for chat messages, documentation and bug reports. GIF works everywhere; animated WebP is much smaller and sharper where it is supported.

1. Add a video file.
2. Set Start and End in seconds to choose the part to use. Keep it short.
3. Set the width and frame rate. These two have the largest effect on file size.
4. Press Run, then check the size on the Details tab.

- GIF is an old format limited to 256 colours per frame, and its files are large: a 5 second clip at 480 pixels wide is often several MB. If the result is too big, reduce the width, frame rate, length or number of colours, or switch to WebP.
- Dithering mixes dots of the available colours to imitate the missing ones. It hides banding in gradients but makes the file larger.
- APNG is an animated PNG with full colour and no loss. It is saved with a .png extension and is the largest of the three.
- Sound is never included. The clip is limited to 10 minutes.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save as | One of: GIF (works everywhere), Animated WebP (much smaller, full colour), APNG (lossless, large) | GIF (works everywhere) |
| Start | Number, from 0 (s) | 0 s |
| End | 0 runs to the end of the video. Animations get large quickly. Number, from 0 (s) | 5 s |
| Frame rate | GIF timing is in hundredths of a second, so 10, 12.5, 20, 25 and 50 fps play most evenly. Slider from 2 to 50  fps | 12  fps |
| Width | 0 keeps the original width. The video is never enlarged. Number, from 0 to 4000 (px) | 480 px |
| Play | One of: Forever, Once, Twice, 3 times, 5 times, 10 times | Forever |
| Colours | Fewer colours make a smaller file. One of: 256, 128, 64, 32, 16, 8 | 256 |
| Dithering | How missing colours are faked. Bayer compresses best; error diffusion looks smoothest; none is smallest and suits flat graphics. One of: Sierra (smooth, default), Floyd-Steinberg (smoothest), Bayer pattern (smaller file), None (flat graphics, smallest) | Sierra (smooth, default) |
| Bayer pattern strength | Lower shows a stronger pattern with less banding. Slider from 0 to 5 | 3 |
| Palette | A GIF can show only 256 colours at once; the palette is the set chosen. "Tuned to what moves" suits screen recordings with a still background; "whole picture" suits footage where everything moves. One of: One palette, tuned to what moves, One palette, whole picture, New palette every frame (best colour, larger) | One palette, tuned to what moves |
| WebP quality | Slider from 10 to 100 | 75 |
| Lossless WebP | On or off | Off |
| Speed | Slider from 0.25 to 4 x | 1 x |
| Play backwards | On or off | Off |

### Images to GIF

Search name: `gif-maker-media` · runs on the backend · press Run

Builds an animation from a set of still pictures, shown one after another like a slideshow or flip book. Use it for stop-motion, step-by-step screenshots or a simple product slideshow.

1. Add two or more images. They play in the order listed.
2. Set how long each image stays on screen and the width of the result.
3. Press Run.

- The first image sets the shape of the animation. Images of a different shape are fitted inside it, with white or black filling the spare space.
- Every image is shown for the same time. Up to 300 images.
- GIF is limited to 256 colours, so photographs lose some colour; WebP and APNG keep full colour. APNG is saved with a .png extension.
- The images are uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running nothing is produced.

Input:

- Images: one or more files (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save as | One of: GIF, Animated WebP, APNG | GIF |
| Time per image | Number, from 20 to 10000 (ms) | 500 ms |
| Width | Number, from 16 to 4000 (px) | 480 px |
| Fill behind smaller images | One of: White, Black | White |
| Loop forever | On or off | On |

### Extract frames

Search name: `video-frames` · runs on the backend · press Run

Saves still pictures from a video at a regular interval, for example one every second. Use it to pull screenshots from a recording or to collect images from footage.

- A run produces at most 500 images. For a long video, use a longer interval: one image per second of a 10 minute video is already 600.
- An interval of 0.04 s is every frame of a 25 fps video.
- JPEG is smallest, PNG keeps every pixel exactly and is several times larger, WebP is in between.
- For one overview picture of the whole video, use Thumbnails instead.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| One image every | Up to 500 images per run. Number, from 0.04 to 3600 (s) | 1 s |
| Image format | One of: JPEG (smaller), PNG (lossless), WebP | JPEG (smaller) |
| Width | 0 keeps the original size. Number, from 0 to 8192 (px) | 0 px |

### Thumbnails

Search name: `video-thumbnails` · runs on the backend · press Run

Takes frames spread evenly across the whole video and gives them as one contact sheet (a grid of small pictures in a single image) or as separate images. Use it to preview what is in a video without playing it, or to pick a cover image.

- A contact sheet contains columns times rows pictures: the default 4 by 3 gives 12.
- The pictures are taken at equal spacing through the video, not at scene changes, so a short scene can be missed.
- The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Result | One of: One contact sheet, Separate images | One contact sheet |
| Columns | Slider from 1 to 10 | 4 |
| Rows | Slider from 1 to 10 | 3 |
| Number of images | Slider from 1 to 60 | 12 |
| Width of each thumbnail | Number, from 32 to 1920 (px) | 320 px |
| Image format | One of: JPEG (smaller), PNG (lossless) | JPEG (smaller) |

### Inspector

Search name: `video-inspector` · runs on the backend · press Run

Shows the technical details of a video or audio file: file type, length, resolution, frame rate, how the picture and sound are compressed, data rates, tags and chapters. Use it to find out why a file will not play somewhere, or to check an export.

- Terms: the container is the file wrapper (MP4, MKV). A codec is the method used to compress the picture or sound (H.264, AAC). Bitrate is the amount of data per second; higher generally means better quality and a larger file. A stream is one track inside the file: a picture, a soundtrack or subtitles.
- The Streams tab lists every track with its number, which is what the track options in Convert format and Extract audio refer to.
- Tags can include the recording date, device model and GPS position. Check them before sharing a file; Convert format can remove them.
- With "Measure loudness" on, a Loudness tab is added. LUFS is the unit for how loud something sounds; most streaming services play at about -14 LUFS.
- The file is uploaded to the Devvy backend and read by ffprobe; it is not changed. If the backend is not running there is no result. For audio files, the Inspector on the Audio Analyser screen still gives levels and loudness on this device.

Input:

- Media file: one file (video/*, audio/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .ts). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Measure loudness | Integrated LUFS, true peak and loudness range of the first audio track. Takes a little longer on long files. On or off | Off |

## Video Trim & Crop

Trim a video on a timeline with a thumbnail strip and frame-by-frame stepping, or crop it by dragging a box on the picture. The video plays on this device for editing; the Devvy backend (ffmpeg) does the export with progress and cancel.

_needs the backend_

Cuts a video shorter or crops its picture. Trim keeps the part between an In point and an Out point on a timeline. Crop keeps a rectangle of the picture, for example to remove black bars or to turn a wide video into a square or vertical one. You edit on this device; the Devvy backend (ffmpeg) produces the exported file.

1. Drop a video on the screen. It is uploaded to the backend while you start editing.
2. Trim video: drag the two handles on the timeline, or move the playhead and press I for the In point and O for the Out point. Left and right arrows step one frame, Shift with an arrow steps one second, Space plays the selection. Exact times can be typed in the In and Out fields.
3. Choose how to cut: "On the exact frame" or "Fast, no quality loss".
4. Crop video: switch to the Crop tab and drag the box on the picture, or its corners and edges. Pick a Shape such as 9:16 or 1:1 to lock the proportions, or type the size and position in pixels.
5. Press Export, then Download.

- "On the exact frame" re-encodes the video at high quality so the cut lands exactly where you put it. It takes longer and the file size can change.
- "Fast, no quality loss" copies the video untouched and finishes in seconds, but a video can only be cut cleanly at certain frames (keyframes), so the start moves back to the nearest one before your In point. The result can begin up to a few seconds earlier than chosen.
- Cropping always re-encodes the video. Crop sizes are rounded to even numbers of pixels because video encoders require it.
- To trim and crop in one export, set the range on the Trim tab, then turn on "Also trim to the In and Out points" on the Crop tab. Exporting from the Trim tab ignores the crop box.
- With the backend running you get the thumbnail strip on the timeline, the true frame rate for frame stepping, and Export. Formats this device cannot play (for example some MKV, AVI or HEVC files) are shown as still frames fetched from the backend, without playback.
- With the backend offline you can still open and play a video this device supports and set the points and crop box, but there is no thumbnail strip and Export does not work. Frame stepping assumes 30 frames per second. Press "Try again" once the backend is running.
- The backend keeps an uploaded video for a limited time. If it has expired when you export, the file is sent again and you press Export once more.
- The result keeps the file type if it is MP4, MOV, MKV or WebM; anything else becomes MP4.

Also found by searching for: Trim video (`video-trim`), Crop video (`video-crop`).
