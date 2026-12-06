import type { OptionSpec, OptValues } from '~/core/types';

/** Languages Prettier formats here. Each maps to a parser and the plugins that parser needs. */
export type PrettierLang =
  | 'html' | 'vue' | 'css' | 'scss' | 'less' | 'javascript' | 'jsx' | 'typescript' | 'tsx'
  | 'json' | 'json5' | 'jsonc' | 'yaml' | 'markdown' | 'graphql';

export interface PrettierOptions {
  printWidth?: number;
  tabWidth?: number;
  useTabs?: boolean;
  singleQuote?: boolean;
  jsxSingleQuote?: boolean;
  semi?: boolean;
  trailingComma?: 'all' | 'es5' | 'none';
  bracketSpacing?: boolean;
  bracketSameLine?: boolean;
  arrowParens?: 'always' | 'avoid';
  quoteProps?: 'as-needed' | 'consistent' | 'preserve';
  proseWrap?: 'preserve' | 'always' | 'never';
  htmlWhitespaceSensitivity?: 'css' | 'strict' | 'ignore';
  singleAttributePerLine?: boolean;
  endOfLine?: 'lf' | 'crlf';
}

type Loader = () => Promise<any>;
const estree: Loader = () => import('prettier/plugins/estree');
const babel: Loader = () => import('prettier/plugins/babel');
const ts: Loader = () => import('prettier/plugins/typescript');
const postcss: Loader = () => import('prettier/plugins/postcss');
const html: Loader = () => import('prettier/plugins/html');
const yaml: Loader = () => import('prettier/plugins/yaml');
const markdown: Loader = () => import('prettier/plugins/markdown');
const graphql: Loader = () => import('prettier/plugins/graphql');

const LANGS: Record<PrettierLang, { parser: string; plugins: Loader[] }> = {
  // HTML embeds CSS and JavaScript, so those plugins are loaded too.
  html: { parser: 'html', plugins: [html, postcss, babel, estree] },
  vue: { parser: 'vue', plugins: [html, postcss, babel, ts, estree] },
  css: { parser: 'css', plugins: [postcss] },
  scss: { parser: 'scss', plugins: [postcss] },
  less: { parser: 'less', plugins: [postcss] },
  javascript: { parser: 'babel', plugins: [babel, estree] },
  jsx: { parser: 'babel', plugins: [babel, estree] },
  typescript: { parser: 'typescript', plugins: [ts, estree] },
  tsx: { parser: 'typescript', plugins: [ts, estree] },
  json: { parser: 'json', plugins: [babel, estree] },
  json5: { parser: 'json5', plugins: [babel, estree] },
  jsonc: { parser: 'jsonc', plugins: [babel, estree] },
  yaml: { parser: 'yaml', plugins: [yaml] },
  // Markdown formats fenced code too, where it knows the language.
  markdown: { parser: 'markdown', plugins: [markdown, postcss, babel, estree, yaml, html] },
  graphql: { parser: 'graphql', plugins: [graphql] },
};

const mod = (m: any) => m?.default ?? m;

/** Turn a Prettier parse error into one plain sentence plus its code frame. */
export function prettierError(e: unknown, what: string): Error {
  const err = e as { message?: string; loc?: { start?: { line: number; column: number } }; codeFrame?: string };
  const raw = String(err?.message ?? e);
  const first = raw.split('\n')[0].replace(/\s*\(\d+:\d+\)\s*$/, '');
  const at = err?.loc?.start ? ` Line ${err.loc.start.line}, column ${err.loc.start.column}.` : '';
  // eslint-disable-next-line no-control-regex
  const frame = (err?.codeFrame ?? raw.split('\n').slice(1).join('\n')).replace(/\u001b\[[0-9;]*m/g, '').trimEnd();
  return new Error(`This ${what} could not be parsed: ${first}.${at}${frame ? `\n\n${frame}` : ''}`);
}

/** Format source with Prettier (the standalone build, which runs on the device). */
export async function prettierFormat(src: string, lang: PrettierLang, o: PrettierOptions = {}): Promise<string> {
  const spec = LANGS[lang];
  const [prettier, ...plugins] = await Promise.all([import('prettier/standalone'), ...spec.plugins.map((p) => p())]);
  const opts: Record<string, unknown> = { parser: spec.parser, plugins: plugins.map(mod) };
  for (const [k, v] of Object.entries(o)) if (v !== undefined) opts[k] = v;
  if (lang === 'json' && o.trailingComma === undefined) opts.trailingComma = 'none';
  return mod(prettier).format(src, opts);
}

type Flag = 'quotes' | 'semi' | 'commas' | 'js' | 'prose' | 'html';

/** Option controls shared by every Prettier-backed mode. `flags` adds the ones that apply to the language. */
export function prettierOptionSpecs(flags: Flag[] = [], showIf?: (o: OptValues) => boolean): OptionSpec[] {
  const has = (f: Flag) => flags.includes(f);
  const s = (o: OptionSpec): OptionSpec => (showIf ? { ...o, showIf: o.showIf ? (v) => showIf(v) && o.showIf!(v) : showIf } : o);
  const out: OptionSpec[] = [
    { id: 'printWidth', label: 'Print width', kind: 'number', default: 80, min: 20, max: 400, step: 10, unit: 'chars', help: 'Lines are wrapped to fit this width where the syntax allows.' },
    { id: 'tabWidth', label: 'Tab width', kind: 'number', default: 2, min: 1, max: 8, step: 1, unit: 'spaces' },
    { id: 'useTabs', label: 'Indent with tabs', kind: 'toggle' },
  ];
  if (has('quotes')) out.push({ id: 'singleQuote', label: 'Single quotes', kind: 'toggle' });
  if (has('semi')) out.push({ id: 'semi', label: 'Semicolons', kind: 'toggle', default: true });
  if (has('commas')) out.push({ id: 'trailingComma', label: 'Trailing commas', kind: 'select', default: 'all', help: 'Whether to put a comma after the last item of a list that is spread over several lines.',
    choices: [{ value: 'all', label: 'Wherever possible' }, { value: 'es5', label: 'Where ES5 allows' }, { value: 'none', label: 'None' }] });
  if (has('js')) out.push(
    { id: 'bracketSpacing', label: 'Spaces inside { }', kind: 'toggle', default: true },
    { id: 'arrowParens', label: 'Parentheses around a single arrow parameter', kind: 'toggle', default: true },
    { id: 'quoteProps', label: 'Quote object keys', kind: 'select', default: 'as-needed',
      choices: [{ value: 'as-needed', label: 'Only where needed' }, { value: 'consistent', label: 'All, if any needs it' }, { value: 'preserve', label: 'As written' }] },
  );
  if (has('html')) out.push(
    { id: 'htmlWhitespaceSensitivity', label: 'Whitespace', kind: 'select', default: 'css',
      help: 'Whitespace around inline elements can show on the page. "Never significant" gives the tidiest output but may add or remove visible gaps.',
      choices: [{ value: 'css', label: 'Significant for inline elements' }, { value: 'strict', label: 'Always significant' }, { value: 'ignore', label: 'Never significant' }] },
    { id: 'bracketSameLine', label: 'Closing > on the last attribute line', kind: 'toggle' },
    { id: 'singleAttributePerLine', label: 'One attribute per line', kind: 'toggle' },
  );
  if (has('prose')) out.push({ id: 'proseWrap', label: 'Wrap prose', kind: 'select', default: 'preserve', help: 'Whether to re-break lines of ordinary text.',
    choices: [{ value: 'preserve', label: 'As written' }, { value: 'always', label: 'At the print width' }, { value: 'never', label: 'One line per paragraph' }] });
  return out.map(s);
}

/** Read the option values produced by `prettierOptionSpecs`. */
export function prettierOptionsFrom(opt: OptValues): PrettierOptions {
  const n = (v: unknown, d: number, lo: number, hi: number) => { const x = Number(v); return isFinite(x) && x > 0 ? Math.max(lo, Math.min(hi, Math.round(x))) : d; };
  const o: PrettierOptions = { printWidth: n(opt.printWidth, 80, 20, 1000), tabWidth: n(opt.tabWidth, 2, 1, 16), useTabs: !!opt.useTabs };
  if (opt.singleQuote !== undefined) o.singleQuote = !!opt.singleQuote;
  if (opt.jsxSingleQuote !== undefined) o.jsxSingleQuote = !!opt.jsxSingleQuote;
  if (opt.semi !== undefined) o.semi = !!opt.semi;
  if (opt.trailingComma !== undefined) o.trailingComma = opt.trailingComma;
  if (opt.bracketSpacing !== undefined) o.bracketSpacing = !!opt.bracketSpacing;
  if (opt.arrowParens !== undefined) o.arrowParens = opt.arrowParens ? 'always' : 'avoid';
  if (opt.quoteProps !== undefined) o.quoteProps = opt.quoteProps;
  if (opt.htmlWhitespaceSensitivity !== undefined) o.htmlWhitespaceSensitivity = opt.htmlWhitespaceSensitivity;
  if (opt.bracketSameLine !== undefined) o.bracketSameLine = !!opt.bracketSameLine;
  if (opt.singleAttributePerLine !== undefined) o.singleAttributePerLine = !!opt.singleAttributePerLine;
  if (opt.proseWrap !== undefined) o.proseWrap = opt.proseWrap;
  return o;
}

/** Byte sizes before and after, with gzip sizes, as rows for a kv output. */
export async function sizeRows(before: string, after: string): Promise<{ label: string; value: string; hint?: string }[]> {
  const { formatBytes } = await import('~/lib/util');
  const enc = new TextEncoder();
  const a = enc.encode(before), b = enc.encode(after);
  const pct = (x: number, y: number) => (x ? `${(100 * (x - y) / x).toFixed(1)}%` : '0%');
  const rows = [
    { label: 'Saved', value: pct(a.length, b.length), hint: `${formatBytes(Math.max(0, a.length - b.length))} smaller` },
    { label: 'Before', value: formatBytes(a.length), hint: `${a.length.toLocaleString('en-US')} bytes` },
    { label: 'After', value: formatBytes(b.length), hint: `${b.length.toLocaleString('en-US')} bytes` },
  ];
  try {
    const { gzipSync } = await import('fflate');
    const ga = gzipSync(a, { level: 9 }).length, gb = gzipSync(b, { level: 9 }).length;
    rows.push(
      { label: 'Before, gzipped', value: formatBytes(ga), hint: `${ga.toLocaleString('en-US')} bytes` },
      { label: 'After, gzipped', value: formatBytes(gb), hint: `${gb.toLocaleString('en-US')} bytes, ${pct(ga, gb)} saved over the wire` },
    );
  } catch { /* gzip figures are optional */ }
  return rows;
}
