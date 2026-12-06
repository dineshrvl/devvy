import { defineTool, Idle, type OptionSpec, type Output } from '~/core/types';
import { toCsv } from '~/lib/util';

type F = typeof import('@faker-js/faker/locale/en')['faker'];
type Gen = (f: F, i: number, arg?: string) => unknown;

/** Field types by name. Each returns a value for one row. `arg` is the text in brackets, e.g. int(1,100). */
export const TYPES: Record<string, { about: string; gen: Gen }> = {
  id: { about: 'Row number starting at 1', gen: (_f, i) => i + 1 },
  uuid: { about: 'UUID v4', gen: (f) => f.string.uuid() },
  firstName: { about: 'First name', gen: (f) => f.person.firstName() },
  lastName: { about: 'Last name', gen: (f) => f.person.lastName() },
  fullName: { about: 'Full name', gen: (f) => f.person.fullName() },
  username: { about: 'User name', gen: (f) => f.internet.username() },
  email: { about: 'Email address at example domains', gen: (f) => f.internet.email({ provider: f.helpers.arrayElement(['example.com', 'example.org', 'example.net']) }).toLowerCase() },
  phone: { about: 'Phone number', gen: (f) => f.phone.number() },
  jobTitle: { about: 'Job title', gen: (f) => f.person.jobTitle() },
  company: { about: 'Company name', gen: (f) => f.company.name() },
  avatar: { about: 'Avatar image URL', gen: (f) => f.image.avatar() },
  password: { about: 'Random password', gen: (f) => f.internet.password({ length: 14 }) },
  street: { about: 'Street address', gen: (f) => f.location.streetAddress() },
  city: { about: 'City', gen: (f) => f.location.city() },
  state: { about: 'State or region', gen: (f) => f.location.state() },
  zip: { about: 'Postal code', gen: (f) => f.location.zipCode() },
  country: { about: 'Country name', gen: (f) => f.location.country() },
  countryCode: { about: 'Two-letter country code', gen: (f) => f.location.countryCode() },
  latitude: { about: 'Latitude', gen: (f) => f.location.latitude() },
  longitude: { about: 'Longitude', gen: (f) => f.location.longitude() },
  int: { about: 'Whole number: int(min,max)', gen: (f, _i, a) => { const [min, max] = range(a, 0, 1000); return f.number.int({ min, max }); } },
  float: { about: 'Decimal number: float(min,max)', gen: (f, _i, a) => { const [min, max] = range(a, 0, 100); return f.number.float({ min, max, fractionDigits: 2 }); } },
  price: { about: 'Price with 2 decimals: price(min,max)', gen: (f, _i, a) => { const [min, max] = range(a, 1, 500); return Number(f.commerce.price({ min, max })); } },
  boolean: { about: 'true or false', gen: (f) => f.datatype.boolean() },
  date: { about: 'Date in the last year (YYYY-MM-DD)', gen: (f) => f.date.past().toISOString().slice(0, 10) },
  datetime: { about: 'Date and time in the last year (ISO 8601)', gen: (f) => f.date.past().toISOString() },
  futureDate: { about: 'Date in the next year', gen: (f) => f.date.future().toISOString().slice(0, 10) },
  birthdate: { about: 'Date of birth of an adult', gen: (f) => f.date.birthdate({ mode: 'age', min: 18, max: 80 }).toISOString().slice(0, 10) },
  timestamp: { about: 'Unix time in seconds', gen: (f) => Math.floor(f.date.past().getTime() / 1000) },
  word: { about: 'One word', gen: (f) => f.lorem.word() },
  words: { about: 'A few words: words(count)', gen: (f, _i, a) => f.lorem.words(range(a, 3, 3)[0]) },
  sentence: { about: 'A sentence', gen: (f) => f.lorem.sentence() },
  paragraph: { about: 'A paragraph', gen: (f) => f.lorem.paragraph() },
  slug: { about: 'URL slug', gen: (f) => f.lorem.slug() },
  product: { about: 'Product name', gen: (f) => f.commerce.productName() },
  department: { about: 'Shop department', gen: (f) => f.commerce.department() },
  sku: { about: 'Stock code', gen: (f) => f.string.alphanumeric({ length: 8, casing: 'upper' }) },
  currency: { about: 'Currency code', gen: (f) => f.finance.currencyCode() },
  iban: { about: 'IBAN (made up)', gen: (f) => f.finance.iban() },
  url: { about: 'Web address', gen: (f) => f.internet.url() },
  domain: { about: 'Domain name', gen: (f) => f.internet.domainName() },
  ipv4: { about: 'IPv4 address', gen: (f) => f.internet.ipv4() },
  ipv6: { about: 'IPv6 address', gen: (f) => f.internet.ipv6() },
  mac: { about: 'MAC address', gen: (f) => f.internet.mac() },
  userAgent: { about: 'Browser user agent', gen: (f) => f.internet.userAgent() },
  color: { about: 'Hex colour', gen: (f) => f.color.rgb() },
  fileName: { about: 'File name', gen: (f) => f.system.fileName() },
  commitSha: { about: 'Git commit hash', gen: (f) => f.git.commitSha() },
  oneOf: { about: 'One of a list: oneOf(a|b|c)', gen: (f, _i, a) => f.helpers.arrayElement((a ?? 'a|b|c').split('|').map((s) => s.trim())) },
  constant: { about: 'The same text in every row: constant(text)', gen: (_f, _i, a) => a ?? '' },
  null: { about: 'Always null', gen: () => null },
};
const range = (a: string | undefined, dMin: number, dMax: number): [number, number] => {
  if (!a?.trim()) return [dMin, dMax];
  const p = a.split(',').map((s) => Number(s.trim()));
  if (p.some((x) => !isFinite(x))) throw new Error(`"(${a})" should be numbers, for example (1,100).`);
  return p.length === 1 ? [p[0], p[0]] : [Math.min(p[0], p[1]), Math.max(p[0], p[1])];
};
const LOOKUP = new Map(Object.keys(TYPES).map((k) => [k.toLowerCase(), k]));
const ALIAS: Record<string, string> = { name: 'fullName', first_name: 'firstName', last_name: 'lastName', firstname: 'firstName', lastname: 'lastName', number: 'int', integer: 'int', bool: 'boolean', string: 'word', text: 'sentence', address: 'street', postcode: 'zip', zipcode: 'zip', ip: 'ipv4', job: 'jobTitle', enum: 'oneOf', guid: 'uuid', decimal: 'float', created_at: 'datetime', website: 'url' };

export interface Field { name: string; type: string; arg?: string }
function resolveType(spec: string, where: string): { type: string; arg?: string } {
  const m = spec.trim().match(/^([A-Za-z_0-9]+)\s*(?:\((.*)\))?$/);
  const key = m && (LOOKUP.get(m[1].toLowerCase()) ?? ALIAS[m[1].toLowerCase()]);
  if (!m || !key) throw new Error(`Unknown type "${spec.trim()}"${where}. See the Types tab for the list.`);
  return { type: key, arg: m[2] };
}

/** "name: type" per line (also "name,type"). A line with only a name guesses the type from the name. */
export function parseFields(src: string): Field[] {
  const out: Field[] = [];
  for (const line of src.split('\n')) {
    const l = line.trim();
    if (!l || l.startsWith('#') || l.startsWith('//')) continue;
    const m = l.match(/^([^:,=\s]+)\s*(?:[:=,]\s*(.+))?$/);
    if (!m) throw new Error(`This line is not "name: type": ${l}`);
    const name = m[1];
    if (m[2]) out.push({ name, ...resolveType(m[2], ` for "${name}"`) });
    else { const g = LOOKUP.get(name.toLowerCase()) ?? ALIAS[name.toLowerCase()]; out.push({ name, type: g ?? 'word' }); }
  }
  if (!out.length) throw new Idle('List the fields to generate');
  return out;
}

async function fakerFor(seed?: number): Promise<F> {
  const { faker } = await import('@faker-js/faker/locale/en');
  if (seed !== undefined && isFinite(seed) && seed !== 0) { faker.seed(seed); faker.setDefaultRefDate('2025-01-01T00:00:00.000Z'); }
  else { faker.seed(); faker.setDefaultRefDate(new Date()); }
  return faker;
}

export async function generateRows(fields: Field[], rows: number, seed?: number): Promise<Record<string, unknown>[]> {
  const f = await fakerFor(seed);
  return Array.from({ length: rows }, (_, i) => Object.fromEntries(fields.map((fl) => [fl.name, TYPES[fl.type].gen(f, i, fl.arg)])));
}

export interface TemplateOptions {
  /** Old behaviour: a string that is exactly a type name ("email", "name", "int(1,9)") is replaced even without the @ sign. Off by default. */
  bareTypes?: boolean;
  /** Collects the @placeholders that name no known type and were therefore kept as text. */
  unknown?: Set<string>;
}
const PLACEHOLDER = /^@([A-Za-z_][A-Za-z_0-9]*)\s*(?:\((.*)\))?$/;
const BARE = /^([A-Za-z_0-9]+)\s*(?:\((.*)\))?$/;
const typeKey = (name: string) => LOOKUP.get(name.toLowerCase()) ?? ALIAS[name.toLowerCase()];

/**
 * Fill a JSON template. A string value that is a placeholder, "@type" or "@type(arguments)", is replaced with generated data;
 * every other string is kept exactly as written. "@@text" gives the literal text "@text". Arrays repeat their first item
 * (["@type", count] sets how many).
 */
export async function fillTemplate(template: unknown, rows: number, seed?: number, o: TemplateOptions = {}): Promise<unknown[]> {
  const f = await fakerFor(seed);
  const fill = (v: unknown, i: number): unknown => {
    if (typeof v === 'string') {
      const t = v.trim();
      if (t.startsWith('@@')) return t.slice(1);
      const m = PLACEHOLDER.exec(t) ?? (o.bareTypes ? BARE.exec(t) : null);
      if (!m) return v;
      const key = typeKey(m[1]);
      if (key) return TYPES[key].gen(f, i, m[2]);
      if (t.startsWith('@')) o.unknown?.add(t);
      return v;
    }
    if (Array.isArray(v)) {
      if (!v.length) return [];
      const n = v.length === 2 && typeof v[1] === 'number' ? Math.max(0, Math.min(100, Math.floor(v[1]))) : f.number.int({ min: 1, max: 3 });
      return Array.from({ length: n }, (_, j) => fill(v[0], j));
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, i)]));
    return v;
  };
  return Array.from({ length: rows }, (_, i) => fill(template, i));
}

const sqlValue = (v: unknown) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : `'${String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/'/g, "''")}'`;
export function toSql(table: string, rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]), t = table.replace(/[^A-Za-z0-9_]/g, '_') || 'data';
  const type = (v: unknown) => typeof v === 'number' ? (Number.isInteger(v) ? 'INTEGER' : 'NUMERIC(12,2)') : typeof v === 'boolean' ? 'BOOLEAN' : /^\d{4}-\d\d-\d\dT/.test(String(v)) ? 'TIMESTAMP' : /^\d{4}-\d\d-\d\d$/.test(String(v)) ? 'DATE' : 'TEXT';
  return `CREATE TABLE ${t} (\n${cols.map((c) => `  ${c} ${type(rows[0][c])}`).join(',\n')}\n);\n\nINSERT INTO ${t} (${cols.join(', ')}) VALUES\n${rows.map((r) => `  (${cols.map((c) => sqlValue(r[c])).join(', ')})`).join(',\n')};\n`;
}
export function toTypeScript(name: string, rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const T = name.replace(/[^A-Za-z0-9]+(.)?/g, (_m, c) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toUpperCase()).replace(/s$/, '') || 'Row';
  const ty = (v: unknown) => v === null ? 'null' : Array.isArray(v) ? 'unknown[]' : typeof v;
  return `export interface ${T} {\n${Object.entries(rows[0]).map(([k, v]) => `  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${ty(v)};`).join('\n')}\n}\n\nexport const ${T[0].toLowerCase()}${T.slice(1)}s: ${T}[] = ${JSON.stringify(rows, null, 2)};\n`;
}
const flat = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : (v as string | number));
export function rowsToCsv(rows: Record<string, unknown>[], delimiter = ',', header = true): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const csv = toCsv(cols, rows.map((r) => cols.map((c) => flat(r[c]) as string | number)));
  const lines = header ? csv : csv.slice(csv.indexOf('\n') + 1);
  if (delimiter === ',') return lines;
  // Re-encode for other delimiters.
  const esc = (v: string | number) => { const s = String(v); return s.includes(delimiter) || /["\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [...(header ? [cols] : []), ...rows.map((r) => cols.map((c) => flat(r[c])))].map((r) => r.map(esc).join(delimiter)).join('\n');
}

export const PRESETS: Record<string, { name: string; fields: string }> = {
  users: { name: 'Users', fields: 'id: id\nfirst_name: firstName\nlast_name: lastName\nemail: email\nusername: username\nrole: oneOf(admin|editor|viewer)\nactive: boolean\ncreated_at: datetime' },
  orders: { name: 'Orders', fields: 'order_id: uuid\ncustomer: fullName\nemail: email\nproduct: product\nquantity: int(1,5)\nunit_price: price(5,300)\ncurrency: oneOf(USD|EUR|GBP)\nstatus: oneOf(pending|paid|shipped|delivered|refunded)\nordered_at: datetime' },
  products: { name: 'Products', fields: 'sku: sku\nname: product\ndepartment: department\nprice: price(2,900)\nstock: int(0,500)\nrating: float(1,5)\ncolor: color\navailable: boolean' },
  companies: { name: 'Companies', fields: 'id: id\nname: company\ndomain: domain\ncity: city\ncountry: country\nemployees: int(5,20000)\nfounded: int(1950,2024)' },
  posts: { name: 'Blog posts', fields: 'id: id\ntitle: sentence\nslug: slug\nauthor: fullName\nbody: paragraph\nviews: int(0,50000)\npublished: boolean\npublished_at: date' },
  addresses: { name: 'Addresses', fields: 'id: id\nname: fullName\nstreet: street\ncity: city\nstate: state\nzip: zip\ncountry_code: countryCode\nlatitude: latitude\nlongitude: longitude' },
  transactions: { name: 'Transactions', fields: 'id: uuid\naccount: iban\namount: float(-2000,5000)\ncurrency: currency\ndescription: words(3)\nbooked_at: datetime' },
  logs: { name: 'Access logs', fields: 'timestamp: datetime\nip: ipv4\nmethod: oneOf(GET|GET|GET|POST|PUT|DELETE)\npath: slug\nstatus: oneOf(200|200|200|201|301|404|500)\nduration_ms: int(2,1800)\nuser_agent: userAgent' },
};

const rowsOpt = (def = 10): OptionSpec => ({ id: 'rows', label: 'Rows', kind: 'number', default: def, min: 1, max: 10000, step: 1 });
const seedOpt: OptionSpec = { id: 'seed', label: 'Seed', kind: 'number', default: 0, min: 0, step: 1, help: '0 gives new data on every run. Any other number repeats the same data.' };
const nRows = (v: unknown) => Math.max(1, Math.min(10000, Math.floor(Number(v) || 10)));
const typesTable = (): Output => ({ kind: 'table', filename: 'mock-types.csv', columns: ['Type', 'Produces'], rows: Object.entries(TYPES).map(([k, v]) => [k, v.about]) });
/** The same list for the JSON template mode, where a type is written with an @ sign. */
const placeholderTable = (): Output => ({ kind: 'table', filename: 'mock-types.csv', columns: ['Placeholder', 'Produces'], rows: Object.entries(TYPES).map(([k, v]) => [`@${k}`, v.about.replace(/: ([A-Za-z]+\()/, ': @$1')]) });
const FIELD_SAMPLE = 'id: id\nname: fullName\nemail: email\nage: int(18,80)\ncity: city\nplan: oneOf(free|pro|team)\nsigned_up: date';
const JSON_SAMPLE = JSON.stringify({ id: '@uuid', name: '@fullName', email: '@email', age: '@int(18,80)', address: { street: '@street', city: '@city', country: '@countryCode' }, tags: ['@word', 3], orders: [{ product: '@product', total: '@price(5,200)' }], source: 'import', type: 'user', active: '@boolean' }, null, 2);

export default defineTool({
  id: 'mock-data', name: 'Mock Data', category: 'developer', icon: 'Database',
  description: 'Realistic made-up records as JSON, CSV, SQL or TypeScript.',
  keywords: ['fake data', 'faker', 'test data', 'seed data', 'dummy data', 'fixtures'],
  modes: [
    { id: 'mock-data-generator', name: 'Ready-made sets',
      help: {
        summary: 'Generates realistic-looking but made-up records (users, orders, products and more) for testing, demos and filling a development database. Pick a ready-made data set and get it as JSON, CSV, SQL, TypeScript or JSON Lines.',
        steps: [
          'Choose a data set and a format.',
          'Set the number of rows, up to 10,000.',
          'To add columns, write one per line under Extra fields as name: type, for example "notes: sentence". The Types tab lists every type.',
          'Copy or download the Data tab. Press Cmd/Ctrl+Enter for fresh data.',
        ],
        notes: [
          'All values are invented. Names and addresses are English-style, emails use example.com, example.org and example.net, and IBANs and phone numbers are not real.',
          'Each field is generated on its own, so values in one row do not agree with each other: the email does not match the name, and the city does not match the postal code.',
          'Set a Seed other than 0 to get exactly the same data every time, for repeatable tests.',
          'SQL output is a simple CREATE TABLE with one multi-row INSERT in generic SQL. Column types are guessed from the first row; adjust them for your database.',
        ],
      },
      description: 'Pick a data set and a format. Press Cmd/Ctrl+Enter for new data.', keywords: ['fake users', 'fake orders', 'sample data', 'sql insert', 'typescript fixtures'],
      options: [
        { id: 'preset', label: 'Data set', kind: 'select', default: 'users', choices: Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.name })) },
        { id: 'format', label: 'Format', kind: 'select', default: 'json', choices: [{ value: 'json', label: 'JSON' }, { value: 'csv', label: 'CSV' }, { value: 'sql', label: 'SQL inserts' }, { value: 'ts', label: 'TypeScript' }, { value: 'ndjson', label: 'JSON Lines' }] },
        rowsOpt(), seedOpt,
        { id: 'fields', label: 'Extra fields (name: type per line)', kind: 'text', multiline: true, placeholder: 'notes: sentence' },
      ],
      run: async ({ opt }) => {
        const p = PRESETS[opt.preset] ?? PRESETS.users;
        const fields = parseFields(`${p.fields}\n${opt.fields ?? ''}`);
        const rows = await generateRows(fields, nRows(opt.rows), Number(opt.seed));
        const main: Output = opt.format === 'csv' ? { kind: 'code', language: 'csv', value: rowsToCsv(rows), filename: `${opt.preset}.csv` }
          : opt.format === 'sql' ? { kind: 'code', language: 'sql', value: toSql(opt.preset, rows), filename: `${opt.preset}.sql` }
          : opt.format === 'ts' ? { kind: 'code', language: 'typescript', value: toTypeScript(opt.preset, rows), filename: `${opt.preset}.ts` }
          : opt.format === 'ndjson' ? { kind: 'code', language: 'json', value: rows.map((r) => JSON.stringify(r)).join('\n'), filename: `${opt.preset}.jsonl` }
          : { kind: 'code', language: 'json', value: JSON.stringify(rows, null, 2), filename: `${opt.preset}.json` };
        const cols = Object.keys(rows[0]);
        return { kind: 'multi', parts: [
          { title: 'Data', output: main },
          { title: 'Table', output: { kind: 'table', filename: `${opt.preset}.csv`, columns: cols, rows: rows.map((r) => cols.map((c) => flat(r[c]) as string | number)) } },
          { title: 'Fields', output: { kind: 'code', value: fields.map((f) => `${f.name}: ${f.type}${f.arg !== undefined ? `(${f.arg})` : ''}`).join('\n') } },
          { title: 'Types', output: typesTable() },
        ] };
      } },
    { id: 'mock-json', name: 'JSON from a template',
      help: {
        summary: 'Generates made-up JSON in exactly the shape you need. You write one example object as a template, and every placeholder in it (an @ sign followed by a data type, such as "@email" or "@int(18,80)") is replaced with a generated value. Everything else is kept exactly as written. Use it to mock an API response.',
        steps: [
          'Write the template as JSON. Where a value should be generated, write @ and a type name as the whole string: {"name": "@fullName", "age": "@int(18,80)"}.',
          'For a list, write an array with one example item. ["@word", 3] gives exactly 3 items; without a number you get 1 to 3.',
          'Set how many records to make and how to wrap them.',
          'The Types tab lists every type name and what it produces.',
        ],
        example: { input: '{ "id": "@uuid", "plan": "@oneOf(free|pro)", "type": "name", "tags": ["@word", 2] }', output: '[\n  {\n    "id": "0b8f2c1e-6d0a-4f5e-9a3b-7c2d1e4f5a6b",\n    "plan": "pro",\n    "type": "name",\n    "tags": [\n      "alias",\n      "vero"\n    ]\n  }\n]', note: 'Generated values are random, so yours will differ. "name" has no @ sign, so it is kept as text.' },
        notes: [
          'Only a string that is a placeholder and nothing else is replaced: "@email" is, "name", "date", "url" and "Contact: @email" are not. Plain strings, numbers, true, false and null are copied as they are.',
          'The @ sign is used so that placeholders do not clash with {{variables}}. To get text that itself starts with @, double it: "@@ada" gives "@ada".',
          'An @word that is not a known type, such as "@ada", is kept as text and listed in a Not replaced tab so that a mistyped type name is noticed.',
          '"Also replace bare type names" brings back the older behaviour, where a string that is exactly a type name is replaced without the @ sign. With it on, ordinary values such as "name", "text", "date", "color" and "url" are replaced too, so leave it off unless a template was written for that behaviour.',
          'A list can have at most 100 items.',
          'All values are invented. Names and addresses are English-style, emails use example.com, example.org and example.net, and IBANs and phone numbers are not real.',
          'Set a Seed other than 0 to get the same data every time.',
        ],
      },
      description: 'Write the shape you need. "@type" strings are replaced with generated data; ["@type", 3] makes a list of 3. Other strings are kept as written.', keywords: ['fake json', 'json generator', 'json schema', 'api mock'],
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'Template', sample: JSON_SAMPLE }],
      options: [rowsOpt(5), seedOpt,
        { id: 'wrap', label: 'Wrap in', kind: 'select', default: 'array', help: 'Array: a plain list. { data, total }: the list inside an object, as many APIs return it. JSON Lines: one record per line.', choices: [{ value: 'array', label: 'Array' }, { value: 'data', label: '{ data, total }' }, { value: 'ndjson', label: 'JSON Lines' }] },
        { id: 'minify', label: 'Minify', kind: 'toggle' },
        { id: 'bare', label: 'Also replace bare type names (older templates)', kind: 'toggle', default: false, help: 'Off: only "@type" placeholders are replaced. On: a string that is exactly a type name, such as "email" or "int(1,9)", is replaced too. This also replaces ordinary values such as "name", "date" and "url".' }],
      run: async ({ input, opt }) => {
        if (!input.src?.trim()) throw new Idle();
        let tpl: unknown;
        try { tpl = JSON.parse(input.src); } catch (e) { throw new Error(`The template is not valid JSON: ${(e as Error).message}`); }
        const unknown = new Set<string>();
        const list = await fillTemplate(tpl, nRows(opt.rows), Number(opt.seed), { bareTypes: !!opt.bare, unknown });
        const ind = opt.minify ? undefined : 2;
        const value = opt.wrap === 'ndjson' ? list.map((r) => JSON.stringify(r)).join('\n') : JSON.stringify(opt.wrap === 'data' ? { data: list, total: list.length } : list, null, ind);
        return { kind: 'multi', parts: [{ title: 'JSON', output: { kind: 'code', language: 'json', value, filename: opt.wrap === 'ndjson' ? 'mock.jsonl' : 'mock.json' } },
          ...(unknown.size ? [{ title: `Not replaced (${unknown.size})`, output: { kind: 'kv' as const, rows: [...unknown].map((u) => ({ label: u, value: 'Kept as text', hint: 'This is not a known type. See the Types tab, or write @@ at the start if the text should begin with @.' })) } }] : []),
          { title: 'Types', output: placeholderTable() }] };
      } },
    { id: 'mock-csv', name: 'CSV from columns',
      help: {
        summary: 'Generates a CSV file of made-up data from a list of columns you define. Use it to test a spreadsheet import, a data pipeline or a table view.',
        steps: [
          'Write one column per line as name: type, for example "age: int(18,80)" or "plan: oneOf(free|pro|team)".',
          'Set the number of rows (up to 10,000) and the delimiter.',
          'Download the CSV. The Types tab lists every type.',
        ],
        example: { input: 'id: id\nplan: oneOf(free|pro)\nage: int(18,80)', output: 'id,plan,age\n1,pro,42\n2,free,67', note: 'With 2 rows. Values are random, so yours will differ.' },
        notes: [
          'A line with only a name guesses the type from the name (email, city, phone and so on) and falls back to a random word.',
          'Lines starting with # or // are ignored.',
          'All values are invented. Names and addresses are English-style, emails use example.com, example.org and example.net, and IBANs and phone numbers are not real.',
          'Each field is generated on its own, so values in one row do not agree with each other: the email does not match the name, and the city does not match the postal code.',
          'Set a Seed other than 0 to get the same data every time.',
        ],
      },
      description: 'One column per line as "name: type". Open the Types tab for every type.', keywords: ['fake csv', 'csv generator', 'spreadsheet test data'],
      inputs: [{ id: 'src', kind: 'code', label: 'Columns', sample: FIELD_SAMPLE }],
      options: [rowsOpt(25), seedOpt,
        { id: 'delimiter', label: 'Delimiter', kind: 'select', default: ',', choices: [{ value: ',', label: 'Comma' }, { value: ';', label: 'Semicolon' }, { value: '\t', label: 'Tab' }, { value: '|', label: 'Pipe' }] },
        { id: 'header', label: 'Header row', kind: 'toggle', default: true }],
      run: async ({ input, opt }) => {
        const fields = parseFields(input.src ?? '');
        const rows = await generateRows(fields, nRows(opt.rows), Number(opt.seed));
        const cols = fields.map((f) => f.name);
        return { kind: 'multi', parts: [
          { title: 'CSV', output: { kind: 'code', language: 'csv', value: rowsToCsv(rows, opt.delimiter, !!opt.header), filename: opt.delimiter === '\t' ? 'mock.tsv' : 'mock.csv' } },
          { title: 'Table', output: { kind: 'table', filename: 'mock.csv', columns: cols, rows: rows.map((r) => cols.map((c) => flat(r[c]) as string | number)) } },
          { title: 'Types', output: typesTable() },
        ] };
      } },
  ],
});
