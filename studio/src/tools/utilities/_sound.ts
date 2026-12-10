import { Idle, type Mode } from '~/core/types';

/** The tone and noise player, a mode of Sound Generators (it was a screen of its own, `sound-generator`). */
export const toneAndNoiseMode: Mode = {
  id: 'tone-and-noise', name: 'Tone and noise', live: true,
  description: 'Play a steady tone or white, pink or brown noise, and save either as a WAV file.',
  keywords: ['sound', 'audio', 'frequency', 'hz', 'wav', 'test tone'],
  help: {
    summary: 'Plays a steady tone at a frequency you choose, or continuous white, pink or brown noise, and saves either as a WAV audio file. Use a tone to test speakers and hearing range or to tune an instrument, and noise to mask background sound or test audio equipment.',
    steps: [
      'Tone: choose the Tone tab, set the frequency in Hz (hertz, vibrations per second) by typing, dragging the slider or picking a preset, choose a waveform, and press Play.',
      'Noise: choose the Noise tab, pick a colour and press Play.',
      'Set the volume with the slider. Changes apply while the sound plays.',
      'To save a file, set its length in seconds and press Download WAV.',
    ],
    notes: [
      'Start quietly, especially with headphones. Loud steady tones can damage hearing and small speakers.',
      'Tones cover 20 Hz to 20,000 Hz, roughly the range of human hearing. Laptop and phone speakers cannot reproduce the lowest notes, and many adults cannot hear the highest.',
      'The nearest musical note is shown with how far off it is in cents (hundredths of a semitone), taking A4 as 440 Hz. Snap moves to that note exactly, and ÷2 and ×2 move down or up an octave.',
      'Waveform changes the character of a tone: sine is pure, triangle is slightly brighter, and square and sawtooth are harsh and buzzy.',
      'White noise is a bright hiss, pink noise is softer and more even like steady rain, and brown noise is a deep rumble.',
      'Files are 16-bit WAV at 44.1 kHz and up to 600 seconds long. Tones are mono; noise can be stereo. The expected file size is shown before you download.',
    ],
  },
  view: () => import('./_SoundView'),
  run: () => { throw new Idle('Tone and noise plays on its own screen and cannot run as a step.'); },
};
