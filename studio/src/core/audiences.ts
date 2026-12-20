import type { Category, Tool } from './types';
import { FUNCTIONS, functionsOf, type FunctionId } from './functions';

/**
 * Teams and industries: who Devvy is for, on top of the tool catalogue. Categories say what a tool
 * works on; functions (functions.ts) are the developer-leaning focus on Home; audiences say which
 * business team or industry a tool helps, and with which jobs. Nothing here changes a tool's
 * category, id or URL: it is a layer for browsing (Home, the VS Code tree, the website's
 * /teams/ and /industries/ pages) and for search ("hr", "hospital", "factory").
 *
 * Each audience has jobs to be done: an outcome in plain words, the existing tool or mode ids that
 * do it, and optionally a workflow template (workflows/templates.ts). A job with no tool yet is
 * `planned`, with a short note: those are the gap list (docs/teams-and-industries.md).
 *
 * A tool's audiences, per kind, are:
 *   1. ONLY[id], when set: exactly these;
 *   2. otherwise its category's defaults + KEYWORD rules on its name, id and mode ids + EXTRA[id]
 *      + every audience whose jobs list the tool (or one of its modes).
 * Engineering is the exception: its members are the tools in its sub-groups, the developer
 * functions of functions.ts (backend, frontend, devops, qa, data, security).
 */
export type TeamId =
  | 'engineering' | 'product-design' | 'marketing' | 'sales' | 'support' | 'hr' | 'finance'
  | 'operations' | 'legal' | 'it-admin' | 'data-analytics' | 'everyone';
export type IndustryId =
  | 'software-saas' | 'healthcare' | 'manufacturing' | 'retail-ecommerce' | 'logistics' | 'banking-finance'
  | 'education' | 'media-creators' | 'real-estate' | 'legal-services' | 'government-nonprofit';
export type AudienceKind = 'team' | 'industry';
export type AudienceId = TeamId | IndustryId;

export interface Job {
  /** The outcome, as the person would say it: "Send offer letters from a spreadsheet". */
  outcome: string;
  /** Existing screen or mode ids that do it, best first. Empty for a planned job. */
  tools: string[];
  /** A workflow template that does the whole job (workflows/templates.ts). */
  workflow?: string;
  /** No tool does this yet: shown as "Coming soon" with a "Request this tool" link. */
  planned?: boolean;
  /** For a planned job: what is missing, and what helps meanwhile. */
  note?: string;
}

export interface Audience {
  kind: AudienceKind;
  id: AudienceId;
  name: string;
  /** lucide-react icon name. */
  icon: string;
  /** One line: the problem this team or industry has today. */
  pain: string;
  /** "HR and people teams": used in "Tools for …". */
  audience: string;
  /** Other words people search with ("hr", "hospital", "factory"). Lowercase. */
  terms: string[];
  jobs: Job[];
  /** Stronger privacy wording on the website (patient, client or account data). */
  sensitive?: boolean;
  /** Engineering's sub-groups: functions from functions.ts. */
  groups?: FunctionId[];
}

const T = (a: Omit<Audience, 'kind'>): Audience => ({ kind: 'team', ...a });
const I = (a: Omit<Audience, 'kind'>): Audience => ({ kind: 'industry', ...a });

export const ENGINEERING_GROUPS: FunctionId[] = ['backend', 'frontend', 'devops', 'network', 'qa', 'data', 'security'];

export const TEAMS: Audience[] = [
  T({
    id: 'engineering', name: 'Engineering', icon: 'CodeXml', audience: 'engineering teams',
    pain: 'Small chores (formatting a payload, decoding a token, testing an endpoint) eat the day and pull you out of flow.',
    terms: ['engineer', 'engineers', 'developer', 'developers', 'dev', 'devs', 'software engineer', 'programmer', 'coding'],
    groups: ENGINEERING_GROUPS,
    jobs: [
      { outcome: 'Format, validate and convert API payloads', tools: ['json-tools', 'json-explorer', 'json-convert', 'yaml-xml', 'config-convert'], workflow: 'json-typescript' },
      { outcome: 'Send, save and test API requests, and read the email your app sends, without a cloud account', tools: ['rest-api-tester', 'grpc-tester', 'openapi-to-tests', 'mock-api', 'mail-catcher'] },
      { outcome: 'Decode and check tokens, hashes and encodings', tools: ['jwt-tools', 'encoders', 'hashing', 'bcrypt-hash', 'saml-decoder'], workflow: 'jwt-expiry' },
      { outcome: 'Ship front-end assets: minify code, compress images, make favicons', tools: ['web-code', 'image-compressor', 'favicon-generator', 'svg-optimizer'] },
      { outcome: 'Run containers, cron jobs and scripts from one place', tools: ['docker-ui', 'cron-studio', 'shell-executor', 'code-executor'], workflow: 'ssh-health' },
      { outcome: 'Generate realistic test data and diff the results', tools: ['data-generator', 'diff-tool', 'smart-json-diff'] },
      { outcome: 'Find leaked keys, tokens and personal data in logs and HAR files, and sanitise them before you share', tools: ['secret-scanner', 'text-redactor', 'har-viewer', 'har-sanitizer'] },
      { outcome: 'Check a project’s dependencies for licences and known vulnerabilities', tools: [], planned: true,
        note: 'No dependency scanner yet. The "Check a GitHub project" workflow covers repository health only.' },
    ],
  }),
  T({
    id: 'product-design', name: 'Product & Design', icon: 'PenTool', audience: 'product managers and designers',
    pain: 'Design assets and product docs bounce between five web tools, each wanting an upload and an account.',
    terms: ['product', 'product manager', 'pm', 'designer', 'designers', 'design', 'ux', 'ui', 'prototype', 'prototyping'],
    jobs: [
      { outcome: 'Build accessible colour palettes and check contrast', tools: ['colour-palettes', 'contrast-checker', 'color-blindness-simulator', 'colour-picker'] },
      { outcome: 'Turn screenshots into polished visuals for specs and launches', tools: ['screenshot-beautifier', 'device-mockups', 'image-markup'] },
      { outcome: 'Sketch flows and diagrams as text that lives next to the spec', tools: ['mermaid-studio', 'markdown-visualizer'] },
      { outcome: 'Prepare icons, SVGs and favicons for handoff', tools: ['svg-studio', 'favicon-generator', 'app-icon-generator'] },
      { outcome: 'Set type scales and spacing developers can copy', tools: ['type-layout', 'css-generators', 'css-units'] },
      { outcome: 'Record a walkthrough or a bug to show the team', tools: ['recorders', 'image-compare-view'] },
      { outcome: 'Plan an A/B test and check whether the result is significant', tools: ['ab-test-sample-size', 'ab-test-significance'] },
      { outcome: 'Open Figma or Sketch files offline', tools: [], planned: true, note: 'No Figma or Sketch file reader yet.' },
    ],
  }),
  T({
    id: 'marketing', name: 'Marketing & Content', icon: 'Megaphone', audience: 'marketing and content teams',
    pain: 'Every post needs the right size, the right link and the right length, and the tools for each are scattered across ad-filled sites.',
    terms: ['marketing', 'marketer', 'marketers', 'content', 'seo', 'social media', 'campaign', 'campaigns', 'copywriter', 'copywriting', 'brand', 'growth'],
    jobs: [
      { outcome: 'Design posters, flyers, posts and slides from templates in your brand, and make banners, collages, memes and carousels at each network’s exact size', tools: ['design-studio', 'social-images', 'og-image-maker', 'collage-maker', 'meme-maker', 'post-splitter', 'image-to-svg', 'image-transformer'] },
      { outcome: 'Track campaigns with clean, tagged links and QR codes, one at a time or in bulk from a sheet', tools: ['utm-builder', 'url-cleaner', 'qr-generator', 'barcode-labels'] },
      { outcome: 'Fit copy to the limit: count characters, split threads, check reading time', tools: ['social-character-counter', 'thread-splitter', 'text-analyzer'] },
      { outcome: 'Compress and convert images so pages load fast', tools: ['image-compressor', 'image-converter', 'image-batch'], workflow: 'images-zip' },
      { outcome: 'Turn a webinar into short captioned clips, add your logo, and fit each video to the network’s limits', tools: ['auto-clips', 'auto-captions', 'video-studio', 'video-tools', 'subtitle-tools', 'video-watermark', 'platform-check', 'platform-fix'] },
      { outcome: 'Work out ad performance (CTR, CPC, CPM, ROAS) and A/B test results', tools: ['marketing-calculators', 'ab-test-significance'] },
      { outcome: 'Send personalised letters and certificates from a spreadsheet', tools: ['certificate-generator', 'mail-merge'] },
      { outcome: 'Schedule posts to social networks', tools: [], planned: true, note: 'Devvy does not post for you yet: there is no social scheduler.' },
    ],
  }),
  T({
    id: 'sales', name: 'Sales', icon: 'Handshake', audience: 'sales teams',
    pain: 'Quotes, proposals and lead lists get rebuilt by hand for every deal.',
    terms: ['sales', 'seller', 'salesperson', 'account executive', 'sdr', 'bdr', 'crm', 'lead', 'leads', 'deal', 'deals', 'quote', 'quotes', 'proposal'],
    jobs: [
      { outcome: 'Send a branded quote or invoice as a PDF', tools: ['business-documents'] },
      { outcome: 'Price a deal: margin, markup, discount, commission and sales tax', tools: ['profit-margin', 'discount-calculator', 'commission-calculator', 'vat-calculator'] },
      { outcome: 'Clean and de-duplicate a lead list before importing it', tools: ['contact-list-cleaner', 'phone-to-e164', 'email-list-checker', 'csv-cleaner', 'csv-duplicates', 'fuzzy-dedupe', 'extract-emails'], workflow: 'emails-unique' },
      { outcome: 'Get a contract signed and sent back as a PDF', tools: ['pdf-workspace', 'pdf-form-filler', 'signature-extractor'] },
      { outcome: 'Tailor a deck: merge, reorder and convert slides', tools: ['powerpoint-tools', 'powerpoint-slides', 'powerpoint-convert'] },
      { outcome: 'Quote in the customer’s currency and time zone', tools: ['currency-converter', 'timezone-converter'] },
      { outcome: 'Share your contact details: email signature and QR code', tools: ['email-signature-generator', 'vcard-qr'] },
      { outcome: 'Sync deals and contacts with your CRM', tools: [], planned: true, note: 'No CRM connector (Salesforce, HubSpot) yet.' },
    ],
  }),
  T({
    id: 'support', name: 'Customer Support', icon: 'Headset', audience: 'customer support teams',
    pain: 'Customers send screenshots, logs and odd files; you need to read them, redact them and reply fast.',
    terms: ['support', 'customer support', 'customer service', 'helpdesk', 'help desk', 'ticket', 'tickets', 'customer success', 'cx'],
    jobs: [
      { outcome: 'Annotate and redact screenshots before sharing them', tools: ['image-markup', 'screenshot-beautifier'] },
      { outcome: 'Remove personal data from text or a PDF before it goes into a ticket', tools: ['text-redactor', 'pdf-search-redact', 'har-sanitizer'] },
      { outcome: 'Open whatever a customer attached: archives, emails, unknown files, Office documents', tools: ['zip-tools', 'eml-viewer', 'file-inspection', 'word-viewer', 'excel-viewer'] },
      { outcome: 'Record a short screen video that shows the fix', tools: ['recorders'] },
      { outcome: 'Read a pasted log or JSON error', tools: ['json-explorer', 'json-tools', 'line-tools'] },
      { outcome: 'Answer customers across time zones', tools: ['timezone-converter', 'clocks'] },
      { outcome: 'Find patterns in a ticket export and score CSAT, NPS and effort', tools: ['csat-calculator', 'nps-calculator', 'ces-calculator', 'csv-grid', 'csv-charts', 'xlsx-pivot'] },
      { outcome: 'Keep a shared library of reply snippets', tools: [], planned: true, note: 'No snippets or canned-replies tool yet.' },
    ],
  }),
  T({
    id: 'hr', name: 'HR & People', icon: 'Users', audience: 'HR and people teams',
    pain: 'Offer letters, payslips and ID documents are among the most sensitive files in a company, and they end up in random online converters.',
    terms: ['hr', 'human resources', 'people', 'people ops', 'people team', 'recruiting', 'recruiter', 'recruitment', 'hiring', 'talent', 'onboarding', 'employee', 'employees'],
    jobs: [
      { outcome: 'Send offer letters and certificates from one template and a spreadsheet', tools: ['mail-merge', 'certificate-generator', 'word-tools'] },
      { outcome: 'Fill, sign and password-protect employee forms, split a combined PDF into one locked file per employee, and strip hidden author details', tools: ['pdf-form-filler', 'pdf-workspace', 'pdf-protect', 'pdf-split-text', 'pdf-protect-bulk', 'docx-remove-metadata', 'pdf-remove-metadata'] },
      { outcome: 'Redact CVs for blind screening, and anonymise staff data before it is shared', tools: ['pdf-search-redact', 'text-redactor', 'anonymise-columns'] },
      { outcome: 'Work out take-home pay, gratuity, final settlement and notice periods, for one employee or a whole sheet in bulk', tools: ['take-home-pay', 'gratuity-calculator', 'full-final-settlement', 'pro-rata-salary', 'hra-exemption', 'salary-calculator', 'working-days', 'add-days'] },
      { outcome: 'Schedule interviews across time zones', tools: ['timezone-converter', 'clocks'] },
      { outcome: 'Draw an org chart as text you can keep up to date', tools: ['mermaid-studio'] },
      { outcome: 'Score an employee survey (eNPS) by team', tools: ['nps-calculator', 'csv-charts'] },
      { outcome: 'Generate payslips from a payroll sheet', tools: [], planned: true,
        note: 'Mail Merge can fill a payslip template today; a payslip generator with tax rules is planned.' },
    ],
  }),
  T({
    id: 'finance', name: 'Finance & Accounting', icon: 'Receipt', audience: 'finance and accounting teams',
    pain: 'Month-end means retyping PDF statements, chasing formula errors and comparing two versions of the same workbook.',
    terms: ['finance', 'accounting', 'accountant', 'accountants', 'bookkeeping', 'bookkeeper', 'cfo', 'controller', 'audit', 'auditor', 'tax', 'invoicing', 'fp&a'],
    jobs: [
      { outcome: 'Pull tables out of PDF statements into Excel', tools: ['pdf-to-excel', 'pdf-ocr'] },
      { outcome: 'Reconcile the bank, vendor statements and GSTR-2B, or two exports, with tolerances', tools: ['bank-reconciliation', 'vendor-statement-reconciliation', 'gstr-2b-reconciliation', 'reconcile-tables', 'data-compare', 'xlsx-compare'] },
      { outcome: 'Audit a workbook’s formulas, links and hidden sheets', tools: ['xlsx-audit', 'office-inspector'] },
      { outcome: 'Summarise a ledger with pivots and charts, and age receivables and payables', tools: ['sheet-vue', 'xlsx-pivot', 'ageing-report', 'csv-charts'] },
      { outcome: 'Invoice with GST or VAT, check a GSTIN or a whole vendor list in bulk, and work out TDS', tools: ['business-documents', 'vat-calculator', 'tax-invoice-calculator', 'tds-calculator', 'gstin-validator', 'hsn-sac-lookup'] },
      { outcome: 'Model loans, interest and returns', tools: ['loan-calculator', 'compound-interest', 'cagr-calculator', 'roi-calculator'] },
      { outcome: 'Check bank details, write amounts in words and convert currencies', tools: ['iban-validator', 'ifsc-validator', 'amount-in-words', 'currency-converter'] },
      { outcome: 'Build depreciation schedules: straight-line, declining balance, MACRS and India WDV', tools: ['depreciation-schedule', 'macrs-depreciation', 'india-depreciation'] },
    ],
  }),
  T({
    id: 'operations', name: 'Operations & Supply chain', icon: 'Boxes', audience: 'operations and supply chain teams',
    pain: 'Labels, stock sheets and supplier paperwork are done by hand because the right small tool is missing.',
    terms: ['operations', 'ops', 'supply chain', 'procurement', 'purchasing', 'inventory', 'stock', 'fulfilment', 'fulfillment', 'warehouse'],
    jobs: [
      { outcome: 'Print barcodes, QR asset tags and GS1 labels for stock and shipments, one by one or a sheet from a list', tools: ['barcode-labels', 'barcode-generator', 'gs1-barcode', 'ean-barcode'] },
      { outcome: 'Scan a barcode or QR code with the camera', tools: ['qr-reader'] },
      { outcome: 'Raise purchase orders and packing slips', tools: ['business-documents'] },
      { outcome: 'Convert units, compare cost per unit and work out shipping weight and CBM', tools: ['unit-converter', 'unit-price', 'weight-converter', 'volumetric-weight', 'cbm-calculator'] },
      { outcome: 'Combine, clean, pivot and reconcile stock and order sheets, and check stock counts', tools: ['xlsx-combine-sheets', 'csv-join', 'stock-count-reconciliation', 'xlsx-remove-duplicates', 'fuzzy-dedupe', 'xlsx-pivot', 'csv-tools'] },
      { outcome: 'Plan around working days and lead times', tools: ['working-days', 'add-days', 'date-difference'] },
      { outcome: 'Automate a repeating file job without code', tools: ['workflows'], workflow: 'csv-filter-sort' },
      { outcome: 'Work out reorder points, safety stock and order quantities', tools: ['reorder-point', 'safety-stock', 'eoq-calculator'] },
    ],
  }),
  T({
    id: 'legal', name: 'Legal & Compliance', icon: 'Scale', audience: 'legal and compliance teams', sensitive: true,
    pain: 'Privileged documents should never touch a stranger’s server, yet redacting, comparing and stamping them usually means an upload.',
    terms: ['legal', 'lawyer', 'lawyers', 'counsel', 'in-house counsel', 'paralegal', 'compliance', 'gdpr', 'contract', 'contracts', 'regulatory', 'privacy'],
    jobs: [
      { outcome: 'Redact names, numbers and patterns from a PDF, for real', tools: ['pdf-search-redact', 'pdf-workspace'] },
      { outcome: 'Compare two drafts of a contract', tools: ['docx-compare', 'pdf-compare', 'diff-tool'] },
      { outcome: 'Clean a document before it goes out: changes, comments and metadata', tools: ['docx-accept-changes', 'docx-remove-comments', 'docx-remove-metadata', 'pdf-remove-metadata'] },
      { outcome: 'Bates-number and stamp a production set, and fit it under an e-filing size limit', tools: ['pdf-bates', 'pdf-header-footer', 'pdf-merge', 'pdf-split-size', 'pdf-compress-target'] },
      { outcome: 'Sign with a certificate and verify signatures', tools: ['pdf-sign-certificate', 'pdf-verify-signatures'] },
      { outcome: 'Prove a file has not changed since you sent it', tools: ['file-hash'], workflow: 'hash-files' },
      { outcome: 'Count deadlines in calendar or working days', tools: ['add-days', 'working-days'] },
      { outcome: 'Extract key dates and parties from a contract', tools: [], planned: true, note: 'No contract clause or date extractor yet.' },
    ],
  }),
  T({
    id: 'it-admin', name: 'IT & Admin', icon: 'Server', audience: 'IT and system administrators',
    pain: 'Admins juggle subnets, certificates, passwords and full disks, often on machines that cannot reach the internet.',
    terms: ['it', 'it admin', 'sysadmin', 'sysadmins', 'admin', 'administrator', 'system administrator', 'network', 'networking', 'infrastructure', 'msp'],
    jobs: [
      { outcome: 'Plan subnets and convert IP ranges', tools: ['subnet-calculator', 'vlsm-planner', 'cidr-aggregate', 'cidr-splitter', 'ip-range-to-cidr', 'ipv6-calculator'] },
      { outcome: 'Generate strong passwords, SSH keys, 2FA secrets and Wi-Fi QR codes', tools: ['password-generator', 'ssh-key-generator', 'totp', 'wifi-qr'] },
      { outcome: 'Make a certificate for an internal service and verify a download’s checksum', tools: ['ssl-cert-generator', 'file-hash'] },
      { outcome: 'Trace a suspicious email and open .eml or .msg files safely', tools: ['email-header-analyzer', 'eml-viewer'] },
      { outcome: 'Set up SPF, DKIM and DMARC, read DMARC reports and debug SAML sign-in', tools: ['dmarc-record-builder', 'spf-record-builder', 'dkim-record-builder', 'email-record-checker', 'dmarc-report-reader', 'saml-decoder'] },
      { outcome: 'Find what fills a disk and remove duplicate files', tools: ['folder-analysis', 'duplicate-files'] },
      { outcome: 'Run and schedule maintenance scripts', tools: ['shell-executor', 'cron-manager', 'cron-studio'], workflow: 'ssh-health' },
      { outcome: 'Bulk-create users for your directory', tools: [], planned: true,
        note: 'No Active Directory or Google Workspace import builder yet; CSV Tools can prepare the file.' },
    ],
  }),
  T({
    id: 'data-analytics', name: 'Data & Analytics', icon: 'ChartColumn', audience: 'data and analytics teams',
    pain: 'Analysts spend more time cleaning and converting data than analysing it.',
    terms: ['data', 'analyst', 'analysts', 'analytics', 'bi', 'business intelligence', 'reporting', 'data science', 'data scientist', 'pandas', 'jupyter'],
    jobs: [
      { outcome: 'Open a huge CSV and filter it on your laptop', tools: ['csv-grid', 'csv-tools'], workflow: 'csv-filter-sort' },
      { outcome: 'Query databases, or CSV, Parquet and Excel files, with SQL, or work on a file with pandas without installing Python', tools: ['database-studio', 'sql-on-files', 'dataframe-studio', 'sql-tools'] },
      { outcome: 'Profile and chart a dataset, read a Jupyter notebook, and test whether a difference is significant', tools: ['data-profiler', 'csv-charts', 'notebook-viewer', 'sheet-vue', 'data-statistics', 'ab-test-significance', 'ab-test-sample-size'] },
      { outcome: 'Convert between CSV, JSON, Excel and SQL', tools: ['csv-to-json', 'json-to-csv', 'xlsx-to-csv', 'json-convert'], workflow: 'csv-clean-json' },
      { outcome: 'Anonymise or pseudonymise a dataset before it is shared (GDPR, HIPAA)', tools: ['anonymise-columns'] },
      { outcome: 'Pull data from an API into a table', tools: ['rest-api-tester'], workflow: 'api-to-csv' },
      { outcome: 'Compare, join or fuzzy-match two datasets, compare two lists, and cluster near-duplicates', tools: ['csv-join', 'data-compare', 'fuzzy-match', 'fuzzy-dedupe', 'compare-lists', 'json-compare'] },
      { outcome: 'Dashboards that refresh on a schedule', tools: [], planned: true,
        note: 'Workflows can already run on a schedule; a dashboard view of their results is planned.' },
    ],
  }),
  T({
    id: 'everyone', name: 'Everyone', icon: 'Sparkles', audience: 'everyone at work',
    pain: 'Everyday file chores (shrinking a PDF, converting a photo, counting days) send people to ad-filled sites that keep a copy.',
    terms: ['everyone', 'everyday', 'office', 'anyone', 'general', 'staff', 'admin assistant'],
    jobs: [
      { outcome: 'Merge, split and compress PDFs, down to the size a portal accepts, one file or a folder in bulk', tools: ['pdf-merge', 'pdf-split', 'pdf-compress', 'pdf-compress-target', 'pdf-split-size'] },
      { outcome: 'Turn Word, Excel and PowerPoint files into PDFs, one file or a folder in bulk', tools: ['word-to-pdf-office', 'xlsx-to-pdf', 'pptx-to-pdf-office', 'office-to-pdf-batch'] },
      { outcome: 'Shrink and convert photos, make a passport photo, or remove the background', tools: ['image-compressor', 'image-converter', 'passport-photo', 'background-remover'] },
      { outcome: 'Open and make ZIP files', tools: ['zip-tools'] },
      { outcome: 'Convert units, currencies and time zones', tools: ['unit-converter', 'currency-converter', 'timezone-converter'] },
      { outcome: 'Make a QR code for a link or the Wi-Fi', tools: ['qr-generator', 'wifi-qr'] },
      { outcome: 'Count words and clean up pasted text', tools: ['text-analyzer', 'text-cleaner', 'case-converter'] },
      { outcome: 'Timers, pomodoro and a world clock', tools: ['clocks'] },
    ],
  }),
];

export const INDUSTRIES: Audience[] = [
  I({
    id: 'software-saas', name: 'Software & SaaS', icon: 'Cloud', audience: 'software and SaaS companies',
    pain: 'Engineering, support and growth all need small tools, and none of them should put customer data into a third-party upload.',
    terms: ['software', 'saas', 'startup', 'startups', 'tech', 'technology', 'b2b', 'software company'],
    jobs: [
      { outcome: 'Debug an API request end to end', tools: ['rest-api-tester', 'har-viewer', 'jwt-tools', 'json-explorer'] },
      { outcome: 'Count LLM prompt tokens and estimate what a feature will cost', tools: ['llm-token-counter'] },
      { outcome: 'Stand up a mock API for a demo or a front end, and catch the signup and reset email your app sends in a test', tools: ['mock-api', 'mail-catcher', 'data-generator'] },
      { outcome: 'Turn an OpenAPI spec into test cases', tools: ['openapi-to-tests', 'swagger-payload-builder'] },
      { outcome: 'Make release assets: social cards and screenshots', tools: ['og-image-maker', 'screenshot-beautifier'] },
      { outcome: 'Answer tickets with redacted logs and screenshots, with no keys or tokens left in them', tools: ['image-markup', 'text-redactor', 'secret-scanner'] },
      { outcome: 'Track a signup funnel from an export', tools: ['csv-charts', 'ad-metrics', 'percentage-change'] },
      { outcome: 'Uptime checks and a status page', tools: [], planned: true, note: 'No uptime monitor yet; a scheduled workflow can call a health endpoint meanwhile.' },
    ],
  }),
  I({
    id: 'healthcare', name: 'Healthcare', icon: 'HeartPulse', audience: 'clinics, hospitals and healthcare teams', sensitive: true,
    pain: 'Patient information cannot go to free online converters, yet clinics still need to fill forms, scan records and share files.',
    terms: ['healthcare', 'health', 'hospital', 'hospitals', 'clinic', 'clinics', 'clinical', 'medical', 'patient', 'patients', 'doctor', 'doctors', 'nurse', 'nurses', 'pharmacy', 'hipaa', 'care'],
    jobs: [
      { outcome: 'Redact or de-identify patient details before a document or dataset is shared', tools: ['pdf-search-redact', 'text-redactor', 'anonymise-columns', 'image-markup'] },
      { outcome: 'Make scanned records searchable', tools: ['pdf-ocr', 'pdf-ocr-text'] },
      { outcome: 'Fill and sign intake and consent forms', tools: ['pdf-form-filler', 'pdf-workspace'] },
      { outcome: 'Remove hidden metadata and location from photos and files', tools: ['exif-remover', 'pdf-remove-metadata', 'docx-remove-metadata'] },
      { outcome: 'Encrypt a file before it is emailed', tools: ['file-encryption', 'pdf-protect'] },
      { outcome: 'Convert units and work out ages, BMI and intervals', tools: ['unit-converter', 'age-calculator', 'bmi-calculator', 'date-difference'] },
      { outcome: 'Read HL7 and FHIR messages', tools: [], planned: true, note: 'No HL7 v2 viewer yet. FHIR resources are JSON and open in JSON Studio today.' },
      { outcome: 'Open DICOM images', tools: [], planned: true, note: 'No DICOM viewer yet.' },
    ],
  }),
  I({
    id: 'manufacturing', name: 'Manufacturing', icon: 'Factory', audience: 'manufacturers and plant teams',
    pain: 'Shop-floor paperwork, labels and quality numbers live in spreadsheets, on PCs that are often offline.',
    terms: ['manufacturing', 'manufacturer', 'manufacturers', 'factory', 'factories', 'plant', 'production', 'shop floor', 'industrial', 'assembly', 'oem'],
    jobs: [
      { outcome: 'Print and scan barcodes and GS1 labels for parts and pallets', tools: ['gs1-barcode', 'barcode-generator', 'barcode-labels', 'barcode-2d', 'qr-reader'] },
      { outcome: 'Convert engineering units: torque, pressure, length', tools: ['unit-converter', 'length-converter'] },
      { outcome: 'Inspect a batch: AQL sample size and accept/reject numbers, mean, standard deviation', tools: ['aql-sampling-plan', 'statistics-calculator'] },
      { outcome: 'Track OEE, and chart line output and defects (Pareto) from a CSV', tools: ['oee-calculator', 'pareto-chart', 'csv-charts'] },
      { outcome: 'Answer a complaint: 8D report and marked-up photos of the defect', tools: ['8d-report', 'image-markup', 'add-caption'] },
      { outcome: 'Stamp revision and date on work instructions', tools: ['pdf-header-footer', 'pdf-watermark', 'pdf-add-date'] },
      { outcome: 'SPC control charts (X-bar R, I-MR, p, c) and process capability (Cpk)', tools: ['control-chart', 'process-capability'] },
      { outcome: 'View CAD files (STEP, DXF)', tools: [], planned: true, note: 'No CAD viewer yet.' },
    ],
  }),
  I({
    id: 'retail-ecommerce', name: 'Retail & E-commerce', icon: 'ShoppingCart', audience: 'retailers and online shops',
    pain: 'Product photos, price changes and feeds pile up, and each goes through a different paid app.',
    terms: ['retail', 'retailer', 'retailers', 'ecommerce', 'e-commerce', 'shop', 'shops', 'store', 'stores', 'shopify', 'amazon', 'merchant', 'online shop'],
    jobs: [
      { outcome: 'Product photos: remove the background, resize, compress and size for social posts', tools: ['background-remover', 'image-batch', 'image-compressor', 'social-images'] },
      { outcome: 'Price products: margin, markup, discounts and VAT', tools: ['profit-margin', 'discount-calculator', 'vat-calculator'] },
      { outcome: 'Make EAN and UPC barcodes, and print price and shelf labels from a product list', tools: ['ean-barcode', 'upc-barcode', 'barcode-labels'] },
      { outcome: 'Clean a product feed before you upload it', tools: ['csv-cleaner', 'csv-duplicates', 'fuzzy-dedupe', 'csv-validator'] },
      { outcome: 'Measure campaigns: ROAS, conversion rate and tagged links', tools: ['ad-metrics', 'utm-builder'] },
      { outcome: 'Plan stock: reorder points, safety stock and order quantities', tools: ['reorder-point', 'safety-stock', 'eoq-calculator'] },
      { outcome: 'Invoices, receipts and packing slips, parcel shipping weight, and marketplace payouts and stock counts checked', tools: ['business-documents', 'volumetric-weight', 'marketplace-settlement-reconciliation', 'stock-count-reconciliation'] },
      { outcome: 'Validate a Shopify or Google Merchant feed', tools: [], planned: true,
        note: 'CSV Tools checks the structure; a validator with each marketplace’s rules is planned.' },
    ],
  }),
  I({
    id: 'logistics', name: 'Logistics', icon: 'Truck', audience: 'logistics and transport teams',
    pain: 'Shipments run on labels, time zones and spreadsheets passed between carriers.',
    terms: ['logistics', 'shipping', 'shipment', 'shipments', 'freight', 'transport', 'carrier', 'courier', 'delivery', 'deliveries', '3pl', 'fleet'],
    jobs: [
      { outcome: 'Make SSCC and GS1-128 shipping labels', tools: ['gs1-barcode', 'barcode-generator'] },
      { outcome: 'Scan labels with a camera', tools: ['qr-reader'] },
      { outcome: 'Convert weights, volumes and distances', tools: ['weight-converter', 'volume-converter', 'length-converter'] },
      { outcome: 'Work out transit days and delivery dates across time zones', tools: ['working-days', 'add-days', 'timezone-converter'] },
      { outcome: 'Print packing slips and address labels from a list', tools: ['barcode-labels', 'business-documents', 'mail-merge'] },
      { outcome: 'Estimate fuel costs for a route', tools: ['fuel-cost-calculator'] },
      { outcome: 'Merge carrier rate sheets, and reconcile carrier invoices and stock counts', tools: ['excel-tools', 'csv-tools', 'reconcile-tables', 'stock-count-reconciliation'] },
      { outcome: 'Work out volumetric and billable weight, a freight class estimate, packaging empty space, CBM and container load', tools: ['volumetric-weight', 'freight-class-density', 'packaging-empty-space', 'cbm-calculator'] },
    ],
  }),
  I({
    id: 'banking-finance', name: 'Banking & Finance', icon: 'Landmark', audience: 'banks, lenders and financial firms', sensitive: true,
    pain: 'Client statements and models are confidential, and auditors ask where every file went.',
    terms: ['bank', 'banks', 'banking', 'lender', 'lenders', 'lending', 'fintech', 'financial services', 'investment', 'wealth', 'insurance', 'credit'],
    jobs: [
      { outcome: 'Loan, EMI and mortgage schedules, and home-loan eligibility (FOIR, DTI)', tools: ['loan-calculator', 'home-loan-affordability'] },
      { outcome: 'Compound interest, CAGR, SIP and inflation', tools: ['compound-interest', 'cagr-calculator', 'sip-calculator', 'inflation-calculator'] },
      { outcome: 'Turn PDF statements into spreadsheets', tools: ['pdf-to-excel'] },
      { outcome: 'Reconcile bank statements with the books, and any two exports', tools: ['bank-reconciliation', 'reconcile-tables', 'data-compare', 'xlsx-compare'] },
      { outcome: 'Sign, verify, encrypt and password-protect documents, each statement with its own password', tools: ['pdf-sign-certificate', 'pdf-verify-signatures', 'pdf-protect', 'pdf-protect-bulk', 'file-encryption', 'file-hash'] },
      { outcome: 'Check card and national ID numbers, and mask account numbers to the last 4 digits', tools: ['card-number-checker', 'national-id-checker', 'mask-account-numbers'] },
      { outcome: 'Convert currencies', tools: ['currency-converter'] },
      { outcome: 'Validate IBAN, SWIFT/BIC, routing numbers and tax IDs, one or a list of thousands in bulk', tools: ['iban-validator', 'bic-validator', 'aba-routing', 'uk-sort-code', 'eu-vat-number'] },
    ],
  }),
  I({
    id: 'education', name: 'Education', icon: 'GraduationCap', audience: 'schools, universities and educators',
    pain: 'Teachers make worksheets, certificates and grades on school laptops that block installs and uploads.',
    terms: ['education', 'school', 'schools', 'teacher', 'teachers', 'teaching', 'university', 'universities', 'college', 'student', 'students', 'classroom', 'lecturer', 'edtech', 'academic'],
    jobs: [
      { outcome: 'Write papers and worksheets in LaTeX or Markdown', tools: ['latex-studio', 'markdown-visualizer'] },
      { outcome: 'Print certificates for a whole class', tools: ['certificate-generator', 'mail-merge'] },
      { outcome: 'Work out grades, GPA, CGPA to percentage and weighted averages', tools: ['gpa-calculator', 'cgpa-to-percentage', 'weighted-average', 'percentage-calculator'] },
      { outcome: 'Maths helpers: fractions, quadratics, primes', tools: ['fraction-calculator', 'quadratic-solver', 'prime-checker', 'calculator'] },
      { outcome: 'Run the classroom: pick a random student or number, timers and pomodoro', tools: ['random-picker', 'random-number', 'clocks'] },
      { outcome: 'Teach and practise programming: 100 classic problems in Python or JavaScript, with tests, hints and walkthroughs', tools: ['coding-practice', 'cheatsheets'] },
      { outcome: 'Record a lesson, join the parts, add your school’s logo and subtitles', tools: ['recorders', 'video-join', 'video-watermark', 'subtitle-tools'] },
      { outcome: 'Quizzes and flashcards', tools: [], planned: true, note: 'No quiz or flashcard maker yet.' },
    ],
  }),
  I({
    id: 'media-creators', name: 'Media & Creators', icon: 'Clapperboard', audience: 'creators, studios and media teams',
    pain: 'Creators pay for five subscriptions to trim, convert, caption and resize, and upload raw footage to each.',
    terms: ['media', 'creator', 'creators', 'youtuber', 'youtube', 'podcast', 'podcasts', 'podcaster', 'studio', 'publisher', 'publishing', 'journalist', 'influencer', 'streamer'],
    jobs: [
      { outcome: 'Trim, join, watermark, compress and convert video', tools: ['video-studio', 'video-tools', 'video-join', 'video-watermark'] },
      { outcome: 'Burn in or convert subtitles', tools: ['subtitle-tools'] },
      { outcome: 'Cut and clean up audio', tools: ['audio-studio', 'audio-edit', 'normalize-audio'] },
      { outcome: 'Thumbnails, collages, memes, grids, carousels and videos at each platform’s size and limits', tools: ['social-images', 'video-thumbnails', 'collage-maker', 'meme-maker', 'post-splitter', 'platform-check', 'platform-fix', 'video-reframe'] },
      { outcome: 'Record your screen and webcam, reading your script from a teleprompter', tools: ['recorders', 'teleprompter'] },
      { outcome: 'Tag music and podcast files', tools: ['audio-tag-editor'] },
      { outcome: 'Make GIFs from clips', tools: ['video-to-gif', 'gif-tools'] },
      { outcome: 'Transcribe and caption videos, and cut long ones into short vertical clips', tools: ['auto-captions', 'auto-clips'] },
    ],
  }),
  I({
    id: 'real-estate', name: 'Real estate', icon: 'House', audience: 'agents, brokers and property managers',
    pain: 'Listings, contracts and ID documents move between agents, buyers and lenders as email attachments.',
    terms: ['real estate', 'realtor', 'realtors', 'property', 'properties', 'estate agent', 'broker', 'brokers', 'landlord', 'landlords', 'letting', 'housing'],
    jobs: [
      { outcome: 'What a buyer can afford: mortgage repayments, loan eligibility and stamp duty', tools: ['home-loan-affordability', 'loan-calculator', 'stamp-duty-calculator'] },
      { outcome: 'Convert areas and estimate building costs and materials', tools: ['area-converter', 'construction-cost-estimator'] },
      { outcome: 'Listing photos: resize, compress and remove location data', tools: ['image-batch', 'exif-remover'] },
      { outcome: 'Fill and sign offers and leases', tools: ['pdf-form-filler', 'pdf-workspace'] },
      { outcome: 'Merge disclosures into one PDF small enough to email', tools: ['pdf-merge', 'pdf-compress-target', 'pdf-compress'] },
      { outcome: 'A QR code on the sign that opens the listing', tools: ['qr-generator'] },
      { outcome: 'Run the numbers on a deal: rental yield, cap rate, DSCR and the seller\'s net proceeds', tools: ['rental-property-calculator', 'seller-net-sheet'] },
      { outcome: 'Measure a floor plan', tools: [], planned: true, note: 'No floor-plan measuring tool yet.' },
    ],
  }),
  I({
    id: 'legal-services', name: 'Legal services', icon: 'Gavel', audience: 'law firms and legal service providers', sensitive: true,
    pain: 'Client confidentiality rules out online PDF tools, yet every matter needs redaction, comparison and numbering.',
    terms: ['law firm', 'law firms', 'lawyer', 'lawyers', 'attorney', 'attorneys', 'solicitor', 'solicitors', 'barrister', 'litigation', 'ediscovery', 'e-discovery', 'legal services', 'notary'],
    jobs: [
      { outcome: 'Bates-number a production', tools: ['pdf-bates', 'pdf-merge'] },
      { outcome: 'Redact privileged text from PDFs', tools: ['pdf-search-redact'] },
      { outcome: 'Compare drafts', tools: ['docx-compare', 'pdf-compare'] },
      { outcome: 'Make scanned exhibits searchable', tools: ['pdf-ocr'] },
      { outcome: 'Strip changes, comments and metadata before documents go out', tools: ['docx-accept-changes', 'docx-remove-metadata', 'pdf-remove-metadata'] },
      { outcome: 'Sign and verify with certificates', tools: ['pdf-sign-certificate', 'pdf-verify-signatures'] },
      { outcome: 'Fill engagement letters from a client list', tools: ['mail-merge'] },
      { outcome: 'Track time and bill it', tools: [], planned: true, note: 'Business Documents makes the invoice; a time tracker is planned.' },
    ],
  }),
  I({
    id: 'government-nonprofit', name: 'Government & Non-profit', icon: 'Building', audience: 'public bodies and non-profits',
    pain: 'Public bodies and charities handle sensitive records on tight budgets and locked-down PCs.',
    terms: ['government', 'public sector', 'council', 'municipal', 'agency', 'non-profit', 'nonprofit', 'charity', 'charities', 'ngo', 'foundation', 'foi', 'foia'],
    jobs: [
      { outcome: 'Redact records and anonymise datasets before a freedom-of-information or open-data release', tools: ['pdf-search-redact', 'text-redactor', 'anonymise-columns'] },
      { outcome: 'Check colour contrast for accessibility', tools: ['contrast-checker', 'color-blindness-simulator'] },
      { outcome: 'Make scanned archives searchable', tools: ['pdf-ocr'] },
      { outcome: 'Thank-you letters and donation receipts from a spreadsheet', tools: ['mail-merge', 'business-documents'] },
      { outcome: 'Fill and sign forms', tools: ['pdf-form-filler', 'pdf-workspace'] },
      { outcome: 'Encrypt files before sharing them', tools: ['file-encryption'] },
      { outcome: 'Check that a PDF is accessible (tags, reading order)', tools: [], planned: true, note: 'No accessible-PDF checker yet.' },
    ],
  }),
];

export const AUDIENCES: Audience[] = [...TEAMS, ...INDUSTRIES];
const TEAM_IDS = TEAMS.map((t) => t.id as TeamId);
const INDUSTRY_IDS = INDUSTRIES.map((t) => t.id as IndustryId);

/** Default teams for every screen in a category (Engineering comes from functions, see above). */
const TEAM_BY_CATEGORY: Record<Category, TeamId[]> = {
  developer: [], api: [], devops: [], security: ['it-admin'],
  data: ['data-analytics'],
  text: [],
  office: ['everyone'],
  images: ['marketing', 'product-design'],
  pdf: ['everyone'],
  media: ['marketing'],
  files: ['it-admin', 'everyone'],
  design: ['product-design'],
  utilities: ['everyone'],
  business: ['finance', 'sales'],
  social: ['marketing'],
  workflows: ['operations', 'data-analytics', 'it-admin'],
  'my-tools': TEAM_IDS,
};

const INDUSTRY_BY_CATEGORY: Record<Category, IndustryId[]> = {
  developer: ['software-saas'], api: ['software-saas'], devops: ['software-saas'], data: [], security: [],
  text: [], office: [], images: [], pdf: [], media: ['media-creators'], files: [], design: [], utilities: [],
  business: [], social: ['media-creators'], workflows: [], 'my-tools': INDUSTRY_IDS,
};

/** Whole words in a tool's name, id or mode ids that add a team or industry. */
const TEAM_KEYWORDS: [RegExp, TeamId][] = [
  [/\b(xlsx|excel|spreadsheet|pivot|ledger)\b/, 'finance'],
  [/\b(xlsx|excel|csv|spreadsheet|sheet|sheets)\b/, 'data-analytics'],
  [/\b(docx|word)\b/, 'legal'],
  [/\b(pptx|powerpoint|slides?)\b/, 'sales'],
  [/\b(redact|redaction|bates|signatures?|certificate)\b/, 'legal'],
  [/\b(barcode|gs1|ean|upc)\b/, 'operations'],
  [/\b(password|passphrase|ssh|subnet|cidr|ip|chmod|totp)\b/, 'it-admin'],
  [/\b(loan|interest|cagr|vat|invoice|currency)\b/, 'finance'],
];
const INDUSTRY_KEYWORDS: [RegExp, IndustryId][] = [
  [/\b(barcode|gs1|ean|upc)\b/, 'retail-ecommerce'],
  [/\b(gs1|barcode|sscc)\b/, 'logistics'],
  [/\b(gs1|barcode)\b/, 'manufacturing'],
  [/\b(loan|mortgage|emi|cagr|sip|compound|interest|inflation)\b/, 'banking-finance'],
  [/\b(mortgage|area)\b/, 'real-estate'],
  [/\b(latex|fraction|quadratic|prime)\b/, 'education'],
  [/\b(bates|redact)\b/, 'legal-services'],
  [/\b(video|audio|subtitles?|gif)\b/, 'media-creators'],
];

/** Teams and industries added to a screen on top of the defaults (tools no job lists, mostly). */
const EXTRA: Record<string, AudienceId[]> = {
  'design-studio': ['media-creators', 'marketing', 'retail-ecommerce', 'education', 'sales', 'product-design', 'government-nonprofit'],
  'collage-maker': ['media-creators', 'marketing', 'retail-ecommerce', 'education'],
  'meme-maker': ['media-creators', 'marketing', 'education'],
  'post-splitter': ['media-creators', 'marketing', 'retail-ecommerce'],
  teleprompter: ['media-creators', 'marketing', 'education'],
  'svg-studio': ['media-creators', 'marketing', 'retail-ecommerce'],
  'pdf-security': ['legal', 'hr', 'healthcare', 'legal-services', 'banking-finance'],
  'pdf-layout': ['legal', 'legal-services'],
  'pdf-inspect': ['legal'],
  'pdf-organise': ['legal', 'legal-services', 'real-estate'],
  'pdf-ocr-tools': ['finance', 'legal', 'healthcare', 'legal-services', 'government-nonprofit'],
  'pdf-form-filler': ['hr', 'sales', 'healthcare', 'real-estate', 'government-nonprofit'],
  'pdf-workspace': ['legal', 'sales', 'hr'],
  'image-to-text': ['support', 'operations', 'finance', 'education'],
  'ebook-converter': ['marketing', 'education', 'media-creators'],
  'epub-reader': ['education'],
  'pdf-to-excel': ['data-analytics'],
  'word-tools': ['hr'],
  'word-convert': ['hr', 'legal'],
  'email-convert': ['legal', 'hr'], 'contacts-calendar': ['sales', 'hr'],
  'mail-merge': ['hr', 'sales', 'operations'],
  'business-documents': ['operations', 'retail-ecommerce', 'logistics'],
  'sheet-vue': ['finance', 'operations', 'data-analytics'],
  'excel-tools': ['operations', 'data-analytics'],
  'csv-tools': ['operations', 'sales', 'retail-ecommerce'],
  'csv-grid': ['support', 'operations'],
  'csv-charts': ['finance', 'marketing', 'product-design'],
  'google-sheets': ['finance', 'operations', 'marketing'],
  'cloud-files': ['everyone', 'it-admin'],
  'everyday-money': ['finance', 'hr', 'sales'],
  'dates-time': ['hr', 'operations', 'support'],
  codes: ['marketing', 'operations', 'retail-ecommerce', 'logistics'],
  'qr-reader': ['operations', 'retail-ecommerce', 'logistics', 'manufacturing'],
  units: ['operations', 'manufacturing', 'logistics'],
  'image-markup': ['support', 'healthcare'],
  'screenshot-beautifier': ['support'],
  recorders: ['support', 'product-design', 'education', 'media-creators'],
  'url-tools': ['marketing'],
  'text-statistics': ['marketing', 'everyone'], 'case-tools': ['marketing', 'everyone'], 'clean-replace': ['marketing', 'support'], 'fancy-text': ['marketing'],
  'markdown-tools': ['marketing'], 'text-extractors': ['marketing', 'sales'], 'line-tools': ['data-analytics'],
  'marketing-calculators': ['retail-ecommerce'],
  'business-calculators': ['retail-ecommerce'],
  'photo-metadata': ['legal', 'healthcare', 'real-estate'],
  'file-encryption': ['legal', 'hr', 'healthcare', 'banking-finance', 'legal-services', 'government-nonprofit'],
  hashing: ['legal'],
  'folder-analysis': ['it-admin'],
  'diff-tool': ['legal'],
  'data-compare': ['finance', 'banking-finance'],
  'mermaid-studio': ['product-design', 'hr'],
  'markdown-visualizer': ['product-design', 'education'],
  'latex-studio': ['education'],
  'random-tools': ['education'],
  clocks: ['support', 'education'],
  'colour-picker': ['product-design', 'government-nonprofit'],
  'image-batch': ['retail-ecommerce', 'real-estate'],
  'background-remover': ['retail-ecommerce'],
  'social-images': ['retail-ecommerce'],
  'shell-executor': ['it-admin'],
  'cron-manager': ['it-admin'],
  'docker-ui': ['it-admin'],
  'network-diagnostics': ['it-admin'], 'network-test-results': ['it-admin'], 'pcap-viewer': ['it-admin'], 'packet-tools': ['it-admin'], 'link-calculators': ['it-admin'],
  'database-studio': ['data-analytics'],
  'rest-api-tester': ['data-analytics'],
};

/** Screens whose audiences of a kind are exactly these (none so far; kept for parity with functions.ts). */
const ONLY: Record<string, AudienceId[]> = {};

const isTeam = (id: string): id is TeamId => (TEAM_IDS as string[]).includes(id);
const isIndustry = (id: string): id is IndustryId => (INDUSTRY_IDS as string[]).includes(id);

/** Every audience whose jobs name the screen (by its id or one of its modes' ids). */
let jobIndex: Map<string, Set<AudienceId>> | null = null;
function jobsByTool(): Map<string, Set<AudienceId>> {
  if (jobIndex) return jobIndex;
  jobIndex = new Map();
  for (const a of AUDIENCES) for (const j of a.jobs) for (const id of j.tools) {
    const set = jobIndex.get(id) ?? new Set();
    set.add(a.id);
    jobIndex.set(id, set);
  }
  return jobIndex;
}

const cache = new WeakMap<Tool, { teams: TeamId[]; industries: IndustryId[] }>();

function compute(tool: Tool) {
  const hit = cache.get(tool);
  if (hit) return hit;
  const words = [tool.name, tool.id.replace(/-/g, ' '), ...(tool.modes ?? []).map((m) => m.id.replace(/-/g, ' '))].join(' ').toLowerCase();
  const teams = new Set<TeamId>();
  const industries = new Set<IndustryId>();
  const only = ONLY[tool.id];
  if (only) {
    for (const a of only) { if (isTeam(a)) teams.add(a); else if (isIndustry(a)) industries.add(a); }
  } else {
    for (const t of TEAM_BY_CATEGORY[tool.category] ?? []) teams.add(t);
    for (const i of INDUSTRY_BY_CATEGORY[tool.category] ?? []) industries.add(i);
    for (const [re, t] of TEAM_KEYWORDS) if (re.test(words)) teams.add(t);
    for (const [re, i] of INDUSTRY_KEYWORDS) if (re.test(words)) industries.add(i);
    for (const a of EXTRA[tool.id] ?? []) { if (isTeam(a)) teams.add(a); else if (isIndustry(a)) industries.add(a); }
    const byJob = jobsByTool();
    for (const id of [tool.id, ...(tool.modes ?? []).map((m) => m.id)]) {
      for (const a of byJob.get(id) ?? []) { if (isTeam(a)) teams.add(a); else if (isIndustry(a)) industries.add(a); }
    }
    if (engineeringGroupsOf(tool).length) teams.add('engineering');
  }
  const out = { teams: TEAM_IDS.filter((t) => teams.has(t)), industries: INDUSTRY_IDS.filter((i) => industries.has(i)) };
  cache.set(tool, out);
  return out;
}

/** The Engineering sub-groups (developer functions) a screen is in. */
export const engineeringGroupsOf = (tool: Tool): FunctionId[] => functionsOf(tool).filter((f) => ENGINEERING_GROUPS.includes(f));
/** The business teams a screen helps (may be empty). */
export const teamsOf = (tool: Tool): TeamId[] => compute(tool).teams;
/** The industries a screen helps (may be empty). */
export const industriesOf = (tool: Tool): IndustryId[] => compute(tool).industries;
/** Teams and industries of a screen. */
export const audiencesOf = (tool: Tool): AudienceId[] => [...teamsOf(tool), ...industriesOf(tool)];

export const audienceDef = (id: string): Audience | undefined => AUDIENCES.find((a) => a.id === id);
export const groupName = (f: FunctionId) => FUNCTIONS.find((x) => x.id === f)?.name ?? f;

/** Is a screen in this team or industry? */
export const inAudience = (tool: Tool, id: string) => (audiencesOf(tool) as string[]).includes(id);

/**
 * A team's or industry's starter set: what "My team" pins at the top of the tool list (the app's
 * left pane, the VS Code Tools view). Taken from its jobs: the first tool of each job, then the
 * second of each, and so on, without repeats, up to STARTER_MAX. Tool or mode ids, best first.
 */
export const STARTER_MAX = 10;
export function starterOf(a: Audience | undefined, max = STARTER_MAX): string[] {
  if (!a) return [];
  const jobs = realJobs(a);
  const out: string[] = [];
  for (let i = 0; out.length < max && jobs.some((j) => j.tools.length > i); i++) {
    for (const j of jobs) if (j.tools[i] && !out.includes(j.tools[i]) && out.length < max) out.push(j.tools[i]);
  }
  return out;
}
/** The most the pinned "For <team>" section lists (team and industry together). */
export const PINNED_MAX = 12;
/**
 * The pinned "My team" list: the team's starter set, then the industry's tools it does not have yet,
 * up to PINNED_MAX. Either may be unset. `keep` drops ids the caller cannot show (turned off for the role).
 */
export function pinnedOf(team: string | null | undefined, industry: string | null | undefined, keep: (id: string) => boolean = () => true): string[] {
  const out: string[] = [];
  for (const id of [...starterOf(team ? audienceDef(team) : undefined), ...starterOf(industry ? audienceDef(industry) : undefined)]) {
    if (out.length >= PINNED_MAX) break;
    if (!out.includes(id) && keep(id)) out.push(id);
  }
  return out;
}
/** A saved "My team" or "My industry" value, or null when it is not one. */
export const cleanTeam = (v: unknown): TeamId | null => (TEAMS.some((t) => t.id === v) ? v as TeamId : null);
export const cleanIndustry = (v: unknown): IndustryId | null => (INDUSTRIES.some((t) => t.id === v) ? v as IndustryId : null);
/** How a tool list is grouped: by category (the default), team or industry. */
export type GroupBy = 'category' | 'team' | 'industry';
export const cleanGroupBy = (v: unknown): GroupBy => (v === 'team' || v === 'industry' ? v : 'category');

/** Jobs with a tool, and jobs still planned (the gap list). */
export const realJobs = (a: Audience) => a.jobs.filter((j) => !j.planned && j.tools.length);
export const plannedJobs = (a: Audience) => a.jobs.filter((j) => j.planned);

/**
 * The old "tools by role" pages (/tools/for/<function>/ on the website) and where each one lives now.
 * Engineering's sub-groups keep their own anchor on the Engineering page.
 */
export const ROLE_REDIRECTS: Record<FunctionId, string> = {
  backend: '/teams/engineering/#backend',
  frontend: '/teams/engineering/#frontend',
  devops: '/teams/engineering/#devops',
  network: '/teams/engineering/#network',
  qa: '/teams/engineering/#qa',
  security: '/teams/engineering/#security',
  data: '/teams/data-analytics/',
  office: '/teams/everyone/',
  design: '/teams/product-design/',
  business: '/teams/finance/',
  writing: '/teams/marketing/',
  everyday: '/teams/everyone/',
};

// ---- Search ---------------------------------------------------------------------------------

const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9&]+/g) ?? [];
/** A query word matches a word of the text when equal, without a plural "s", or (4+ letters) when the text word starts with it. */
const wordHit = (w: string, text: Set<string>) => {
  if (text.has(w)) return true;
  if (w.length >= 4 && w.endsWith('s') && text.has(w.slice(0, -1))) return true;
  if (w.length < 4) return false;
  for (const t of text) if (t.startsWith(w)) return true;
  return false;
};

let nameIndex: { a: Audience; words: Set<string>; phrases: string[] }[] | null = null;
let jobWords: { a: Audience; j: Job; words: Set<string> }[] | null = null;

function indexes() {
  if (!nameIndex) {
    nameIndex = AUDIENCES.map((a) => ({
      a,
      words: new Set([...tokens(a.name), ...tokens(a.id.replace(/-/g, ' ')), ...tokens(a.audience), ...a.terms.flatMap(tokens)]),
      phrases: [a.name.toLowerCase(), a.audience.toLowerCase(), ...a.terms],
    }));
    jobWords = AUDIENCES.flatMap((a) => a.jobs.filter((j) => !j.planned).map((j) => ({ a, j, words: new Set(tokens(j.outcome)) })));
  }
  return { nameIndex: nameIndex!, jobWords: jobWords! };
}

export interface AudienceHits {
  /** Audiences whose name, audience phrase or search terms match every query word. */
  audiences: Audience[];
  /** Tool or mode ids named by matching jobs (in a matching audience's jobs, or a job whose text matches). */
  jobTools: string[];
}

/**
 * What a search query finds through teams and industries: "hr" finds HR & People, "hospital"
 * Healthcare, "factory" Manufacturing. Whole words only, so short queries do not match inside
 * other words. Registry search ranks these below direct name matches.
 */
export function searchAudiences(query: string): AudienceHits {
  const q = query.trim().toLowerCase();
  const words = tokens(q);
  if (!words.length) return { audiences: [], jobTools: [] };
  const { nameIndex: names, jobWords: jobs } = indexes();
  const audiences = names.filter((n) => n.phrases.includes(q) || words.every((w) => wordHit(w, n.words))).map((n) => n.a);
  const jobTools = new Set<string>();
  for (const { j, words: jw } of jobs) if (words.every((w) => wordHit(w, jw))) for (const id of j.tools) jobTools.add(id);
  return { audiences, jobTools: [...jobTools] };
}

/** For tests and docs: the raw override tables. */
export const AUDIENCE_TABLES = { TEAM_BY_CATEGORY, INDUSTRY_BY_CATEGORY, TEAM_KEYWORDS, INDUSTRY_KEYWORDS, EXTRA, ONLY };
