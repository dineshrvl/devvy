/**
 * Ready-made workflows. Most run without the backend. The API examples use public APIs that need no
 * key; Python, shell and SSH steps need the local engine (desktop app or VS Code); the AI examples
 * need a key in a secret variable (or Ollama).
 */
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

// Shared settings for the API, code and AI examples.
const GET = { method: 'GET', headers: 'Accept: application/json', bodyType: 'none', auth: 'none', timeout: 30, follow: true, verifyTls: true, failOnStatus: true };
const RETRY: Partial<Step> = { retry: { attempts: 3, delayMs: 1000, backoff: 2 } };
const PY = { named: '', python: '', cwd: '', parseJson: true, failOnExit: true, timeout: 60 };
const AI = { provider: 'anthropic', model: '', apiKey: '', system: '', json: false, maxTokens: 1024, timeout: 120 };

const COMBINE = `{
  "country": "{{steps.facts.body[0].name.common}}",
  "capital": "{{steps.facts.body[0].capital | first}}",
  "region": "{{steps.facts.body[0].region}}",
  "population": "{{steps.facts.body[0].population}}",
  "currency": "{{steps.facts.body[0].currencies | keys | first}}",
  "per_us_dollar": "{{steps.rates.body.rates[(steps.facts.body[0].currencies | keys | first)]}}",
  "rates_updated": "{{steps.rates.body.time_last_update_utc}}",
  "temperature_c": "{{steps.weather.body.current.temperature_2m}}",
  "wind_kmh": "{{steps.weather.body.current.wind_speed_10m}}"
}`;

const PY_STATS = `# input is the list of posts from the API request.
import csv, io, statistics
from collections import defaultdict

lengths = defaultdict(list)
for post in input:
    lengths[post["userId"]].append(len(post["body"]))

rows = [
    {"user": user, "posts": len(v), "avg_length": round(statistics.mean(v), 1), "longest": max(v)}
    for user, v in sorted(lengths.items())
]
print(f"{len(rows)} users, {sum(r['posts'] for r in rows)} posts")

buf = io.StringIO()
writer = csv.DictWriter(buf, fieldnames=["user", "posts", "avg_length", "longest"], lineterminator="\\n")
writer.writeheader()
writer.writerows(rows)
output = buf.getvalue()
`;

const JS_TIDY = `// input is the list of comments. Keep what the AI needs, on one line each.
return input.map((c) => ({ id: c.id, from: c.email, text: c.body.replace(/\\s+/g, ' ').trim() }));
`;

const PY_REPORT = `# input is the AI's labels; inputs["comments"] is the tidied list (a named input).
from collections import Counter

labels = {item["id"]: item for item in input}
rows = []
for c in inputs["comments"]:
    label = labels.get(c["id"], {})
    rows.append({"id": c["id"], "from": c["from"], "sentiment": label.get("sentiment", "unknown"), "topic": label.get("topic", "")})

counts = Counter(r["sentiment"] for r in rows)
output = {"total": len(rows), "sentiment": dict(counts), "rows": rows}
`;

const JS_DF = `// input is what "uptime && df -hP" printed. Find each disk and how full it is.
const lines = String(input).split('\\n').filter(Boolean);
const uptime = lines.find((l) => /load average/.test(l))?.trim() ?? '';
const disks = lines
  .filter((l) => /\\d+%/.test(l) && !/^Filesystem/.test(l))
  .map((l) => { const p = l.trim().split(/\\s+/); return { filesystem: p[0], size: p[1], used: p[2], avail: p[3], percent: parseInt(p[4], 10), mount: p.slice(5).join(' ') }; })
  .filter((d) => !/^(tmpfs|devtmpfs|overlay|udev)$/.test(d.filesystem));
const fullest = disks.reduce((a, d) => (d.percent > (a?.percent ?? -1) ? d : a), null) ?? { percent: 0, mount: '(none)', avail: '' };
console.log(\`\${disks.length} disks, fullest \${fullest.mount} at \${fullest.percent}%\`);
return { uptime, disks, fullest };
`;

const JS_ALERT = `const d = input.fullest;
return \`ALERT: \${d.mount} on \${inputs.host} is \${d.percent}% full (\${d.avail} free). \${input.uptime}\`;
`;

const JS_FINE = `return \`OK: every disk on \${inputs.host} is below \${inputs.limit}% (fullest: \${input.fullest.mount} at \${input.fullest.percent}%).\`;
`;

const JS_REPO = `// input is the API response: {status, headers, body}. Keep the fields that matter.
const r = input.body;
const days = Math.floor((Date.now() - Date.parse(r.pushed_at)) / 86400000);
return {
  repo: r.full_name,
  description: r.description ?? '',
  stars: r.stargazers_count,
  forks: r.forks_count,
  open_issues: r.open_issues_count,
  language: r.language ?? 'unknown',
  license: r.license?.spdx_id ?? 'none',
  archived: r.archived,
  last_push: r.pushed_at.slice(0, 10),
  days_since_push: days,
};
`;

const JS_REPO_STALE = `const r = input;
const why = r.archived ? 'it is archived' : \`nothing was pushed for \${r.days_since_push} days\`;
return \`Think twice: \${r.repo} looks inactive (\${why}). \${r.stars} stars, \${r.open_issues} open issues, licence \${r.license}.\`;
`;

const JS_REPO_ACTIVE = `const r = input;
return \`Looks healthy: \${r.repo} was updated \${r.days_since_push} days ago (\${r.last_push}). \${r.stars} stars, \${r.forks} forks, \${r.open_issues} open issues, \${r.language}, licence \${r.license}.\`;
`;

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
    id: 'api-repo-health', name: 'Check a GitHub project before you depend on it',
    description: 'Call the GitHub API for a repository -> expect a good answer -> keep the fields that matter -> check them -> say whether the project looks healthy or inactive. No key needed.',
    needs: 'Network access.',
    build: () => ({
      steps: [
        input('repo', 'Repository (owner/name)', at(0), 'text', 'microsoft/vscode', true),
        input('stale_days', 'Inactive after (days)', at(0, 1), 'number', '90'),
        step('fetch', 'http', 'Get the repository', at(1), { ...GET, url: 'https://api.github.com/repos/{{inputs.repo}}', headers: 'Accept: application/vnd.github+json', assertions: 'status == 200' }, {}, RETRY),
        step('valid', 'expect', 'Expect a repository', at(2), { checks: '# Stop here if the answer is not what we need\nvalue.status == 200\nvalue.body.full_name != null\nvalue.body.pushed_at != null', onFail: 'stop' }),
        step('facts', 'js', 'Keep the useful fields', at(3), { code: JS_REPO, timeout: 5 }),
        step('quality', 'expect', 'Good signs (report only)', at(4, 1), { checks: '# These only report: the run carries on\nvalue.license != "none"\nvalue.stars >= 100\nvalue.open_issues < 2000', onFail: 'continue' }),
        step('stale', 'if', 'Inactive?', at(4), { condition: 'value.archived || value.days_since_push > inputs.stale_days' }),
        step('warn', 'js', 'Inactive message', at(5), { code: JS_REPO_STALE, timeout: 5 }),
        output('warn_out', 'Verdict', at(6)),
        step('fine', 'js', 'Healthy message', at(5, 1), { code: JS_REPO_ACTIVE, timeout: 5 }),
        output('fine_out', 'Verdict', at(6, 1)),
        output('facts_out', 'Facts', at(5, 2)),
        output('checks_out', 'Checks', at(5, 3)),
      ],
      edges: [
        edge('fetch', 'response', 'valid', 'value'), edge('valid', 'value', 'facts', 'input'),
        edge('facts', 'output', 'stale', 'value'), edge('facts', 'output', 'quality', 'value'),
        edge('stale', 'true', 'warn', 'input'), edge('warn', 'output', 'warn_out', 'value'),
        edge('stale', 'false', 'fine', 'input'), edge('fine', 'output', 'fine_out', 'value'),
        edge('facts', 'output', 'facts_out', 'value'), edge('quality', 'results', 'checks_out', 'value'),
      ],
      notes: [{ id: uid('n_'), text: 'Change the repository when you run it, for example facebook/react. The two Expect steps check the data on the way: the first stops the run on a bad answer, the second only reports.', position: { x: COL, y: -130 } }],
    }),
  },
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
    needs: 'The HTML is printed by the backend when it runs; without it the PDF is drawn on this device, with each page as a picture.',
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
  // ---------- API examples ----------
  {
    id: 'api-weather', name: 'Fetch from one API: a weather forecast table',
    description: 'GET a public JSON API (Open-Meteo, no key) -> pick the daily fields -> table. Change the latitude and longitude for your city.',
    needs: 'Network access.',
    build: () => ({
      steps: [
        input('latitude', 'Latitude', at(0), 'number', '52.52'),
        input('longitude', 'Longitude', at(0, 1), 'number', '13.41'),
        step('forecast', 'http', 'Get forecast', at(1), { ...GET, url: 'https://api.open-meteo.com/v1/forecast', query: 'latitude={{inputs.latitude}}\nlongitude={{inputs.longitude}}\ndaily=temperature_2m_max,temperature_2m_min,precipitation_sum\ntimezone=auto', assertions: 'status == 200' }, {}, RETRY),
        step('days', 'map', 'One row per day', at(2), { template: '{"date": "{{item}}", "max_c": "{{steps.forecast.body.daily.temperature_2m_max[index]}}", "min_c": "{{steps.forecast.body.daily.temperature_2m_min[index]}}", "rain_mm": "{{steps.forecast.body.daily.precipitation_sum[index]}}"}' }, { data: '{{steps.forecast.body.daily.time}}' }),
        step('table', 'to-table', 'Make table', at(3)),
        output('result', 'Forecast', at(4)),
      ],
      edges: [edge('days', 'output', 'table', 'data'), edge('table', 'output', 'result', 'value')],
      notes: [{ id: uid('n_'), text: 'The API answers with one list per field (daily.time, daily.temperature_2m_max...). "One row per day" walks the dates and reads the other lists at the same index.', position: { x: COL, y: -130 } }],
    }),
  },
  {
    id: 'api-combine', name: 'Combine several APIs: weather, country facts and exchange rates',
    description: 'Three public APIs called at the same time (Open-Meteo weather, REST Countries, open.er-api.com rates; no keys) -> one combined record -> output.',
    needs: 'Network access.',
    build: () => ({
      steps: [
        input('country', 'Country', at(0), 'text', 'Japan', true),
        input('latitude', 'Latitude', at(0, 1), 'number', '35.68'),
        input('longitude', 'Longitude', at(0, 2), 'number', '139.69'),
        step('weather', 'http', 'Weather now', at(1, 0), { ...GET, url: 'https://api.open-meteo.com/v1/forecast', query: 'latitude={{inputs.latitude}}\nlongitude={{inputs.longitude}}\ncurrent=temperature_2m,wind_speed_10m' }, {}, RETRY),
        step('facts', 'http', 'Country facts', at(1, 1), { ...GET, url: 'https://restcountries.com/v3.1/name/{{inputs.country | urlencode}}', query: 'fields=name,capital,population,currencies,region' }, {}, RETRY),
        step('rates', 'http', 'Exchange rates', at(1, 2), { ...GET, url: 'https://open.er-api.com/v6/latest/USD' }, {}, RETRY),
        step('combine', 'value', 'Combine', at(2, 1), { type: 'json', value: COMBINE }),
        output('result', 'Summary', at(3, 1)),
      ],
      edges: [edge('combine', 'value', 'result', 'value')],
      notes: [{ id: uid('n_'), text: 'The three requests do not depend on each other, so they run in parallel. "Combine" reads all three with {{steps.<name>.body...}} templates.', position: { x: COL, y: -130 } }],
    }),
  },
  {
    id: 'api-python-csv', name: 'API -> Python -> CSV file',
    description: 'Fetch JSON (JSONPlaceholder posts) -> a Python step works out statistics per user with the csv and statistics modules -> download stats.csv and show it as a table.',
    needs: 'The desktop app or VS Code (the Python step runs on your computer).',
    build: () => ({
      steps: [
        step('posts', 'http', 'Get posts', at(0), { ...GET, url: 'https://jsonplaceholder.typicode.com/posts' }, {}, RETRY),
        step('stats', 'python', 'Stats per user', at(1), { ...PY, code: PY_STATS }),
        step('preview', 'parse', 'Read CSV', at(2, 1), { format: 'csv' }),
        output('file', 'stats.csv', at(2), 'download', 'stats.csv'),
        output('table', 'Table', at(3, 1)),
      ],
      edges: [edge('posts', 'body', 'stats', 'input'), edge('stats', 'output', 'file', 'value'), edge('stats', 'output', 'preview', 'text'), edge('preview', 'output', 'table', 'value')],
      notes: [{ id: uid('n_'), text: 'In a Python step, input is the upstream value. Set output = ... to pass a result on. Your own python3 is used, so pip packages such as pandas work too.', position: { x: COL, y: -130 } }],
    }),
  },
  {
    id: 'api-ai-summary', name: 'API -> AI summary of Hacker News',
    description: 'Top Hacker News stories (for each: fetch the story) -> an AI step summarises the themes -> text. Create a secret variable ANTHROPIC_API_KEY in your environment and turn on Use secret variables for this workflow, or switch the AI step to Ollama.',
    needs: 'Network access and an AI key (ANTHROPIC_API_KEY), or Ollama on this computer.',
    build: () => ({
      steps: [
        input('count', 'How many stories', at(0), 'number', '10'),
        step('top', 'http', 'Top stories', at(1), { ...GET, url: 'https://hacker-news.firebaseio.com/v0/topstories.json' }, {}, RETRY),
        step('each', 'foreach', 'For each story', at(2), { concurrency: 8, onItemError: 'skip' }, { items: '{{steps.top.body | slice:0,inputs.count}}' }, {
          body: {
            steps: [
              input('item', 'Story id', at(0), 'any'),
              step('story', 'http', 'Get story', at(1), { ...GET, url: 'https://hacker-news.firebaseio.com/v0/item/{{inputs.item}}.json' }, {}, RETRY),
              step('row', 'value', 'Keep fields', at(2), { type: 'json', value: '{"title": "{{steps.story.body.title}}", "score": "{{steps.story.body.score}}", "comments": "{{steps.story.body.descendants}}", "url": "{{steps.story.body.url}}"}' }),
              output('result', 'Result', at(3)),
            ],
            edges: [edge('row', 'value', 'result', 'value')],
          },
        }),
        step('summary', 'ai', 'Summarise', at(3), { ...AI, system: 'You are a concise tech news editor.', prompt: 'Here are the top Hacker News stories right now, as JSON:\n\n{{input}}\n\nSummarise the main themes in five short bullet points. Then name the one story most worth reading and say why in one sentence.' }),
        output('result', 'Summary', at(4)),
        output('stories', 'Stories', at(3, 1)),
      ],
      edges: [edge('each', 'results', 'summary', 'input'), edge('summary', 'output', 'result', 'value'), edge('each', 'results', 'stories', 'value')],
      notes: [{ id: uid('n_'), text: 'The AI step reads its key from the secret variable ANTHROPIC_API_KEY (Environments). Turn on Use secret variables in this workflow\'s settings. For a local model, set Provider to Ollama.', position: { x: 3 * COL, y: -130 } }],
    }),
  },
  {
    id: 'api-js-ai-python', name: 'API -> JavaScript -> AI -> Python',
    description: 'A longer chain with code between the steps: fetch comments -> JavaScript tidies them -> AI labels each one (as JSON) -> Python joins the labels back and counts them -> report.',
    needs: 'The desktop app or VS Code (Python step) and an AI key (ANTHROPIC_API_KEY) or Ollama.',
    build: () => ({
      steps: [
        input('post', 'Post number', at(0), 'number', '1'),
        step('comments', 'http', 'Get comments', at(1), { ...GET, url: 'https://jsonplaceholder.typicode.com/comments', query: 'postId={{inputs.post}}' }, {}, RETRY),
        step('tidy', 'js', 'Tidy (JavaScript)', at(2), { code: JS_TIDY, timeout: 5 }),
        step('label', 'ai', 'Label (AI)', at(3), { ...AI, json: true, prompt: 'Label each comment below with a sentiment (positive, neutral or negative) and a topic of three words or fewer. Reply with a JSON list of objects with the fields id, sentiment and topic.\n\n{{input}}' }),
        step('report', 'python', 'Report (Python)', at(4), { ...PY, code: PY_REPORT, named: 'comments = {{steps.tidy.output}}' }),
        output('result', 'Report', at(5)),
      ],
      edges: [edge('comments', 'body', 'tidy', 'input'), edge('tidy', 'output', 'label', 'input'), edge('label', 'output', 'report', 'input'), edge('report', 'output', 'result', 'value')],
      notes: [{ id: uid('n_'), text: 'Each code step takes the value on its Input port and passes its result on. The Python step also gets the tidied comments as a named input.', position: { x: 2 * COL, y: -130 } }],
    }),
  },
  {
    id: 'ssh-health', name: 'SSH health check: alert when a disk is nearly full',
    description: 'Run uptime && df -h on a server over SSH -> parse the disks -> if one is fuller than the limit, output an alert; otherwise all is well. Uses your ssh-agent or keys in ~/.ssh.',
    needs: 'The desktop app or VS Code, and SSH access to the server.',
    build: () => ({
      steps: [
        input('host', 'Server', at(0), 'text', '', true),
        input('user', 'User', at(0, 1), 'text', ''),
        input('limit', 'Alert above (%)', at(0, 2), 'number', '90'),
        step('check', 'ssh', 'uptime and df', at(1), { host: '{{inputs.host}}', port: 22, user: '{{inputs.user}}', auth: 'agent', knownHosts: 'accept-new', command: 'uptime && df -hP', parseJson: false, failOnExit: true, timeout: 30 }),
        step('parse', 'js', 'Parse', at(2), { code: JS_DF, timeout: 5 }),
        step('full', 'if', 'Disk too full?', at(3), { condition: 'value.fullest.percent > inputs.limit' }),
        step('alert', 'js', 'Alert message', at(4), { code: JS_ALERT, named: 'host = {{inputs.host}}', timeout: 5 }),
        output('alert_out', 'Alert', at(5)),
        step('fine', 'js', 'All good', at(4, 1), { code: JS_FINE, named: 'host = {{inputs.host}}\nlimit = {{inputs.limit}}', timeout: 5 }),
        output('ok_out', 'Status', at(5, 1)),
      ],
      edges: [edge('check', 'output', 'parse', 'input'), edge('parse', 'output', 'full', 'value'), edge('full', 'true', 'alert', 'input'), edge('alert', 'output', 'alert_out', 'value'), edge('full', 'false', 'fine', 'input'), edge('fine', 'output', 'ok_out', 'value')],
      notes: [{ id: uid('n_'), text: 'Sign-in uses your ssh-agent or keys in ~/.ssh. For a password or a key in a secret variable, change "Sign in with" on the SSH step.', position: { x: COL, y: -130 } }],
    }),
  },
];

export function fromTemplate(t: Template): Workflow {
  const g = t.build();
  return { ...newWorkflow(t.name), ...g, description: t.description, template: t.id, concurrency: g.concurrency ?? 4 };
}
