import { defineTool, type OptionSpec, type OptValues } from '~/core/types';
import { resolutionMode } from '~/tools/utilities/percent';

export const n = (id: string, label: string, def: number, unit?: string, extra: Partial<{ min: number; max: number; step: number; showIf: (o: OptValues) => boolean; help: string }> = {}): OptionSpec =>
  ({ id, label, kind: 'number', default: def, ...(unit ? { unit } : {}), ...extra });

/* ---------- type scale ---------- */

export const RATIOS: [string, number][] = [
  ['Minor second', 1.067], ['Major second', 1.125], ['Minor third', 1.2], ['Major third', 1.25], ['Perfect fourth', 1.333],
  ['Augmented fourth', 1.414], ['Perfect fifth', 1.5], ['Golden ratio', 1.618],
];
export const PAIRS: { id: string; name: string; heading: string; body: string; note: string }[] = [
  { id: 'editorial', name: 'Editorial: high-contrast serif + system sans', heading: 'didone', body: 'system', note: 'Elegant headlines over a neutral, very readable body.' },
  { id: 'bookish', name: 'Bookish: old-style serif + humanist sans', heading: 'oldstyle', body: 'humanist', note: 'Warm and literary. Works for long-form writing.' },
  { id: 'modern', name: 'Modern: geometric sans + screen serif', heading: 'geometric', body: 'georgia', note: 'Clean headings with a comfortable reading serif.' },
  { id: 'product', name: 'Product: system sans + system sans', heading: 'system', body: 'system', note: 'One family, contrast from weight and size only.' },
  { id: 'news', name: 'News: screen serif + neo-grotesque', heading: 'georgia', body: 'grotesque', note: 'Traditional headline voice with a plain body.' },
  { id: 'technical', name: 'Technical: monospace + system sans', heading: 'mono', body: 'system', note: 'For developer tools, docs and changelogs.' },
  { id: 'poster', name: 'Poster: heavy display + transitional serif', heading: 'display', body: 'transitional', note: 'Loud headings that need a calm body to balance them.' },
  { id: 'friendly', name: 'Friendly: rounded sans + humanist sans', heading: 'rounded', body: 'humanist', note: 'Soft and approachable.' },
  { id: 'magazine', name: 'Magazine: condensed sans + old-style serif', heading: 'condensed', body: 'oldstyle', note: 'Tight headlines save space above generous body text.' },
  { id: 'slab', name: 'Sturdy: slab serif + neo-grotesque', heading: 'slab', body: 'grotesque', note: 'Confident, slightly industrial.' },
  { id: 'classic', name: 'Classic: transitional serif + transitional serif', heading: 'transitional', body: 'transitional', note: 'A single serif family throughout.' },
  { id: 'contrast', name: 'Reverse: humanist sans + high-contrast serif', heading: 'humanist', body: 'didone', note: 'Sans headings over a refined serif body.' },
];

export const sizeChoices = [{ value: 'px', label: 'px' }, { value: 'rem', label: 'rem' }];

export default defineTool({
  id: 'type-layout', name: 'Typography and Layout', category: 'design', icon: 'Type',
  description: 'Type scales, fluid font sizes, spacing tokens, ratios, print and screen resolution, font pairing, font file details and text favicons.',
  keywords: ['typography', 'font', 'layout', 'scale'],
  modes: [
    { id: 'type-scale', name: 'Type scale',
      help: {
        summary: 'Builds a type scale: a set of font sizes for body text and headings in which each size is the one before multiplied by a fixed ratio. Sizes made this way look related, which gives a page a consistent hierarchy.',
        steps: [
          'Set the base size, normally your body text size.',
          'Choose a ratio. Small ratios give gentle steps; large ones give dramatic headings.',
          'Check the sizes in Preview, then copy the CSS variables.',
        ],
        example: { input: 'Base 16 px, ratio 1.25', output: 'Step 0: 16px (1rem)\nStep +1: 20px (1.25rem)\nStep -1: 12.8px (0.8rem)' },
        notes: [
          'Each size is base × ratio raised to the step number. Step 0 is the base, positive steps are larger and negative steps smaller.',
          'The ratio names (major third, perfect fourth and so on) come from musical intervals.',
          'rem is a unit relative to the root font size, so sizes in rem follow a reader\'s browser font setting. Sizes in px do not.',
          'Variables are named --font-size-0, --font-size-1 and so on; steps below the base are --font-size-minus-1.',
        ],
      },
      description: 'A modular font-size scale from a base size and ratio.', keywords: ['modular scale', 'font sizes', 'heading sizes'],
      options: [
        n('base', 'Base size', 16, 'px', { min: 1 }),
        { id: 'ratio', label: 'Ratio', kind: 'select', default: '1.25', choices: [...RATIOS.map(([name, r]) => ({ value: String(r), label: `${r} · ${name}` })), { value: 'custom', label: 'Custom ratio' }] },
        n('custom', 'Custom ratio', 1.3, undefined, { min: 1.01, step: 0.01, showIf: (o) => o.ratio === 'custom' }),
        { id: 'up', label: 'Steps above base', kind: 'range', min: 1, max: 10, default: 6, help: 'How many larger sizes to make, for headings.' },
        { id: 'down', label: 'Steps below base', kind: 'range', min: 0, max: 4, default: 2, help: 'How many smaller sizes to make, for captions and small print.' },
        n('root', 'Root font size', 16, 'px', { min: 1, help: 'Used to convert px to rem.' }),
        { id: 'unit', label: 'CSS unit', kind: 'select', default: 'rem', choices: sizeChoices },
        { id: 'sample', label: 'Sample text', kind: 'text', default: 'The quick brown fox jumps' },
      ],
      run: async (ctx) => (await import('./_typographyRun')).runTypeScale(ctx) },

    { id: 'responsive-font-calculator', name: 'Fluid font size',
      help: {
        summary: 'Works out a CSS clamp() value that makes a font size grow smoothly with the width of the screen, from a smallest size on phones to a largest on wide screens, without media queries. The size follows a straight line between the two screen widths you give and is held at the smallest and largest outside them.',
        steps: [
          'Enter the smallest and largest size you want.',
          'Enter the two screen widths between which the size should grow.',
          'Copy the declaration. Open "By viewport" to check the size at common widths.',
        ],
        example: { input: 'Smallest 18 px at 360 px wide, largest 40 px at 1280 px wide', output: 'font-size: clamp(1.125rem, 0.587rem + 2.3913vw, 2.5rem);' },
        notes: [
          'clamp(minimum, preferred, maximum) uses the middle value but never goes below the first or above the last. The middle value mixes rem and vw (1vw is 1 % of the screen width) so it grows in a straight line between your two widths.',
          'Because rem is part of the middle value, the text still responds when a reader zooms or changes their browser font size.',
          'The preview pane acts as the screen. Resize it to watch the text change.',
          'The two viewport widths must be different.',
        ],
      },
      description: 'A clamp() value that scales a size smoothly between two viewport widths.', keywords: ['clamp', 'fluid typography', 'responsive', 'vw'],
      options: [
        n('min', 'Smallest size', 18, 'px', { min: 0 }), n('max', 'Largest size', 40, 'px', { min: 0 }),
        n('minVw', 'Smallest viewport', 360, 'px', { min: 1, help: 'The screen width at or below which the smallest size is used.' }), n('maxVw', 'Largest viewport', 1280, 'px', { min: 1, help: 'The screen width at or above which the largest size is used.' }),
        n('root', 'Root font size', 16, 'px', { min: 1, help: 'The font size of the page, used to convert px to rem. Browsers use 16 unless the site changes it.' }),
        { id: 'prop', label: 'CSS property', kind: 'text', default: 'font-size', help: 'The property the value is for. Fluid values also work for padding, margin and gap.' },
      ],
      run: async (ctx) => (await import('./_typographyRun')).runResponsiveFontCalculator(ctx) },

    { id: 'spacing-calculator', name: 'Spacing scale',
      help: {
        summary: 'Converts between px and rem (rem = px ÷ root font size), and builds a spacing scale: a fixed set of sizes for margins, padding and gaps, given as CSS variables. Using one scale across a design keeps spacing consistent.',
        steps: [
          'For a one-off conversion, type a px or rem value and read the Convert tab.',
          'For a scale, choose its kind, the base unit and the number of steps.',
          'Copy the variables from "CSS tokens".',
        ],
        example: { input: 'Convert 24 px with a root font size of 16', output: '24px in rem: 1.5rem' },
        notes: [
          'The root font size is 16 px in browsers unless the site changes it.',
          'Multiples of base uses a fixed list of multipliers (0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16 and up), and names each variable after its multiplier: --space-4 is 4 × the base, and --space-0-5 is half of it.',
          'Geometric multiplies by the ratio at each step. Fibonacci multiplies the base by 1, 2, 3, 5, 8, 13 and so on. Both number their variables 1, 2, 3.',
        ],
      },
      description: 'Convert px and rem and build a spacing scale as CSS tokens.', keywords: ['px to rem', 'rem to px', 'spacing tokens', '8pt grid', 'design tokens'],
      options: [
        n('px', 'Convert px', 24, 'px'), n('rem', 'Convert rem', 1.5, 'rem'),
        n('root', 'Root font size', 16, 'px', { min: 1, help: 'The font size of the page, used to convert px to rem. Browsers use 16 unless the site changes it.' }),
        { id: 'kind', label: 'Scale', kind: 'select', default: 'multiples', choices: [{ value: 'multiples', label: 'Multiples of base' }, { value: 'geometric', label: 'Geometric (base × ratio)' }, { value: 'fibonacci', label: 'Fibonacci' }] },
        n('base', 'Base unit', 4, 'px', { min: 0.5, help: 'The smallest step. Every value in the scale is built from it.' }),
        n('ratio', 'Ratio', 1.5, undefined, { min: 1.01, step: 0.01, showIf: (o) => o.kind === 'geometric' }),
        { id: 'steps', label: 'Steps', kind: 'range', min: 3, max: 19, default: 13 },
        { id: 'unit', label: 'CSS unit', kind: 'select', default: 'rem', choices: sizeChoices },
        { id: 'prefix', label: 'Token prefix', kind: 'text', default: 'space' },
      ],
      run: async (ctx) => (await import('./_typographyRun')).runSpacingCalculator(ctx) },

    { id: 'aspect-ratio', name: 'Aspect ratio',
      help: {
        summary: 'Finds the aspect ratio of a width and height (the shape, such as 16:9) by dividing both by their greatest common divisor, and works out a matching height or width for a new size so nothing is stretched. It also gives the CSS to hold an element at that ratio.',
        example: { input: 'Width 1920, height 1080, new width 1280', output: 'Aspect ratio 16:9\nCSS aspect-ratio: 16 / 9;\nHeight at 1280px wide 720px' },
        notes: [
          'New width and new height are separate: each gives the other dimension that keeps the shape. Set one to 0 to hide its row.',
          'Sizes that do not reduce to small numbers, such as 1366 × 768, show a large exact ratio and the nearest common one beside it.',
          'The padding fallback is the older way to hold a ratio in CSS, for browsers without the aspect-ratio property.',
        ],
      },
      description: 'Simplify a ratio and scale dimensions while keeping it.', keywords: ['16:9', 'ratio calculator', 'resize proportionally', 'scale dimensions'],
      options: [
        n('w', 'Width', 1920, 'px', { min: 0 }), n('h', 'Height', 1080, 'px', { min: 0 }),
        n('newW', 'New width', 1280, 'px', { min: 0, help: 'Gives the matching height.' }), n('newH', 'New height', 480, 'px', { min: 0, help: 'Gives the matching width.' }),
      ],
      run: async (ctx) => (await import('./_typographyRun')).runAspectRatio(ctx) },

    { id: 'dpi-calculator', name: 'DPI and print size',
      help: {
        summary: 'Relates pixels, physical size and resolution. DPI (dots per inch) is how many pixels are printed in each inch: pixels = inches × DPI. Use it to find how large an image can be printed, how many pixels a print needs, or the pixel density of a screen.',
        steps: [
          'Choose what to calculate.',
          'Fill in the values shown for that choice.',
          'Read the result and the print quality line.',
        ],
        example: { input: 'Print size from pixels: 3000 × 2000 px at 300 DPI', output: 'Print size 10 × 6.67 in\nIn centimetres 25.4 × 16.93 cm' },
        notes: [
          'As a guide, 300 DPI or more is sharp at reading distance, 150 to 300 is fine for posters, and below 150 is likely to look soft.',
          'For "DPI of an image at a print size" only the print width is asked for. The height follows from the image\'s shape.',
          'Screen density (PPI, pixels per inch) is the diagonal in pixels ÷ the diagonal in inches.',
          'The DPI number stored inside an image file does not change its quality. Only the pixel count and the printed size matter.',
        ],
      },
      description: 'Relate pixels, physical size and resolution for print and screens.', keywords: ['ppi', 'print resolution', 'pixels to inches', 'pixels to cm', 'screen density'],
      options: [
        { id: 'solve', label: 'Calculate', kind: 'select', default: 'print', choices: [{ value: 'print', label: 'Print size from pixels' }, { value: 'pixels', label: 'Pixels needed for a print size' }, { value: 'dpi', label: 'DPI of an image at a print size' }, { value: 'screen', label: 'Screen density from diagonal' }] },
        n('pw', 'Width', 3000, 'px', { min: 1, showIf: (o) => o.solve !== 'pixels' }), n('ph', 'Height', 2000, 'px', { min: 1, showIf: (o) => o.solve !== 'pixels' }),
        n('sw', 'Print width', 10, undefined, { min: 0, showIf: (o) => o.solve === 'pixels' || o.solve === 'dpi' }),
        n('sh', 'Print height', 8, undefined, { min: 0, showIf: (o) => o.solve === 'pixels' }),
        { id: 'unit', label: 'Print unit', kind: 'select', default: 'in', choices: [{ value: 'in', label: 'inches' }, { value: 'cm', label: 'cm' }, { value: 'mm', label: 'mm' }], showIf: (o) => o.solve === 'pixels' || o.solve === 'dpi' },
        n('dpi', 'Resolution', 300, 'DPI', { min: 1, help: '300 is the usual target for print held in the hand. 150 is enough for posters seen from further away.', showIf: (o) => o.solve === 'print' || o.solve === 'pixels' }),
        n('diag', 'Screen diagonal', 27, 'in', { min: 0.1, showIf: (o) => o.solve === 'screen' }),
      ],
      run: async (ctx) => (await import('./_typographyRun')).runDpiCalculator(ctx) },

    { id: 'font-pairing', name: 'Font pairing',
      help: {
        summary: 'Previews twelve heading and body font combinations with your own text and gives the CSS for the one you choose. Every font is one already installed on phones and computers, so nothing has to be downloaded or licensed.',
        steps: [
          'Choose a pairing and type your own heading and body text.',
          'Adjust the sizes, heading weight and line height.',
          'Open "All pairings" to compare them side by side, then copy the CSS.',
        ],
        notes: [
          'Each family is a font stack: a list of similar fonts in order of preference. The device uses the first one it has, so the result looks a little different on Windows, macOS, Android and Linux.',
          'The preview shows the fonts on this device. Check on other devices if the exact look matters.',
          'No web fonts are loaded, so pages using this CSS stay fast and make no requests to font services.',
        ],
      },
      description: 'Try heading and body combinations built from fonts already on the device.', keywords: ['font combinations', 'heading font', 'body font', 'font stack', 'system fonts'],
      options: [
        { id: 'pair', label: 'Pairing', kind: 'select', default: 'editorial', choices: PAIRS.map((p) => ({ value: p.id, label: p.name })) },
        { id: 'heading', label: 'Heading text', kind: 'text', default: 'A quiet morning in the studio' },
        { id: 'body', label: 'Body text', kind: 'text', multiline: true, default: 'Good typography is mostly invisible. The heading sets a tone, the body carries the reader, and the space between them does the rest. Try your own copy to see how each pairing handles it.' },
        { id: 'headSize', label: 'Heading size', kind: 'range', min: 18, max: 96, default: 44, unit: 'px' },
        { id: 'bodySize', label: 'Body size', kind: 'range', min: 12, max: 28, default: 17, unit: 'px' },
        { id: 'headWeight', label: 'Heading weight', kind: 'range', min: 300, max: 900, step: 100, default: 700 },
        { id: 'leading', label: 'Body line height', kind: 'range', min: 1.1, max: 2, step: 0.05, default: 1.6 },
        { id: 'dark', label: 'Dark background', kind: 'toggle' },
      ],
      run: async (ctx) => (await import('./_typographyRun')).runFontPairing(ctx) },

    { id: 'font-inspector', name: 'Font inspector',
      help: {
        summary: 'Opens a font file and shows what is inside: its names, designer and licence text, the number of glyphs (characters), measurements, the axes of a variable font and its OpenType features. It also draws a sample using the file itself.',
        steps: [
          'Drop or choose a TTF, OTF, WOFF or WOFF2 file, or a TTC collection.',
          'Read Details for names and measurements.',
          'Open Sample to see the font drawn, and Features for what it supports.',
        ],
        notes: [
          'The file is read on this device and is not installed or uploaded.',
          'Measurements are in font units. Units per em is how many units make up the font size, so a value divided by it gives a fraction of the font size.',
          'OpenType features are optional behaviours built into a font, such as ligatures (liga), small capitals (smcp) and tabular figures (tnum).',
          'A variable font holds a range of styles in one file. Each axis, such as wght for weight, is listed with its range and default.',
          'For a collection (TTC) the details and sample are for the first font in it; the other faces are listed by name.',
          'The licence shown is only what the font file states about itself. Check the terms with the foundry or seller before using a font commercially.',
        ],
      },
      description: 'Read names, metrics, glyph count, variable axes and OpenType features from a TTF, OTF, WOFF or WOFF2 font or a TTC collection.', keywords: ['ttf', 'otf', 'woff', 'woff2', 'ttc', 'opentype', 'font metadata', 'glyphs', 'variable font'],
      inputs: [{ id: 'file', kind: 'file', accept: '.ttf,.otf,.woff,.woff2,.ttc,.otc,font/ttf,font/otf,font/woff,font/woff2,font/collection', hint: 'TTF, OTF, WOFF, WOFF2 or a TTC collection' }],
      options: [
        { id: 'sample', label: 'Sample text', kind: 'text', default: 'Sphinx of black quartz, judge my vow 0123456789' },
        { id: 'size', label: 'Sample size', kind: 'range', min: 16, max: 160, default: 64, unit: 'px' },
        { id: 'ink', label: 'Text colour', kind: 'color', default: '#111827' }, { id: 'paper', label: 'Background', kind: 'color', default: '#ffffff' },
      ],
      run: async (ctx) => (await import('./_typographyRun')).runFontInspector(ctx) },

    { id: 'text-favicon', name: 'Text favicon',
      help: {
        summary: 'Makes a favicon, the small icon shown in a browser tab and in bookmarks, from one or two letters or an emoji. You get every size a website needs, a favicon.ico file and the HTML to add them.',
        steps: [
          'Type the letters or an emoji, and choose the shape, colours and font.',
          'Check the preview, then download the files.',
          'Put the files in the top folder of your site and paste the HTML tab into the <head> of your pages.',
        ],
        notes: [
          'Files made: favicon.ico (16, 32 and 48 px together), PNGs at 16, 32 and 48 px, apple-touch-icon.png at 180 px for iPhone home screens, and 192 and 512 px icons for Android and installable web apps.',
          'One or two characters read best. At 16 px, longer text is too small to make out.',
          'Emoji are drawn with this device\'s emoji font, so the same emoji looks different when made on Windows, macOS or Android.',
          '"Manifest icons" is the icons section for a web app manifest file, if your site has one.',
          'Browsers cache favicons for a long time. If the old icon still shows, reload the page without the cache or open it in a private window.',
        ],
      },
      description: 'Make a favicon from letters or an emoji, as PNG sizes and an ICO file.', keywords: ['favicon generator', 'emoji favicon', 'letter icon', 'ico', 'apple touch icon'],
      options: [
        { id: 'text', label: 'Letters or emoji', kind: 'text', default: 'Dv' },
        { id: 'shape', label: 'Shape', kind: 'select', default: 'rounded', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'circle', label: 'Circle' }] },
        { id: 'bg', label: 'Background', kind: 'color', default: '#4f46e5' }, { id: 'fg', label: 'Text colour', kind: 'color', default: '#ffffff' },
        { id: 'font', label: 'Font', kind: 'select', default: 'sans', choices: [{ value: 'sans', label: 'Sans-serif' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Monospace' }, { value: 'rounded', label: 'Rounded' }, { value: 'display', label: 'Heavy display' }] },
        { id: 'weight', label: 'Font weight', kind: 'range', min: 100, max: 900, step: 100, default: 700 },
        { id: 'scale', label: 'Text size', kind: 'range', min: 20, max: 110, default: 58, unit: '%', help: 'Size of the letters as a share of the icon.' },
        { id: 'transparent', label: 'Transparent background', kind: 'toggle' },
      ],
      run: async (ctx) => (await import('./_typographyRun')).runTextFavicon(ctx) },
    resolutionMode,
  ],
});
