/**
 * Ids of screens and modes that were removed or merged into another screen, and where each one opens
 * now. The registry (core/registry.ts) adds every entry as an alias of the screen it names, so the old
 * id keeps working everywhere a slug is stored or typed: search, deep links, saved tabs, favourites,
 * recents, collections, workflow steps, bulk and usage counts. Its name stays searchable.
 *
 * Modes folded into another mode of the same screen keep their ids as aliases in the screen itself
 * (Tool.aliases with `mode` and `opt`). This list is for ids whose screen went away or moved.
 *
 * Plain data, no React. core/legacyIds.test.ts checks every id lands on an existing screen and mode.
 */
import type { ToolAlias } from './types';

export interface LegacyId extends ToolAlias {
  /** The screen that opens. */
  to: string;
}

const L = (id: string, name: string, to: string, more: Partial<LegacyId> = {}): LegacyId => ({ id, name, to, ...more });

export const LEGACY_IDS: LegacyId[] = [
  // Screens merged into another screen.
  L('sound-generator', 'Tone and noise', 'sound-generators', { mode: 'tone-and-noise', keywords: ['sound', 'audio', 'frequency', 'hz', 'wav', 'test tone'] }),
  L('markdown-studio', 'Markdown editor', 'markdown-visualizer', { keywords: ['write markdown', 'md editor', 'notes'] }),
  L('mock-data', 'Mock data', 'data-generator', { mode: 'generate-data', keywords: ['fake data', 'faker', 'test data', 'dummy data', 'fixtures'] }),
  L('colour-tools', 'Colour tools', 'colour-picker', { mode: 'color-tools', keywords: ['color', 'hex', 'rgb', 'hsl', 'shades', 'palette'] }),
  L('json-tree-view', 'JSON tree view', 'json-explorer', { keywords: ['json tree', 'collapse', 'expand', 'large json'] }),
  L('json-path-extract', 'JSON Path Extract', 'json-path-finder', { mode: 'json-path-extract', keywords: ['jsonpath', 'extract', 'query'] }),
  L('id-card-checker', 'ID and card checker', 'id-validators', { mode: 'card-number-checker', keywords: ['luhn', 'card number', 'national id', 'mask'] }),
  L('file-comparison', 'File compare', 'file-inspection', { mode: 'file-compare', keywords: ['diff', 'identical', 'binary compare'] }),
  L('text-from-files', 'Text from files', 'pdf-convert', { mode: 'pdf-to-text', keywords: ['extract text', 'pdf to text'] }),
  // Screens removed: the closest screen opens.
  L('webcam-camera', 'Webcam photo', 'recorders', { keywords: ['camera', 'webcam', 'selfie'] }),
  L('webcam-photo', 'Webcam photo', 'recorders', { keywords: ['take photo', 'camera capture'] }),
  L('grant-budget', 'Grant budget', 'business-calculators', { keywords: ['grant', 'indirect costs'] }),
  // Modes that were duplicates of a mode in another screen.
  L('remove-metadata', 'Remove metadata', 'photo-metadata', { mode: 'exif-remover', keywords: ['strip exif', 'remove gps'] }),
  L('image-metadata', 'Image metadata', 'photo-metadata', { mode: 'exif-viewer', keywords: ['exif', 'gps', 'iptc', 'xmp'] }),
  L('gif-maker-media', 'Images to GIF', 'gif-tools', { mode: 'gif-maker', keywords: ['animated gif', 'slideshow'] }),
  L('docx-to-pdf', 'Word to PDF', 'word-convert', { mode: 'word-to-pdf-office', keywords: ['docx to pdf'] }),
  L('pptx-to-pdf', 'PowerPoint to PDF', 'powerpoint-convert', { mode: 'pptx-to-pdf-office', keywords: ['pptx to pdf'] }),
  L('browser-info', 'This browser', 'browser-tools', { mode: 'user-agent', opt: { mine: true }, keywords: ['my user agent', 'browser features'] }),
  L('average-calculator', 'Average', 'data-statistics', { mode: 'statistics-calculator', keywords: ['mean', 'median', 'mode'] }),
  // Modes removed: the screen that covers them opens.
  L('factorial-calculator', 'Factorial', 'calculator', { keywords: ['factorial', 'n!'] }),
  L('exponent-calculator', 'Powers and roots', 'calculator', { keywords: ['power', 'square root', 'cube root', 'exponent'] }),
  L('logarithm-calculator', 'Logarithm', 'calculator', { keywords: ['log', 'ln', 'log10'] }),
  L('modulo-calculator', 'Modulo', 'calculator', { keywords: ['mod', 'remainder'] }),
  L('random-name', 'Random name', 'random-tools', { mode: 'random-picker' }),
  L('random-color', 'Random colour', 'random-tools', { mode: 'random-number' }),
  L('dice-roller', 'Dice', 'random-tools', { mode: 'random-number' }),
  L('git-branch-name', 'Branch name', 'git-helpers'),
  L('conventional-commit', 'Commit message', 'git-helpers'),
  L('github-url-parser', 'GitHub address', 'git-helpers'),
  L('image-to-ascii', 'Image to ASCII art', 'image-converter'),
  L('rot13', 'ROT13 and Caesar', 'encoders'),
  L('morse-code', 'Morse code', 'encoders'),
];

/**
 * Every screen and mode id removed or folded in the tool quality pass. Each one is stored somewhere
 * (tabs, favourites, recents, collections, workflows, links), so each must still open something.
 * Tests that check the historic catalogue partition skip these: they now live wherever they were folded.
 */
export const RETIRED_IDS: readonly string[] = `
  ascii-converter average-calculator avif-to-jpg avif-to-png binary-converter blur-image bmp-to-png bold-text-generator browser-info
  bubble-text camel-case character-counter colorize-image colour-tools constant-case conventional-commit conversion-rate cpc-calculator cpm-calculator
  csv-to-tsv ctr-calculator cursive-text-generator dice-roller docx-to-pdf dot-case duotone-generator edge-detection emboss-image emi-calculator
  employee-nps exponent-calculator factorial-calculator file-comparison film-grain gamma-correction gif-maker-media gif-to-png git-branch-name
  github-url-parser grant-budget grayscale-image halftone-generator hashtag-helper hue-shift id-card-checker image-color-blindness image-metadata
  image-pixelate image-to-ascii image-to-ico invert-image italic-text-generator jpg-to-png jpg-to-webp json-path-extract json-tree-view kebab-case
  line-break-formatter line-counter logarithm-calculator lowercase markdown-studio markup-calculator mock-csv mock-data mock-data-generator
  modulo-calculator morse-code mortgage-calculator octal-converter paragraph-counter pascal-case path-case pdf-page-counter pdf-page-dimensions
  pdf-to-jpg pdf-to-png pdf-to-webp pdf-version pdf-word-counter percentile-calculator photo-to-sketch png-to-jpg png-to-webp posterize-image
  pptx-to-pdf random-color random-name reading-time remove-metadata roas-calculator rot13 sentence-case sentence-counter sepia-filter sharpen-image
  slug-generator small-caps-text snake-case solarize-image sound-generator standard-deviation strikethrough-text text-from-files threshold-image
  title-case tsv-to-csv uppercase upside-down-text vignette-effect webcam-camera webcam-photo webp-to-jpg webp-to-png word-counter
`.trim().split(/\s+/);
