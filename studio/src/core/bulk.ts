/**
 * Bulk mode: which modes can run once per row of a sheet or per file, and how (types.ts, BulkSpec).
 * The screen and the runner are in workbench/bulk and load only when someone opens Bulk.
 *
 * A mode is in bulk when it sets `bulk` itself or is listed here. The list is the opt-in for the built-in
 * modes, kept in one place so it can be reviewed as a whole: a mode belongs here when running it on each
 * row or file on its own makes sense (a calculator per row, a converter per file), and not when it needs the
 * whole list at once (dedupe, statistics, merge), takes two inputs that pair up, or is a batch already.
 */
import type { BulkSpec, Mode, Tool } from './types';

type Spec = true | BulkSpec;
const ROWS: BulkSpec = { input: 'rows' };
const FILES: BulkSpec = { input: 'files' };
const FILES_TEXT: BulkSpec = { input: 'files', output: 'text' };
const BOTH: BulkSpec = { input: 'both' };
const BOTH_FILES: BulkSpec = { input: 'both', output: 'files' };
const code = (target: string, keep = ['PNG']): BulkSpec => ({ input: 'rows', output: 'files', target, keep });
const rows = (target: string): BulkSpec => ({ input: 'rows', target });

const list = (spec: Spec, ids: string): [string, Spec][] => ids.trim().split(/\s+/).map((id) => [id, spec]);

/** Built-in modes in bulk, by mode id. */
export const BULK_MODES: Record<string, Spec> = Object.fromEntries([
  // Codes: one picture per row, named from a column.
  ['qr-generator', code('content')], ['wifi-qr', code('ssid')], ['vcard-qr', code('first')],
  ...list(code('value'), 'barcode-generator barcode-2d gs1-barcode postal-barcode ean-barcode upc-barcode'),
  ['placeholder-image', { input: 'rows', output: 'files', target: 'label' }],
  ['og-image-maker', { input: 'rows', output: 'files', target: 'title' }],
  ['email-signature-generator', { input: 'rows', output: 'files', target: 'name' }],
  // Text in, text out: a new column per result.
  ...list(ROWS, `camel-case pascal-case snake-case kebab-case constant-case dot-case path-case sentence-case title-case lowercase uppercase
    slug-generator case-converter base64-decode base32-encoder hex-encoder hex-decoder url-encoder url-decoder html-entities html-decode rot13 morse-code
    binary-converter octal-converter ascii-converter unicode-converter code-point-converter timestamp-converter url-parser query-string-parser url-cleaner
    utm-cleaner user-agent jwt-decoder jwt-inspect bcrypt-hash argon2-hash llm-token-counter fancy-text-generator bold-text-generator italic-text-generator
    cursive-text-generator bubble-text small-caps-text strikethrough-text upside-down-text fancy-to-plain-text encrypt-text decrypt-text
    social-character-counter caption-formatter hashtag-formatter phone-to-e164 email-list-checker name-splitter card-number-checker national-id-checker
    mask-account-numbers iban-validator bic-validator eu-vat-number uk-sort-code aba-routing canada-transit au-bsb abn-validator gstin-validator
    pan-validator ifsc-validator semver-parser`),
  ['hash-generator', { input: 'rows', keep: ['SHA-256'] }],
  ['base64', BOTH],
  // Text or files: each row's text, or each file read as text.
  ...list(BOTH, `json-formatter json-minifier json-validator json-sort-keys json-escape json-unescape json-flatten json-unflatten yaml-json config-convert
    yaml-formatter yaml-validator xml-formatter xml-validator sql-formatter sql-minifier html-formatter css-formatter javascript-formatter typescript-formatter
    html-minifier css-minifier javascript-minifier markdown-to-html html-to-markdown markdown-formatter markdown-toc curl-converter text-cleaner find-replace
    smart-quotes strip-html-tags text-redactor extract-emails extract-urls extract-phone-numbers extract-numbers extract-hashtags extract-mentions
    markdown-link-extractor word-counter character-counter line-counter sentence-counter paragraph-counter reading-time`),
  ...list(BOTH_FILES, 'markdown-to-pdf text-to-pdf markdown-to-docx html-to-docx text-to-docx code-to-image html-to-pdf'),
  // A whole file each: CSV and JSON files, text files line by line.
  ...list({ input: 'files', target: 'file' }, `csv-formatter csv-cleaner csv-delimiter-converter csv-to-tsv tsv-to-csv csv-to-json csv-duplicates csv-missing
    csv-sort-filter csv-merge-columns csv-split-column`),
  ['csv-validator', { input: 'files', output: 'text', target: 'file' }],
  ...list({ input: 'files', target: 'src' }, `json-to-csv json-to-typescript json-to-sql csv-to-sql sql-insert-generator svg-optimizer svg-to-png sort-lines
    reverse-lines shuffle-lines remove-duplicate-lines remove-empty-lines line-numbers trim-whitespace remove-extra-spaces`),
  ['secret-scanner', { input: 'files', output: 'text', target: 'file' }],
  ['har-sanitizer', { input: 'files', target: 'file' }],
  ['subtitle-converter', { input: 'files', target: 'file' }], ['subtitle-shift', { input: 'files', target: 'file' }],
  ['image-to-base64', FILES_TEXT], ['file-hash', FILES_TEXT],
  // Calculators: each row's values in, the results as columns.
  ['profit-margin', rows('price')], ['markup-calculator', rows('cost')], ['break-even-calculator', rows('fixed')], ['commission-calculator', rows('sales')],
  ['revenue-calculator', rows('units')], ['depreciation-schedule', rows('cost')], ['macrs-depreciation', rows('basis')],
  ['reorder-point', rows('demand')], ['safety-stock', rows('demand')], ['eoq-calculator', rows('demand')], ['volumetric-weight', rows('l')], ['cbm-calculator', rows('l')],
  ['roas-calculator', rows('revenue')], ['cpc-calculator', rows('spend')], ['cpm-calculator', rows('spend')], ['ctr-calculator', rows('clicks')],
  ['conversion-rate', rows('conversions')], ['ab-test-sample-size', rows('baseline')], ['ab-test-significance', rows('visitorsA')],
  ['take-home-pay', ROWS], ['gratuity-calculator', rows('wage')], ['hra-exemption', rows('basic')], ['full-final-settlement', rows('gross')], ['pro-rata-salary', rows('pay')],
  ['rental-property-calculator', rows('price')], ['home-loan-affordability', rows('income')], ['seller-net-sheet', rows('price')], ['stamp-duty-calculator', rows('price')],
  ['construction-cost-estimator', rows('area')], ['aql-sampling-plan', rows('lot')], ['oee-calculator', rows('total')], ['tds-calculator', rows('amount')],
  ['palette-generator', rows('base')], ['number-base-converter', rows('value')], ['unix-timestamp', rows('date')], ['utm-builder', rows('url')],
  ['color-tools', rows('color')], ['contrast-checker', rows('fg')], ['px-to-rem', rows('value')], ['uuid-generator', ROWS], ['nanoid-generator', ROWS],
  ['git-branch-name', rows('title')], ['github-url-parser', rows('url')], ['subnet-calculator', rows('cidr')], ['ip-range-to-cidr', rows('start')],
  ['ip-converter', rows('ip')], ['ipv6-calculator', rows('addr')], ['password-generator', ROWS], ['passphrase-generator', ROWS],
  ['date-difference', rows('start')], ['add-days', rows('start')], ['working-days', rows('start')], ['week-number', rows('date')], ['age-calculator', rows('birth')],
  ['duration-calculator', rows('expr')], ['relative-time', rows('when')], ['iso-8601-formatter', rows('src')], ['timezone-converter', rows('when')],
  ['loan-calculator', rows('amount')], ['emi-calculator', rows('amount')], ['mortgage-calculator', rows('price')], ['simple-interest', rows('amount')],
  ['compound-interest', rows('amount')], ['sip-calculator', rows('monthly')], ['cagr-calculator', rows('start')], ['roi-calculator', rows('cost')],
  ['rule-of-72', rows('rate')], ['inflation-calculator', rows('amount')], ['savings-goal', rows('target')], ['cgpa-to-percentage', rows('value')],
  ['pace-calculator', rows('dist')], ['bmi-calculator', rows('cm')], ['calorie-calculator', rows('age')],
  ['gcd-lcm', rows('values')], ['prime-checker', rows('n')], ['factorial-calculator', rows('n')], ['exponent-calculator', rows('base')], ['logarithm-calculator', rows('x')],
  ['modulo-calculator', rows('a')], ['quadratic-solver', rows('a')], ['fraction-calculator', rows('a')], ['roman-numerals', rows('v')], ['number-to-words', rows('n')],
  ['amount-in-words', rows('amount')], ['tip-calculator', rows('bill')], ['split-bill', rows('bill')], ['discount-calculator', rows('price')], ['vat-calculator', rows('amount')],
  ['unit-price', rows('p1')], ['salary-calculator', rows('amount')], ['freelance-rate-calculator', rows('income')], ['fuel-cost-calculator', rows('distance')],
  ['electricity-cost-calculator', rows('power')], ['percentage-calculator', rows('x')], ['percentage-change', rows('from')], ['ratio-calculator', rows('ratio')],
  ['proportion-calculator', rows('a')], ['resolution-calculator', rows('w')],
  ...list(rows('value'), 'unit-converter length-converter weight-converter area-converter volume-converter temperature-converter speed-converter bytes-converter'),
  // Pictures, one file each.
  ...list(FILES, `add-caption remove-metadata remove-white-background green-screen-remover signature-extractor image-split image-convert png-to-jpg jpg-to-png
    png-to-webp jpg-to-webp webp-to-png webp-to-jpg avif-to-png avif-to-jpg bmp-to-png gif-to-png image-to-ico image-filters image-effects grayscale-image
    sepia-filter invert-image blur-image sharpen-image emboss-image edge-detection posterize-image solarize-image threshold-image image-pixelate hue-shift
    gamma-correction colorize-image duotone-generator halftone-generator film-grain vignette-effect photo-to-sketch image-color-blindness gif-frames
    browser-mockup macos-window-frame windows-window-frame phone-mockup laptop-mockup image-resize circle-crop rounded-corners image-rotate image-flip
    image-transform image-border favicon-generator app-icon-generator exif-remover image-to-ascii`),
  ...list(FILES_TEXT, 'image-dimensions image-metadata image-palette color-extractor exif-viewer'),
  // Audio and video, one file each.
  ...list(FILES, `audio-waveform audio-spectrogram audio-volume normalize-audio reverse-audio stereo-to-mono audio-speed audio-converter audio-pitch audio-tempo
    video-reframe platform-fix video-converter video-compress video-resize video-rotate video-speed mute-video extract-audio video-to-gif video-frames video-thumbnails`),
  ['video-watermark', { input: 'files', target: 'files' }],
  ...list(FILES_TEXT, 'audio-inspector platform-check video-inspector'),
  // Office files.
  ...list(FILES, `xlsx-to-csv xlsx-to-tsv xlsx-to-json xlsx-to-html xlsx-to-markdown xlsx-to-sql xlsx-to-xml xlsx-to-pdf json-to-xlsx html-table-to-xlsx
    markdown-table-to-xlsx xlsx-split xlsx-combine-sheets xlsx-remove-duplicates xlsx-clean xlsx-transpose xlsx-find-replace xlsx-formulas-to-values xlsx-unprotect
    office-remove-open-password xlsx-properties pptx-to-images pptx-to-pdf-office pptx-to-text pptx-to-markdown pptx-to-notes pdf-to-pptx pptx-split
    pptx-extract-media pptx-extract-text pptx-find-replace pptx-slide-numbers pptx-watermark pptx-resize pptx-remove-notes pptx-remove-metadata
    pptx-compress-images word-to-pdf-office docx-to-html docx-to-markdown docx-to-text docx-to-images pdf-to-docx docx-split docx-find-replace
    docx-extract-images docx-accept-changes docx-remove-comments docx-remove-metadata docx-watermark docx-header-footer docx-page-setup`),
  ['csv-to-xlsx', { input: 'files', target: 'file' }],
  ...list(FILES_TEXT, 'office-file-inspector xlsx-audit docx-comments-changes'),
  // PDFs, one file each; the pictures and PDFs can also come out as one combined PDF.
  ...list(FILES, `pdf-to-images pdf-to-png pdf-to-jpg pdf-to-webp pdf-to-html docx-to-pdf pptx-to-pdf pdf-form-export pdf-images pdf-attachments pdf-trim-margins
    pdf-margins pdf-resize pdf-page-numbers pdf-header-footer pdf-add-date pdf-watermark pdf-flatten pdf-ocr pdf-split pdf-split-text pdf-split-size pdf-extract
    pdf-delete-pages pdf-reorder pdf-reverse pdf-rotate pdf-duplicate pdf-extract-odd-even pdf-delete-blank pdf-booklet pdf-n-up pdf-protect pdf-unlock
    pdf-restrict pdf-change-password pdf-sign-certificate pdf-search-redact pdf-remove-metadata pdf-compress pdf-compress-target pdf-to-text`),
  ['images-to-pdf', { input: 'files', target: 'files' }],
  ...list(FILES_TEXT, 'pdf-ocr-text pdf-form-fields pdf-inspector pdf-version pdf-word-counter pdf-size-analyzer pdf-verify-signatures'),
]);

export interface BulkPlan {
  /** Where items come from: rows of a sheet or list, files, or either. */
  input: 'rows' | 'files' | 'both';
  /** What a run mostly gives: text (columns) or files (a ZIP). */
  output: 'text' | 'files';
  /** The input or option that takes a row's first column (when no column is named after one), or each file. */
  target?: string;
  keep?: string[];
  combine: boolean;
  max: number;
}

/** Most rows in a batch whose results are text, and most whose results are files (memory: every file is kept until downloaded). */
export const MAX_TEXT_ROWS = 50_000;
export const MAX_FILE_ROWS = 5_000;

/** The mode's bulk settings with every default filled in, or null when it cannot run in bulk. */
export function bulkPlan(mode: Mode | undefined): BulkPlan | null {
  const spec = mode && (mode.bulk ?? BULK_MODES[mode.id]);
  if (!mode || !spec) return null;
  const s: BulkSpec = spec === true ? {} : spec;
  const ins = mode.inputs ?? [];
  const firstFile = ins.find((i) => i.kind === 'file'), firstCode = ins.find((i) => i.kind === 'code');
  const input = s.input ?? (firstFile && !firstCode ? 'files' : !firstFile ? 'rows' : 'both');
  const output = s.output ?? (input === 'files' ? 'files' : 'text');
  const target = s.target ?? (input === 'files' ? (firstFile ?? firstCode)?.id : firstCode?.id ?? mode.options?.[0]?.id);
  return { input, output, target, keep: s.keep, combine: s.combine ?? output === 'files', max: s.max ?? (output === 'files' ? MAX_FILE_ROWS : MAX_TEXT_ROWS) };
}

export const canBulk = (mode: Mode | undefined): boolean => !!mode && !!(mode.bulk ?? BULK_MODES[mode.id]);
/** A screen with at least one mode that runs in bulk. */
export const toolCanBulk = (tool: Tool): boolean => !!tool.modes?.some(canBulk);

/** The key under a tab's values where a mode's bulk settings are kept (saved with the tab, like its options). */
export const bulkKey = (modeId: string) => `${modeId}~bulk`;
export const isBulkKey = (key: string) => key.endsWith('~bulk');
