import { defineTool } from '~/core/types';

export default defineTool({
  id: 'key-events', name: 'Keyboard Tester', category: 'developer', icon: 'Keyboard',
  description: 'Press any key to see its key, code, key code, location and modifiers, with the JavaScript to detect it.',
  help: {
    summary: 'Shows exactly what the browser reports when you press a key: the character (event.key), the physical key (event.code), the old numeric keyCode, which side of the keyboard it is on and which modifier keys are held. Use it when writing keyboard shortcuts, or to check that a key or keyboard works.',
    steps: [
      'Click the large panel so it says "Listening", then press any key or key combination.',
      'Read the four values, and copy the ready JavaScript condition or listener below them.',
      'The History on the right lists every press, newest first. Turn on "Key releases" or "Auto-repeat" to see those events too.',
      'Click anywhere outside the panel to give the keyboard back to the page.',
    ],
    notes: [
      'While the panel is listening it keeps every key, including Tab, Space and app shortcuts, so they can be inspected. The browser and operating system still keep a few for themselves, such as Cmd+Q, Alt+Tab and Ctrl+W, and those never reach the page.',
      'event.key changes with the keyboard layout and with Shift. event.code names the physical key and stays the same on every layout. Match by character for shortcuts such as Ctrl+S, and by physical key for game controls such as WASD.',
      'keyCode is deprecated and differs between browsers for some keys. Use it only for old code.',
      'On macOS no release event is sent for keys held together with Command, so "Held" is cleared when Command is released.',
      'History keeps the last 200 events and can be downloaded as CSV. Nothing typed here is stored or sent.',
    ],
  },
  keywords: ['keycode', 'key code', 'keyboard event', 'event.key', 'event.code', 'shortcut', 'key tester'],
  view: () => import('./_KeyboardView'),
  savesState: true,
  aliases: [{ id: 'keyboard-tester', name: 'Keyboard tester', keywords: ['keycode', 'key event', 'event.key', 'event.code', 'modifier keys', 'keyboard test'] }],
});
