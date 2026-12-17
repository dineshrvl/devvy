/**
 * The navigation model: Studios (docs/navigation.md).
 *
 * The left pane lists a few dozen Studios instead of every screen. A Studio is an ordered list of
 * sections; each section points at existing screens, modes or aliases by slug (tool id, mode id or
 * alias id). It is a mapping, not copies: a screen or mode may be referenced by several studios, and
 * the tools themselves stay one definition in the registry. Search stays granular (every screen,
 * mode and alias) and opens the result inside its studio with its section selected.
 *
 * - `tools`: the screens the studio *owns* (its home). Every built-in screen is owned by exactly one
 *   studio; ownership decides where a screen is listed when tools are grouped by team, industry or
 *   business function, and which studio a whole screen opens in.
 * - `claims`: the Converters hub. A mode it lists by name (json-to-csv, png-to-jpg…) opens there.
 *
 * Plain data and a few lookups: cheap to load, no React.
 */
import type { Category, Mode, Tool } from './types';
import { allTools, catalogueVersion, findEntry, isListed } from './registry';

export interface NavItemRef { slug: string; name?: string }
export interface NavSection { id: string; name: string; items: NavItemRef[] }
export interface Studio {
  id: string;
  name: string;
  category: Category;
  /** Also listed under these categories in the left pane. */
  also?: Category[];
  icon: string;
  description: string;
  keywords?: string[];
  /** Screens this studio owns (their home). */
  tools: string[];
  /** Modes it lists by slug open here, wherever else they are listed (the Converters hub). */
  claims?: boolean;
  sections: NavSection[];
}

type Sec = [id: string, name: string, items: (string | NavItemRef)[]];
interface Def extends Omit<Studio, 'sections'> { sections: Sec[] }

const DEFS: Def[] = [
  // Hub first: conversions it names open here ("json to csv" → Converters › JSON from/to).
  { id: 'converters', name: 'Converters', category: 'data', also: ['utilities', 'developer'], icon: 'ArrowLeftRight', claims: true,
    description: 'Convert between formats: any file in one place, or JSON, CSV, Excel, YAML, documents, images, media, units, number bases and time zones.',
    keywords: ['convert', 'converter', 'from', 'to'], tools: ['units', 'convert-anything'],
    sections: [
      ['anything', 'Any format', ['convert-anything']],
      ['json', 'JSON from/to', ['json-to-csv', 'csv-to-json', 'yaml-json', 'config-convert', 'json-to-xlsx', 'xlsx-to-json', 'json-to-sql', 'json-to-typescript']],
      ['csv', 'CSV & Excel', ['csv-delimiter-converter', 'csv-to-xlsx', 'xlsx-to-csv', 'excel-convert']],
      ['yaml', 'YAML & config', ['yaml-json', 'config-convert']],
      ['documents', 'Documents', ['word-convert', 'powerpoint-convert', 'pdf-convert', 'office-to-pdf-batch', 'pdf-to-excel', 'markdown-to-html', 'html-to-markdown', 'markdown-to-pdf', 'html-to-pdf', 'ebook-converter', 'email-convert', 'contacts-calendar']],
      ['images', 'Images', ['image-converter', 'svg-to-png', 'image-to-base64']],
      ['media', 'Audio & video', ['video-converter', 'audio-converter', 'video-to-gif', 'subtitle-converter']],
      ['units', 'Units', ['units']],
      ['numbers', 'Number bases', ['number-base-converter', 'text-to-codes', 'roman-numerals', 'number-to-words']],
      ['time', 'Time zones & timestamps', ['timestamp-converter', 'timezone-converter']],
      ['colour', 'Colour', ['color-tools']],
      ['currency', 'Currency', ['currency-converter']],
    ] },

  // Data
  { id: 'json', name: 'JSON Studio', category: 'data', icon: 'Braces',
    description: 'Everything JSON in one place: explore, format and validate, query, compare, schema and types, convert and mock.',
    keywords: ['json'], tools: ['json-explorer', 'json-tools', 'json-convert', 'json-filter', 'json-aggregator', 'json-path-finder', 'smart-json-diff', 'json-compare'],
    sections: [
      ['explore', 'Explore', ['json-explorer']],
      ['format', 'Format & validate', ['json-tools']],
      ['query', 'Query', ['json-path', 'json-filter', 'json-path-finder', 'json-path-extract', 'json-aggregator']],
      ['compare', 'Compare', ['json-diff', 'smart-json-diff', 'json-compare']],
      ['schema', 'Schema & types', ['json-schema', 'json-to-typescript']],
      ['convert', 'Convert', ['json-to-csv', 'csv-to-json', 'yaml-json', 'config-convert', 'json-to-sql', 'json-to-xlsx', 'xlsx-to-json']],
      ['mock', 'Mock', ['mock-json']],
    ] },
  { id: 'csv', name: 'CSV Studio', category: 'data', icon: 'Sheet',
    description: 'Edit, clean, transform, analyse, chart, anonymise and convert CSV files.',
    keywords: ['csv', 'tsv', 'table'], tools: ['csv-grid', 'csv-tools', 'csv-charts', 'anonymise-columns', 'data-statistics'],
    sections: [
      ['edit', 'Edit', ['csv-grid']],
      ['clean', 'Clean & validate', ['csv-formatter', 'csv-validator', 'csv-cleaner', 'csv-duplicates', 'csv-missing']],
      ['transform', 'Transform', ['csv-sort-filter', 'csv-merge-columns', 'csv-split-column', 'csv-join', 'csv-delimiter-converter']],
      ['analyse', 'Analyse & chart', ['csv-analyzer', 'csv-charts', 'data-statistics']],
      ['convert', 'Convert', ['csv-to-json', 'json-to-csv', 'csv-delimiter-converter', 'csv-to-sql', 'csv-to-xlsx']],
      ['anonymise', 'Anonymise', ['anonymise-columns']],
      ['compare', 'Compare', ['data-compare']],
      ['mock', 'Mock', ['mock-json']],
    ] },
  { id: 'data-science', name: 'Data Science', category: 'data', icon: 'FlaskConical',
    description: 'pandas DataFrames, SQL over files with DuckDB, data profiles and Jupyter notebooks, without installing Python.',
    keywords: ['data science', 'pandas', 'dataframe', 'jupyter', 'ipynb', 'parquet', 'duckdb', 'eda', 'profiling'],
    tools: ['dataframe-studio', 'sql-on-files', 'data-profiler', 'notebook-viewer'],
    sections: [
      ['dataframes', 'DataFrames (pandas)', ['dataframe-studio']],
      ['sql', 'SQL on files (DuckDB)', ['sql-on-files']],
      ['profile', 'Profile', ['data-profiler']],
      ['notebooks', 'Notebooks', ['notebook-viewer']],
    ] },
  { id: 'sql', name: 'SQL & Databases', category: 'data', icon: 'Database',
    description: 'Query databases, format and minify SQL, and turn data into INSERT statements.',
    keywords: ['sql', 'database', 'query'], tools: ['database-studio', 'sql-tools'],
    sections: [
      ['database', 'Database', ['database-studio']],
      ['sql', 'SQL', ['sql-tools']],
      ['from-data', 'From data', ['csv-to-sql', 'json-to-sql', 'xlsx-to-sql']],
    ] },

  // Developer
  { id: 'encode', name: 'Encode & Decode', category: 'developer', icon: 'Binary',
    description: 'Base64, hex, URL and HTML encoding, number bases and characters.',
    keywords: ['encode', 'decode'], tools: ['encoders', 'number-bases', 'url-tools'],
    sections: [
      ['encode', 'Base64, hex & more', ['encoders']],
      ['url', 'URLs', ['url-tools']],
      ['numbers', 'Number bases & characters', ['number-bases']],
    ] },
  { id: 'code', name: 'Code & Web', category: 'developer', icon: 'Code2',
    description: 'Playground, HTTP request code, Git helpers, versions, browser and keyboard, LLM tokens.',
    keywords: ['code', 'web'], tools: ['code-playground', 'request-code', 'git-helpers', 'semver-tools', 'browser-tools', 'key-events', 'llm-token-counter'],
    sections: [
      ['playground', 'Playground', ['code-playground']],
      ['http', 'HTTP request code', ['request-code']],
      ['git', 'Git', ['git-helpers']],
      ['versions', 'Versions', ['semver-tools']],
      ['browser', 'Browser & keyboard', ['browser-tools', 'key-events']],
      ['tokens', 'LLM tokens', ['llm-token-counter']],
    ] },
  { id: 'regex', name: 'Regex', category: 'developer', icon: 'Regex', description: 'Test, explain and reuse regular expressions.',
    tools: ['regex-studio'], sections: [['regex', 'Regex', ['regex-studio']]] },
  { id: 'cheatsheets', name: 'Cheatsheets & Practice', category: 'developer', icon: 'BookOpen',
    description: 'Searchable, runnable cheatsheets, and 100 interview problems with tests, hints and solutions.',
    keywords: ['cheatsheet', 'reference', 'learn', 'interview', 'algorithms', 'students'], tools: ['cheatsheets', 'coding-practice'],
    sections: [
      ['cheatsheets', 'Cheatsheets', ['cheatsheets']],
      ['practice', 'Coding practice', ['coding-practice']],
    ] },

  // Text
  { id: 'text', name: 'Text Studio', category: 'text', icon: 'Type',
    description: 'Clean and replace, lines, case, counts, extract, fancy text and lorem ipsum.',
    keywords: ['text'], tools: ['clean-replace', 'line-tools', 'case-tools', 'text-statistics', 'text-extractors', 'fancy-text'],
    sections: [
      ['clean', 'Clean & replace', ['clean-replace']],
      ['lines', 'Lines', ['line-tools']],
      ['case', 'Case', ['case-tools']],
      ['count', 'Count & analyse', ['text-statistics']],
      ['extract', 'Extract', ['text-extractors']],
      ['fancy', 'Fancy text', ['fancy-text']],
      ['lorem', 'Lorem ipsum', ['lorem-ipsum']],
      ['from-files', 'From files', ['pdf-to-text']],
    ] },
  { id: 'markdown', name: 'Markdown & Diagrams', category: 'text', icon: 'FileText',
    description: 'Write and preview Markdown, convert it, draw Mermaid diagrams and typeset LaTeX.',
    keywords: ['markdown', 'diagram'], tools: ['markdown-visualizer', 'markdown-tools', 'mermaid-studio', 'latex-studio'],
    sections: [
      ['editor', 'Editor', ['markdown-visualizer']],
      ['convert', 'Convert', ['markdown-tools']],
      ['diagrams', 'Diagrams', ['mermaid-studio']],
      ['latex', 'LaTeX', ['latex-studio']],
    ] },

  // API
  { id: 'api', name: 'API Studio', category: 'api', icon: 'Send',
    description: 'Call REST and gRPC APIs, mock them, catch the mail they send, test from OpenAPI, read HAR files and record UI flows.',
    keywords: ['api', 'http', 'rest'], tools: ['rest-api-tester', 'grpc-tester', 'mock-api', 'mail-catcher', 'openapi-to-tests', 'swagger-payload-builder', 'har-tools', 'ui-recorder'],
    sections: [
      ['client', 'API client', ['rest-api-tester']],
      ['grpc', 'gRPC', ['grpc-tester']],
      ['mock', 'Mock API', ['mock-api']],
      ['mail', 'Mail catcher', ['mail-catcher']],
      ['openapi', 'OpenAPI', ['openapi-to-tests', 'swagger-payload-builder']],
      ['har', 'HAR', ['har-tools']],
      ['record', 'UI recorder', ['ui-recorder']],
      ['code', 'Request code', ['request-code']],
    ] },

  // DevOps
  { id: 'devops', name: 'DevOps Studio', category: 'devops', icon: 'Container',
    description: 'Run scripts and code, SSH, Docker, logs and streams, S3, scheduled jobs and connections.',
    keywords: ['devops', 'ops', 'ssh'], tools: ['shell-executor', 'code-executor', 'ssh-commands', 'ssh-config', 'ssh-keys', 'ssh-host-files', 'ssh-runner', 'sftp-browser', 'ssh-diagnostics', 'docker-ui', 'kafka-topic-viewer', 'filebeat-viewer', 'vector-viewer', 's3-visualizer', 'cron-manager', 'devvy-connections'],
    sections: [
      ['run', 'Run code', ['shell-executor', 'code-executor']],
      ['ssh', 'SSH commands', ['ssh-commands']],
      ['ssh-files', 'SSH config & keys', ['ssh-config', 'ssh-keys', 'ssh-host-files']],
      ['ssh-servers', 'SSH servers', ['ssh-runner', 'sftp-browser', 'ssh-diagnostics']],
      ['containers', 'Containers', ['docker-ui']],
      ['streams', 'Logs & streams', ['kafka-topic-viewer', 'filebeat-viewer', 'vector-viewer']],
      ['storage', 'Storage', ['s3-visualizer']],
      ['jobs', 'Scheduled jobs', ['cron-manager', 'cron-studio']],
      ['connections', 'Connections', ['devvy-connections']],
    ] },
  { id: 'network', name: 'Network Studio', category: 'devops', icon: 'Network',
    description: 'Subnets and IPs, speed test, HTTP timing, availability and SLAs, diagnostics, test results, packets and captures, links and RF.',
    keywords: ['network', 'ip'], tools: ['network-calc', 'speed-test', 'http-timing', 'availability', 'network-diagnostics', 'network-test-results', 'packet-tools', 'pcap-viewer', 'link-calculators', 'network-simulators', 'rf-link'],
    sections: [
      ['ip', 'IP & subnets', ['network-calc']],
      ['speed', 'Speed test', ['speed-test']],
      ['http-timing', 'HTTP timing (curl)', ['http-timing']],
      ['sla', 'Availability & SLA', ['availability']],
      ['diagnose', 'Diagnostics', ['network-diagnostics']],
      ['results', 'Test results', ['network-test-results']],
      ['packets', 'Packets & captures', ['packet-tools', 'pcap-viewer']],
      ['links', 'Links & throughput', ['link-calculators', 'network-simulators']],
      ['rf', 'RF & satellite', ['rf-link']],
    ] },

  // Office
  { id: 'sheets', name: 'Sheets & Excel', category: 'office', icon: 'Table2',
    description: 'View, clean, merge and convert spreadsheets; Google Sheets; tables from PDFs.',
    keywords: ['excel', 'xlsx', 'spreadsheet'], tools: ['sheet-vue', 'excel-viewer', 'excel-tools', 'excel-convert', 'google-sheets', 'pdf-to-excel'],
    sections: [
      ['sheetvue', 'SheetVue', ['sheet-vue']],
      ['view', 'View', ['excel-viewer']],
      ['tools', 'Excel tools', ['excel-tools']],
      ['convert', 'Convert', ['excel-convert']],
      ['google', 'Google Sheets', ['google-sheets']],
      ['from-pdf', 'From PDF', ['pdf-to-excel']],
    ] },
  { id: 'word', name: 'Word & Documents', category: 'office', icon: 'FileType',
    description: 'View, edit, convert and inspect Word files and the other document formats (ODT, RTF, older .doc, Pages); mail merge and certificates; emails, mailboxes, contacts and calendars; read and make ebooks.',
    keywords: ['word', 'docx', 'document', 'ebook', 'epub', 'odt', 'rtf', 'email', 'vcard', 'calendar'], tools: ['word-viewer', 'word-tools', 'word-convert', 'mail-merge', 'certificate-generator', 'office-inspector', 'office-to-pdf-batch', 'resume-builder', 'epub-reader', 'ebook-converter', 'email-convert', 'contacts-calendar'],
    sections: [
      ['view', 'View', ['word-viewer']],
      ['resume', 'Résumé & cover letter', ['resume-builder']],
      ['tools', 'Word tools', ['word-tools']],
      ['convert', 'Convert', ['word-convert', 'office-to-pdf-batch']],
      ['merge', 'Mail merge', ['mail-merge', 'certificate-generator']],
      ['email', 'Email, contacts & calendars', ['email-convert', 'contacts-calendar']],
      ['inspect', 'Inspect', ['office-inspector']],
      ['ebooks', 'Ebooks', ['epub-reader', 'ebook-converter']],
    ] },
  { id: 'slides', name: 'PowerPoint', category: 'office', icon: 'Presentation',
    description: 'View, organise, edit and convert presentations.',
    keywords: ['powerpoint', 'pptx', 'slides'], tools: ['powerpoint-viewer', 'powerpoint-slides', 'powerpoint-tools', 'powerpoint-convert'],
    sections: [
      ['view', 'View', ['powerpoint-viewer']],
      ['organise', 'Organise slides', ['powerpoint-slides']],
      ['tools', 'PowerPoint tools', ['powerpoint-tools']],
      ['convert', 'Convert', ['powerpoint-convert']],
    ] },

  // Security
  { id: 'crypto', name: 'Hash & Crypto', category: 'security', icon: 'KeyRound',
    description: 'Hashes, JWT, passwords and keys, certificates, 2FA codes, SAML and encryption.',
    keywords: ['hash', 'crypto', 'security'], tools: ['hashing', 'jwt-tools', 'secure-generators', 'key-generators', 'ssl-cert-generator', 'totp', 'saml-tools', 'text-encryption'],
    sections: [
      ['hash', 'Hash', ['hashing']],
      ['jwt', 'JWT', ['jwt-tools']],
      ['passwords', 'Passwords & keys', ['secure-generators', 'key-generators']],
      ['certs', 'Certificates', ['ssl-cert-generator']],
      ['totp', '2FA codes', ['totp']],
      ['saml', 'SAML', ['saml-tools']],
      ['encrypt', 'Encrypt', ['text-encryption', 'file-encryption']],
    ] },
  { id: 'privacy', name: 'Email & Privacy', category: 'security', icon: 'ShieldCheck',
    description: 'Email authentication records and headers, photo metadata, card and ID checks, redaction.',
    keywords: ['privacy', 'email', 'redact'], tools: ['email-tools', 'photo-metadata'],
    sections: [
      ['email', 'Email security', ['email-tools', 'email-convert']],
      ['metadata', 'Photo metadata', ['photo-metadata', 'exif-remover']],
      ['ids', 'Cards & IDs', ['card-number-checker', 'national-id-checker', 'mask-account-numbers']],
      ['redact', 'Redact & scan', ['text-redactor', 'secret-scanner', 'pdf-search-redact']],
    ] },

  // Images
  { id: 'image', name: 'Image Studio', category: 'images', icon: 'Image',
    description: 'Edit, resize, crop and redact, compress, convert, filter, remove backgrounds and batch images.',
    keywords: ['image', 'photo', 'picture'], tools: ['photo-editor-view', 'image-transformer', 'image-markup', 'image-compressor', 'image-converter', 'image-filter-lab', 'background-remover', 'background-keyer', 'image-joiner', 'image-batch', 'image-annotator'],
    sections: [
      ['edit', 'Photo editor', ['photo-editor-view']],
      ['resize', 'Resize & rotate', ['image-transformer']],
      ['markup', 'Crop, redact & text', ['image-markup', 'add-caption']],
      ['compress', 'Compress', ['image-compressor']],
      ['convert', 'Convert', ['image-converter']],
      ['filters', 'Filters', ['image-filter-lab']],
      ['background', 'Background', ['background-remover', 'background-keyer']],
      ['combine', 'Combine & split', ['image-joiner']],
      ['batch', 'Batch', ['image-batch']],
      ['metadata', 'Metadata', ['exif-viewer', 'exif-remover']],
    ] },
  { id: 'image-maker', name: 'Image Maker', category: 'images', icon: 'Wand2',
    description: 'Collages, memes, screenshots, mockups, icons and placeholders, passport photos, pixel art and GIFs.',
    keywords: ['make', 'create', 'graphics'], tools: ['screenshot-beautifier', 'device-mockups', 'image-generators', 'passport-photo', 'pixel-art-editor', 'gif-tools', 'collage-maker', 'meme-maker'],
    sections: [
      ['design', 'Design Studio', ['design-studio']],
      ['collage', 'Collage', ['collage-maker']],
      ['meme', 'Meme', ['meme-maker']],
      ['screenshot', 'Screenshots', ['screenshot-beautifier']],
      ['mockups', 'Mockups & frames', ['device-mockups']],
      ['generate', 'Icons & placeholders', ['image-generators']],
      ['passport', 'Passport photo', ['passport-photo']],
      ['pixel', 'Pixel art', ['pixel-art-editor']],
      ['gif', 'GIF', ['gif-tools']],
    ] },

  // PDF
  { id: 'pdf', name: 'PDF Studio', category: 'pdf', icon: 'FileText',
    description: 'View and edit, organise, page layout, security and size, convert, forms, OCR and inspect.',
    keywords: ['pdf'], tools: ['pdf-workspace', 'pdf-organise', 'pdf-layout', 'pdf-security', 'pdf-convert', 'pdf-form-filler', 'pdf-form-data', 'pdf-ocr-tools', 'pdf-ocr-languages', 'image-to-text', 'pdf-inspect', 'doc-scanner'],
    sections: [
      ['edit', 'View & edit', ['pdf-workspace']],
      ['scan', 'Scan', ['doc-scanner']],
      ['organise', 'Organise', ['pdf-organise']],
      ['layout', 'Page layout', ['pdf-layout']],
      ['security', 'Security & size', ['pdf-security']],
      ['convert', 'Convert', ['pdf-convert']],
      ['forms', 'Forms', ['pdf-form-filler', 'pdf-form-data']],
      ['ocr', 'OCR', ['image-to-text', 'pdf-ocr-tools', 'pdf-ocr-languages']],
      ['inspect', 'Inspect', ['pdf-inspect']],
    ] },

  // Audio & video
  { id: 'audio', name: 'Audio Studio', category: 'media', icon: 'AudioLines',
    description: 'Cut and join, effects and conversion, analysis, tags, tones and sounds.',
    keywords: ['audio', 'sound'], tools: ['audio-studio', 'audio-edit', 'audio-analyse', 'audio-tag-editor', 'sound-generators'],
    sections: [
      ['cut', 'Cut & join', ['audio-studio']],
      ['edit', 'Effects & convert', ['audio-edit']],
      ['analyse', 'Analyse', ['audio-analyse']],
      ['tags', 'Tags', ['audio-tag-editor']],
      ['generate', 'Tones & sounds', ['tone-and-noise', 'sound-generators']],
      ['record', 'Record', ['voice-recorder']],
    ] },
  { id: 'video', name: 'Video Studio', category: 'media', icon: 'Clapperboard',
    description: 'Trim and crop, convert and edit, social video, captions and subtitles, clips and recording.',
    keywords: ['video'], tools: ['video-studio', 'video-tools', 'social-video', 'auto-captions', 'subtitle-tools', 'auto-clips', 'recorders', 'teleprompter'],
    sections: [
      ['trim', 'Trim & crop', ['video-studio']],
      ['tools', 'Convert & edit', ['video-tools']],
      ['social', 'Social video', ['social-video']],
      ['captions', 'Captions & subtitles', ['auto-captions', 'subtitle-tools']],
      ['clips', 'Clips', ['auto-clips']],
      ['record', 'Record', ['recorders']],
      ['prompter', 'Teleprompter', ['teleprompter']],
    ] },

  // Files
  { id: 'files', name: 'Files Studio', category: 'files', icon: 'FolderArchive',
    description: 'Archives, file inspection, folders, encryption, batch renaming and cloud files.',
    keywords: ['file', 'folder'], tools: ['zip-tools', 'file-inspection', 'folder-analysis', 'file-encryption', 'batch-file-tools', 'cloud-files'],
    sections: [
      ['archives', 'Archives', ['zip-tools']],
      ['inspect', 'Inspect', ['file-inspection', 'office-inspector']],
      ['folders', 'Folders', ['folder-analysis']],
      ['encrypt', 'Encrypt', ['file-encryption']],
      ['batch', 'Batch', ['batch-file-tools']],
      ['compare', 'Compare', ['file-compare']],
      ['cloud', 'Cloud files', ['cloud-files']],
    ] },

  // Design
  { id: 'colour', name: 'Colour', category: 'design', also: ['developer'], icon: 'Pipette',
    description: 'Pick, convert and check colours; palettes.',
    keywords: ['colour', 'color'], tools: ['colour-picker', 'colour-palettes'],
    sections: [
      ['picker', 'Picker', ['colour-picker']],
      ['convert', 'Shades & contrast', ['color-tools', 'contrast-checker']],
      ['palettes', 'Palettes', ['colour-palettes']],
    ] },
  { id: 'web-design', name: 'Design', category: 'design', also: ['social'], icon: 'LayoutTemplate',
    description: 'Design Studio for posters, posts, invitations, cards and slides; CSS generators, units and layout, typography, backgrounds and SVG.',
    keywords: ['css', 'design', 'graphic design', 'templates'], tools: ['design-studio', 'css-generators', 'css-units', 'type-layout', 'background-images', 'svg-studio'],
    sections: [
      ['studio', 'Design Studio', ['design-studio']],
      ['css', 'CSS generators', ['css-generators']],
      ['units', 'Units & layout', ['css-units']],
      ['type', 'Typography', ['type-layout']],
      ['backgrounds', 'Backgrounds', ['background-images']],
      ['svg', 'SVG', ['svg-studio']],
    ] },

  // Utilities
  { id: 'calculators', name: 'Calculators', category: 'utilities', icon: 'Calculator',
    description: 'Scientific calculator, maths, percentages, statistics, grades and fitness.',
    keywords: ['calculator', 'maths'], tools: ['calculator', 'maths-tools', 'percent-ratio', 'grades', 'body-fitness'],
    sections: [
      ['scientific', 'Scientific', ['calculator']],
      ['maths', 'Maths', ['maths-tools']],
      ['percent', 'Percentages & ratios', ['percent-ratio']],
      ['stats', 'Statistics', ['data-statistics']],
      ['grades', 'Grades', ['grades']],
      ['fitness', 'Body & fitness', ['body-fitness']],
    ] },
  { id: 'money', name: 'Money', category: 'utilities', icon: 'Wallet',
    description: 'Loans and interest, everyday money and currency.',
    keywords: ['money', 'finance'], tools: ['loans-interest', 'repayment-calculator', 'everyday-money', 'currency-tools'],
    sections: [
      ['loans', 'Loans & interest', ['loans-interest', 'repayment-calculator']],
      ['everyday', 'Everyday money', ['everyday-money']],
      ['currency', 'Currency', ['currency-tools']],
    ] },
  { id: 'time', name: 'Time & Date', category: 'utilities', also: ['developer'], icon: 'Clock',
    description: 'Dates, timestamps, time zones, cron schedules, clocks and timers.',
    keywords: ['time', 'date'], tools: ['dates-time', 'timestamp-tools', 'cron-studio', 'clocks'],
    sections: [
      ['dates', 'Dates', ['dates-time']],
      ['timestamps', 'Timestamps', ['timestamp-tools']],
      ['cron', 'Cron', ['cron-studio']],
      ['clocks', 'Clocks & timers', ['clocks']],
    ] },
  { id: 'codes', name: 'QR & Barcodes', category: 'utilities', icon: 'QrCode',
    description: 'Make and scan QR codes and barcodes.',
    keywords: ['qr', 'barcode'], tools: ['codes', 'qr-reader'],
    sections: [['make', 'Make', ['codes']], ['scan', 'Scan', ['qr-reader']]] },

  // Business
  { id: 'business-docs', name: 'Business Documents', category: 'business', icon: 'FileSignature',
    description: 'Invoices, quotes, receipts and more; email signatures; mail merge and certificates.',
    keywords: ['invoice', 'document'], tools: ['business-documents', 'email-signature', 'card-maker'],
    sections: [
      ['documents', 'Documents', ['business-documents']],
      ['cards', 'Cards & menus', ['card-maker']],
      ['signature', 'Email signature', ['email-signature']],
      ['merge', 'Mail merge', ['mail-merge', 'certificate-generator']],
    ] },
  { id: 'finance', name: 'Finance & Accounting', category: 'business', icon: 'Landmark',
    description: 'Reconciliation, ageing, payroll and TDS, depreciation, bank and tax IDs, budgets and margins.',
    keywords: ['finance', 'accounting'], tools: ['reconcile', 'ageing-report', 'payroll', 'tds-india', 'depreciation', 'id-validators', 'business-calculators'],
    sections: [
      ['reconcile', 'Reconcile & match', ['reconcile']],
      ['ageing', 'Ageing', ['ageing-report']],
      ['payroll', 'Payroll & TDS', ['payroll', 'tds-india']],
      ['depreciation', 'Depreciation', ['depreciation']],
      ['ids', 'Bank & tax IDs', ['id-validators']],
      ['margins', 'Margins & break-even', ['business-calculators']],
    ] },
  { id: 'sales-ops', name: 'Sales & Operations', category: 'business', icon: 'TrendingUp',
    description: 'Marketing maths, contact lists, surveys, inventory and shipping, quality and property.',
    keywords: ['sales', 'marketing', 'operations'], tools: ['marketing-calculators', 'contact-cleaner', 'survey-scores', 'inventory-shipping', 'quality-tools', 'property-calculators'],
    sections: [
      ['marketing', 'Marketing', ['marketing-calculators']],
      ['contacts', 'Contact lists', ['contact-cleaner', 'contacts-calendar']],
      ['surveys', 'Surveys', ['survey-scores']],
      ['inventory', 'Inventory & shipping', ['inventory-shipping']],
      ['quality', 'Quality & SPC', ['quality-tools']],
      ['property', 'Property', ['property-calculators']],
    ] },

  // Social
  { id: 'social', name: 'Social Studio', category: 'social', icon: 'Share2',
    description: 'Social images, thumbnails, grids and carousels, and post text.', keywords: ['social'], tools: ['social-images', 'post-splitter', 'social-text'],
    sections: [['images', 'Images', ['social-images']], ['split', 'Grid & carousel', ['post-splitter']], ['text', 'Text', ['social-text']]] },

  // Hubs that reference across studios: placed last so a screen's own studio wins.
  { id: 'compare', name: 'Diff & Compare', category: 'developer', also: ['data'], icon: 'GitCompare',
    description: 'Compare text, code, JSON, tables, documents, files, images and lists.',
    keywords: ['diff', 'compare'], tools: ['diff-tool', 'code-compare', 'data-compare', 'image-compare-view'],
    sections: [
      ['text', 'Text', ['diff-tool']],
      ['code', 'Code', ['code-compare']],
      ['json', 'JSON', ['json-diff', 'smart-json-diff', 'json-compare']],
      ['tables', 'Tables', ['data-compare', 'xlsx-compare']],
      ['documents', 'Documents', ['docx-compare', 'pdf-compare']],
      ['files', 'Files', ['file-compare']],
      ['images', 'Images', ['image-compare-view']],
      ['lists', 'Lists', ['compare-lists']],
    ] },
  { id: 'generators', name: 'Generators', category: 'developer', icon: 'Sparkles',
    description: 'IDs, mock data, passwords and keys, lorem ipsum, random values and placeholder images.',
    keywords: ['generate', 'generator', 'random'], tools: ['id-generators', 'data-generator', 'random-tools', 'lorem-ipsum'],
    sections: [
      ['ids', 'IDs & strings', ['id-generators']],
      ['mock', 'Mock data', ['data-generator', 'mock-json']],
      ['passwords', 'Passwords & keys', ['secure-generators', 'key-generators']],
      ['lorem', 'Lorem ipsum', ['lorem-ipsum']],
      ['random', 'Random', ['random-tools']],
      ['placeholder', 'Placeholder images', ['placeholder-image']],
    ] },
  { id: 'formatters', name: 'Format & Minify', category: 'developer', icon: 'AlignLeft',
    description: 'Format, validate and minify JSON, YAML, XML, HTML, CSS, JavaScript, SQL and Markdown.',
    keywords: ['format', 'beautify', 'minify', 'prettify'], tools: ['web-code', 'yaml-xml'],
    sections: [
      ['web', 'HTML, CSS & JS', ['web-code']],
      ['yaml-xml', 'YAML & XML', ['yaml-xml']],
      ['json', 'JSON', ['json-formatter', 'json-minifier', 'json-validator']],
      ['sql', 'SQL', ['sql-formatter', 'sql-minifier']],
      ['markdown', 'Markdown', ['markdown-formatter']],
      ['csv', 'CSV', ['csv-formatter']],
    ] },

  { id: 'workflows', name: 'Workflows', category: 'workflows', icon: 'Workflow', description: 'Chain tools into workflows.',
    tools: ['workflows'], sections: [['workflows', 'Workflows', ['workflows']]] },
  { id: 'tool-builder', name: 'Tool Builder', category: 'my-tools', icon: 'Wrench', description: 'Build your own tools.',
    tools: ['tool-builder', 'marketplace'], sections: [['builder', 'Tool Builder', ['tool-builder']], ['marketplace', 'Marketplace', ['marketplace']]] },
];

export const STUDIOS: Studio[] = DEFS.map((d) => ({
  ...d,
  sections: d.sections.map(([id, name, items]) => ({ id, name, items: items.map((x) => (typeof x === 'string' ? { slug: x } : x)) })),
}));

const byId = new Map(STUDIOS.map((s) => [s.id, s]));
export const studioById = (id: string | null | undefined): Studio | undefined => (id ? byId.get(id) : undefined);
export const sectionOf = (s: Studio, id: string | null | undefined): NavSection | undefined => s.sections.find((x) => x.id === id);

// ---------- Resolved views (depend on the catalogue) ----------

export interface ItemView { slug: string; name: string; tool: Tool; mode?: Mode }
export interface SectionView { id: string; name: string; items: ItemView[] }
export interface StudioView {
  studio: Studio;
  sections: SectionView[];
  /** The one screen to show instead of the studio: it lists a single visible item, or only one screen in one section. */
  single?: ItemView;
}
export interface Place { studio: Studio; section: NavSection; item: NavItemRef }

interface Index {
  v: number;
  /** slug → places listing it by that slug. */
  exact: Map<string, Place[]>;
  /** tool id → places listing the whole screen. */
  whole: Map<string, Place[]>;
  /** tool id → its owning studio. */
  owner: Map<string, Studio>;
}
let idx: Index | null = null;
function index(): Index {
  const v = catalogueVersion();
  if (idx && idx.v === v) return idx;
  const exact = new Map<string, Place[]>();
  const whole = new Map<string, Place[]>();
  const owner = new Map<string, Studio>();
  const push = (m: Map<string, Place[]>, k: string, p: Place) => { const l = m.get(k); if (l) l.push(p); else m.set(k, [p]); };
  for (const studio of STUDIOS) {
    for (const t of studio.tools) if (!owner.has(t)) owner.set(t, studio);
    for (const section of studio.sections) for (const item of section.items) {
      const p = { studio, section, item };
      push(exact, item.slug, p);
      const e = findEntry(item.slug);
      if (e && !e.mode && !e.alias && e.slug === e.tool.id) push(whole, e.tool.id, p);
    }
  }
  idx = { v, exact, whole, owner };
  return idx;
}

/** The studio that owns a screen. */
export const ownerOf = (toolId: string): Studio | undefined => index().owner.get(toolId);

const itemName = (ref: NavItemRef): string => ref.name ?? findEntry(ref.slug)?.name ?? ref.slug;

/**
 * Where a slug (screen, mode or alias) opens: its studio, section and item.
 * 1. a studio asked for (the one the user is in) that lists it, by slug or as its whole screen;
 * 2. the Converters hub, when it lists that exact slug;
 * 3. its screen's own studio, when that lists it (by slug, then as a whole screen);
 * 4. any studio listing the exact slug, then any listing its whole screen.
 */
export function placeOf(slug: string, prefer?: { studio?: string | null; section?: string | null }): Place | undefined {
  const e = findEntry(slug);
  if (!e) return undefined;
  const { exact, whole, owner } = index();
  const ex = exact.get(slug) ?? [];
  // A mode's or alias's screen, listed whole, also opens it (on that mode).
  const wh = (whole.get(e.tool.id) ?? []).filter((p) => p.item.slug !== slug);
  let all = [...ex, ...wh];
  // A screen no studio lists whole (its modes are spread over sections): the first section with one of them.
  if (!all.length && !e.mode && !e.alias) all = sameTool(e.tool.id);
  if (!all.length) return undefined;
  if (prefer?.studio) {
    const inStudio = all.filter((p) => p.studio.id === prefer.studio);
    const pick = inStudio.find((p) => p.section.id === prefer.section) ?? inStudio[0];
    if (pick) return pick;
  }
  const claimed = ex.find((p) => p.studio.claims);
  if (claimed) return claimed;
  const own = owner.get(e.tool.id);
  const mine = own && all.find((p) => p.studio === own);
  return mine || ex[0] || wh[0];
}

/** Places listing any mode of a screen, its own studio's first. */
function sameTool(toolId: string): Place[] {
  const own = ownerOf(toolId);
  const out: Place[] = [];
  for (const studio of own ? [own, ...STUDIOS.filter((s) => s !== own)] : STUDIOS) for (const section of studio.sections)
    for (const item of section.items) if (findEntry(item.slug)?.tool.id === toolId) out.push({ studio, section, item });
  return out;
}

/** Every place a slug is listed (for "also in" hints). */
export function placesOf(slug: string): Place[] {
  const e = findEntry(slug);
  if (!e) return [];
  const { exact, whole } = index();
  return [...(exact.get(slug) ?? []), ...(whole.get(e.tool.id) ?? []).filter((p) => p.item.slug !== slug)];
}

/** The slug a place opens: its item, or for a whole screen listed, the slug asked for (a mode of it). */
export const placeSlug = (p: Place, slug: string): string => (findEntry(p.item.slug)?.tool.id === p.item.slug && p.item.slug !== slug ? slug : p.item.slug);

/** A studio's sections over the visible screens (hidden tools never appear); undefined when nothing is visible. */
export function studioView(studio: Studio, visible: (t: Tool) => boolean = isListed): StudioView | undefined {
  const sections: SectionView[] = [];
  for (const s of studio.sections) {
    const items: ItemView[] = [];
    for (const ref of s.items) {
      const e = findEntry(ref.slug);
      if (!e || !visible(e.tool)) continue;
      items.push({ slug: ref.slug, name: itemName(ref), tool: e.tool, mode: e.mode });
    }
    if (items.length) sections.push({ id: s.id, name: s.name, items });
  }
  if (!sections.length) return undefined;
  const items = sections.flatMap((s) => s.items);
  const tools = new Set(items.map((i) => i.tool.id));
  const single = items.length === 1 || (sections.length === 1 && tools.size === 1 && items.every((i) => i.slug === i.tool.id)) ? items[0] : undefined;
  return { studio, sections, ...(single ? { single } : {}) };
}

/** The category a studio is listed under: its own, unless none of its visible screens are there any more (an edition moved them). */
export function studioCategories(v: StudioView): string[] {
  const s = v.studio;
  const cats = [s.category, ...(s.also ?? [])];
  const shown = v.sections.flatMap((x) => x.items).map((i) => i.tool);
  if (shown.some((t) => cats.includes(t.category))) return cats;
  const owned = shown.find((t) => s.tools.includes(t.id));
  return [(owned ?? shown[0]).category];
}

export interface Grouped { studios: StudioView[]; loose: Tool[] }

/**
 * A list of screens (a team's, a function's category…) as studios: each screen's owning studio,
 * over the visible screens; screens no studio owns (your own tools, an edition's) stay loose.
 */
export function groupIntoStudios(tools: Tool[], visible: (t: Tool) => boolean = isListed): Grouped {
  const seen = new Map<string, StudioView>();
  const loose: Tool[] = [];
  for (const t of tools) {
    const s = ownerOf(t.id);
    if (!s) { loose.push(t); continue; }
    if (seen.has(s.id)) continue;
    const v = studioView(s, visible);
    if (v) seen.set(s.id, v); else loose.push(t);
  }
  const order = new Map(STUDIOS.map((s, i) => [s.id, i]));
  return { studios: [...seen.values()].sort((a, b) => a.studio.name.localeCompare(b.studio.name) || order.get(a.studio.id)! - order.get(b.studio.id)!), loose };
}

/** The left pane by category: each category's studios (by name) and the screens no studio owns. */
export function studiosByCategory(tools: Tool[], visible: (t: Tool) => boolean = isListed): Map<string, Grouped> {
  const out = new Map<string, Grouped>();
  const get = (c: string) => { let g = out.get(c); if (!g) { g = { studios: [], loose: [] }; out.set(c, g); } return g; };
  const shown = new Set(tools.map((t) => t.id));
  const vis = (t: Tool) => shown.has(t.id) && visible(t);
  for (const s of STUDIOS) {
    const v = studioView(s, vis);
    if (!v) continue;
    for (const c of studioCategories(v)) get(c).studios.push(v);
  }
  for (const t of tools) if (!ownerOf(t.id) && vis(t)) get(t.category).loose.push(t);
  for (const g of out.values()) { g.studios.sort((a, b) => a.studio.name.localeCompare(b.studio.name)); g.loose.sort((a, b) => a.name.localeCompare(b.name)); }
  return out;
}

/** Where a slug lives, for a breadcrumb: studio and section names (and its category id). */
export function crumbOf(slug: string): { category: Category; studio: Studio; section: NavSection } | undefined {
  const p = placeOf(slug);
  return p ? { category: p.studio.category, studio: p.studio, section: p.section } : undefined;
}

/** Studios whose name, keywords or description hold every word of the query. */
export function searchStudios(query: string, visible: (t: Tool) => boolean = isListed): StudioView[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const out: { v: StudioView; s: number }[] = [];
  for (const s of STUDIOS) {
    const hay = [s.name, ...(s.keywords ?? []), s.description, ...s.sections.map((x) => x.name)].join(' ').toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    const v = studioView(s, visible);
    if (!v) continue;
    const name = s.name.toLowerCase();
    out.push({ v, s: name === q ? 100 : name.startsWith(q) ? 60 : name.includes(q) ? 40 : 0 });
  }
  return out.sort((a, b) => b.s - a.s).map((x) => x.v);
}

/** Every mode of a screen a section shows, for "is this item on screen". */
export function itemMatches(item: { slug: string }, toolId: string, modeId?: string, entry?: string): boolean {
  if (item.slug === entry) return true;
  const e = findEntry(item.slug);
  if (!e || e.tool.id !== toolId) return false;
  if (e.mode) return e.mode.id === modeId;
  if (e.alias) return item.slug === entry;
  return true;
}

/**
 * What is wrong with the model against the catalogue: unknown slugs, screens owned by no studio or
 * by two, owned screens their studio does not list, modes nothing reaches. Empty when complete.
 */
export function navProblems(tools: Tool[] = allTools()): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const owners = new Map<string, string>();
  for (const s of STUDIOS) {
    if (ids.has(s.id)) out.push(`studio ${s.id}: duplicate id`);
    ids.add(s.id);
    const secs = new Set<string>();
    for (const sec of s.sections) {
      if (secs.has(sec.id)) out.push(`${s.id}/${sec.id}: duplicate section id`);
      secs.add(sec.id);
      if (!sec.items.length) out.push(`${s.id}/${sec.id}: empty section`);
      for (const it of sec.items) if (!findEntry(it.slug)) out.push(`${s.id}/${sec.id}: "${it.slug}" is not a tool, mode or alias`);
    }
    for (const t of s.tools) {
      if (!tools.some((x) => x.id === t)) out.push(`${s.id}: owns "${t}", which is not a screen`);
      if (owners.has(t)) out.push(`${t}: owned by ${owners.get(t)} and ${s.id}`);
      owners.set(t, s.id);
      if (!s.sections.some((sec) => sec.items.some((it) => findEntry(it.slug)?.tool.id === t))) out.push(`${s.id}: owns "${t}" but no section lists it`);
    }
  }
  const reached = new Set<string>();
  for (const s of STUDIOS) for (const sec of s.sections) for (const it of sec.items) {
    const e = findEntry(it.slug);
    if (!e) continue;
    if (e.mode) reached.add(`${e.tool.id}#${e.mode.id}`);
    else for (const m of e.tool.modes ?? [{ id: '' } as Mode]) reached.add(`${e.tool.id}#${m.id}`);
  }
  for (const t of tools) {
    if (!owners.has(t.id)) out.push(`${t.id}: no studio owns it`);
    for (const m of t.modes ?? [{ id: '' } as Mode]) if (!reached.has(`${t.id}#${m.id}`)) out.push(`${t.id}${m.id ? ` mode ${m.id}` : ''}: not reachable from any studio`);
  }
  return out;
}
