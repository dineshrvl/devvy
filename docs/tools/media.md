# Audio & Video

13 screens, 73 tools. [Back to the index](README.md)

- [Audio Analyser](#audio-analyser)
- [Audio Cutter](#audio-cutter)
- [Audio Editor](#audio-editor)
- [Audio Tag Editor](#audio-tag-editor)
- [Auto Captions](#auto-captions)
- [Auto Clips](#auto-clips)
- [Recorders](#recorders)
- [Social Video](#social-video)
- [Sound Generators](#sound-generators)
- [Subtitles](#subtitles)
- [Teleprompter](#teleprompter)
- [Video Tools](#video-tools)
- [Video Trim & Crop](#video-trim--crop)

## Audio Analyser

Inspect an audio file (codec, tags, cover art, levels and EBU R128 loudness) and draw its waveform or spectrogram as an image.

### Inspector

Search name: `audio-inspector` · runs on the device, or on the Devvy engine when it is running · updates as you type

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

Trim, fade, strip silence and join audio on a waveform: drag the handles, play the selection, zoom in for exact cuts. Editing happens on this device; save as WAV, M4A, Opus or FLAC here where the browser can encode them, or as MP3 and OGG through the backend.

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
- Saving: WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has that encoder (most current browsers have AAC and Opus, few have FLAC); the line under Save as says which applies. MP3 and OGG Vorbis are always encoded by the Devvy backend (ffmpeg), because there is no freely licensed MP3 encoder for browsers and browsers have no Vorbis encoder; for those the edited audio is uploaded to the backend. If a format cannot be made here and the backend is offline you still get the result, as a 16-bit WAV with a note, and can convert it later.
- Files are decoded by this device, so the format must be one it can play, and the whole file is held in memory uncompressed. Very long recordings (over an hour or so) can be slow or fail.
- There is no undo. Your original file is never changed; every export is a new file.

Also found by searching for: Trim audio (`audio-trimmer`), Fade in / out (`audio-fade`), Remove silence (`remove-silence`), Join audio files (`audio-joiner`).

## Audio Editor

Change volume, normalise loudness, reverse, change speed, pitch and tempo, and convert audio. Results can be saved as WAV, MP3, M4A, Opus, OGG or FLAC.

### Volume

Search name: `audio-volume` · runs on the device, or on the Devvy engine when it is running · updates as you type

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
- Save as: WAV is written on this device at the chosen bit depth. M4A (AAC), Opus and FLAC are encoded on this device when the browser has that encoder (most current browsers have AAC and Opus; few have FLAC), and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg): there is no freely licensed MP3 encoder for browsers, and browsers have no Vorbis encoder. Anything the backend encodes is uploaded to it as a full-precision copy. If the format cannot be made here and the backend is offline you get a 16-bit WAV instead, with a note saying why.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Change | +6 dB doubles the level, -6 dB halves it. Slider from -30 to 30 dB | 6 dB |
| Stop before it clips | Reduces the boost so the loudest peak stays just under full scale. On or off | On |
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Normalise

Search name: `normalize-audio` · runs on the device, or on the Devvy engine when it is running · press Run

Brings a file to a standard loudness so it plays at the same level as other material, or raises it until its loudest peak reaches a chosen level. Use it before publishing music or a podcast, or to even out files recorded at different levels.

1. Add an audio file.
2. Choose a Method. For Loudness, pick the service you are publishing to, or Custom to enter your own target.
3. Press Run.
4. Read the Loudness or Levels tab to see the measurements before and after.

- LUFS is the unit for how loud something sounds over time (closer to 0 is louder). EBU R128 is the broadcast standard that defines how it is measured. True peak (dBTP) is the highest point of the wave, including between samples. Loudness range (LU) is the difference between the quiet and loud parts.
- Loudness method with the backend running: the file is uploaded to the Devvy backend and processed by ffmpeg loudnorm in two passes. If a single volume change would push peaks past the limit, it adjusts the level over time so the target is still reached. Any file ffmpeg can read works.
- Loudness method on this device (chosen with Engine, or used automatically when the backend is offline): two stages. First the loudness of the whole file is measured to ITU-R BS.1770 (K-weighting, 400 ms blocks, absolute and relative gating) and one steady gain moves it to the target. Second, a look-ahead true-peak limiter (4x oversampled peak detection, 5 ms look-ahead) turns down only the moments that would pass the true peak limit, and the gain is corrected until the measured result is on target. The Loudness tab shows the measurements before and after, and how hard the limiter worked.
- A file that is one steady tone, or is already squashed flat, cannot be made louder than its peaks allow by any method: the result is then as loud as the limit permits and a note says how far short of the target it is. A limiter working by more than about 6 dB is audible as pumping; choose a lower target if the Loudness tab shows that.
- On this device the file must be one this device can play and is held in memory uncompressed, so recordings over an hour or so are better sent to the backend.
- Loudest peak and Average level always run on this device and never push the peak past full scale.
- With "Keep the original dynamics" off, the backend always adjusts the level over time, which can change the balance between quiet and loud passages. This switch has no effect on this device.
- Save as: WAV is written on this device at the chosen bit depth. M4A (AAC), Opus and FLAC are encoded on this device when the browser has that encoder (most current browsers have AAC and Opus; few have FLAC), and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg): there is no freely licensed MP3 encoder for browsers, and browsers have no Vorbis encoder. Anything the backend encodes is uploaded to it as a full-precision copy. If the format cannot be made here and the backend is offline you get a 16-bit WAV instead, with a note saying why.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | This device: nothing is uploaded; the file must be one this device can play and is held in memory. Backend: the file is uploaded; any format ffmpeg reads, and long files use little memory. Both reach the target without clipping. One of: Automatic (backend when it is running), This device (gain and true-peak limiter), Backend (ffmpeg loudnorm) | Automatic (backend when it is running) |
| Method | Loudness matches how loud the file sounds to a listener and is what streaming services use. Loudest peak raises the file until its highest point reaches the target. Average level uses the plain mathematical average (RMS) of the signal. One of: Loudness (EBU R128, LUFS), Loudest peak, Average level (RMS) | Loudness (EBU R128, LUFS) |
| Target | One of: Spotify (-14 LUFS, -1 dBTP), YouTube (-14 LUFS, -1 dBTP), Apple Music (-16 LUFS, -1 dBTP), Podcasts, Apple / Spotify (-16 LUFS, -1 dBTP), Amazon Music (-14 LUFS, -2 dBTP), TIDAL (-14 LUFS, -1 dBTP), Deezer (-15 LUFS, -1 dBTP), Broadcast, EBU R128 (-23 LUFS, -1 dBTP), Broadcast, ATSC A/85 (-24 LKFS, -2 dBTP), Audiobook, ACX (-20 LUFS, -3 dBTP), Custom | Spotify (-14 LUFS, -1 dBTP) |
| Integrated loudness | The loudness of the whole file. Closer to 0 is louder: -14 suits music streaming, -16 podcasts, -23 European broadcast. Slider from -40 to -6  LUFS | -16  LUFS |
| True peak limit | The highest level the wave may reach between samples. -1 dBTP leaves room for MP3 and AAC encoding, which can raise peaks slightly. Slider from -9 to 0  dBTP | -1  dBTP |
| Keep the original dynamics | Backend: applies one steady gain when the peaks allow it; if the target cannot be reached without clipping, loudnorm adjusts the level over time instead. This device always keeps the dynamics: it applies one gain and limits only the peaks that pass the ceiling. On or off | On |
| Target level | For average level, around -18 to -14 dBFS suits speech and music. The peak is never pushed past full scale. Slider from -30 to 0  dBFS | -1  dBFS |
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Reverse

Search name: `reverse-audio` · runs on the device, or on the Devvy engine when it is running · updates as you type

Plays an audio file backwards, from the last sample to the first. Used for sound effects and for checking recordings for reversed speech.

- The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.
- Save as: WAV is written on this device at the chosen bit depth. M4A (AAC), Opus and FLAC are encoded on this device when the browser has that encoder (most current browsers have AAC and Opus; few have FLAC), and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg): there is no freely licensed MP3 encoder for browsers, and browsers have no Vorbis encoder. Anything the backend encodes is uploaded to it as a full-precision copy. If the format cannot be made here and the backend is offline you get a 16-bit WAV instead, with a note saying why.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Stereo to mono

Search name: `stereo-to-mono` · runs on the device, or on the Devvy engine when it is running · updates as you type

Turns a stereo file (separate left and right channels) into mono (one channel). Use it for voice recordings, for a file where only one side has sound, or to halve the size of a WAV.

- "Both channels, mixed" averages left and right. Sounds that are opposite in the two channels cancel out and can become quieter or vanish; if that happens, choose one channel instead.
- Files with more than two channels: the mix uses every channel, "Left" takes the first and "Right" the second.
- The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.
- Save as: WAV is written on this device at the chosen bit depth. M4A (AAC), Opus and FLAC are encoded on this device when the browser has that encoder (most current browsers have AAC and Opus; few have FLAC), and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg): there is no freely licensed MP3 encoder for browsers, and browsers have no Vorbis encoder. Anything the backend encodes is uploaded to it as a full-precision copy. If the format cannot be made here and the backend is offline you get a 16-bit WAV instead, with a note saying why.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Use | One of: Both channels, mixed, Left channel only, Right channel only | Both channels, mixed |
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Speed (tape style)

Search name: `audio-speed` · runs on the device, or on the Devvy engine when it is running · updates as you type

Plays audio faster or slower the way a tape or record does: the pitch goes up when it is faster and down when it is slower. Use it for "sped up" and "slowed" versions of a song.

Example:

```
in:  A 60 second file, Speed 2x
out: A 30 second file; Details shows Pitch change +12.00 semitones
```

A semitone is one step on a piano keyboard; 12 semitones is one octave.

- To change speed without changing pitch use Tempo (keep pitch). To change pitch without changing length use Pitch (keep length).
- The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.
- Save as: WAV is written on this device at the chosen bit depth. M4A (AAC), Opus and FLAC are encoded on this device when the browser has that encoder (most current browsers have AAC and Opus; few have FLAC), and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg): there is no freely licensed MP3 encoder for browsers, and browsers have no Vorbis encoder. Anything the backend encodes is uploaded to it as a full-precision copy. If the format cannot be made here and the backend is offline you get a 16-bit WAV instead, with a note saying why.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Speed | To change speed without changing pitch, use the Tempo mode. Slider from 0.25 to 4 x | 1.25 x |
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Convert format

Search name: `audio-converter` · runs on the device, or on the Devvy engine when it is running · press Run

Converts an audio file to MP3, M4A (AAC), Opus, OGG Vorbis, FLAC or WAV, and can pull the sound out of a video file. Use it when a device or app will not play the format you have, or to make a smaller file.

1. Add an audio or video file.
2. Choose the format under Save as, then a bitrate or quality for MP3, M4A, Opus and OGG, or a bit depth for WAV and FLAC.
3. Press Run.

- Bitrate is how much data is used for each second of sound, in kbps: higher sounds better and makes a larger file. 192 kbps MP3 is fine for most listening. VBR (variable bitrate) lets the encoder use more data on complex passages and less on simple ones.
- MP3, M4A, Opus and OGG are lossy: they discard detail to save space. Converting from one lossy format to another loses a little more each time, and converting a lossy file to FLAC or WAV does not bring the detail back.
- On this device (Engine: This device, or Automatic when it can): the file is read and written by the mediabunny library using the browser's own decoders and encoders. Nothing is uploaded. It makes WAV in any browser, and M4A (AAC), Opus and FLAC where the browser has that encoder. Tags and cover art are kept unless you remove them. It reads MP3, WAV, FLAC, Ogg, M4A, AAC, and the sound of MP4, MOV, MKV and WebM video. Surround sound is only encoded here as WAV or FLAC.
- MP3 is always made by the backend: the MP3 encoders that exist for browsers are LGPL-licensed, and there is no permissively licensed one. OGG Vorbis is also backend-only, because browsers have no Vorbis encoder. With Automatic these two go to the backend and the Details tab says why.
- On the backend: the file is uploaded to the Devvy backend and converted by ffmpeg. All six formats are available, any audio or video file ffmpeg can read is accepted, VBR quality scales are used for MP3 and Vorbis, and long files finish quickly.
- If the backend is needed but offline: files this device can play are converted to a 16-bit WAV instead, with a note saying so. Tags are not carried over in that case. The sample rate and channel choices still apply.
- For a video with several soundtracks, use Extract audio on the Video Tools screen, which lets you pick the track.

Input:

- Audio file: one file (audio/*, .mp3, .wav, .flac, .ogg, .oga, .m4a, .aac, .opus, .aif, .aiff, .wma, .mka, video/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | MP3 (backend) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |
| Sample rate | How many measurements of the sound are stored per second. 44,100 Hz is CD quality and 48,000 Hz is the video standard. Leave it alone unless something needs a particular rate. One of: Same as source, 22,050 Hz, 32,000 Hz, 44,100 Hz, 48,000 Hz, 88,200 Hz, 96,000 Hz | Same as source |
| Channels | One of: Same as source, Mono, Stereo | Same as source |
| Tags (title, artist, ...) | One of: Keep, Remove | Keep |

### Pitch (keep length)

Search name: `audio-pitch` · runs on the Devvy engine · press Run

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
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | MP3 (backend) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Tempo (keep pitch)

Search name: `audio-tempo` · runs on the Devvy engine · press Run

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
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | MP3 (backend) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

## Audio Tag Editor

Edit the title, artist, album, year, track, genre and cover art stored inside MP3, M4A, FLAC, Ogg and Opus files. Tags are rewritten on this device without re-encoding the audio; other formats go through the backend.

Edits the information stored inside an audio file that players show next to it: title, artist, album, album artist, year, track and disc number, genre, composer, comment and the cover picture. Use it to fix files that show as "Unknown artist", to add missing cover art, or to tidy a music or podcast library.

1. Press "Open an audio file" (or drop a file on the screen). The tags it has now fill the form and its cover art is shown.
2. Change the fields. A field you empty is removed from the file. "Fill empty fields from the file name" reads names such as "03 - Artist - Title.mp3".
3. To change the picture, press Replace under Cover art and choose a JPEG or PNG; Remove takes the picture out.
4. Press Save (Ctrl or Cmd + S) to write the tags back, or Save As for a new file. The file is read back afterwards, so the form shows what is really in it.

- Tags are text and pictures stored beside the sound inside the file: ID3 tags in MP3, atoms in M4A, Vorbis comments in FLAC, Ogg and Opus.
- The audio is never re-encoded. On this device the sound is copied packet for packet into a new file with the new tags, so the quality is untouched and a long file takes about a second.
- Save writes back to the same file in the desktop app and in Chrome or Edge when the file was opened with the Open button. A file that was dropped on the screen, and any file in Firefox or Safari, cannot be written in place: Save then asks where to put the tagged copy or downloads it.
- Tags this editor does not show (lyrics, replay gain, sort names, encoder notes and so on) are kept as they are and listed under "Other tags in this file".
- Year takes a year (1999) or a full date (1999-05-20). A bare year is stored as a bare year.
- Cover art must be JPEG or PNG and under 10 MB. It is stored inside the file, so a very large picture makes every copy of the file larger; about 1000 pixels a side is plenty.
- Engine: "This device" handles MP3, M4A, FLAC, Ogg and Opus and uploads nothing. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine; it is used for WAV, AIFF, WMA and MKA, and for any file this device cannot read. Through the backend, cover art can be written into MP3, M4A and FLAC only, and other tags are kept only as far as ffmpeg carries them over.
- MP3 tags are written as ID3v2. Very old players that read only ID3v1 see nothing unless the file is saved through the backend, which writes both.
- One file at a time. There is no undo after Save; keep a copy of files you care about, or use Save As.

Also found by searching for: ID3 tag editor (`id3-tag-editor`), Add or change cover art (`cover-art-editor`).

## Auto Captions

Transcribe a video or audio file on this computer and get captions: an editable transcript with times, SRT and WebVTT subtitle files, and captions burned into the video in a style you choose (size, position, box, word-by-word highlight). Speech to text runs in the Devvy engine with whisper.cpp; nothing is sent to an online service.

_needs the backend_

Turns speech in a video or audio file into text with times, on this computer. You can correct the text, save it as SRT or WebVTT subtitles or plain text, and burn the captions into the video in a style that suits Reels, Shorts and TikTok. The first time, the speech engine (about 14 to 20 MB) and a speech model (32 to 190 MB) are downloaded once and kept in Devvy's data folder.

1. Choose or drop a video or audio file.
2. The first time, press Download next to the speech engine and the model. Tiny is the fastest; Small is the most accurate.
3. Pick the language, or leave it on Detect automatically, and press Transcribe. A long file can take a while; Cancel stops it.
4. Read the transcript. Click a line's time to jump there in the preview and type to correct the text.
5. Save the captions as SRT (most video editors and YouTube), WebVTT (web players) or plain text.
6. For captions inside the picture, choose a style (or change the size, position, colours, box and word highlight) and press Burn captions into the video, then Download.

- Everything runs in the Devvy engine on this computer, so the engine must be running (the desktop app and the VS Code extension start it). The file goes to the engine only, not to any online service.
- Models: Tiny (32 MB) is quick and good for clear speech; Base (60 MB) is more accurate; Small (190 MB) is the most accurate here but several times slower. All are multilingual.
- Word highlight colours the word being spoken (Word by word) or fills each word as it is said (Karaoke). Times of single words are estimates and can be a little early or late.
- Max characters per line and Lines control how captions are split. Lines break at the end of sentences and at pauses where possible.
- Burning captions re-encodes the video as MP4 (H.264). The sound is copied unchanged where it can be.
- The speech engine is whisper.cpp (MIT licence) with OpenAI's Whisper models (MIT licence). A downloaded model can be deleted again with Delete this model, under the model choice.

Also found by searching for: Transcribe audio or video (`transcribe-media`), Make subtitles (SRT / VTT) (`subtitle-generator`), Burn captions into video (`burn-captions`).

## Auto Clips

Find the best 15 to 60 second moments in a long video (podcast, webinar, talk) and export them as vertical, square or wide MP4 clips with captions burned in. Clips are cut on sentence boundaries and scored on this computer from the transcript and loudness: hooks and questions, lively speech, your topics, little silence.

_needs the backend_

Picks short clips worth posting from a long video. The video is transcribed on this computer (as in Auto Captions), then every stretch of the target length that starts and ends on a sentence is scored by simple rules. The best ones are listed with the reasons, you tick the ones you want, adjust them, and export them as MP4 in 9:16, 1:1, 4:5 or 16:9 with captions.

1. Choose or drop a long video.
2. The first time, download the speech engine and a model (see Auto Captions).
3. Set the clip length (15 to 60 seconds) and how many clips you want. Optionally type topics to look for, separated by commas.
4. Press Find the best clips. Each candidate shows its score, the reasons, its text and a Preview button.
5. Tick the clips to export. Change a start or end with the - and + buttons or by typing a time.
6. Pick a shape. When the shape crops the picture, the bright frame in the preview is what the clip keeps; move it with the clip's Crop slider.
7. Choose a caption style or turn captions off, then press Export and download each clip.

- Scoring is done on this computer with simple rules, not AI: clips that open with a question or a hook phrase, have dense and lively speech, mention your topics, have little silence and end on a full sentence score higher. The reasons under each clip say what counted.
- Rank with AI appears only when an Anthropic or OpenAI API key is set in the active environment's variables (as for workflow AI steps). It sends only the candidates' text, never the video, and only when you press it.
- Clips never overlap. If the video is short there may be fewer clips than asked for.
- The transcript is kept with the tab, so finding clips again with a different length or topics does not transcribe again. Choosing a different video starts over.
- Export re-encodes each clip as MP4 (H.264 and AAC). A picture is enlarged at most two times, so a small video gives a smaller vertical clip rather than a blurry one.

Also found by searching for: Make Shorts / Reels from a long video (`shorts-maker`), Podcast clips (`podcast-clips`).

## Recorders

Record the screen (with system sound where the browser offers it, microphone and a webcam picture in the corner), a webcam or a microphone. Choose devices, count down, pause, trim, and save as recorded or as MP4, MP3 and more through the backend.

Three recorders on one screen. Screen records a display, a window or a browser tab, optionally with system sound, your microphone and your webcam in a corner. Webcam records the camera. Voice records the microphone. Afterwards you can trim the start and end and save in the format you need.

1. Pick Screen, Webcam or Voice at the top left and set the options below it (devices, countdown and so on).
2. Press Start. The browser or system asks for permission; for a screen recording, also choose what to share.
3. After the countdown, recording begins. Use Pause and Resume as needed, then Stop. For a screen recording the browser's own "Stop sharing" button also stops it.
4. Play the recording back. To drop the beginning or end, pause where it should start or stop and press "Start here" or "End here".
5. Choose a format under Save as and press Save.

- Screen recorder, what is captured: this is decided by the browser, which hands a web page only what its sharing dialog offers. The "What gets recorded" panel under the settings shows the answer for the browser and system you are using.
- Chrome and Edge on Windows and ChromeOS: a browser tab with its sound (tick "Also share tab audio"), a window without sound, or the whole screen with everything the computer plays (tick "Also share system audio").
- Chrome and Edge on macOS and Linux: a browser tab with its sound; a window or the whole screen without sound. On macOS 14.2 or later, recent versions may offer "Also share system audio" for the whole screen; tick it if it is there.
- Firefox and Safari, on any system: picture only. Neither gives web pages any system sound, and Safari cannot share a single tab.
- Phones, tablets and the desktop app's built-in view: no screen capture at all; use Chrome or Edge on a computer. The Webcam and Voice recorders work everywhere.
- Your microphone can always be mixed in. To record the sound of an app outside the browser where system sound is not offered, route it to a loopback device (BlackHole on macOS, a "Monitor of" device on Linux, Stereo Mix on Windows) and choose that as the microphone. A notice appears after Start when no system sound is arriving.
- Screen recorder: "Webcam in the corner" draws your camera over the screen picture and is part of the saved video; it cannot be removed afterwards. Its position, size and shape can be changed while recording. The corner picture is shown mirrored.
- Webcam recorder: the preview is mirrored like a mirror by default, but the saved video is not. The camera uses the closest resolution it supports to the one you choose.
- Voice recorder: a live wave shows the level and its bar turns red when the sound is too loud. "Clean up speech" applies echo cancellation, noise suppression and automatic level; turn it off for music.
- Recording itself happens on this device and works without the backend. The file is in the format your browser records, usually WebM (MP4 or M4A in Safari). "As recorded" at full length saves that file untouched and is always available.
- A voice recording saved as M4A, Opus or FLAC is decoded, trimmed and encoded on this device when the browser has that encoder; the line under Save says so, and nothing is uploaded. MP3 always uses the backend, because there is no freely licensed MP3 encoder for browsers.
- Saving through the backend (MP4, smaller MP4, re-encoded WebM, GIF, MP3, the voice formats this browser cannot encode, and any trimmed video save) uploads the recording to the Devvy backend, where ffmpeg converts it. This takes extra time and, except for FLAC, re-compresses the recording, but MP4 and MP3 play on devices and apps that reject WebM. GIF has no sound and is 720 pixels wide at 12 frames per second.
- Trimming also needs the backend, except for a voice recording saved as WAV, which is decoded, trimmed and written on this device. There are two ways to trim. "As recorded, not re-encoded" has the backend copy the recorded video and sound as they are, so no quality is lost, but a video can only start on a keyframe: the kept part begins at the keyframe at or before your start point and can be up to a few seconds longer than you marked. For a voice recording the copy is accurate to a few hundredths of a second, and WebM audio is saved as an .opus file. The other formats (MP4, WebM, MP3 and so on) are re-encoded, which costs a little quality and gives a cut that is exact to the frame.
- With the backend offline, converting and trimming fail with a message. Save "As recorded" at full length, or WAV for a voice recording, and convert later.
- A recording is held in memory until you save it. Recording again, pressing Discard or closing the tab loses it. Long screen recordings are large: roughly 60 MB per minute.
- Your choices on this screen are remembered on this device.

Also found by searching for: Screen recorder (`screen-recorder`), Webcam recorder (`webcam-recorder`), Voice recorder (`voice-recorder`).

## Social Video

Get a video ready to post: add a logo or text watermark (to many videos at once), join clips into one video, reframe to 9:16, 1:1 or 4:5 with bars or a blurred background, and check a video against the published upload limits of YouTube, Shorts, Instagram, TikTok, LinkedIn, X, Facebook, WhatsApp Status and Snapchat, with a one-click fix. Edits run with ffmpeg on the Devvy backend on this machine.

Everyday edits before posting a video: brand it with a watermark, put clips together, change its shape for vertical or square feeds, and find out before uploading whether a platform will take it.

- Watermark, Join, Reframe and Fix upload the video to the Devvy backend on this machine, which runs ffmpeg; nothing goes to any other server. Check for a platform reads the video on this device when it can, and asks the backend's ffprobe for formats this device cannot read.
- The platform limits are as of 2026-12-09, taken from each platform's own help pages; the Sources tab of a check links them. Where a platform does not publish a number it is not checked.

### Watermark

Search name: `video-watermark` · runs on the Devvy engine · press Run

Put a logo or a line of text on a video: nine positions with a margin and fine offsets, opacity, size relative to the width, optional fade in and out. Add several videos to watermark them all the same way.

1. Add one or more videos.
2. Choose Logo image and add a PNG, or choose Text and type it.
3. Pick a position, then set the margin, size and opacity.
4. Press Run. Several videos give a list of files to download.

- The video is re-encoded (H.264 and AAC in MP4 and MOV, VP9 and Opus in WebM) because the watermark becomes part of the picture. The file type is kept for MP4, MOV, MKV and WebM; others become MP4.
- Text is drawn by ffmpeg with the default sans-serif font of the machine the backend runs on.
- Sent to the Devvy backend on this machine and processed with ffmpeg. Progress and a Cancel button appear while it works.

Input:

- Videos: one or more files (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.
- Logo image: one file (image/png, image/webp, image/jpeg, image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Watermark | One of: Logo image, Text | Logo image |
| Text | Text. Accepts {{variables}}. |  |
| Position | One of: Top left, Top centre, Top right, Middle left, Centre, Middle right, Bottom left, Bottom centre, Bottom right | Bottom right |
| Margin | Gap from the edge, as a share of the shorter side, so it looks the same on vertical and wide videos. Not used for a centred mark. Slider from 0 to 20 % | 3 % |
| Move right | Fine adjustment, as a share of the width. Negative moves left. Number, from -50 to 50 (%) | 0 % |
| Move down | Fine adjustment, as a share of the height. Negative moves up. Number, from -50 to 50 (%) | 0 % |
| Logo width | The logo keeps its shape. The same setting gives the same look on 720p and 4K. Slider from 2 to 60 % of the video | 15 % of the video |
| Text size | Slider from 2 to 20 % of the height | 5 % of the height |
| Text colour | Colour | #ffffff |
| Shadow behind the text | On or off | On |
| Dark box behind the text | On or off | Off |
| Opacity | Slider from 5 to 100 % | 80 % |
| Fade in | Number, from 0 to 10 (s) | 0 s |
| Fade out | Fades the watermark out over the last seconds of the video. Number, from 0 to 10 (s) | 0 s |

### Join videos

Search name: `video-join` · runs on the Devvy engine · press Run

Put clips one after another into one video, in the order listed. Clips that match (same codec, size, frame rate and sound) are joined by copying, with no quality loss; mixed clips are re-encoded to one size and frame rate, with bars, a blurred background or a crop. Optional crossfade.

1. Add the clips in the order they should play.
2. Leave Method on Automatic.
3. If the clips differ, pick the size, how to fit other shapes and the frame rate.
4. Press Run.

- A clip without sound gets silence, so the sound stays in step.
- Re-encoding writes MP4 with H.264 and AAC. Copying keeps the first clip's file type.
- Up to 50 clips. Sent to the Devvy backend on this machine and processed with ffmpeg. Progress and a Cancel button appear while it works.

Input:

- Videos, in order: one or more files (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Method | Copying is instant and lossless but needs every clip to have the same codec, size, frame rate and sound format. Automatic says why it re-encoded. One of: Automatic (copy when the clips match), Copy only, never re-encode, Always re-encode | Automatic (copy when the clips match) |
| Size | Used when re-encoding. One of: Same as the first clip, 9:16 vertical (1080 x 1920), 1:1 square (1080 x 1080), 4:5 portrait (1080 x 1350), 16:9 wide (1920 x 1080), 16:9 wide (1280 x 720), 9:16 vertical (720 x 1280), 16:9 4K (3840 x 2160) | Same as the first clip |
| Fit | How a picture of another shape is fitted: bars keep the whole picture, a blurred copy fills the bars with the video itself, crop fills the frame and cuts the edges off. One of: Add bars (letterbox), Blurred copy behind, Fill and crop the edges | Add bars (letterbox) |
| Bar colour | Colour | #000000 |
| Frame rate | One of: Same as the first clip, 24 fps, 25 fps, 30 fps, 60 fps | Same as the first clip |
| Crossfade | Blends picture and sound between clips. Needs re-encoding, and shortens the result by this much at each join. Slider from 0 to 3 s | 0 s |

### Reframe

Search name: `video-reframe` · runs on the Devvy engine · press Run

Change a video's shape to 9:16, 1:1, 4:5 or 16:9 without losing any of the picture: bars in a colour, or a blurred copy of the video behind it. Or fill and crop.

- Video Trim & Crop crops only; this keeps the whole frame.
- The result is MP4 with H.264 and AAC.
- Sent to the Devvy backend on this machine and processed with ffmpeg. Progress and a Cancel button appear while it works.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Shape | One of: 9:16 vertical (1080 x 1920), 1:1 square (1080 x 1080), 4:5 portrait (1080 x 1350), 16:9 wide (1920 x 1080), 16:9 wide (1280 x 720), 9:16 vertical (720 x 1280), 16:9 4K (3840 x 2160) | 9:16 vertical (1080 x 1920) |
| Fit | How a picture of another shape is fitted: bars keep the whole picture, a blurred copy fills the bars with the video itself, crop fills the frame and cuts the edges off. One of: Add bars (letterbox), Blurred copy behind, Fill and crop the edges | Blurred copy behind |
| Bar colour | Colour | #000000 |

### Check for a platform

Search name: `platform-check` · runs on the device, or on the Devvy engine when it is running · press Run

Check a video against the published upload limits of social platforms: length, file size, shape, resolution, frame rate, bitrate, file type and codecs. Shows what is off and what a fix would change.

1. Drop a video.
2. Leave All platforms for a summary table, or pick one platform for every check with the reason.
3. To fix it, switch to Fix for a platform.

- Limit means the platform refuses or cuts a video outside it; Recommended means it uploads but may look worse or be cropped.
- Limits as of 2026-12-09, from each platform's own help pages, listed on the Sources tab. Where a platform does not publish a number (for example TikTok's file size), it is not checked.
- Bitrate is the overall rate of the file (picture and sound).

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Platform | One of: All platforms (summary), YouTube, YouTube Shorts, Instagram Reels, Instagram Feed, Instagram Stories, TikTok, LinkedIn, X (Twitter), Facebook Feed, WhatsApp Status, Snapchat (web upload) | All platforms (summary) |

### Fix for a platform

Search name: `platform-fix` · runs on the Devvy engine · press Run

One click to make a video fit a platform: reframe to its shape (bars, blur or crop), cut it to the longest allowed length, cap the frame rate, compress to the size limit, and save as MP4 (H.264 and AAC). Checks the result again.

- Length is cut from the end. A video shorter than a platform's minimum cannot be made longer; join another clip to it.
- When nothing is off, nothing is encoded.
- Sent to the Devvy backend on this machine and processed with ffmpeg. Progress and a Cancel button appear while it works.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Platform | One of: YouTube, YouTube Shorts, Instagram Reels, Instagram Feed, Instagram Stories, TikTok, LinkedIn, X (Twitter), Facebook Feed, WhatsApp Status, Snapchat (web upload) | Instagram Reels |
| Fit | How a picture of another shape is fitted: bars keep the whole picture, a blurred copy fills the bars with the video itself, crop fills the frame and cuts the edges off. One of: Add bars (letterbox), Blurred copy behind, Fill and crop the edges | Blurred copy behind |
| Bar colour | Colour | #000000 |

## Sound Generators

Play a steady tone or white, pink or brown noise, and make binaural beats, telephone dial tones and frequency sweeps on this device. Save as WAV, or as MP3, M4A, Opus, OGG or FLAC through the backend.

### Tone and noise

Search name: `tone-and-noise` · runs on the device · updates as you type

Plays a steady tone at a frequency you choose, or continuous white, pink or brown noise, and saves either as a WAV audio file. Use a tone to test speakers and hearing range or to tune an instrument, and noise to mask background sound or test audio equipment.

1. Tone: choose the Tone tab, set the frequency in Hz (hertz, vibrations per second) by typing, dragging the slider or picking a preset, choose a waveform, and press Play.
2. Noise: choose the Noise tab, pick a colour and press Play.
3. Set the volume with the slider. Changes apply while the sound plays.
4. To save a file, set its length in seconds and press Download WAV.

- Start quietly, especially with headphones. Loud steady tones can damage hearing and small speakers.
- Tones cover 20 Hz to 20,000 Hz, roughly the range of human hearing. Laptop and phone speakers cannot reproduce the lowest notes, and many adults cannot hear the highest.
- The nearest musical note is shown with how far off it is in cents (hundredths of a semitone), taking A4 as 440 Hz. Snap moves to that note exactly, and ÷2 and ×2 move down or up an octave.
- Waveform changes the character of a tone: sine is pure, triangle is slightly brighter, and square and sawtooth are harsh and buzzy.
- White noise is a bright hiss, pink noise is softer and more even like steady rain, and brown noise is a deep rumble.
- Files are 16-bit WAV at 44.1 kHz and up to 600 seconds long. Tones are mono; noise can be stereo. The expected file size is shown before you download.

### Binaural beats

Search name: `binaural-beats` · runs on the device, or on the Devvy engine when it is running · updates as you type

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
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### DTMF dial tones

Search name: `dtmf-generator` · runs on the device, or on the Devvy engine when it is running · updates as you type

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
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

### Frequency sweep

Search name: `frequency-sweep` · runs on the device, or on the Devvy engine when it is running · updates as you type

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
| Save as | WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note. One of: WAV (lossless, made on this device), MP3 (backend), M4A (AAC), Opus, OGG Vorbis (backend), FLAC (lossless, smaller) | WAV (lossless, made on this device) |
| Bitrate / quality | VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music. One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Bit depth | 16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale. One of: 16-bit, 24-bit, 32-bit float | 16-bit |
| Bit depth | FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only. One of: 16-bit, 24-bit | 16-bit |

Also found by searching for: Tone generator (`tone-generator`), Noise generator (`noise-generator`).

## Subtitles

Convert subtitles between SRT and WebVTT, shift or stretch their timing, burn them into a video, or add them as a track the viewer can switch on and off.

### SRT / VTT converter

Search name: `subtitle-converter` · runs on the device · updates as you type

Converts a subtitle file between the two common text formats: SRT (SubRip), used by most media players and upload sites, and WebVTT, used by web browsers. Use it when a player or website asks for the format you do not have.

1. Paste the subtitle text, or add the .srt or .vtt file.
2. Leave "Convert to" on "The other format", or pick one. Choosing the format the file already has rewrites it cleanly.
3. Copy or download the result. The Details tab counts the cues and points out anything unusual.

Example:

```
in:  1
00:00:01,000 --> 00:00:03,500
Welcome to the <i>show</i>.
out: WEBVTT

00:00:01.000 --> 00:00:03.500
Welcome to the <i>show</i>.
```

SRT times use a comma before the milliseconds and WebVTT a full stop; WebVTT starts with a WEBVTT line and needs no cue numbers.

- A cue is one subtitle: a start time, an end time and the text shown between them.
- Italic, bold and underline tags are kept. Font and colour tags, karaoke timing and positioning codes such as {\an8} are removed, because the other format has no equivalent. A WebVTT speaker tag becomes a "Name: " prefix.
- WebVTT cue settings (position, alignment) are kept when writing WebVTT and dropped when writing SRT, which has no place for them. STYLE, REGION and NOTE blocks are not carried over.
- Cues are numbered again from 1 and sorted by start time. Blocks that cannot be read as a cue are left out and counted on the Details tab.
- ASS and SSA subtitle files are not read here.

Input:

- Subtitles (SRT or WebVTT): text. Type, paste, drop a file or open one.
- Or a subtitle file: one file (.srt, .vtt, text/vtt, application/x-subrip, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Convert to | WebVTT is what web pages and HTML video players use. SRT is what most desktop players, televisions and video sites accept. One of: The other format, WebVTT (.vtt), SubRip (.srt) | The other format |

### Shift / resync

Search name: `subtitle-shift` · runs on the device · updates as you type

Fixes subtitles that are out of step with the video. Shift moves every subtitle by the same amount; Speed correction stretches or squeezes the timing when the subtitles drift further out as the video plays.

1. Paste the subtitle text, or add the file.
2. If the subtitles are late or early by a constant amount, set Shift: note how many seconds late a line appears and enter that as a negative number.
3. If they start right and drift, choose the frame rates under Speed correction instead (or as well).
4. Download the result and try it with the video.

Example:

```
in:  A cue at 00:00:04,000 --> 00:00:06,200 with Shift 1.5 s
out: 00:00:05,500 --> 00:00:07,700
```

- The speed factor is applied first, then the shift.
- A cue moved wholly before the start of the video is dropped, and one that straddles the start begins at zero. The Details tab counts both.
- "Only cues from" and "Only cues before" limit which cues move; the rest keep their times. Cues are sorted again afterwards, so a large partial shift can change their order.
- Frame rates: films are shot at 24 (or 23.976) frames per second and sped up to 25 for European television, which makes them 4% shorter. Subtitles made for one version drift on the other by about 2.5 seconds per minute.

Input:

- Subtitles (SRT or WebVTT): text. Type, paste, drop a file or open one.
- Or a subtitle file: one file (.srt, .vtt, text/vtt, application/x-subrip, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Shift | Positive makes the subtitles appear later, negative earlier. Use it when the subtitles are early or late by the same amount all the way through. Number, from -36000 to 36000 (s) | 1.5 s |
| Speed correction | Use it when the subtitles start in sync and drift further out as the video goes on. That happens when they were timed for a version of the film at a different frame rate. One of: No change, Timed for 23.976 fps, video is 25 fps (PAL speed-up), Timed for 25 fps, video is 23.976 fps, Timed for 24 fps, video is 25 fps, Timed for 25 fps, video is 24 fps, Timed for 23.976 fps, video is 24 fps, Timed for 24 fps, video is 23.976 fps, Custom factor | No change |
| Factor | Every time is multiplied by this before the shift is added. Above 1 stretches the subtitles out. Number, from 0.5 to 2 | 1 |
| Only cues from | Cues that start before this time are left alone. Use it when the subtitles go out of sync part-way through, for example after an advert break was cut out. Number, from 0 (s) | 0 s |
| Only cues before | 0 means to the end. Number, from 0 (s) | 0 s |
| Save as | One of: The same format, SubRip (.srt), WebVTT (.vtt) | The same format |

### Burn subtitles into video

Search name: `burn-subtitles` · runs on the device, or on the Devvy engine when it is running · press Run

Draws the subtitles onto the picture itself, so they are always visible and work everywhere, including social media and players with no subtitle support. The video is re-encoded.

1. Add the video and the .srt or .vtt file.
2. Set the text size, colours and position.
3. Press Run. Play the result to check the timing; if the text is early or late, set Shift and run again.

- Burned-in subtitles cannot be switched off or removed afterwards. To keep them optional, use "Add a subtitle track" instead.
- The video is re-encoded at high quality, which takes about as long as playing it on a fast machine and loses a little quality. The sound is copied untouched.
- Italic, bold and underline in the subtitle file are drawn. Long lines are wrapped to fit 90% of the width.
- On this device the text is drawn by the browser with the system sans-serif font; on the backend it is drawn by libass. Sizes and positions match, the exact letter shapes do not. Scripts that need complex shaping (Arabic, Indic scripts) and right-to-left text are handled more reliably by the backend.
- To see the subtitles over the video before exporting, open Video Trim & Crop and use its Subtitles tab.
- Shift and Speed correction are applied to the subtitle times before they are added, so a file that is a little out of sync can be fixed in the same step.
- "This device" uses the browser (WebCodecs, through the mediabunny library) and uploads nothing. "Backend (ffmpeg)" uploads the video and the subtitle text to the Devvy backend on this machine. Automatic uses this device when it can do the job and the video is under 1 GB, and the Details tab says which engine ran and why.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts). Drop, browse or paste.
- Subtitle file: one file (.srt, .vtt, text/vtt, application/x-subrip, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Text size | 5% is the size most players use. Slider from 2 to 12 % of height | 5 % of height |
| Text colour | Colour | #ffffff |
| Outline colour | Colour | #000000 |
| Position | One of: Bottom, Top | Bottom |
| Distance from the edge | Slider from 0 to 30 % of height | 5 % of height |
| Dark box behind the text | Easier to read over a busy picture than an outline alone. On or off | Off |
| Bold | On or off | Off |
| Shift | Positive makes the subtitles appear later, negative earlier. Use it when the subtitles are early or late by the same amount all the way through. Number, from -36000 to 36000 (s) | 0 s |
| Speed correction | Use it when the subtitles start in sync and drift further out as the video goes on. That happens when they were timed for a version of the film at a different frame rate. One of: No change, Timed for 23.976 fps, video is 25 fps (PAL speed-up), Timed for 25 fps, video is 23.976 fps, Timed for 24 fps, video is 25 fps, Timed for 25 fps, video is 24 fps, Timed for 23.976 fps, video is 24 fps, Timed for 24 fps, video is 23.976 fps, Custom factor | No change |
| Factor | Every time is multiplied by this before the shift is added. Above 1 stretches the subtitles out. Number, from 0.5 to 2 | 1 |

### Add a subtitle track

Search name: `mux-subtitles` · runs on the device, or on the Devvy engine when it is running · press Run

Adds subtitles to a video file as their own track. The picture and sound are not touched, so there is no quality loss and it finishes in seconds. The viewer turns the subtitles on in the player's subtitle menu.

1. Add the video and the .srt or .vtt file.
2. Set the language code so players label the track correctly.
3. Press Run.

- Not every player shows subtitle tracks inside MP4 files: VLC, mpv, QuickTime and most televisions do; web browsers do not show them unless the page turns them on; most social media sites ignore them. For those, burn the subtitles in instead.
- MKV can hold any video with any subtitles. MP4 stores them as timed text. WebM stores WebVTT and only takes VP8, VP9 or AV1 video with Opus or Vorbis sound.
- Nothing is re-encoded. If the video or sound does not fit the chosen file type, the job stops and says so rather than re-encoding; choose MKV.
- On this device the track is written as WebVTT, which MP4, MKV and WebM can carry; a MOV file becomes an MP4 with the same video and sound. The backend writes the usual format for each container (mov_text for MP4 and MOV, SRT for MKV, WebVTT for WebM) and keeps subtitle tracks the file already has.
- Shift and Speed correction are applied to the subtitle times before they are added, so a file that is a little out of sync can be fixed in the same step.
- "This device" uses the browser (WebCodecs, through the mediabunny library) and uploads nothing. "Backend (ffmpeg)" uploads the video and the subtitle text to the Devvy backend on this machine. Automatic uses this device when it can do the job and the video is under 1 GB, and the Details tab says which engine ran and why.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts). Drop, browse or paste.
- Subtitle file: one file (.srt, .vtt, text/vtt, application/x-subrip, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Save as | One of: The same kind of file, MP4, MKV (holds anything), WebM | The same kind of file |
| Language code | A three-letter ISO 639-2 code, such as eng, spa, fra, deu, hin. Players show it in their subtitle menu. Use und if unknown. Text. Accepts {{variables}}. | eng |
| Track name | Optional. Shown by players that list tracks by name (mostly for MKV). Text. Accepts {{variables}}. |  |
| Show by default | Marks the track as the default so players that honour the flag switch it on. Backend only; on this device the flag is left for the player to decide. On or off | On |
| Shift | Positive makes the subtitles appear later, negative earlier. Use it when the subtitles are early or late by the same amount all the way through. Number, from -36000 to 36000 (s) | 0 s |
| Speed correction | Use it when the subtitles start in sync and drift further out as the video goes on. That happens when they were timed for a version of the film at a different frame rate. One of: No change, Timed for 23.976 fps, video is 25 fps (PAL speed-up), Timed for 25 fps, video is 23.976 fps, Timed for 24 fps, video is 25 fps, Timed for 25 fps, video is 24 fps, Timed for 23.976 fps, video is 24 fps, Timed for 24 fps, video is 23.976 fps, Custom factor | No change |
| Factor | Every time is multiplied by this before the shift is added. Above 1 stretches the subtitles out. Number, from 0.5 to 2 | 1 |

## Teleprompter

Scroll a script at a steady speaking pace while you read to camera: words-per-minute speed, text size, mirror mode for prompter glass, countdown, full screen, keyboard, remote and foot-pedal control, and your camera behind the text with an optional recording.

A teleprompter in the app. Paste your script, set a speaking pace in words per minute, and the text scrolls past a reading line so you can look at the camera while you read. Mirror it for teleprompter glass, control it from the keyboard, a presentation remote or a foot pedal, and show your camera behind the text to frame and record yourself.

1. Paste or type your script on the Script tab. Leave an empty line between paragraphs. Notes in [square brackets], such as [pause], are shown smaller and not counted as words.
2. Set the speed, text size and width. The header shows the word count and the reading time at that speed.
3. Press Start. After the countdown the text scrolls past the reading line.
4. Use Space to pause and resume, Up and Down to change speed, and Page Up and Page Down to jump a paragraph. Press F or double-click for full screen.
5. To record yourself, turn on Camera behind the text and press Record. The video is saved when you press Stop recording.

Example:

```
in:  A 300-word script at 150 words per minute
out: Reads in 2:00; the text scrolls at a constant speed so the last line reaches the reading line after two minutes.
```

- Speed is in words per minute, so changing the text size or width keeps the same pace: the scroll speed is worked out from the height of the text and the number of words. A natural speaking pace is about 130 to 160 words a minute.
- Remotes and pedals: presentation clickers and Bluetooth foot pedals usually send Page Down and Page Up (next and previous paragraph), the arrow keys, or B and full stop (start and pause), and all of these work. Click the prompter once first so it has the keyboard focus.
- Mirror left to right is for beam-splitter glass rigs, which show the screen reflected. Flip upside down suits rigs with the screen mounted above the lens.
- The camera is shown mirrored, like a mirror. A recording is saved as the browser records it, usually WebM (MP4 in Safari), with the microphone. Convert or trim it with the Video Studio or the Recorders screen.
- Your script and settings are kept on this device for next time. Nothing is uploaded.

Also found by searching for: Teleprompter app (`teleprompter-online`), Script scroller (`script-scroller`), Mirrored teleprompter (`mirror-teleprompter`).

## Video Tools

Convert, compress, resize, rotate and speed up video, remove or extract its sound, and make GIFs and animated WebP, on this device with the browser's own encoders or with ffmpeg on the Devvy backend: you choose the engine. Frames, contact sheets and the inspector use the backend.

### Convert format

Search name: `video-converter` · runs on the device, or on the Devvy engine when it is running · press Run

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
- On this device: changing the container only, and any preset whose codecs this browser can encode (H.264 with AAC almost everywhere; VP9, AV1, H.265 and Opus depend on the browser and machine). ProRes, MP3 sound and keeping subtitle tracks from the file always use the backend. Quality on this device is a constant quantiser rather than ffmpeg's CRF, and the Encoder effort option has no effect.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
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

Search name: `video-compress` · runs on the device, or on the Devvy engine when it is running · press Run

Makes a video file smaller, either by choosing how good it should look or by naming the size it must fit under. Use it to get a video under an email, chat or upload limit, or to save disk space.

1. Add a video file.
2. Choose what to aim for: a quality level, or a file size in MB.
3. Optionally lower the resolution or frame rate; both reduce the size a great deal.
4. Press Run. The progress toast shows an estimated size before the full encode, and the Sizes tab shows what was saved.

- CRF is the quality setting used by video encoders: lower numbers look better and make larger files. 18 is hard to tell from the original, 28 is a good balance, 35 is visibly rough.
- H.264 plays on every device. H.265 and AV1 give smaller files at the same quality but take longer to encode and do not play on some older devices and browsers.
- When aiming for a file size, the Sizes tab reports the final size and how far it is from the target. On the backend, two-pass lands within a few percent. A single-pass result (two-pass off, the hardware encoder, or AV1) that misses by more than 5% is encoded again automatically with the software two-pass encoder (H.264 for a hardware H.264 miss, H.265 for H.265, and VP9-style two-pass AV1 where the encoder supports it), and the Sizes tab says so. On this device there is no two-pass: the size is checked after encoding and the video is encoded once more at a corrected bitrate if it missed by more than 5%. A very small target for a long video gives a blocky picture; lower the resolution as well.
- If the source was already heavily compressed the result can come out larger. The Sizes tab says so; choose a lower quality or a smaller resolution.
- The result is MP4, or WebM when the codec is VP9. To choose audio tracks or keep subtitles, use Convert format.
- On this device the Quality number is a constant quantiser, which looks about the same as the CRF of that number but usually gives a somewhat larger file; there is no size estimate before encoding and Encoder effort has no effect. For the smallest file at a given quality, choose the backend.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Aim for | One of: A quality level, A file size | A quality level |
| Quality | CRF on the H.264 scale; it is translated for the other codecs so the same label looks about the same. One of: Visually lossless (CRF 18), Very high (CRF 21), High (CRF 23), Good (CRF 26), Balanced, small file (CRF 28), Low (CRF 31), Very low (CRF 35), Custom CRF | Balanced, small file (CRF 28) |
| CRF | Lower looks better and is larger. 18 is visually lossless, 23 high, 28 balanced, 35 rough. Slider from 14 to 45 | 28 |
| Target size | 10 MB suits Discord, 16 MB WhatsApp, 25 MB most email. Number, from 0.1 (MB) | 25 MB |
| Two-pass encode | Backend only. Analyses the whole video first so the bits go where they are needed and the size lands close to the target. The hardware encoder and AV1 encode in one pass; if that result misses the target by more than 5% the video is encoded again with the software two-pass encoder. On or off | On |
| Codec | Only codecs that this device or the ffmpeg on the backend can encode are listed. One marked "backend only" has no encoder in this browser, so choosing it sends the job to the backend. One of: H.264 (plays everywhere), H.265 / HEVC (about 40% smaller, slower), AV1 (smallest, slowest to encode), VP9 (WebM) | H.264 (plays everywhere) |
| Use the hardware encoder | Apple VideoToolbox on a Mac: several times faster, but larger files than the software encoder at the same quality. On or off | Off |
| Resolution | Videos smaller than this are left as they are. One of: Keep original, 2160p (4K), 1440p, 1080p, 720p, 480p, 360p | Keep original |
| Frame rate | Pictures per second. Halving 60 fps to 30 saves a lot of space and is fine for most footage except fast action and games. One of: Keep original, 60 fps, 30 fps, 24 fps, 15 fps | Keep original |
| Encoder effort | Slower presets give a smaller file at the same quality. One of: Very fast, Fast, Medium, Slow, Very slow (smallest) | Medium |
| Audio | One of: 64 kbps, 96 kbps, 128 kbps, 160 kbps, 192 kbps, 256 kbps, Remove the sound | 128 kbps |

### Resize

Search name: `video-resize` · runs on the device, or on the Devvy engine when it is running · press Run

Changes the pixel dimensions of a video, for example 4K down to 1080p. Use it to make a smaller file or to match the resolution a platform or screen asks for.

- The presets set the height (720p is 720 pixels high) and work out the width so the picture keeps its shape.
- With Custom, set one of width or height to 0 to keep the shape. If you enter both and they do not match the original shape, the picture is stretched.
- Choosing a size larger than the original enlarges the video. It does not add detail and makes the file bigger.
- The video is re-encoded, so there is a small quality loss. The file keeps its type if it is MP4, MOV, MKV or WebM; anything else becomes MP4.
- On this device the picture is scaled by the browser and the sound is copied untouched. The backend uses Lanczos resampling, which is a little sharper when shrinking a great deal.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Size | One of: 2160p (4K), 1440p, 1080p, 720p, 480p, 360p, Custom | 720p |
| Width | Set width or height to 0 to keep the shape. Number, from 0 (px) | 1280 px |
| Height | Number, from 0 (px) | 0 px |

### Rotate / flip

Search name: `video-rotate` · runs on the device, or on the Devvy engine when it is running · press Run

Turns a video that plays sideways or upside down, or mirrors it. Typical use: a phone video that was recorded in the wrong orientation.

- Normally the video is re-encoded with the pixels turned, which works in every player but takes time and loses a little quality.
- "Instant, without re-encoding" changes only a note in the file that tells players which way up to show it. It is immediate and lossless, works for MP4 and MOV only, and is not offered for mirroring. On this device it needs no encoder at all, so it works in any browser.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Change | One of: Rotate 90 degrees clockwise, Rotate 90 degrees anticlockwise, Rotate 180 degrees, Mirror left to right, Flip top to bottom | Rotate 90 degrees clockwise |
| Instant, without re-encoding | MP4 and MOV only. Sets the rotation flag that players follow. A few older players and some websites ignore it; leave this off for those. On or off | Off |

### Speed

Search name: `video-speed` · runs on the device, or on the Devvy engine when it is running · press Run

Plays a video faster or slower: a time-lapse from a long recording, or slow motion from a short one. Voices and music keep their normal pitch.

- Slowing down repeats existing frames, so it looks less smooth than true slow motion shot at a high frame rate.
- Sound stretched by a large amount (below 0.5x or above 2x) starts to sound artificial. Turn "Keep the sound" off to drop it.
- The video is re-encoded.
- On this device the sound is stretched with WSOLA, which keeps the pitch but can sound grainy on music and at large changes; the backend uses Rubber Band, which is cleaner. For music, choose the backend or turn the sound off. On this device a video over 45 minutes with sound is sent to the backend, because the whole soundtrack has to be held in memory.
- When speeding up on this device, frames are dropped so the result plays at the original frame rate.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Speed | 2x plays twice as fast and halves the length. 0.5x is half-speed slow motion. Slider from 0.25 to 4 x | 2 x |
| Keep the sound | On or off | On |

### Remove sound

Search name: `mute-video` · runs on the device, or on the Devvy engine when it is running · press Run

Removes all sound from a video and leaves the picture exactly as it was. Use it before sharing a clip with unwanted background noise or conversation.

- The picture is copied, not re-encoded, so it is fast and loses no quality. Every audio track is removed.
- On this device this needs no encoder, so it works in every browser and with the backend offline, for MP4, MOV, MKV and WebM files.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |

### Extract audio

Search name: `extract-audio` · runs on the device, or on the Devvy engine when it is running · press Run

Saves the sound of a video as an audio file, for example the music from a concert clip or the speech from a recorded meeting.

- "Original track, no re-encode" copies the sound exactly as it is stored, with no quality loss. The file type follows what the video contains, usually M4A for MP4 and MOV files.
- The other choices re-encode the sound. Bitrate is the amount of data per second of sound: 192 kbps MP3 is fine for most uses. FLAC and WAV keep everything but are much larger, and cannot restore quality the video never had.
- On this device: "Original track" works in every browser. M4A (AAC), Opus and FLAC need the browser to have that encoder; WAV always works. MP3 has no freely licensed encoder for browsers and OGG Vorbis has no browser encoder, so those two are always made by the backend (ffmpeg). Automatic sends them there and says so.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
| Save as | One of: Original track, no re-encode (lossless), MP3, M4A (AAC), Opus, OGG Vorbis, FLAC (lossless), WAV (lossless) | MP3 |
| Bitrate / quality | One of: VBR, best quality, VBR, high quality, VBR, medium (smaller), 320 kbps, 256 kbps, 192 kbps, 160 kbps, 128 kbps, 96 kbps, 64 kbps, 48 kbps, 32 kbps | 192 kbps |
| Audio track | Most videos have one soundtrack. Films and screen recordings may have more, for example other languages or a separate microphone track. The Inspector lists them. One of: Track 1, Track 2, Track 3, Track 4, Track 5, Track 6 | Track 1 |

### Video to GIF

Search name: `video-to-gif` · runs on the device, or on the Devvy engine when it is running · press Run

Turns part of a video into an animated image that plays by itself with no sound, for chat messages, documentation and bug reports. GIF works everywhere; animated WebP is much smaller and sharper where it is supported.

1. Add a video file.
2. Set Start and End in seconds to choose the part to use. Keep it short.
3. Set the width and frame rate. These two have the largest effect on file size.
4. Press Run, then check the size on the Details tab.

- GIF is an old format limited to 256 colours per frame, and its files are large: a 5 second clip at 480 pixels wide is often several MB. If the result is too big, reduce the width, frame rate, length or number of colours, or switch to WebP.
- Dithering mixes dots of the available colours to imitate the missing ones. It hides banding in gradients but makes the file larger.
- APNG is an animated PNG with full colour and no loss. It is saved with a .png extension and is the largest of the three.
- Sound is never included. The clip is limited to 10 minutes.
- On this device: the frames are decoded by the browser (WebCodecs) and the GIF is built in script, with the same colour count, dithering and looping choices. "Tuned to what moves" and "whole picture" both give one palette for the whole clip here. Animated WebP is built from WebP stills the browser encodes, so it needs a browser that can encode WebP, and each frame is a whole picture, which makes the file larger than ffmpeg's. APNG, and animations of more than 2,000 frames, always use the backend.
- Engine: "This device" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.

Input:

- Video file: one file (video/*, .mkv, .mov, .avi, .webm, .flv, .wmv, .m4v, .ts, .mts, .3gp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Engine | Where the work is done. "This device" uses the browser's own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead. One of: Automatic (this device when it can), This device, Backend (ffmpeg) | Automatic (this device when it can) |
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

### Extract frames

Search name: `video-frames` · runs on the Devvy engine · press Run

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

Search name: `video-thumbnails` · runs on the Devvy engine · press Run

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

Search name: `video-inspector` · runs on the Devvy engine · press Run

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

Trim a video on a zoomable timeline with a thumbnail strip and frame-by-frame stepping, crop it by dragging a box on the picture, or preview subtitles over it and add them. The video plays on this device for editing; the export runs on this device (WebCodecs) or on the Devvy backend (ffmpeg), with progress and cancel.

Cuts a video shorter, crops its picture, or adds subtitles to it, with a preview of every edit. Trim keeps the part between an In point and an Out point on a timeline you can zoom into. Crop keeps a rectangle of the picture, for example to remove black bars or to turn a wide video into a square or vertical one. Subtitles shows an SRT or WebVTT file over the video so you can check and fix its timing, then burns it in or adds it as a track. The export runs on this device or on the Devvy backend (ffmpeg): you choose.

1. Drop a video on the screen. It plays here straight away.
2. Trim video: drag the two handles on the timeline, or move the playhead and press I for the In point and O for the Out point. Left and right arrows step one frame, Shift with an arrow steps one second, Space plays the selection. Exact times can be typed in the In and Out fields.
3. Zoom the timeline for fine cuts: turn the mouse wheel over it (or press + and -), hold Shift and turn the wheel to scroll, drag the bar under the timeline, press 0 to see the whole video again. The thumbnails are redrawn for the part in view.
4. Choose how to cut: "On the exact frame" or "Fast, no quality loss".
5. Crop video: switch to the Crop tab and drag the box on the picture, or its corners and edges. Pick a Shape such as 9:16 or 1:1 to lock the proportions, or type the size and position in pixels.
6. Preview subtitles on a video: switch to the Subtitles tab, load an .srt or .vtt file (or drop it on the screen) and play the video. If the text is early or late, change Shift until it matches the speech; choose a Speed correction if it drifts. Then choose "Burned in" or "As a track".
7. Check the Engine line, press Export, then Download.

- Engine: "This device" exports with the browser's own decoders and encoders (WebCodecs, through the mediabunny library). Nothing is uploaded and it works with the backend offline. "Backend (ffmpeg)" uploads the video to the Devvy backend on this machine. Automatic uses this device when it can do the job and the file is under 1 GB; the line under Engine always says which one will run and, when it is the backend, why.
- What this device can do depends on the browser. Copying needs nothing: a fast cut, an exact cut whose In and Out both fall on keyframes, and adding a subtitle track work everywhere, for MP4, MOV, MKV and WebM. Re-encoding (an exact cut between keyframes, crop, burned-in subtitles) needs WebCodecs with a decoder for the video and an encoder that fits the file type, which current Chrome, Edge and Safari have for H.264. AVI, FLV and WMV files, and videos the browser cannot decode, go to the backend.
- "On the exact frame" lands the cut exactly where you put it. On this device, when both points fall on keyframes the video is copied untouched; otherwise it is re-encoded at high quality. The backend always re-encodes for an exact cut. The result line says what was done.
- "Fast, no quality loss" copies the video untouched and finishes in seconds, but a video can only be cut cleanly at certain frames (keyframes), so the start moves back to the nearest one before your In point. The result can begin up to a few seconds earlier than chosen, and the result line says by how much.
- Cropping always re-encodes the video. Crop sizes are rounded to even numbers of pixels because video encoders require it.
- To trim and crop (or trim and subtitle) in one export, set the range on the Trim tab, then turn on "Also trim to the In and Out points" on the other tab. Exporting from the Trim tab ignores the crop box and the subtitles.
- Subtitles: "Burned in" draws the text into the picture, so it shows in every player and cannot be switched off; the video is re-encoded. "As a track" adds the subtitles beside the video, nothing is re-encoded, and the viewer turns them on in the player; not every player shows tracks inside MP4 files. The preview uses the same size, position and box as a burned-in export. "Save as .srt" and "Save as .vtt" download the subtitles with your shift applied.
- On this device burned-in text is drawn by the browser with the system sans-serif font; on the backend it is drawn by libass. Sizes and positions match, letter shapes differ slightly. A MOV file cannot carry a subtitle track on this device and becomes an MP4.
- The thumbnail strip is decoded on this device when it can be, and drawn by the backend otherwise. With neither (the backend offline and no WebCodecs) the timeline still works, without pictures. Frame stepping uses the real frame rate when the device or the backend could read it, and assumes 30 frames per second otherwise.
- Formats this device cannot play (for example some MKV, AVI or HEVC files) are shown as still frames fetched from the backend, without playback.
- The device engine builds the result in memory, so files over 1 GB go to the backend unless you choose "This device", and files over 2 GB are more than a browser can hold and need the backend. The backend keeps an uploaded video for a limited time; if it has expired when you export, the file is sent again and you press Export once more.
- The result keeps the file type if it is MP4, MOV, MKV or WebM; anything else becomes MP4.

Also found by searching for: Trim video (`video-trim`), Crop video (`video-crop`), Preview subtitles on a video (`video-subtitle-preview`).
