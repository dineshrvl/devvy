import type { Category, Tool } from './types';

/**
 * Functions: what people do, as opposed to categories (what a tool works on). They give Home and the
 * website a focused list for a persona ("I work on data") without ever hiding the rest: a screen can
 * be in several functions, and "All tools" always shows everything.
 *
 * A screen's functions are, in order of precedence:
 *   1. ONLY[id], when set: exactly these;
 *   2. otherwise its category's defaults + any KEYWORD rule that matches its name/id/keywords + EXTRA[id].
 * New tools therefore get a sensible default from their category; add them to EXTRA or ONLY to tune.
 */
export type FunctionId =
  | 'backend' | 'frontend' | 'devops' | 'network' | 'data' | 'qa' | 'security'
  | 'office' | 'design' | 'business' | 'writing' | 'everyday';

export interface FunctionDef { id: FunctionId; name: string; icon: string; blurb: string; /** "Developer tools for …" on the website. */ audience: string }

export const FUNCTIONS: FunctionDef[] = [
  { id: 'backend', name: 'Backend & APIs', icon: 'Server', blurb: 'APIs, JSON, SQL, encoders, regex and code', audience: 'backend and API developers' },
  { id: 'frontend', name: 'Frontend & web', icon: 'MonitorSmartphone', blurb: 'HTML, CSS, JavaScript, colours and assets', audience: 'frontend and web developers' },
  { id: 'devops', name: 'DevOps & cloud', icon: 'Container', blurb: 'Docker, cron, logs, S3, Kafka and networks', audience: 'DevOps and cloud engineers' },
  { id: 'network', name: 'Networks & telecom', icon: 'Network', blurb: 'Subnets, link budgets, TCP, packet captures and ping', audience: 'network and telecom engineers' },
  { id: 'data', name: 'Data & analytics', icon: 'ChartColumn', blurb: 'CSV, JSON, SQL, spreadsheets and charts', audience: 'data analysts' },
  { id: 'qa', name: 'QA & testing', icon: 'FlaskConical', blurb: 'API tests, mock data, diffs and recorders', audience: 'QA and test engineers' },
  { id: 'security', name: 'Security & privacy', icon: 'ShieldCheck', blurb: 'Hashes, JWTs, keys, passwords and encryption', audience: 'security engineers' },
  { id: 'office', name: 'Documents & office', icon: 'FileText', blurb: 'PDF, Word, Excel, PowerPoint and files', audience: 'office and document work' },
  { id: 'design', name: 'Design & media', icon: 'Palette', blurb: 'Images, colours, SVG, audio and video', audience: 'designers and media creators' },
  { id: 'business', name: 'Business & finance', icon: 'Briefcase', blurb: 'Calculators, invoices, sheets and slides', audience: 'business and finance' },
  { id: 'writing', name: 'Writing & content', icon: 'PenLine', blurb: 'Markdown, text, diagrams and social posts', audience: 'writers and content creators' },
  { id: 'everyday', name: 'Everyday', icon: 'Calculator', blurb: 'Calculators, units, dates, QR codes and timers', audience: 'everyday tasks' },
];

const ALL = FUNCTIONS.map((f) => f.id);

/** Default functions for every screen in a category. */
const BY_CATEGORY: Record<Category, FunctionId[]> = {
  developer: ['backend', 'frontend'],
  data: ['data'],
  text: ['writing'],
  api: ['backend', 'qa'],
  devops: ['devops'],
  office: ['office'],
  security: ['security'],
  images: ['design'],
  pdf: ['office'],
  media: ['design'],
  files: ['office'],
  design: ['design', 'frontend'],
  utilities: ['everyday'],
  business: ['business'],
  social: ['writing', 'design'],
  workflows: ['backend', 'devops', 'data', 'business'],
  'my-tools': ALL,   // your own tools show in every focus
};

/** Words in a tool's name or id that add a function (whole words, lowercase). */
const KEYWORDS: [RegExp, FunctionId][] = [
  [/\b(json|sql|yaml|xml|graphql|api|grpc|http)\b/, 'backend'],
  [/\b(tests?|tester|testing|mock|assert)\b/, 'qa'],
  [/\b(password|encrypt|decrypt|hash|jwt|secret|certificate)\b/, 'security'],
  [/\b(pdf|docx|xlsx|pptx|word|excel|powerpoint)\b/, 'office'],
  [/\b(csv|sql|spreadsheet|statistics)\b/, 'data'],
];

/** Functions added to a screen on top of its category's. */
const EXTRA: Record<string, FunctionId[]> = {
  // data
  'csv-grid': ['office'], 'data-compare': ['qa', 'backend'], 'data-generator': ['qa', 'backend', 'data'], 'json-compare': ['qa'], 'smart-json-diff': ['qa'],
  'yaml-xml': ['devops'], 'data-statistics': ['business'], 'csv-tools': ['office'], 'database-studio': ['backend', 'devops'],
  // developer
  cheatsheets: ['devops'], 'diff-tool': ['qa'], encoders: ['security'], 'git-helpers': ['devops'],
  'id-generators': ['qa'], 'regex-studio': ['qa', 'data'], 'semver-tools': ['devops'], 'timestamp-tools': ['data', 'devops'],
  // api
  'ui-recorder': ['frontend'],
  // devops
  'code-executor': ['backend'], 'devvy-connections': ['backend', 'data'], 'docker-ui': ['backend'], 'kafka-topic-viewer': ['backend', 'data'], 's3-visualizer': ['data'],
  // files
  'zip-tools': ['devops'], 'file-encryption': ['security'], 'batch-file-tools': ['design'], 'file-inspection': ['security', 'qa'], 'folder-analysis': ['devops'],
  // images
  'image-annotator': ['writing'], 'background-keyer': ['office'], 'image-markup': ['writing'], 'screenshot-beautifier': ['writing', 'frontend'],
  'image-compressor': ['frontend'], 'image-converter': ['frontend'], 'device-mockups': ['frontend'], 'image-compare-view': ['qa'],
  // media
  'subtitle-tools': ['writing'], recorders: ['writing'],
  // office
  'cloud-files': ['business'], 'excel-convert': ['data'], 'excel-tools': ['data', 'business'], 'excel-viewer': ['data', 'business'],
  'google-sheets': ['data', 'business'], 'mail-merge': ['business', 'writing'], 'office-inspector': ['security'], 'pdf-to-excel': ['data'],
  'powerpoint-convert': ['business'], 'powerpoint-tools': ['business'], 'powerpoint-viewer': ['business'], 'powerpoint-slides': ['business'],
  'sheet-vue': ['data', 'business'], 'word-convert': ['writing'], 'email-convert': ['writing', 'business'], 'contacts-calendar': ['business'], 'word-tools': ['writing'], 'word-viewer': ['writing'],
  'ebook-converter': ['writing'], 'epub-reader': ['writing'],
  // pdf
  'pdf-form-filler': ['business'], 'pdf-security': ['security'], 'pdf-form-data': ['data'], 'pdf-ocr-tools': ['data'], 'image-to-text': ['data'], 'pdf-workspace': ['business'],
  // security
  hashing: ['backend'], 'jwt-tools': ['backend', 'qa'], 'key-generators': ['devops', 'backend'],
  'photo-metadata': ['design'], 'ssl-cert-generator': ['devops'],
  // text
  'clean-replace': ['data'], 'text-extractors': ['data'], 'latex-studio': ['office'], 'line-tools': ['data', 'backend'],
  'lorem-ipsum': ['frontend', 'design'], 'markdown-visualizer': ['frontend', 'office'], 'mermaid-studio': ['backend'],
  // utilities
  'currency-tools': ['business'], 'everyday-money': ['business'], 'loans-interest': ['business'], 'percent-ratio': ['business', 'data'],
  'maths-tools': ['data'], 'dates-time': ['business'], codes: ['business'], 'repayment-calculator': ['business'], calculator: ['data'],
  'sound-generators': ['design'],
  // business
  'business-documents': ['office', 'writing'], 'marketing-calculators': ['writing'],
};

/** Screens whose functions are exactly these, ignoring the category and keyword defaults. */
const ONLY: Record<string, FunctionId[]> = {
  'csv-charts': ['data', 'business'],
  'code-compare': ['backend', 'frontend', 'qa'],
  'rest-api-tester': ['backend', 'frontend', 'qa'],
  'browser-tools': ['frontend', 'qa'],
  'css-units': ['frontend'],
  'web-code': ['frontend'],
  'code-playground': ['frontend'],
  'colour-picker': ['frontend', 'design'],
  'image-generators': ['frontend', 'design'],
  'key-events': ['frontend', 'qa'],
  'cron-studio': ['backend', 'devops'],
  'network-calc': ['network', 'devops', 'backend'],
  'link-calculators': ['network', 'devops'],
  'rf-link': ['network'],
  'packet-tools': ['network', 'devops', 'security'],
  'pcap-viewer': ['network', 'devops', 'security'],
  'network-test-results': ['network', 'devops', 'qa'],
  'network-simulators': ['network', 'devops', 'qa'],
  'network-diagnostics': ['network', 'devops'],
  'speed-test': ['network', 'devops', 'everyday'],
  'http-timing': ['network', 'backend', 'devops', 'qa'],
  'text-encryption': ['security', 'writing'],
  'background-images': ['design'],
  'pixel-art-editor': ['design'],
  'url-tools': ['frontend', 'backend'],
  'tool-builder': ['backend', 'frontend'],
};

const cache = new WeakMap<Tool, FunctionId[]>();

/** The functions a screen belongs to (never empty). */
export function functionsOf(tool: Tool): FunctionId[] {
  const hit = cache.get(tool);
  if (hit) return hit;
  let out: FunctionId[];
  if (ONLY[tool.id]) out = ONLY[tool.id];
  else {
    const words = `${tool.name} ${tool.id.replace(/-/g, ' ')}`.toLowerCase();
    const set = new Set<FunctionId>(BY_CATEGORY[tool.category] ?? []);
    for (const [re, f] of KEYWORDS) if (re.test(words)) set.add(f);
    for (const f of EXTRA[tool.id] ?? []) set.add(f);
    out = set.size ? ALL.filter((f) => set.has(f)) : ['everyday'];
  }
  cache.set(tool, out);
  return out;
}

export const functionDef = (id: string) => FUNCTIONS.find((f) => f.id === id);

/** Valid function ids from a stored list (unknown ones dropped). */
export const cleanFocus = (v: unknown): FunctionId[] => Array.isArray(v) ? ALL.filter((f) => v.includes(f)) : [];

/** Is a screen in the focus? An empty focus means all tools. A focus of several functions is their union. */
export const inFocus = (tool: Tool, focus: readonly string[]) => !focus.length || functionsOf(tool).some((f) => focus.includes(f));

/** "Data & analytics", "Data & analytics + QA & testing", or "3 focuses". */
export function focusLabel(focus: readonly string[]): string {
  if (focus.length > 2) return `${focus.length} focuses`;
  return focus.map((f) => functionDef(f)?.name ?? f).join(' + ');
}

/** For tests and the website: the raw override tables. */
export const FUNCTION_TABLES = { BY_CATEGORY, EXTRA, ONLY };
