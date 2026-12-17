/**
 * The mobile edition's catalogue: which tools are on a phone, which are off, and why
 * (docs/guide/mobile.md). One reviewable list; core/mobile.test.ts fails when a tool has no decision.
 *
 * The rule: ON by default. Everything that is usable on a phone stays on: everyday tools, the offline
 * office (Word, Excel and PowerPoint viewing and editing), PDF, images, media, documents, the business
 * and creator kits, and the developer tools that are handy on a phone (JSON/YAML, encoders, JWT, hashes,
 * UUIDs, regex, diff, colours, timestamps, cheatsheets).
 * OFF only for:
 * - infrastructure and DevOps tools that make no sense on a phone (Kafka, gRPC, SSH sessions and shells, database
 *   clients, Docker, network simulators and packet captures, workflows and schedulers, the tool builder),
 *   except the SSH helpers that run on the device (command builder, config, key and host-file checks);
 * - anything that needs the local engine: phones have no engine, so everything on mobile runs in the
 *   browser or WebView and files never leave the device;
 * - the two folder tools, because a phone cannot hand a whole folder to an app.
 *
 * On a tool that is on, a mode that needs the engine (`runsOn: 'backend'`) is off automatically.
 * `modesOff` can turn off single modes of an otherwise useful screen (none are needed today).
 *
 * Plain data, no React. Loaded only by the mobile edition and its tests.
 */
import type { Mode, Tool } from './types';

export interface MobileDecision {
  on: boolean;
  /** Why, in a few words: shown in docs/guide/mobile.md and reviewed with this file. */
  why: string;
  /** Modes of an "on" tool that are off on a phone (developer-only, or desk work). */
  modesOff?: string[];
}

// Reasons used many times.
const DEV = 'Developer tool that is handy on a phone';
const DEVOPS = 'DevOps / infrastructure: needs servers, a terminal or the engine';
const ENGINE = 'Needs the local engine, which phones do not have';
const DATA = 'Data and spreadsheet work that runs on the device';
const FOLDER = 'Works on whole folders: a phone cannot hand a folder to an app';

const on = (why: string, modesOff?: string[]): MobileDecision => ({ on: true, why, ...(modesOff ? { modesOff } : {}) });
const off = (why: string): MobileDecision => ({ on: false, why });

export const MOBILE: Record<string, MobileDecision> = {
  // ---- API: request tools stay; protocol servers and recorders are infrastructure ----
  'grpc-tester': off('gRPC needs a server-side channel: infrastructure'),
  'mock-api': off('Serves a mock HTTP API: needs a server the phone cannot run'),
  'mail-catcher': off('Listens for SMTP on the engine: needs a server the phone cannot run'),
  'ui-recorder': off('Records a desktop browser session: infrastructure for test automation'),
  'har-tools': on('Read a HAR capture you were sent'),
  'openapi-to-tests': on(DEV), 'rest-api-tester': on('Send a quick HTTP request from the phone'),
  'swagger-payload-builder': on(DEV),

  // ---- Business ----
  'ageing-report': on('Receivables ageing from a ledger export'),
  'business-calculators': on('Margin, markup and break-even for small-business owners'),
  'business-documents': on('Invoices, quotes and receipts: the core of the business kit'),
  'contact-cleaner': on('Tidy a contact list before importing it'),
  depreciation: on('Asset depreciation for small businesses'),
  'email-signature': on('Make an email signature for a small business'),
  'id-validators': on('Check a customer\'s GSTIN, VAT or bank details on the spot'),
  'inventory-shipping': on('Reorder points and shipping weights for online sellers'),
  'marketing-calculators': on('ROAS, CPC and CTR for creators and sellers running ads'),
  payroll: on('Take-home pay and salary breakup: employees, students and small employers'),
  'property-calculators': on('Rent, yield and home-loan affordability'),
  'quality-tools': on('SPC charts and sampling plans on the shop floor'),
  'survey-scores': on('NPS and CSAT for small businesses'),
  'tds-india': on('TDS by section: freelancers and small businesses in India'),

  // ---- Data (on: CSV and JSON work runs on the device; the database client needs the engine) ----
  'database-studio': off('Database client: needs the engine and a database server'),
  'anonymise-columns': on(DATA), 'code-compare': on(DEV), 'csv-charts': on('Charts from a CSV'), 'csv-grid': on('View and edit a CSV'),
  'convert-anything': on('Convert files and pasted data on the device'), 'csv-tools': on(DATA), 'data-compare': on(DATA), 'data-generator': on(DEV), 'json-aggregator': on(DEV),
  'json-compare': on(DEV), 'json-convert': on(DEV), 'json-explorer': on('Format and browse JSON'), 'json-filter': on(DEV),
  'json-path-finder': on(DEV), 'json-tools': on('JSON format, validate and convert'),
  reconcile: on(DATA), 'smart-json-diff': on(DEV), 'sql-tools': on('Format SQL'),
  'yaml-xml': on('YAML and XML format and convert'),
  'data-statistics': on('Mean, median and standard deviation for students'),
  // Data science: reading a notebook or profiling a file works on a phone; writing pandas code or SQL
  // needs a keyboard and a large screen, and Python in the browser is a 20+ MB download.
  'data-profiler': on('Profile a CSV or spreadsheet you were sent: runs on the device'),
  'notebook-viewer': on('Read a Jupyter notebook you were sent'),
  'dataframe-studio': off('A Python notebook: needs a keyboard, a large screen and a 20+ MB download'),
  'sql-on-files': off('An SQL editor: needs a keyboard, a large screen and a 20+ MB download'),

  // ---- Design ----
  'background-images': on('Wallpapers and textures for posts and stories'),
  'colour-palettes': on('Palettes from a photo for creators and brands'),
  'colour-picker': on('Pick a colour from a photo, convert it and check contrast'),
  'design-studio': on('Posters, flyers, posts, invitations and cards from templates: the creator and small-business kit'),
  'css-generators': on(DEV), 'svg-studio': on('View and tidy SVG files'), 'type-layout': on('Type scales for designers'),

  // ---- Developer (on: they run in the browser and are handy on a phone) ----
  'browser-tools': on(DEV), cheatsheets: on('Cheatsheets to look up on the go'), 'code-playground': on(DEV),
  'coding-practice': on('Practise an interview problem on the go: JavaScript runs on the device'),
  'cron-studio': on('Read and write a cron expression'),
  'css-units': on(DEV), 'diff-tool': on('Compare two texts'), encoders: on('Base64, URL and HTML encode and decode'),
  'git-helpers': on(DEV), 'id-generators': on('UUIDs and other IDs'), 'image-generators': on('Placeholder images'),
  'key-events': on(DEV), 'llm-token-counter': on(DEV), 'network-calc': on('Subnet calculator'),
  'number-bases': on('Binary, hex and decimal'), 'regex-studio': on('Regex tester'), 'request-code': on(DEV),
  'semver-tools': on(DEV), 'timestamp-tools': on('Unix timestamps and dates'), 'url-tools': on('Parse and build URLs'),
  'web-code': on(DEV), 'case-tools': on('UPPERCASE, Title Case, camelCase and more'),

  // ---- DevOps and network (all off: infrastructure that makes no sense on a phone) ----
  availability: off(DEVOPS), 'code-executor': off(DEVOPS), 'cron-manager': off(DEVOPS), 'devvy-connections': off(DEVOPS), 'docker-ui': off(DEVOPS),
  'filebeat-viewer': off(DEVOPS), 'kafka-topic-viewer': off(DEVOPS), 'link-calculators': off(DEVOPS),
  'network-diagnostics': off(DEVOPS), 'network-simulators': off(DEVOPS), 'network-test-results': off(DEVOPS),
  'packet-tools': off(DEVOPS), 'pcap-viewer': off(DEVOPS), 'rf-link': off(DEVOPS), 's3-visualizer': off(DEVOPS),
  'shell-executor': off(DEVOPS), 'vector-viewer': off(DEVOPS), workflows: off('Workflows chain tools on a schedule: desktop automation'),
  'tool-builder': off('Building your own tools is a desktop developer feature'),
  marketplace: off('Plugins are installed and managed on a computer for now: the phone shell has no place for their permissions and consent yet'),
  // SSH: the offline helpers are on (look up a flag, check a fingerprint or a config when paged at night);
  // the tools that connect to servers need the engine.
  'ssh-commands': on('Build or decode an ssh, scp or rsync command on the go: runs on the device'),
  'ssh-config': on('Check an ssh_config or sshd_config you were sent: runs on the device'),
  'ssh-keys': on('Check a key fingerprint or convert a key: on the device, never uploaded'),
  'ssh-host-files': on('Read authorized_keys and known_hosts: runs on the device'),
  'ssh-runner': off(ENGINE), 'sftp-browser': off(ENGINE), 'ssh-diagnostics': off(ENGINE),
  // Network performance: the speed test and reading curl timings run on the phone; timing URLs with curl needs the engine (that mode is off by itself).
  'speed-test': on('Test the Wi-Fi or mobile connection speed from the phone'),
  'http-timing': on('Build a curl timing command and read its output: runs on the device'),

  // ---- Files ----
  'batch-file-tools': off(FOLDER), 'folder-analysis': off(FOLDER),
  'file-inspection': on('What kind of file is this, its checksum, and whether two files are the same'),
  'file-encryption': on('Lock a file with a password before sending it'),
  'zip-tools': on('Open ZIP and RAR files you were sent, or zip photos to send'),

  // ---- Images ----
  'collage-maker': on('Photo collages for posts, stories and prints'),
  'meme-maker': on('Memes from your own photos and GIFs'),
  'background-keyer': on('Lift a signature off paper; colour key for plain backgrounds'),
  'background-remover': on('The on-device colour method; the automatic model needs the engine and is off'),
  'device-mockups': on('Put an app screenshot in a phone frame for a post'),
  'gif-tools': on('Make a GIF from photos'),
  'image-annotator': on('Caption bars and stripping photo metadata'),
  'image-batch': on('Resize or compress many photos at once'),
  'image-compare-view': on('Compare two images side by side'),
  'image-compressor': on('Make photos small enough to upload'),
  'image-converter': on('HEIC, WebP and PNG to JPG and back'),
  'image-filter-lab': on('Filters and effects for posts'),
  'image-joiner': on('Collages and stitched screenshots'),
  'image-markup': on('Crop, redact, add text and watermark'),
  'image-transformer': on('Resize, rotate, round and frame'),
  'passport-photo': on('Passport and ID photos to the right size, from the camera'),
  'photo-editor-view': on('Exposure, contrast and colour on a photo'),
  'pixel-art-editor': on('Pixel art and stickers for creators'),
  'screenshot-beautifier': on('Make screenshots post-ready'),

  // ---- Audio and video ----
  'audio-analyse': on('Loudness and spectrum of a recording'),
  'audio-edit': on('Volume, speed and format changes for voice notes and reels'),
  'audio-studio': on('Cut a ringtone or a clip from a recording'),
  'audio-tag-editor': on('Edit the title and artist of a song'),
  'auto-captions': off(ENGINE), 'auto-clips': off(ENGINE),
  recorders: on('Voice recorder (screen recording depends on the phone\'s browser)'),
  'social-video': on('Check a video against each platform\'s limits (the fixes need the engine)'),
  'teleprompter': on('Read a script while filming with the phone camera'),
  'sound-generators': on('White noise, tones and other generated sounds'),
  'subtitle-tools': on('Convert and shift subtitles for reels and videos'),
  'video-studio': on('Trim and crop a video on the device'),
  'video-tools': on('Compress, convert, mute and turn video into GIF on the device'),

  // ---- Office ----
  'certificate-generator': on('Certificates for classes and events'),
  'cloud-files': off(ENGINE), 'google-sheets': off(ENGINE),
  'excel-convert': on('Excel to PDF and CSV, and back'),
  'excel-tools': on('Merge, split and clean workbooks'),
  'excel-viewer': on('Open a spreadsheet you were sent'),
  'mail-merge': on('Letters and certificates from a list'),
  'office-inspector': on('Look inside an Office file'),
  'office-to-pdf-batch': on('Turn Word, Excel and PowerPoint files into PDFs'),
  'pdf-to-excel': on('Pull a table out of a PDF statement or bill'),
  'powerpoint-convert': on('Slides to PDF and images, notes to text'),
  'powerpoint-slides': on('Reorder and delete slides before a class or a pitch'),
  'powerpoint-tools': on('Merge decks, slide numbers and watermarks'),
  'powerpoint-viewer': on('Open a deck you were sent'),
  'sheet-vue': on('Edit a spreadsheet offline: part of the phone office'),
  'word-convert': on('Word to PDF and back'),
  'email-convert': on('Save an email as PDF'), 'contacts-calendar': on('Contacts to vCard, events to a calendar'),
  'word-tools': on('Merge, compare and clean Word files'),
  'word-viewer': on('Open a Word file you were sent'),
  'ebook-converter': on('Make an EPUB, or turn one into PDF or text'),
  'epub-reader': on('Read an EPUB or Kindle book'),

  // ---- PDF ----
  'pdf-convert': on('Photos to PDF, PDF to images, and the text out of a PDF'),
  'pdf-form-data': on('Read or fill PDF form data'),
  'pdf-form-filler': on('Fill in a PDF form'),
  'image-to-text': on('Copy the text out of a photo or screenshot'),
  'pdf-inspect': on('Page count, size, fonts and word count of a PDF'),
  'pdf-layout': on('Page numbers, watermarks, margins and resizing'),
  'pdf-ocr-languages': off(ENGINE), 'pdf-ocr-tools': off(ENGINE),
  'pdf-organise': on('Merge, split, reorder and rotate PDF pages'),
  'pdf-security': on('Compress a PDF and remove metadata (passwords need the engine)'),
  'pdf-workspace': on('Read, sign, annotate and fill a PDF'),

  // ---- Security ----
  'email-tools': on('Check an email address or header'), hashing: on('Hash a text or file'),
  'jwt-tools': on('Decode a JWT'), 'key-generators': on(DEV), 'saml-tools': on(DEV), 'ssl-cert-generator': on(DEV),
  totp: on('One-time codes for two-factor sign-in'),
  'photo-metadata': on('Remove the location from a photo before posting it'),
  'secure-generators': on('Strong passwords and PINs'),

  // ---- Social ----
  'social-images': on('Post, story, reel cover, thumbnail and banner images: the creator kit'),
  'post-splitter': on('Instagram profile grids and panorama carousels'),
  'social-text': on('Captions, hashtags and threads for posts'),

  // ---- Text ----
  'clean-replace': on('Tidy and find-replace text'),
  'fancy-text': on('Bio fonts for Instagram and WhatsApp'),
  'latex-studio': on('Maths and LaTeX for students'),
  'line-tools': on('Sort, de-duplicate and number lines'),
  'lorem-ipsum': on('Placeholder text'),
  'markdown-tools': on('Markdown convert and tidy'),
  'markdown-visualizer': on('Write notes and Markdown with a preview'),
  'mermaid-studio': on('Diagrams from text'),
  'text-encryption': on('Lock a private message with a passphrase'),
  'text-extractors': on('Pull phone numbers, emails and links out of a message'),
  'text-statistics': on('Word and character counts for essays and posts'),

  // ---- Utilities (all on: everyday) ----
  'body-fitness': on('Pace, BMI and calories'),
  calculator: on('Scientific calculator'),
  clocks: on('Stopwatch, timers and pomodoro'),
  codes: on('QR codes for UPI, Wi-Fi, links and contacts; barcodes'),
  'currency-tools': on('Currency conversion'),
  'dates-time': on('Ages, date differences and time zones'),
  'everyday-money': on('Bill splitting, tips, discounts and GST/VAT'),
  grades: on('GPA and CGPA for students'),
  'loans-interest': on('EMIs, loans and interest'),
  'maths-tools': on('Fractions, equations and number tools for students'),
  'percent-ratio': on('Percentages and ratios'),
  'qr-reader': on('Scan QR codes and barcodes with the camera'),
  'random-tools': on('Pick a winner or a random number'),
  'repayment-calculator': on('Loan repayment schedules'),
  units: on('Unit conversion'),

  // ---- Mobile-first additions (work on every surface) ----
  'resume-builder': on('CV, résumé and cover letter for students and job-seekers'),
  'doc-scanner': on('Scan paper documents with the camera into a PDF'),
  'card-maker': on('Visiting cards, menu cards and price lists for small businesses'),
};

/** The decision for a tool. Your own tools and tool packs (not listed) are off: they may need the engine or a network. */
export function mobileDecision(tool: Pick<Tool, 'id' | 'needsBackend'>): MobileDecision {
  if (tool.needsBackend) return off(ENGINE);
  return MOBILE[tool.id] ?? off('Not reviewed for phones');
}

export const onMobile = (tool: Tool): boolean => mobileDecision(tool).on;

/** Whether a mode of a tool that is on stays on: not one that needs the engine, nor one turned off above. */
export function modeOnMobile(tool: Pick<Tool, 'id' | 'needsBackend'>, mode: Pick<Mode, 'id' | 'runsOn'>): boolean {
  if (mode.runsOn === 'backend') return false;
  return !(mobileDecision(tool).modesOff ?? []).includes(mode.id);
}

/**
 * The phone's Home, grouped by who it is for. Each item is a slug (a screen, a mode or an alias, as in
 * core/nav.ts) with a short label. A slug that is off is skipped, so the groups never offer a dead end.
 */
export interface MobileGroup { id: string; name: string; icon: string; blurb: string; items: { slug: string; label: string; icon: string }[] }

export const MOBILE_GROUPS: MobileGroup[] = [
  { id: 'documents', name: 'Documents', icon: 'FileText', blurb: 'Scan, sign, merge and convert', items: [
    { slug: 'doc-scanner', label: 'Scan document', icon: 'ScanLine' },
    { slug: 'pdf-workspace', label: 'Read & sign PDF', icon: 'FilePen' },
    { slug: 'images-to-pdf', label: 'Photos to PDF', icon: 'Images' },
    { slug: 'pdf-merge', label: 'Merge PDFs', icon: 'Combine' },
    { slug: 'pdf-compress', label: 'Compress PDF', icon: 'FileDown' },
    { slug: 'pdf-split', label: 'Split PDF', icon: 'Scissors' },
    { slug: 'word-to-pdf-office', label: 'Word to PDF', icon: 'FileType' },
    { slug: 'pdf-to-images', label: 'PDF to images', icon: 'Image' },
    { slug: 'pdf-form-filler', label: 'Fill a form', icon: 'TextCursorInput' },
    { slug: 'image-to-text', label: 'Photo to text', icon: 'ScanText' },
    { slug: 'pdf-page-numbers', label: 'Page numbers', icon: 'ListOrdered' },
    { slug: 'word-viewer', label: 'Open Word file', icon: 'FileText' },
    { slug: 'excel-viewer', label: 'Open Excel file', icon: 'Table2' },
  ] },
  { id: 'office', name: 'Office', icon: 'Briefcase', blurb: 'Word, Excel and PowerPoint, offline', items: [
    { slug: 'word-viewer', label: 'Word document', icon: 'FileText' },
    { slug: 'excel-viewer', label: 'Excel workbook', icon: 'Table2' },
    { slug: 'sheet-vue', label: 'Edit a sheet', icon: 'Sheet' },
    { slug: 'powerpoint-viewer', label: 'PowerPoint', icon: 'Presentation' },
    { slug: 'word-to-pdf-office', label: 'Word to PDF', icon: 'FileType' },
    { slug: 'xlsx-to-pdf', label: 'Excel to PDF', icon: 'FileSpreadsheet' },
    { slug: 'pptx-to-pdf-office', label: 'Slides to PDF', icon: 'Presentation' },
    { slug: 'docx-find-replace', label: 'Find & replace', icon: 'Replace' },
    { slug: 'docx-merge', label: 'Merge Word files', icon: 'Combine' },
    { slug: 'xlsx-to-csv', label: 'Excel to CSV', icon: 'Table' },
    { slug: 'csv-grid', label: 'Open CSV', icon: 'Grid3x3' },
    { slug: 'pptx-to-images', label: 'Slides to images', icon: 'Images' },
  ] },
  { id: 'students', name: 'Students', icon: 'GraduationCap', blurb: 'CVs, assignments and exam prep', items: [
    { slug: 'resume-builder', label: 'Resume / CV', icon: 'IdCard' },
    { slug: 'cover-letter', label: 'Cover letter', icon: 'Mail' },
    { slug: 'doc-scanner', label: 'Scan notes', icon: 'ScanLine' },
    { slug: 'text-statistics', label: 'Word count', icon: 'TextInitial' },
    { slug: 'grades', label: 'GPA / CGPA', icon: 'GraduationCap' },
    { slug: 'calculator', label: 'Calculator', icon: 'Calculator' },
    { slug: 'passport-photo', label: 'ID photo', icon: 'SquareUser' },
    { slug: 'pptx-to-pdf-office', label: 'Slides to PDF', icon: 'Presentation' },
    { slug: 'maths-tools', label: 'Maths', icon: 'Sigma' },
    { slug: 'data-statistics', label: 'Statistics', icon: 'ChartBar' },
    { slug: 'clocks', label: 'Study timer', icon: 'Timer' },
    { slug: 'markdown-visualizer', label: 'Notes', icon: 'NotebookPen' },
  ] },
  { id: 'business', name: 'Business', icon: 'Briefcase', blurb: 'Bill, quote and get paid', items: [
    { slug: 'invoice-generator', label: 'Invoice', icon: 'Receipt' },
    { slug: 'quote-generator', label: 'Quotation', icon: 'FileSpreadsheet' },
    { slug: 'receipt-generator', label: 'Receipt', icon: 'ReceiptText' },
    { slug: 'tax-invoice-calculator', label: 'GST / VAT', icon: 'Percent' },
    { slug: 'qr-generator', label: 'UPI / payment QR', icon: 'QrCode' },
    { slug: 'visiting-card', label: 'Visiting card', icon: 'Contact' },
    { slug: 'menu-card', label: 'Menu / price list', icon: 'UtensilsCrossed' },
    { slug: 'profit-margin', label: 'Profit margin', icon: 'TrendingUp' },
    { slug: 'wifi-qr', label: 'Wi-Fi QR', icon: 'Wifi' },
    { slug: 'loans-interest', label: 'Loan / EMI', icon: 'Landmark' },
    { slug: 'payroll', label: 'Salary', icon: 'Wallet' },
    { slug: 'id-validators', label: 'Check GSTIN / IBAN', icon: 'BadgeCheck' },
  ] },
  { id: 'creators', name: 'Creators', icon: 'Sparkles', blurb: 'Posts, reels, thumbnails and captions', items: [
    { slug: 'instagram-post-image', label: 'Instagram post', icon: 'Camera' },
    { slug: 'instagram-story-image', label: 'Story / reel cover', icon: 'Smartphone' },
    { slug: 'youtube-thumbnail-image', label: 'YouTube thumbnail', icon: 'MonitorPlay' },
    { slug: 'social-image-resizer', label: 'Resize for every app', icon: 'Crop' },
    { slug: 'quote-card-maker', label: 'Quote card / poster', icon: 'Quote' },
    { slug: 'image-combine', label: 'Collage', icon: 'LayoutGrid' },
    { slug: 'image-markup', label: 'Text & watermark', icon: 'Stamp' },
    { slug: 'hashtag-helper', label: 'Caption & hashtags', icon: 'Hash' },
    { slug: 'video-compress', label: 'Compress video', icon: 'FilePlay' },
    { slug: 'video-studio', label: 'Trim video', icon: 'Scissors' },
    { slug: 'video-to-gif', label: 'Video to GIF', icon: 'Film' },
    { slug: 'mute-video', label: 'Mute video', icon: 'VolumeX' },
    { slug: 'fancy-text', label: 'Bio fonts', icon: 'Type' },
    { slug: 'photo-editor-view', label: 'Edit photo', icon: 'SlidersHorizontal' },
  ] },
  { id: 'everyday', name: 'Everyday', icon: 'Sun', blurb: 'Quick answers and handy tools', items: [
    { slug: 'qr-reader', label: 'Scan QR', icon: 'ScanQrCode' },
    { slug: 'image-compressor', label: 'Shrink photo', icon: 'Minimize2' },
    { slug: 'png-to-jpg', label: 'Convert image', icon: 'RefreshCw' },
    { slug: 'split-bill', label: 'Split a bill', icon: 'Users' },
    { slug: 'discount-calculator', label: 'Discount', icon: 'Tag' },
    { slug: 'units', label: 'Units', icon: 'Ruler' },
    { slug: 'currency-tools', label: 'Currency', icon: 'Coins' },
    { slug: 'age-calculator', label: 'Age', icon: 'Cake' },
    { slug: 'photo-metadata', label: 'Remove photo location', icon: 'MapPinOff' },
    { slug: 'secure-generators', label: 'Password', icon: 'KeyRound' },
    { slug: 'zip-tools', label: 'Open ZIP', icon: 'FileArchive' },
    { slug: 'random-tools', label: 'Pick a winner', icon: 'Dices' },
  ] },
  { id: 'developer', name: 'Developer', icon: 'Code', blurb: 'Handy dev tools in your pocket', items: [
    { slug: 'json-formatter', label: 'JSON format', icon: 'Braces' },
    { slug: 'yaml-formatter', label: 'YAML format', icon: 'FileCode' },
    { slug: 'base64', label: 'Base64', icon: 'Binary' },
    { slug: 'url-encoder', label: 'URL encode', icon: 'Link' },
    { slug: 'jwt-decoder', label: 'JWT decode', icon: 'KeyRound' },
    { slug: 'hash-generator', label: 'Hash', icon: 'Hash' },
    { slug: 'uuid-generator', label: 'UUID', icon: 'FingerprintPattern' },
    { slug: 'regex-studio', label: 'Regex tester', icon: 'Regex' },
    { slug: 'text-diff', label: 'Diff', icon: 'GitCompare' },
    { slug: 'unix-timestamp', label: 'Timestamp', icon: 'Clock' },
    { slug: 'colour-picker', label: 'Colours', icon: 'Palette' },
    { slug: 'cheatsheets', label: 'Cheatsheets', icon: 'BookOpen' },
  ] },
];
