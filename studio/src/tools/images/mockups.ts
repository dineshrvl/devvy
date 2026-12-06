import { defineTool, type HelpDoc, type Mode, type OptionSpec } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { canvasBlob } from '~/tools/_shared/image';
import { bitmapOf, composeShot, drawFrame, fileInput } from './_canvas';

function mockup(id: string, name: string, description: string, kind: string, extra: OptionSpec[], defaults: { c1: string; c2: string }, keywords?: string[]): Mode {
  return {
    id, name, description, keywords, inputs: fileInput,
    options: [
      ...extra,
      { id: 'theme', label: kind === 'phone' || kind === 'laptop' ? 'Device colour' : 'Window theme', kind: 'select', default: kind === 'phone' || kind === 'laptop' ? 'dark' : 'light',
        choices: kind === 'phone' || kind === 'laptop' ? [{ value: 'dark', label: 'Black' }, { value: 'light', label: 'Silver' }] : [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] },
      { id: 'bgKind', label: 'Background', kind: 'select', default: 'gradient', choices: [{ value: 'gradient', label: 'Gradient' }, { value: 'solid', label: 'Solid' }, { value: 'transparent', label: 'None' }] },
      { id: 'c1', label: 'Background colour', kind: 'color', default: defaults.c1, showIf: (o) => o.bgKind !== 'transparent' },
      { id: 'c2', label: 'Second colour', kind: 'color', default: defaults.c2, showIf: (o) => o.bgKind === 'gradient' },
      { id: 'angle', label: 'Gradient angle', kind: 'range', min: 0, max: 360, default: 135, unit: '°', showIf: (o) => o.bgKind === 'gradient' },
      { id: 'padding', label: 'Padding', kind: 'range', min: 0, max: 30, default: 8, unit: '%', help: 'Space around the frame, as a share of its width.' },
      { id: 'shadow', label: 'Shadow', kind: 'range', min: 0, max: 100, default: 60, unit: '%', help: 'Strength of the soft shadow under the frame. 0 removes it.' },
    ],
    run: async (ctx) => {
      const f = oneFile(ctx), o = ctx.opt, bmp = await bitmapOf(f);
      const framed = drawFrame(bmp, { kind, dark: o.theme === 'dark', title: o.title, url: o.url });
      const out = composeShot(framed, { padding: (framed.width * o.padding) / 100, shadow: o.shadow, bg: { kind: o.bgKind, color: o.c1, color2: o.c2, angle: o.angle } });
      return { kind: 'image', blob: await canvasBlob(out, 'png'), filename: rename(f.name, `-${kind}`, 'png') };
    },
  };
}
const title: OptionSpec = { id: 'title', label: 'Window title', kind: 'text', default: '', placeholder: 'Optional' };

const TOOL_HELP: HelpDoc = {
  notes: [
    'The result is always a PNG. The screenshot is kept at its full pixel size and the frame, padding and background are added around it, so the result is larger than the screenshot.',
    'Set Background to None for a transparent surround, to place the framed screenshot on your own background later.',
    'The frames are generic drawings, not exact copies of any product.',
    'For more control (canvas shape, gradient presets, corner radius) use Screenshot Studio.',
    'TIFF and HEIC input always needs the Devvy backend, because the browser cannot open these formats. With the backend offline they stop with a message asking you to start it.',
  ],
};

const HELP: Record<string, HelpDoc> = {
  'browser-mockup': {
    summary: 'Put a screenshot of a web page inside a browser window with three round buttons and an address bar, on a coloured background. Use it to present a website in a slide, post or portfolio.',
    notes: ['Crop the real browser bars off the screenshot first, or the result shows two address bars.', 'An address too long for the bar is cut short with three dots. Clear the Address field for an empty bar.'],
  },
  'macos-window-frame': {
    summary: 'Put a screenshot inside a macOS-style window with the red, yellow and green buttons and an optional title. Use it to present an app or a code screenshot.',
    notes: ['Capture only the content of the window. If the screenshot already includes a title bar, the result shows two.', 'A title too long for the bar is cut short with three dots.'],
  },
  'windows-window-frame': {
    summary: 'Put a screenshot inside a Windows-style window with a title on the left and minimise, maximise and close buttons on the right.',
    notes: ['Capture only the content of the window. If the screenshot already includes a title bar, the result shows two.', 'Clear the Window title field for a bar with no title.'],
  },
  'phone-mockup': {
    summary: 'Put a portrait screenshot inside the body of a modern phone with rounded screen corners and a camera cut-out. Use it to present a mobile app or a mobile web page.',
    notes: ['Use a screenshot taken on a phone. The frame follows the shape of the screenshot, so a wide desktop screenshot gives a strangely wide phone.', 'The screen corners are rounded and a pill-shaped camera cut-out is drawn over the top centre, so anything in those spots of the screenshot is covered.'],
  },
  'laptop-mockup': {
    summary: 'Put a screenshot on the screen of a laptop, with the lid, camera and base drawn around it. Use it to present a desktop app or website.',
    notes: ['The screen takes the shape of the screenshot. A 16:10 screenshot (for example 1440 x 900 or 2560 x 1600) gives the most natural laptop.', 'The screenshot fills the screen edge to edge and is not cropped.'],
  },
};
// Every mode here opens its input through bitmapOf (or a backend encoder), which sends a file the browser cannot
// decode (TIFF, HEIC) to the backend when it is running. The flag makes the help panel and status bar say so.
const withHelp = (modes: Mode[]): Mode[] => modes.map((m) => ({ ...m, help: HELP[m.id], usesBackendWhenAvailable: true }));

export default defineTool({
  id: 'device-mockups', name: 'Mockups and Frames', category: 'images', icon: 'AppWindow',
  description: 'Put a screenshot inside a browser, desktop window, phone or laptop frame on a clean background.',
  keywords: ['mockup', 'frame', 'screenshot', 'device', 'presentation'],
  help: TOOL_HELP,
  modes: withHelp([
    mockup('browser-mockup', 'Browser window', 'Screenshot inside a browser window with an address bar.', 'browser',
      [{ id: 'url', label: 'Address', kind: 'text', default: 'example.com' }], { c1: '#6366f1', c2: '#ec4899' }, ['safari', 'chrome', 'website']),
    mockup('macos-window-frame', 'macOS window', 'Screenshot inside a macOS-style window with the three round buttons.', 'macos', [title], { c1: '#0ea5e9', c2: '#6366f1' }, ['mac', 'traffic lights']),
    mockup('windows-window-frame', 'Windows window', 'Screenshot inside a Windows-style window with minimise, maximise and close buttons.', 'windows',
      [{ ...title, default: 'Untitled' }], { c1: '#0078d4', c2: '#50e6ff' }, ['win11', 'title bar']),
    mockup('phone-mockup', 'Phone', 'Portrait screenshot inside a modern phone body. Works best with a screenshot taken on a phone.', 'phone', [], { c1: '#f97316', c2: '#db2777' }, ['iphone', 'android', 'mobile']),
    mockup('laptop-mockup', 'Laptop', 'Screenshot on a laptop screen with the base below. Works best with a 16:10 screenshot.', 'laptop', [], { c1: '#14b8a6', c2: '#3b82f6' }, ['macbook', 'notebook']),
  ]),
});
