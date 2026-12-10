import { defineTool, Idle } from '~/core/types';
import { COLOUR_MODES } from '~/tools/devkit/_color';

export default defineTool({
  id: 'colour-picker', name: 'Colour Picker', category: 'design', icon: 'Pipette',
  description: 'Pick a colour from anywhere on the screen with the eyedropper, tune it in OKLCH, and copy it as hex, RGB, HSL, OKLCH, OKLAB, LAB, LCH or Display P3, with gamut warnings; build shades with Tailwind, SCSS and Figma token exports, and check WCAG 2 and APCA contrast.',
  keywords: ['color picker', 'eyedropper', 'pipette', 'screen colour', 'oklch picker', 'display-p3', 'gamut', 'apca', 'color', 'hex', 'rgb', 'hsl', 'shades', 'palette', 'tailwind', 'scss', 'figma tokens', 'wcag', 'contrast'],
  help: {
    summary: 'Picks a colour and gives it in every common format. Take the colour from anywhere on the screen with the eyedropper, from a pixel of an image, from the system colour dialog or by typing it; fine-tune it with the Lightness, Chroma and Hue sliders; then copy it as hex, RGB, HSL, OKLCH and more.',
    steps: [
      'Eyedropper: press "Pick from screen", then click any pixel on the screen, including other windows. Escape cancels. The hex code is copied automatically.',
      'From an image: drop, paste or open a screenshot or photo on the right and click a pixel. The colour under the pointer is shown as you move.',
      'By value: type any CSS colour in the box, such as #3b82f6, teal or oklch(62% 0.19 260), or click the small swatch for the system colour dialog.',
      'OKLCH picker: drag Lightness, Chroma (how vivid) and Hue to adjust the colour. Each slider changes one quality and leaves the other two as they are.',
      'Copy one format with the button on its row, or all of them with "Copy all".',
    ],
    notes: [
      'The screen eyedropper needs a browser that supports it (Chrome, Edge and Opera on a computer; not Safari or Firefox). Where it is missing the button is disabled; take a screenshot and use "Pick from an image" instead.',
      'OKLCH is a way of describing colour built around how the eye sees: equal steps in lightness look equal, and changing the hue does not change the apparent brightness.',
      'Screens differ in which colours they can show. sRGB is the standard range and Display P3 is the wider range of newer screens. When a colour is outside sRGB, a badge says so and the HEX and RGB values are the nearest colour sRGB can show. "Fit to sRGB" and "Fit to P3" lower the chroma until it fits.',
      'The contrast cards show the colour as text on white and on black. WCAG 2 is the accessibility ratio: 4.5:1 passes AA for normal text and 3:1 for large text. APCA is a newer measure given as an Lc value.',
      'CMYK is a plain conversion with no printer profile, so treat it as a rough guide for print.',
      'Images larger than 1600 px are scaled down for picking, which can blend neighbouring pixels slightly.',
      'Recent colours (up to 24) are kept on this device. Nothing is uploaded.',
    ],
  },
  modes: [
    { id: 'pick-colour', name: 'Pick and convert', live: true, view: () => import('./_ColourPickerView'),
      run: () => { throw new Idle('The colour picker works on its own screen and cannot run as a step.'); } },
    ...COLOUR_MODES,
  ],
  aliases: [
    { id: 'color-picker', name: 'Colour picker', mode: 'pick-colour', keywords: ['hex picker', 'colour chooser', 'color wheel'] },
    { id: 'eyedropper', name: 'Eyedropper', mode: 'pick-colour', keywords: ['pick colour from screen', 'pipette', 'screen colour picker'] },
    { id: 'oklch-picker', name: 'OKLCH picker', mode: 'pick-colour', keywords: ['oklch', 'lightness chroma hue', 'wide gamut'] },
  ],
});
