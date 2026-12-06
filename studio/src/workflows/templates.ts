/** Ready-made workflows. All but the API one run without the backend. */
import { newWorkflow, uid, type Edge, type Graph, type Step, type Workflow } from './model';

const COL = 300, ROW = 150;
const at = (c: number, r = 0) => ({ x: c * COL, y: r * ROW });
const step = (id: string, kind: string, name: string, pos: { x: number; y: number }, settings: Record<string, any> = {}, inputs: Record<string, any> = {}, extra: Partial<Step> = {}): Step =>
  ({ id, kind, name, settings, inputs, position: pos, ...extra });
const tool = (id: string, mode: string, name: string, pos: { x: number; y: number }, opt: Record<string, any> = {}, inputs: Record<string, any> = {}) => step(id, 'tool', name, pos, { tool: mode, opt }, inputs);
const input = (id: string, name: string, pos: { x: number; y: number }, type: string, def: unknown = '', required = false) => step(id, 'input', name, pos, { type, label: name, default: def, required });
const output = (id: string, name: string, pos: { x: number; y: number }, save = 'none', filename = '') => step(id, 'output', name, pos, { save, filename });
const edge = (a: string, ap: string, b: string, bp: string): Edge => ({ id: uid('e_'), from: { step: a, port: ap }, to: { step: b, port: bp } });

const b64url = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
export const SAMPLE_JWT = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: '1234567890', name: 'Ada Lovelace', iat: 1767225600, exp: 4102444800 })}.c2lnbmF0dXJlLW5vdC1jaGVja2Vk`;

export interface Template {
  id: string;
  name: string;
  description: string;
  /** What it needs beyond the device. */
  needs?: string;
  build(): Graph & { concurrency?: number };
}

export const TEMPLATES: Template[] = [
  {
    id: 'csv-clean-json', name: 'Clean a CSV file and convert it to JSON',
    description: 'CSV file -> clean (trim, drop empty rows) -> remove duplicate rows -> JSON -> download.',
    build: () => ({
      steps: [
        input('csv', 'CSV file', at(0), 'file', '', true),
        tool('clean', 'csv-cleaner', 'Clean CSV', at(1)),
        tool('dedupe', 'csv-duplicates', 'Remove duplicate rows', at(2), { action: 'remove' }),
        tool('json', 'csv-to-json', 'CSV to JSON', at(3), { shape: 'objects', typed: true }),
        output('result', 'JSON file', at(4), 'download', 'clean.json'),
      ],
      edges: [edge('csv', 'value', 'clean', 'file'), edge('clean', 'output', 'dedupe', 'src'), edge('dedupe', 'output', 'json', 'src'), edge('json', 'output', 'result', 'value')],
      notes: [{ id: uid('n_'), text: 'Drop a CSV file in the run form. The cleaner trims cells and removes empty rows; the next step removes repeated rows.', position: { x: 0, y: -130 } }],
    }),
  },
  {
    id: 'api-to-csv', name: 'Fetch JSON from an API and save it as CSV',
    description: 'API request -> extract with JSONPath -> pick fields -> table -> CSV download.',
    needs: 'Network access (through the backend, or directly where the API allows it).',
    build: () => ({
      steps: [
        input('url', 'API URL', at(0), 'text', 'https://jsonplaceholder.typicode.com/users', true),
        input('path', 'JSONPath', at(0, 1), 'text', '$[*]'),
        step('fetch', 'http', 'Fetch', at(1), { method: 'GET', url: '{{inputs.url}}', headers: 'Accept: application/json', bodyType: 'none', auth: 'none', timeout: 30, follow: true, verifyTls: true, failOnStatus: true, assertions: 'status == 200' }, {}, { retry: { attempts: 3, delayMs: 1000, backoff: 2 } }),
        tool('extract', 'json-path', 'Extract with JSONPath', at(2), { lang: 'jsonpath', path: '{{inputs.path}}', show: 'value' }),
        step('pick', 'pick', 'Pick fields', at(3), { fields: 'id, name, email, address.city as city' }),
        step('table', 'to-table', 'Make table', at(4)),
        step('csv', 'stringify', 'Write CSV', at(5), { format: 'csv' }),
        output('preview', 'Table', at(5, 1)),
        output('result', 'CSV file', at(6), 'download', 'data.csv'),
      ],
      edges: [edge('fetch', 'body', 'extract', 'src'), edge('extract', 'output', 'pick', 'data'), edge('pick', 'output', 'table', 'data'), edge('table', 'output', 'csv', 'data'), edge('table', 'output', 'preview', 'value'), edge('csv', 'output', 'result', 'value')],
      notes: [{ id: uid('n_'), text: 'Change the fields in "Pick fields" to match your API. The request is retried up to 3 times.', position: { x: COL, y: -130 } }],
    }),
  },
  {
    id: 'markdown-pdf', name: 'Markdown to HTML to PDF',
    description: 'Markdown -> HTML page -> PDF document -> download.',
    build: () => ({
      steps: [
        input('markdown', 'Markdown', at(0), 'text', '# Release notes\n\n- Faster start\n- **New**: workflows\n\n| Area | Change |\n|---|---|\n| CSV | Cleaner |\n'),
        tool('html', 'markdown-to-html', 'Markdown to HTML', at(1), { full: true, gfm: true }),
        tool('pdf', 'html-to-pdf', 'HTML to PDF', at(2), { page: 'a4', margin: 15, filename: 'document.pdf' }),
        output('result', 'PDF', at(3), 'download', 'document.pdf'),
      ],
      edges: [edge('markdown', 'value', 'html', 'src'), edge('html', 'output', 'pdf', 'src'), edge('pdf', 'output', 'result', 'value')],
    }),
  },
  {
    id: 'images-zip', name: 'Resize and compress images into a ZIP',
    description: 'Images -> resize to fit 1600 px and re-encode as JPEG 80% -> ZIP -> download.',
    build: () => ({
      steps: [
        input('images', 'Images', at(0), 'files', '', true),
        tool('resize', 'batch-images', 'Resize and compress', at(1), { mode: 'fit', width: 1600, height: 1600, format: 'jpg', quality: 80 }),
        step('zip', 'zip', 'Make ZIP', at(2), { name: 'images.zip', level: '0' }),
        output('result', 'ZIP', at(3), 'download', 'images.zip'),
      ],
      edges: [edge('images', 'value', 'resize', 'files'), edge('resize', 'output', 'zip', 'files'), edge('zip', 'file', 'result', 'value')],
    }),
  },
  {
    id: 'jwt-expiry', name: 'Decode a JWT and check that it has not expired',
    description: 'JWT -> decode -> read the payload -> if exp is in the future, output the claims; otherwise stop with an error.',
    build: () => ({
      steps: [
        input('token', 'JWT', at(0), 'text', SAMPLE_JWT, true),
        tool('decode', 'jwt-decoder', 'Decode JWT', at(1)),
        step('payload', 'parse', 'Read payload', at(2), { format: 'json' }),
        step('check', 'if', 'Not expired?', at(3), { condition: 'value.exp == null || value.exp > now' }),
        output('claims', 'Claims', at(4)),
        step('expired', 'stop', 'Expired', at(4, 1), { message: 'The token expired at {{steps.payload.output.exp | iso}}.' }),
      ],
      edges: [edge('token', 'value', 'decode', 'src'), edge('decode', 'part2', 'payload', 'text'), edge('payload', 'output', 'check', 'value'), edge('check', 'true', 'claims', 'value'), edge('check', 'false', 'expired', 'value')],
      notes: [{ id: uid('n_'), text: 'now is the current time in seconds since 1970, the unit JWT exp uses.', position: { x: 3 * COL, y: -130 } }],
    }),
  },
  {
    id: 'emails-unique', name: 'Extract, de-duplicate and sort email addresses',
    description: 'Text -> extract email addresses -> remove duplicates (ignoring case) -> sort A to Z.',
    build: () => ({
      steps: [
        input('text', 'Text', at(0), 'text', 'Contact Ada <ada@example.com> or bob@example.org.\nCC: ADA@example.com, carol@example.net, bob@example.org'),
        tool('extract', 'extract-emails', 'Extract emails', at(1), { unique: false }),
        tool('dedupe', 'remove-duplicate-lines', 'Remove duplicates', at(2), { ci: true }),
        tool('sort', 'sort-lines', 'Sort', at(3), { order: 'az', ci: true }),
        output('result', 'Addresses', at(4)),
      ],
      edges: [edge('text', 'value', 'extract', 'src'), edge('extract', 'output', 'dedupe', 'src'), edge('dedupe', 'output', 'sort', 'src'), edge('sort', 'output', 'result', 'value')],
    }),
  },
  {
    id: 'json-typescript', name: 'Generate TypeScript types from JSON',
    description: 'JSON sample -> TypeScript interfaces -> download types.ts.',
    build: () => ({
      steps: [
        input('json', 'JSON sample', at(0), 'text', '{\n  "id": 7,\n  "name": "Ada",\n  "tags": ["admin"],\n  "address": { "city": "London", "zip": null }\n}', true),
        input('name', 'Root type name', at(0, 1), 'text', 'User'),
        tool('types', 'json-to-typescript', 'JSON to TypeScript', at(1), { lang: 'typescript', root: '{{inputs.name}}', style: 'interface', exported: true }),
        output('result', 'types.ts', at(2), 'download', 'types.ts'),
      ],
      edges: [edge('json', 'value', 'types', 'src'), edge('types', 'output', 'result', 'value')],
    }),
  },
  {
    id: 'hash-files', name: 'Hash a batch of files into a table',
    description: 'Files -> for each file: SHA-256 -> table of name, size and hash -> CSV download.',
    build: () => ({
      steps: [
        input('files', 'Files', at(0), 'files', '', true),
        step('each', 'foreach', 'For each file', at(1), { concurrency: 4, onItemError: 'stop' }, {}, {
          body: {
            steps: [
              input('item', 'File', at(0), 'any'),
              tool('hash', 'file-hash', 'Hash', at(1), { format: 'hex', set: 'common' }),
              step('row', 'value', 'Row', at(2), { type: 'json', value: '{"file": "{{inputs.item.name}}", "bytes": "{{inputs.item.size}}", "sha256": "{{steps.hash.output[\'SHA-256\']}}"}' }),
              output('result', 'Result', at(3)),
            ],
            edges: [edge('item', 'value', 'hash', 'file'), edge('row', 'value', 'result', 'value')],
          },
        }),
        step('table', 'to-table', 'Make table', at(2)),
        output('result', 'Hashes', at(3), 'download', 'hashes.csv'),
      ],
      edges: [edge('files', 'value', 'each', 'items'), edge('each', 'results', 'table', 'data'), edge('table', 'output', 'result', 'value')],
    }),
  },
  {
    id: 'csv-filter-sort', name: 'Filter and sort CSV rows',
    description: 'CSV text -> keep rows matching a condition -> sort -> CSV.',
    build: () => ({
      steps: [
        input('csv', 'CSV', at(0), 'text', 'name,department,salary\nAda,Engineering,98000\nBob,Sales,52000\nCarol,Engineering,61000\nDan,Support,43000', true),
        input('min', 'Minimum salary', at(0, 1), 'number', '50000'),
        step('rows', 'parse', 'Read CSV', at(1), { format: 'csv' }),
        step('keep', 'filter', 'Keep high salaries', at(2), { where: 'item.salary >= inputs.min' }),
        step('order', 'sort', 'Sort by salary', at(3), { by: '-salary', dir: 'asc' }),
        step('csv_out', 'stringify', 'Write CSV', at(4), { format: 'csv' }),
        output('result', 'CSV', at(5)),
      ],
      edges: [edge('csv', 'value', 'rows', 'text'), edge('rows', 'output', 'keep', 'data'), edge('keep', 'output', 'order', 'data'), edge('order', 'output', 'csv_out', 'data'), edge('csv_out', 'output', 'result', 'value')],
    }),
  },
];

export function fromTemplate(t: Template): Workflow {
  const g = t.build();
  return { ...newWorkflow(t.name), ...g, description: t.description, template: t.id, concurrency: g.concurrency ?? 4 };
}
