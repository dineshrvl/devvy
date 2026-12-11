import { defineTool } from '~/core/types';

export default defineTool({
  id: 'teleprompter', name: 'Teleprompter', category: 'media', icon: 'ScrollText',
  description: 'Scroll a script at a steady speaking pace while you read to camera: words-per-minute speed, text size, mirror mode for prompter glass, countdown, full screen, keyboard, remote and foot-pedal control, and your camera behind the text with an optional recording.',
  keywords: ['teleprompter', 'prompter', 'autocue', 'script', 'scroll text', 'read to camera', 'speech', 'presentation', 'youtube'],
  help: {
    summary: 'A teleprompter in the app. Paste your script, set a speaking pace in words per minute, and the text scrolls past a reading line so you can look at the camera while you read. Mirror it for teleprompter glass, control it from the keyboard, a presentation remote or a foot pedal, and show your camera behind the text to frame and record yourself.',
    steps: [
      'Paste or type your script on the Script tab. Leave an empty line between paragraphs. Notes in [square brackets], such as [pause], are shown smaller and not counted as words.',
      'Set the speed, text size and width. The header shows the word count and the reading time at that speed.',
      'Press Start. After the countdown the text scrolls past the reading line.',
      'Use Space to pause and resume, Up and Down to change speed, and Page Up and Page Down to jump a paragraph. Press F or double-click for full screen.',
      'To record yourself, turn on Camera behind the text and press Record. The video is saved when you press Stop recording.',
    ],
    example: { input: 'A 300-word script at 150 words per minute', output: 'Reads in 2:00; the text scrolls at a constant speed so the last line reaches the reading line after two minutes.' },
    notes: [
      'Speed is in words per minute, so changing the text size or width keeps the same pace: the scroll speed is worked out from the height of the text and the number of words. A natural speaking pace is about 130 to 160 words a minute.',
      'Remotes and pedals: presentation clickers and Bluetooth foot pedals usually send Page Down and Page Up (next and previous paragraph), the arrow keys, or B and full stop (start and pause), and all of these work. Click the prompter once first so it has the keyboard focus.',
      'Mirror left to right is for beam-splitter glass rigs, which show the screen reflected. Flip upside down suits rigs with the screen mounted above the lens.',
      'The camera is shown mirrored, like a mirror. A recording is saved as the browser records it, usually WebM (MP4 in Safari), with the microphone. Convert or trim it with the Video Studio or the Recorders screen.',
      'Your script and settings are kept on this device for next time. Nothing is uploaded.',
    ],
  },
  view: () => import('./_TeleprompterView'),
  savesState: true,
  aliases: [
    { id: 'teleprompter-online', name: 'Teleprompter app', keywords: ['free teleprompter', 'prompter app', 'autocue online'] },
    { id: 'script-scroller', name: 'Script scroller', keywords: ['scrolling script', 'speech scroller', 'auto scroll text'] },
    { id: 'mirror-teleprompter', name: 'Mirrored teleprompter', keywords: ['mirror text', 'beam splitter', 'prompter glass', 'reverse text'] },
  ],
});
