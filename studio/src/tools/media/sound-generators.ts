import { defineTool, Idle } from '~/core/types';
import { toneAndNoiseMode } from '../utilities/_sound';
import { num } from '~/tools/_shared/files';
import { binaural, dtmf, dtmfKeys, sweep, DTMF } from './_dsp';
import { saveOptions } from './_formats';
import { audioResult } from './_progress';

const rateOpt = { id: 'rate', label: 'Sample rate', kind: 'select' as const, default: '44100', choices: [{ value: '44100', label: '44,100 Hz' }, { value: '48000', label: '48,000 Hz' }, { value: '96000', label: '96,000 Hz' }], help: "How many measurements of the sound are stored per second. A file can only hold tones up to half this number, so 44,100 Hz reaches 22,050 Hz, past the limit of human hearing." };
const volOpt = { id: 'volume', label: 'Volume', kind: 'range' as const, default: 50, min: 1, max: 100, unit: '%', help: "100% is the loudest a file can hold. Start low: pure tones sound louder than music at the same setting." };
const SAVE_NOTE = "Save as: WAV is written on this device at the chosen bit depth. MP3, M4A, Opus, OGG and FLAC are encoded by the Devvy backend (ffmpeg), which means the audio is uploaded to it. If the backend is offline you get a 16-bit WAV instead, with a note saying so.";
const within = (v: number, lo: number, hi: number, what: string) => { if (!(v >= lo && v <= hi)) throw new Error(`${what} must be between ${lo} and ${hi}.`); return v; };

const BANDS: Record<string, { beat: number; label: string }> = {
  delta: { beat: 2, label: 'Delta, 2 Hz (deep sleep)' }, theta: { beat: 6, label: 'Theta, 6 Hz (drowsy, meditative)' },
  alpha: { beat: 10, label: 'Alpha, 10 Hz (relaxed)' }, beta: { beat: 20, label: 'Beta, 20 Hz (alert)' }, gamma: { beat: 40, label: 'Gamma, 40 Hz (focused)' },
};

export default defineTool({
  id: 'sound-generators', name: 'Sound Generators', category: 'media', icon: 'AudioWaveform',
  description: 'Play a steady tone or white, pink or brown noise, and make binaural beats, telephone dial tones and frequency sweeps on this device. Save as WAV, or as MP3, M4A, Opus, OGG or FLAC through the backend.',
  keywords: ['tone', 'generator', 'sine', 'test tone', 'wav', 'noise', 'white noise', 'pink noise', 'brown noise', 'frequency', 'hz'],
  aliases: [
    { id: 'tone-generator', name: 'Tone generator', mode: 'tone-and-noise', keywords: ['sine wave', 'frequency', 'hz', 'test tone', '440', 'tuning'] },
    { id: 'noise-generator', name: 'Noise generator', mode: 'tone-and-noise', keywords: ['white noise', 'pink noise', 'brown noise', 'sleep', 'focus', 'masking'] },
  ],
  modes: [
    toneAndNoiseMode,
    { id: 'binaural-beats', name: 'Binaural beats', usesBackendWhenAvailable: true, description: 'A slightly different tone in each ear. Through headphones the difference is heard as a slow beat.',
      keywords: ['binaural', 'brainwave', 'alpha', 'theta', 'delta', 'focus', 'sleep'],
      options: [
        { id: 'band', label: 'Beat', kind: 'select', default: 'alpha', choices: [...Object.entries(BANDS).map(([value, b]) => ({ value, label: b.label })), { value: 'custom', label: 'Custom' }] },
        { id: 'beat', label: 'Beat frequency', kind: 'number', default: 10, min: 0.5, max: 100, step: 0.5, unit: 'Hz', showIf: (o) => o.band === 'custom' },
        { id: 'carrier', label: 'Base tone (left ear)', kind: 'number', default: 200, min: 40, max: 1500, step: 10, unit: 'Hz', help: "The pitch you hear. The right ear gets this plus the beat frequency. 100 to 400 Hz is the usual range." },
        { id: 'duration', label: 'Length', kind: 'number', default: 60, min: 1, max: 900, step: 10, unit: 's' },
        volOpt, rateOpt, ...saveOptions(),
      ],
      help: { summary: "Makes a stereo file with a steady tone in the left ear and a slightly higher tone in the right. Through headphones the brain hears the difference as a slow pulsing, called a binaural beat. People use these for relaxation, sleep and focus sessions.", steps: ["Pick a beat from the list, or Custom to enter your own.", "Set the base tone and the length.", "Listen through headphones."], example: {"input": "Beat Alpha (10 Hz), base tone 200 Hz", "output": "Left ear 200 Hz, right ear 210 Hz, beat heard 10 Hz; file binaural-200hz-10hz.wav"}, notes: ["Headphones are required. Through speakers the two tones mix in the air and you hear an ordinary wobble instead.", "The mood descriptions on the beat list are the traditional labels for those brainwave bands. Evidence that listening changes mood or concentration is mixed; this is not a medical tool.", "The sound fades in and out over one second (less for files shorter than four seconds). Length is limited to 900 seconds (15 minutes).", "Low-bitrate MP3 and similar formats can blur the difference between the ears. Use WAV or FLAC, or a high bitrate.", SAVE_NOTE] },
      run: (ctx) => {
        const { opt } = ctx;
        const beat = opt.band === 'custom' ? within(num(opt.beat, 'a beat frequency'), 0.1, 100, 'Beat frequency') : BANDS[opt.band].beat;
        const carrier = within(num(opt.carrier, 'a base tone'), 20, 2000, 'Base tone');
        const dur = within(num(opt.duration, 'a length'), 0.5, 900, 'Length in seconds');
        return audioResult(ctx, binaural(carrier, beat, dur, opt.volume / 100, Number(opt.rate), Math.min(1, dur / 4)), `binaural-${carrier}hz-${beat}hz.wav`, '', [
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Left ear', value: `${carrier} Hz` }, { label: 'Right ear', value: `${carrier + beat} Hz` },
            { label: 'Beat heard', value: `${beat} Hz` }, { label: 'Note', value: 'Use headphones. Through speakers the two tones mix in the air instead.' },
          ] } }]);
      } },
    { id: 'dtmf-generator', name: 'DTMF dial tones', usesBackendWhenAvailable: true, description: 'The two-tone sounds a telephone keypad makes for each key.',
      keywords: ['dtmf', 'touch tone', 'phone', 'keypad', 'dial'],
      options: [
        { id: 'keys', label: 'Keys', kind: 'text', default: '0123 456 789 *#', placeholder: '0-9, *, #, A-D' },
        { id: 'tone', label: 'Tone length', kind: 'number', default: 120, min: 30, max: 2000, step: 10, unit: 'ms' },
        { id: 'gap', label: 'Pause between keys', kind: 'number', default: 80, min: 0, max: 2000, step: 10, unit: 'ms' },
        volOpt, rateOpt, ...saveOptions(),
      ],
      help: { summary: "Makes the tones a telephone keypad sends when you press its keys. DTMF (dual-tone multi-frequency) plays two fixed pitches at once for each key, which is how phone systems recognise what was dialled. Use it to test phone menus, voicemail systems and decoders, or as a sound effect.", example: {"input": "Keys: 1 5 #", "output": "Three tones. Frequencies tab: 1 = 697 and 1209 Hz, 5 = 770 and 1336 Hz, # = 941 and 1477 Hz", "note": "File name dtmf-15hash.wav"}, notes: ["Allowed keys are 0 to 9, *, # and the letters A to D (extra keys on some equipment). Spaces, hyphens, brackets, full stops and + are skipped, so a phone number can be pasted as written. Any other character gives an error.", "Up to 500 keys. Phone systems generally need tones and pauses of at least 40 to 50 ms each; the defaults are safely above that.", "Playing the result into a phone microphone works with many systems, but not all.", SAVE_NOTE] },
      run: (ctx) => {
        const { opt } = ctx;
        const keys = dtmfKeys(String(opt.keys ?? ''));
        if (!keys.length) throw new Idle('Type some keys to hear them');
        if (keys.length > 500) throw new Error('Use 500 keys or fewer.');
        const tone = within(num(opt.tone, 'a tone length'), 10, 5000, 'Tone length'), gap = within(num(opt.gap, 'a pause'), 0, 5000, 'Pause');
        return audioResult(ctx, dtmf(keys.join(''), tone, gap, opt.volume / 100, Number(opt.rate)), `dtmf-${keys.join('').replace(/\*/g, 'star').replace(/#/g, 'hash').slice(0, 40)}.wav`, '', [
          { title: 'Frequencies', output: { kind: 'table', columns: ['Key', 'Low tone (Hz)', 'High tone (Hz)'], rows: keys.map((k) => [k, DTMF[k][0], DTMF[k][1]]), filename: 'dtmf.csv' } }]);
      } },
    { id: 'frequency-sweep', name: 'Frequency sweep', usesBackendWhenAvailable: true, description: 'A sine tone that glides from one frequency to another, for testing speakers, headphones and rooms.',
      keywords: ['sweep', 'chirp', 'sine', 'speaker test', 'hearing test'],
      options: [
        { id: 'from', label: 'From', kind: 'number', default: 20, min: 1, max: 24000, step: 10, unit: 'Hz' },
        { id: 'to', label: 'To', kind: 'number', default: 20000, min: 1, max: 24000, step: 10, unit: 'Hz' },
        { id: 'duration', label: 'Length', kind: 'number', default: 10, min: 0.1, max: 600, step: 1, unit: 's' },
        { id: 'curve', label: 'Glide', kind: 'select', default: 'log', choices: [{ value: 'log', label: 'Logarithmic (equal time per octave)' }, { value: 'linear', label: 'Linear (equal time per Hz)' }] },
        volOpt, rateOpt, ...saveOptions(),
      ],
      help: { summary: "Makes a pure tone that glides smoothly from one pitch to another. Use it to test speakers and headphones for rattles and gaps, to find the range of your own hearing, or to measure how a room responds.", notes: ["Frequency is measured in hertz (Hz). Human hearing runs from about 20 Hz (deep bass) to 20,000 Hz at best, and less with age.", "Neither frequency can be above half the sample rate (22,050 Hz at 44,100 Hz). Choose a higher sample rate to go further.", "To sweep downwards, set From higher than To.", "Start with a low volume. Loud high tones can damage tweeters and hearing, and many small speakers cannot reproduce the lowest part at all.", "Lossy formats such as MP3 remove the highest frequencies, so use WAV or FLAC for testing.", SAVE_NOTE] },
      run: (ctx) => {
        const { opt } = ctx;
        const rate = Number(opt.rate);
        const from = within(num(opt.from, 'a start frequency'), 1, rate / 2, 'Start frequency'), to = within(num(opt.to, 'an end frequency'), 1, rate / 2, 'End frequency');
        const dur = within(num(opt.duration, 'a length'), 0.05, 600, 'Length in seconds');
        return audioResult(ctx, sweep(from, to, dur, opt.curve, opt.volume / 100, rate), `sweep-${from}-${to}hz.wav`);
      } },
  ],
});
