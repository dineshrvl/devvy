/**
 * Data Generator engine. Pure functions: the caller passes a faker instance, so the same
 * code runs in the Web Worker and in tests.
 *
 *   const make = createRowGenerator(fields, { faker, compile });   // compile: (expr) => (scope) => value, for formula fields
 *   const row = make(0);
 *   const w = createWriter('csv', columnsOf([row]), opts);  w.head() + w.row(row, 0) + w.tail()
 */
import { dump as yamlDump } from 'js-yaml';

/* --------------------------------------------------------------------------------------- */
/* Field types                                                                              */
/* --------------------------------------------------------------------------------------- */

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const N = (id, label, def, extra) => ({ id, label, kind: 'number', default: def, ...extra });
const S = (id, label, def, placeholder) => ({ id, label, kind: 'text', default: def, placeholder });
const C = (id, label, def, choices) => ({ id, label, kind: 'select', default: def, choices });

function parseDate(v, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? fallback : d;
}
function formatDate(d, how) {
  switch (how) {
    case 'date': return d.toISOString().slice(0, 10);
    case 'time': return d.toISOString().slice(11, 19);
    case 'unix': return Math.floor(d.getTime() / 1000);
    case 'unixms': return d.getTime();
    case 'sql': return d.toISOString().slice(0, 19).replace('T', ' ');
    default: return d.toISOString();
  }
}
const DATE_FORMATS = [
  { value: 'iso', label: 'ISO 8601' }, { value: 'date', label: 'Date only' }, { value: 'sql', label: 'YYYY-MM-DD HH:MM:SS' },
  { value: 'time', label: 'Time only' }, { value: 'unix', label: 'Unix seconds' }, { value: 'unixms', label: 'Unix milliseconds' },
];
const dateSql = (o) => (o.format === 'unix' || o.format === 'unixms' ? 'bigint' : o.format === 'date' ? 'date' : o.format === 'time' ? 'text' : 'datetime');

/** "a, b:3, c" -> [{ value, weight }] */
export function parseChoices(text) {
  return String(text ?? '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = /^(.*):\s*(\d+(?:\.\d+)?)$/.exec(s);
    return m ? { value: m[1].trim(), weight: Number(m[2]) } : { value: s, weight: 1 };
  }).filter((c) => c.weight > 0);
}
const typed = (s) => (s === 'true' ? true : s === 'false' ? false : s === 'null' ? null : s !== '' && !Number.isNaN(Number(s)) && /^-?\d/.test(s) ? Number(s) : s);

const T = (id, label, group, gen, opts = [], sql = 'text') => ({ id, label, group, gen, opts, sql });

export const TYPES = [
  // Identifiers
  T('sequence', 'Sequence', 'Identifiers', (f, o, c) => { const v = num(o.start, 1) + c.index * num(o.step, 1); return o.prefix ? `${o.prefix}${v}` : v; },
    [N('start', 'Start', 1), N('step', 'Step', 1), S('prefix', 'Prefix', '', 'none')], (o) => (o.prefix ? 'text' : 'int')),
  T('uuid', 'UUID v4', 'Identifiers', (f) => f.string.uuid(), [], 'uuid'),
  T('ulid', 'ULID', 'Identifiers', (f) => f.string.ulid()),
  T('nanoid', 'Nano ID', 'Identifiers', (f, o) => f.string.nanoid(num(o.length, 21)), [N('length', 'Length', 21, { min: 1, max: 64 })]),
  T('objectId', 'MongoDB ObjectId', 'Identifiers', (f) => f.database.mongodbObjectId()),
  // Person
  T('fullName', 'Full name', 'Person', (f) => f.person.fullName()),
  T('firstName', 'First name', 'Person', (f) => f.person.firstName()),
  T('lastName', 'Last name', 'Person', (f) => f.person.lastName()),
  T('prefix', 'Name prefix', 'Person', (f) => f.person.prefix()),
  T('sex', 'Sex', 'Person', (f) => f.person.sex()),
  T('jobTitle', 'Job title', 'Person', (f) => f.person.jobTitle()),
  T('bio', 'Short bio', 'Person', (f) => f.person.bio()),
  T('birthdate', 'Birth date', 'Person', (f, o) => formatDate(f.date.birthdate({ mode: 'age', min: num(o.minAge, 18), max: Math.max(num(o.minAge, 18), num(o.maxAge, 80)) }), 'date'),
    [N('minAge', 'Min age', 18), N('maxAge', 'Max age', 80)], 'date'),
  T('phone', 'Phone number', 'Person', (f, o) => f.phone.number({ style: o.style || 'national' }),
    [C('style', 'Style', 'national', [{ value: 'national', label: 'National' }, { value: 'international', label: 'International (E.164)' }, { value: 'human', label: 'Mixed' }])]),
  // Internet
  T('email', 'Email', 'Internet', (f, o) => (o.domain ? f.internet.email({ provider: o.domain }) : f.internet.email()).toLowerCase(), [S('domain', 'Domain', '', 'any')]),
  T('username', 'Username', 'Internet', (f) => f.internet.username()),
  T('password', 'Password', 'Internet', (f, o) => f.internet.password({ length: num(o.length, 16) }), [N('length', 'Length', 16, { min: 4, max: 128 })]),
  T('url', 'URL', 'Internet', (f) => f.internet.url()),
  T('domain', 'Domain name', 'Internet', (f) => f.internet.domainName()),
  T('ipv4', 'IPv4 address', 'Internet', (f) => f.internet.ipv4()),
  T('ipv6', 'IPv6 address', 'Internet', (f) => f.internet.ipv6()),
  T('mac', 'MAC address', 'Internet', (f) => f.internet.mac()),
  T('userAgent', 'User agent', 'Internet', (f) => f.internet.userAgent()),
  T('httpMethod', 'HTTP method', 'Internet', (f) => f.internet.httpMethod()),
  T('httpStatus', 'HTTP status code', 'Internet', (f) => f.internet.httpStatusCode(), [], 'int'),
  T('avatar', 'Avatar URL', 'Internet', (f) => f.image.avatar()),
  T('imageUrl', 'Image URL', 'Internet', (f, o) => f.image.url({ width: num(o.width, 640), height: num(o.height, 480) }), [N('width', 'Width', 640), N('height', 'Height', 480)]),
  // Address
  T('street', 'Street address', 'Address', (f) => f.location.streetAddress()),
  T('city', 'City', 'Address', (f) => f.location.city()),
  T('state', 'State / region', 'Address', (f) => f.location.state()),
  T('zip', 'Postal code', 'Address', (f) => f.location.zipCode()),
  T('country', 'Country', 'Address', (f) => f.location.country()),
  T('countryCode', 'Country code', 'Address', (f) => f.location.countryCode()),
  T('latitude', 'Latitude', 'Address', (f) => f.location.latitude(), [], 'float'),
  T('longitude', 'Longitude', 'Address', (f) => f.location.longitude(), [], 'float'),
  T('timeZone', 'Time zone', 'Address', (f) => f.location.timeZone()),
  // Company and commerce
  T('company', 'Company name', 'Business', (f) => f.company.name()),
  T('catchPhrase', 'Catch phrase', 'Business', (f) => f.company.catchPhrase()),
  T('department', 'Department', 'Business', (f) => f.commerce.department()),
  T('product', 'Product name', 'Business', (f) => f.commerce.productName()),
  T('productDescription', 'Product description', 'Business', (f) => f.commerce.productDescription()),
  T('price', 'Price', 'Business', (f, o) => Number(f.commerce.price({ min: num(o.min, 1), max: Math.max(num(o.min, 1), num(o.max, 1000)), dec: num(o.decimals, 2) })),
    [N('min', 'Min', 1), N('max', 'Max', 1000), N('decimals', 'Decimals', 2, { min: 0, max: 6 })], 'decimal'),
  T('isbn', 'ISBN', 'Business', (f) => f.commerce.isbn()),
  // Finance
  T('amount', 'Amount', 'Finance', (f, o) => Number(f.finance.amount({ min: num(o.min, 0), max: Math.max(num(o.min, 0), num(o.max, 10000)), dec: num(o.decimals, 2) })),
    [N('min', 'Min', 0), N('max', 'Max', 10000), N('decimals', 'Decimals', 2, { min: 0, max: 6 })], 'decimal'),
  T('currencyCode', 'Currency code', 'Finance', (f) => f.finance.currencyCode()),
  T('iban', 'IBAN', 'Finance', (f) => f.finance.iban()),
  T('bic', 'BIC / SWIFT', 'Finance', (f) => f.finance.bic()),
  T('accountNumber', 'Account number', 'Finance', (f, o) => f.finance.accountNumber(num(o.length, 10)), [N('length', 'Length', 10, { min: 4, max: 34 })]),
  T('creditCard', 'Card number (test)', 'Finance', (f) => f.finance.creditCardNumber()),
  T('transactionType', 'Transaction type', 'Finance', (f) => f.finance.transactionType()),
  // Numbers and logic
  T('int', 'Integer', 'Numbers', (f, o) => f.number.int({ min: num(o.min, 0), max: Math.max(num(o.min, 0), num(o.max, 1000)) }), [N('min', 'Min', 0), N('max', 'Max', 1000)], 'int'),
  T('float', 'Decimal number', 'Numbers', (f, o) => f.number.float({ min: num(o.min, 0), max: Math.max(num(o.min, 0), num(o.max, 100)), fractionDigits: Math.min(10, Math.max(0, num(o.decimals, 2))) }),
    [N('min', 'Min', 0), N('max', 'Max', 100), N('decimals', 'Decimals', 2, { min: 0, max: 10 })], 'float'),
  T('boolean', 'Boolean', 'Numbers', (f, o) => f.datatype.boolean({ probability: Math.min(1, Math.max(0, num(o.percent, 50) / 100)) }), [N('percent', 'True %', 50, { min: 0, max: 100 })], 'bool'),
  // Dates
  T('datetime', 'Date and time', 'Dates', (f, o, c) => formatDate(f.date.between({ from: parseDate(o.from, c.yearAgo), to: parseDate(o.to, c.now) }), o.format),
    [S('from', 'From', '', '1 year ago'), S('to', 'To', '', 'now'), C('format', 'Format', 'iso', DATE_FORMATS)], dateSql),
  T('past', 'Past date', 'Dates', (f, o) => formatDate(f.date.past({ years: Math.max(0.01, num(o.years, 1)) }), o.format), [N('years', 'Within years', 1), C('format', 'Format', 'iso', DATE_FORMATS)], dateSql),
  T('future', 'Future date', 'Dates', (f, o) => formatDate(f.date.future({ years: Math.max(0.01, num(o.years, 1)) }), o.format), [N('years', 'Within years', 1), C('format', 'Format', 'iso', DATE_FORMATS)], dateSql),
  T('recent', 'Recent date', 'Dates', (f, o) => formatDate(f.date.recent({ days: Math.max(1, num(o.days, 7)) }), o.format), [N('days', 'Within days', 7), C('format', 'Format', 'iso', DATE_FORMATS)], dateSql),
  // Text
  T('word', 'Word', 'Text', (f) => f.lorem.word()),
  T('words', 'Words', 'Text', (f, o) => f.lorem.words(Math.max(1, num(o.count, 3))), [N('count', 'Count', 3, { min: 1, max: 100 })]),
  T('sentence', 'Sentence', 'Text', (f) => f.lorem.sentence()),
  T('paragraph', 'Paragraph', 'Text', (f) => f.lorem.paragraph()),
  T('slug', 'Slug', 'Text', (f) => f.lorem.slug()),
  T('alphanumeric', 'Random characters', 'Text', (f, o) => f.string.alphanumeric({ length: Math.max(1, num(o.length, 10)), casing: o.casing || 'mixed' }),
    [N('length', 'Length', 10, { min: 1, max: 4096 }), C('casing', 'Case', 'mixed', [{ value: 'mixed', label: 'Mixed' }, { value: 'upper', label: 'Upper' }, { value: 'lower', label: 'Lower' }])]),
  T('hex', 'Hex string', 'Text', (f, o) => f.string.hexadecimal({ length: Math.max(1, num(o.length, 16)), casing: 'lower', prefix: '' }), [N('length', 'Length', 16, { min: 1, max: 4096 })]),
  T('color', 'Colour (hex)', 'Text', (f) => f.color.rgb()),
  T('fileName', 'File name', 'Text', (f) => f.system.fileName()),
  T('mimeType', 'MIME type', 'Text', (f) => f.system.mimeType()),
  T('semver', 'Version (semver)', 'Text', (f) => f.system.semver()),
  T('commitSha', 'Git commit SHA', 'Text', (f) => f.git.commitSha()),
  T('vin', 'Vehicle VIN', 'Text', (f) => f.vehicle.vin()),
  T('vehicle', 'Vehicle', 'Text', (f) => f.vehicle.vehicle()),
  // Custom
  T('enum', 'One of a list', 'Custom', (f, o, c, field) => {
    const list = field._choices || (field._choices = parseChoices(o.values));
    if (!list.length) return null;
    return typed(list.every((x) => x.weight === 1) ? f.helpers.arrayElement(list).value : f.helpers.weightedArrayElement(list));
  }, [S('values', 'Values', 'active, inactive:2, pending', 'a, b:3, c  (value:weight)')], (o) => (parseChoices(o.values).every((x) => typeof typed(x.value) === 'number') ? 'float' : 'text')),
  T('pattern', 'Pattern (regex)', 'Custom', (f, o) => f.helpers.fromRegExp(o.pattern || '[A-Z]{3}-[0-9]{4}'), [S('pattern', 'Pattern', '[A-Z]{3}-[0-9]{4}', 'classes and counts: [A-Z]{3}-[0-9]{4}')]),
  T('constant', 'Fixed value', 'Custom', (f, o) => typed(String(o.value ?? '')), [S('value', 'Value', '', 'text, number, true, false or null')]),
  T('template', 'Template', 'Custom', null, [S('template', 'Template', '{firstName}.{lastName|lower}@example.com', '{field} {other|upper}')]),
  T('formula', 'Formula', 'Custom', null, [S('formula', 'Formula', 'round(price * qty, 2)', 'round(price * qty, 2)')], 'float'),
];
export const TYPE_BY_ID = Object.fromEntries(TYPES.map((t) => [t.id, t]));
const DERIVED = new Set(['template', 'formula']);

export function defaultOpts(typeId) {
  const out = {};
  for (const o of TYPE_BY_ID[typeId]?.opts || []) out[o.id] = o.default;
  return out;
}

const GUESSES = [
  [/^(id|_id)$/i, 'sequence'], [/uuid|guid/i, 'uuid'], [/e-?mail/i, 'email'], [/first.?name|given/i, 'firstName'], [/last.?name|surname|family/i, 'lastName'],
  [/user.?name|login|handle/i, 'username'], [/pass(word)?/i, 'password'], [/phone|mobile|tel/i, 'phone'], [/avatar|photo/i, 'avatar'], [/image|picture/i, 'imageUrl'],
  [/url|link|website|homepage/i, 'url'], [/domain|host/i, 'domain'], [/ipv6/i, 'ipv6'], [/^ip|ip$|ip.?addr/i, 'ipv4'], [/street|address/i, 'street'], [/city|town/i, 'city'],
  [/state|province|region/i, 'state'], [/zip|postal/i, 'zip'], [/country.?code/i, 'countryCode'], [/country/i, 'country'], [/^lat/i, 'latitude'], [/^(lng|lon)/i, 'longitude'],
  [/company|organi[sz]ation|employer/i, 'company'], [/job|title|position|role/i, 'jobTitle'], [/department/i, 'department'], [/product/i, 'product'], [/price|cost/i, 'price'],
  [/amount|total|balance|salary/i, 'amount'], [/currency/i, 'currencyCode'], [/iban/i, 'iban'], [/birth|dob/i, 'birthdate'], [/(_at|At|date|time|timestamp)$/, 'datetime'],
  [/colou?r/i, 'color'], [/description|summary|bio|comment|notes?|body|content/i, 'sentence'], [/slug/i, 'slug'], [/version/i, 'semver'], [/name/i, 'fullName'],
];
/** A sensible type for a field name. */
export function guessType(name, fallback = 'word') {
  const last = String(name).split('.').pop().replace(/\[.*$/, '');
  for (const [re, type] of GUESSES) if (re.test(last)) return type;
  return fallback;
}

/* --------------------------------------------------------------------------------------- */
/* Rows from a field list                                                                   */
/* --------------------------------------------------------------------------------------- */

/** "items[1-3].sku" -> [{ key: 'items', array: [1, 3] }, { key: 'sku' }] */
export function parseFieldName(name) {
  const out = [];
  for (const raw of String(name).trim().split('.')) {
    if (!raw) throw new Error(`"${name}" is not a valid field name.`);
    const m = /^([^[\]]+)(?:\[(\d+)(?:\s*-\s*(\d+))?\])?$/.exec(raw);
    if (!m) throw new Error(`"${name}" is not a valid field name. Use a.b for nested objects and tags[3] or items[1-4].sku for arrays.`);
    const seg = { key: m[1].trim() };
    if (m[2] !== undefined) { const lo = Number(m[2]), hi = m[3] !== undefined ? Number(m[3]) : lo; seg.array = [Math.min(lo, hi), Math.max(lo, hi)]; }
    out.push(seg);
  }
  return out;
}

function buildPlan(fields) {
  const root = { kind: 'object', children: new Map() };
  const seen = new Set();
  for (const field of fields) {
    if (!String(field.name ?? '').trim()) continue;
    if (!TYPE_BY_ID[field.type]) throw new Error(`Field "${field.name}" has an unknown type "${field.type}".`);
    if (seen.has(field.name)) throw new Error(`Two fields are named "${field.name}".`);
    seen.add(field.name);
    const segs = parseFieldName(field.name);
    let node = root;
    segs.forEach((seg, i) => {
      const lastSeg = i === segs.length - 1;
      let child = node.children.get(seg.key);
      const leaf = { kind: 'leaf', field: { ...field, opts: { ...defaultOpts(field.type), ...(field.opts || {}) } } };
      const inner = lastSeg ? leaf : { kind: 'object', children: new Map() };
      if (!child) {
        child = seg.array ? { kind: 'array', range: seg.array, item: inner } : inner;
        node.children.set(seg.key, child);
      } else if (lastSeg) throw new Error(`"${field.name}" is used both as a value and as a parent of other fields.`);
      const target = child.kind === 'array' ? child.item : child;
      if (!lastSeg && target.kind !== 'object') throw new Error(`"${field.name}" is nested under a field that is a plain value.`);
      node = target;
    });
  }
  return root;
}

const FILTERS = {
  lower: (s) => String(s).toLowerCase(), upper: (s) => String(s).toUpperCase(), trim: (s) => String(s).trim(),
  slug: (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  capitalize: (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1), initial: (s) => String(s).charAt(0), json: (s) => JSON.stringify(s),
};
const lookup = (scope, path) => path.split('.').reduce((v, k) => (v === null || v === undefined ? undefined : v[k]), scope);
export function renderTemplate(template, scope) {
  return String(template ?? '').replace(/\{\s*([^{}|]+?)\s*((?:\|\s*\w+\s*)*)\}/g, (whole, name, filters) => {
    let v = lookup(scope, name);
    if (v === undefined) return whole;
    if (v !== null && typeof v === 'object') v = JSON.stringify(v);
    for (const f of filters.split('|').map((x) => x.trim()).filter(Boolean)) { if (!FILTERS[f]) throw new Error(`Unknown template filter "${f}". Use ${Object.keys(FILTERS).join(', ')}.`); v = FILTERS[f](v); }
    return v === null ? '' : String(v);
  });
}

/**
 * Returns make(index) -> row. Field names build the shape: "address.city" nests, "tags[2]" is an
 * array of two values, "items[1-4].sku" an array of one to four objects. Template and formula
 * fields are filled last and can refer to the other fields of the same object and of its parents.
 */
export function createRowGenerator(fields, { faker, compile, now = new Date() } = {}) {
  if (!faker) throw new Error('A faker instance is required.');
  const plan = buildPlan(fields);
  if (!plan.children.size) throw new Error('Add at least one field with a name.');
  const ctx = { index: 0, now, yearAgo: new Date(now.getTime() - 365 * 86400000) };
  const formulas = new Map();

  const isNull = (field) => { const p = num(field.nullPct, 0); return p > 0 && faker.number.float({ min: 0, max: 100 }) < p; };
  const leafValue = (field) => (isNull(field) ? null : TYPE_BY_ID[field.type].gen(faker, field.opts, ctx, field));
  const derivedValue = (field, scope) => {
    if (isNull(field)) return null;
    if (field.type === 'template') return renderTemplate(field.opts.template, { row: ctx.index + 1, ...scope });
    if (!compile) throw new Error('Formula fields are not available here.');
    let fn = formulas.get(field);
    if (!fn) { try { fn = compile(String(field.opts.formula || '0')); } catch (e) { throw new Error(`Formula of "${field.name}": ${e.message}`); } formulas.set(field, fn); }
    try {
      const v = fn({ ...scope, row: ctx.index + 1 });
      return typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || v === null ? v : (v?.toNumber ? v.toNumber() : String(v));
    } catch (e) { throw new Error(`Formula of "${field.name}": ${e.message}`); }
  };

  function object(node, parentScope) {
    const out = {};
    const later = [];
    for (const [key, child] of node.children) {
      if (child.kind === 'leaf' && DERIVED.has(child.field.type)) { out[key] = null; later.push([key, child]); continue; }
      out[key] = value(child, parentScope, out);
    }
    if (later.length) {
      const scope = { ...parentScope, ...out };
      for (const [key, child] of later) { out[key] = derivedValue(child.field, scope); scope[key] = out[key]; }
    }
    return out;
  }
  function value(node, parentScope, siblings) {
    if (node.kind === 'leaf') return DERIVED.has(node.field.type) ? derivedValue(node.field, { ...parentScope, ...siblings }) : leafValue(node.field);
    if (node.kind === 'array') {
      const n = node.range[0] === node.range[1] ? node.range[0] : faker.number.int({ min: node.range[0], max: node.range[1] });
      const list = new Array(n);
      for (let i = 0; i < n; i++) list[i] = value(node.item, parentScope, siblings);
      return list;
    }
    return object(node, { ...parentScope, ...siblings });
  }
  return (index) => { ctx.index = index; return object(plan, {}); };
}

/* --------------------------------------------------------------------------------------- */
/* Rows from a JSON Schema                                                                  */
/* --------------------------------------------------------------------------------------- */

const FORMATS = {
  email: (f) => f.internet.email().toLowerCase(), 'idn-email': (f) => f.internet.email().toLowerCase(), uuid: (f) => f.string.uuid(),
  'date-time': (f, c) => f.date.between({ from: c.yearAgo, to: c.now }).toISOString(), date: (f, c) => f.date.between({ from: c.yearAgo, to: c.now }).toISOString().slice(0, 10),
  time: (f, c) => f.date.between({ from: c.yearAgo, to: c.now }).toISOString().slice(11, 19) + 'Z', uri: (f) => f.internet.url(), url: (f) => f.internet.url(), 'uri-reference': (f) => f.internet.url(),
  hostname: (f) => f.internet.domainName(), ipv4: (f) => f.internet.ipv4(), ipv6: (f) => f.internet.ipv6(), byte: (f) => btoa(f.string.alphanumeric(12)),
  password: (f) => f.internet.password(), phone: (f) => f.phone.number(), duration: (f) => `PT${f.number.int({ min: 1, max: 59 })}M`,
};

/** Returns make(index) -> value for a JSON Schema (draft 4 to 2020-12 keywords in common use). */
export function createSchemaGenerator(schema, { faker, now = new Date() } = {}) {
  if (!faker) throw new Error('A faker instance is required.');
  if (!schema || typeof schema !== 'object') throw new Error('The schema must be a JSON object.');
  const ctx = { index: 0, now, yearAgo: new Date(now.getTime() - 365 * 86400000) };
  const f = faker;

  const deref = (s, depth = 0) => {
    if (!s || typeof s !== 'object' || typeof s.$ref !== 'string') return s;
    if (depth > 20) throw new Error(`$ref cycle at ${s.$ref}`);
    if (!s.$ref.startsWith('#')) throw new Error(`Only local references are supported: ${s.$ref}`);
    const target = s.$ref.slice(1).split('/').filter(Boolean).map((t) => decodeURIComponent(t).replace(/~1/g, '/').replace(/~0/g, '~')).reduce((n, k) => (n ? n[k] : undefined), schema);
    if (!target) throw new Error(`Reference not found: ${s.$ref}`);
    return deref(target, depth + 1);
  };
  const merge = (a, b) => ({ ...a, ...b, properties: { ...(a.properties || {}), ...(b.properties || {}) }, required: [...(a.required || []), ...(b.required || [])] });

  function gen(raw, name, depth) {
    let s = deref(raw);
    if (s === true || s === undefined) return f.lorem.word();
    if (s === false) return null;
    if (s.allOf) s = s.allOf.map((x) => deref(x)).reduce(merge, { ...s, allOf: undefined });
    if (s.const !== undefined) return s.const;
    if (Array.isArray(s.enum) && s.enum.length) return f.helpers.arrayElement(s.enum);
    const alt = s.oneOf || s.anyOf;
    if (Array.isArray(alt) && alt.length) return gen(merge({ ...s, oneOf: undefined, anyOf: undefined }, deref(f.helpers.arrayElement(alt))), name, depth);
    let type = s.type;
    if (Array.isArray(type)) { const real = type.filter((t) => t !== 'null'); type = type.includes('null') && f.number.int({ min: 0, max: 9 }) === 0 ? 'null' : f.helpers.arrayElement(real.length ? real : ['null']); }
    if (!type) type = s.properties ? 'object' : s.items ? 'array' : 'string';
    if (s.nullable && f.number.int({ min: 0, max: 9 }) === 0) return null;
    switch (type) {
      case 'null': return null;
      case 'boolean': return f.datatype.boolean();
      case 'integer': case 'number': {
        if (name === 'id' && s.minimum === undefined && s.maximum === undefined && depth <= 1) return ctx.index + 1;
        let min = s.minimum ?? (s.exclusiveMinimum !== undefined && typeof s.exclusiveMinimum === 'number' ? s.exclusiveMinimum + (type === 'integer' ? 1 : 0.01) : 0);
        let max = s.maximum ?? (s.exclusiveMaximum !== undefined && typeof s.exclusiveMaximum === 'number' ? s.exclusiveMaximum - (type === 'integer' ? 1 : 0.01) : Math.max(min + 1000, 1000));
        if (max < min) max = min;
        if (s.multipleOf > 0) { const lo = Math.ceil(min / s.multipleOf), hi = Math.floor(max / s.multipleOf); return Number((f.number.int({ min: lo, max: Math.max(lo, hi) }) * s.multipleOf).toFixed(10)); }
        return type === 'integer' ? f.number.int({ min: Math.ceil(min), max: Math.floor(max) }) : f.number.float({ min, max, fractionDigits: 2 });
      }
      case 'array': {
        if (depth > 12) return [];
        const min = s.minItems ?? 1, max = Math.max(min, s.maxItems ?? Math.max(min, 3));
        const n = f.number.int({ min, max });
        const prefix = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? s.items : [];
        const item = Array.isArray(s.items) ? (s.additionalItems || {}) : (s.items ?? {});
        const out = [];
        for (let i = 0; i < Math.max(n, prefix.length); i++) out.push(gen(i < prefix.length ? prefix[i] : item, name, depth + 1));
        return s.uniqueItems ? [...new Map(out.map((v) => [JSON.stringify(v), v])).values()] : out;
      }
      case 'object': {
        const out = {};
        if (depth > 12) return out;
        const required = new Set(s.required || []);
        for (const [k, sub] of Object.entries(s.properties || {})) {
          if (!required.has(k) && s.required && f.number.int({ min: 0, max: 9 }) < 2) continue; // optional keys are left out now and then
          out[k] = gen(sub, k, depth + 1);
        }
        return out;
      }
      default: {
        if (s.format && FORMATS[s.format]) return FORMATS[s.format](f, ctx);
        if (s.pattern) { try { return f.helpers.fromRegExp(s.pattern.replace(/^\^/, '').replace(/\$$/, '')); } catch { /* fall back to a plain string */ } }
        let v;
        const g = name ? guessType(name, '') : '';
        if (g && TYPE_BY_ID[g].gen && s.minLength === undefined && s.maxLength === undefined) v = TYPE_BY_ID[g].gen(f, defaultOpts(g), ctx, {});
        else v = s.maxLength !== undefined && s.maxLength < 12 ? f.string.alpha({ length: { min: Math.min(s.minLength ?? 1, s.maxLength), max: s.maxLength } }) : f.lorem.words(2);
        v = String(v);
        if (s.minLength !== undefined && v.length < s.minLength) v += f.string.alpha(s.minLength - v.length);
        if (s.maxLength !== undefined && v.length > s.maxLength) v = v.slice(0, s.maxLength);
        return v;
      }
    }
  }
  const root = deref(schema);
  // A schema for an array of records generates one record per row.
  const rowSchema = root.type === 'array' && root.items && !Array.isArray(root.items) ? root.items : schema;
  return (index) => { ctx.index = index; return gen(rowSchema, '', 0); };
}

/* --------------------------------------------------------------------------------------- */
/* Output formats                                                                           */
/* --------------------------------------------------------------------------------------- */

export const FORMATS_OUT = [
  { id: 'json', label: 'JSON', ext: 'json', mime: 'application/json', language: 'json' },
  { id: 'ndjson', label: 'JSON Lines', ext: 'ndjson', mime: 'application/x-ndjson', language: 'json' },
  { id: 'csv', label: 'CSV', ext: 'csv', mime: 'text/csv', language: 'plaintext' },
  { id: 'tsv', label: 'TSV', ext: 'tsv', mime: 'text/tab-separated-values', language: 'plaintext' },
  { id: 'sql', label: 'SQL', ext: 'sql', mime: 'application/sql', language: 'sql' },
  { id: 'xml', label: 'XML', ext: 'xml', mime: 'application/xml', language: 'xml' },
  { id: 'yaml', label: 'YAML', ext: 'yaml', mime: 'application/yaml', language: 'yaml' },
  { id: 'xlsx', label: 'Excel', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', language: 'plaintext', binary: true },
];
export const SQL_DIALECTS = [
  { value: 'postgres', label: 'PostgreSQL' }, { value: 'mysql', label: 'MySQL / MariaDB' }, { value: 'sqlite', label: 'SQLite' }, { value: 'sqlserver', label: 'SQL Server' }, { value: 'oracle', label: 'Oracle' },
];
export const EXCEL_MAX_ROWS = 1_048_575;

/** { a: { b: 1 }, c: [1, 2] } -> { 'a.b': 1, c: [1, 2] }. Arrays stay whole. */
export function flatten(row, prefix = '', out = {}) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) { out[prefix || 'value'] = row; return out; }
  for (const [k, v] of Object.entries(row)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}
/** Column names of flat formats: every flattened key of the sample rows, in first-seen order. */
export function columnsOf(rows) {
  const cols = [], seen = new Set();
  for (const r of rows) for (const k of Object.keys(flatten(r))) if (!seen.has(k)) { seen.add(k); cols.push(k); }
  return cols;
}

const cellText = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export function delimited(values, sep) {
  return values.map((v) => {
    const s = cellText(v);
    if (sep === '\t') return s.replace(/[\t\r\n]+/g, ' ');
    return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(sep);
}

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const xmlName = (k) => { const n = String(k).replace(/[^\w.-]/g, '_'); return /^[A-Za-z_]/.test(n) ? n : `_${n}`; };
export function toXml(v, tag, indent = '  ') {
  const name = xmlName(tag);
  if (v === null || v === undefined) return `${indent}<${name}/>\n`;
  if (Array.isArray(v)) return v.length ? `${indent}<${name}>\n${v.map((x) => toXml(x, 'item', indent + '  ')).join('')}${indent}</${name}>\n` : `${indent}<${name}/>\n`;
  if (typeof v === 'object') return `${indent}<${name}>\n${Object.entries(v).map(([k, x]) => toXml(x, k, indent + '  ')).join('')}${indent}</${name}>\n`;
  return `${indent}<${name}>${xmlEsc(v)}</${name}>\n`;
}

const QUOTE = { postgres: ['"', '"'], sqlite: ['"', '"'], oracle: ['"', '"'], mysql: ['`', '`'], sqlserver: ['[', ']'] };
export function sqlIdent(name, dialect = 'postgres') {
  const [l, r] = QUOTE[dialect] || QUOTE.postgres;
  return String(name).split('.').map((p) => l + p.split(r).join(r + r) + r).join('.');
}
/** A column name: dots from nested fields become underscores so the name is one identifier. */
const sqlColumn = (name, dialect) => sqlIdent(String(name).replace(/\./g, '_'), dialect);
export function sqlValue(v, dialect = 'postgres') {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return dialect === 'sqlserver' || dialect === 'oracle' || dialect === 'sqlite' ? (v ? '1' : '0') : (v ? 'TRUE' : 'FALSE');
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  s = s.replace(/'/g, "''");
  if (dialect === 'mysql') s = s.replace(/\\/g, '\\\\');
  return dialect === 'sqlserver' ? `N'${s}'` : `'${s}'`;
}
/** Date and time literals in the form each database accepts. Returns undefined for other values. */
export function sqlTemporal(v, kind, dialect) {
  if (typeof v !== 'string') return undefined;
  if (kind === 'datetime' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v)) {
    const plain = v.slice(0, 19).replace('T', ' ');
    if (dialect === 'mysql') return `'${plain}'`;
    if (dialect === 'oracle') return `TIMESTAMP '${plain} +00:00'`;
    return undefined;
  }
  if (kind === 'date' && dialect === 'oracle' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return `DATE '${v}'`;
  return undefined;
}
const SQL_TYPES = {
  postgres: { int: 'INTEGER', bigint: 'BIGINT', float: 'DOUBLE PRECISION', decimal: 'NUMERIC(18,4)', bool: 'BOOLEAN', date: 'DATE', datetime: 'TIMESTAMPTZ', uuid: 'UUID', json: 'JSONB', text: 'TEXT' },
  mysql: { int: 'INT', bigint: 'BIGINT', float: 'DOUBLE', decimal: 'DECIMAL(18,4)', bool: 'BOOLEAN', date: 'DATE', datetime: 'DATETIME', uuid: 'CHAR(36)', json: 'JSON', text: 'TEXT' },
  sqlite: { int: 'INTEGER', bigint: 'INTEGER', float: 'REAL', decimal: 'NUMERIC', bool: 'INTEGER', date: 'TEXT', datetime: 'TEXT', uuid: 'TEXT', json: 'TEXT', text: 'TEXT' },
  sqlserver: { int: 'INT', bigint: 'BIGINT', float: 'FLOAT', decimal: 'DECIMAL(18,4)', bool: 'BIT', date: 'DATE', datetime: 'DATETIMEOFFSET', uuid: 'UNIQUEIDENTIFIER', json: 'NVARCHAR(MAX)', text: 'NVARCHAR(MAX)' },
  oracle: { int: 'NUMBER(10)', bigint: 'NUMBER(19)', float: 'BINARY_DOUBLE', decimal: 'NUMBER(18,4)', bool: 'NUMBER(1)', date: 'DATE', datetime: 'TIMESTAMP WITH TIME ZONE', uuid: 'VARCHAR2(36)', json: 'CLOB', text: 'VARCHAR2(4000)' },
};
/** Column kind (int, text, ...) for each column, from the field types when known, else from sample values. */
export function columnKinds(columns, sampleRows, fields = []) {
  const byName = new Map();
  for (const fld of fields) {
    const t = TYPE_BY_ID[fld.type];
    if (!t || /\[/.test(fld.name)) continue;
    byName.set(fld.name, typeof t.sql === 'function' ? t.sql({ ...defaultOpts(fld.type), ...(fld.opts || {}) }) : t.sql);
  }
  const flat = sampleRows.map((r) => flatten(r));
  return columns.map((c) => {
    if (byName.has(c)) return byName.get(c);
    const vals = flat.map((r) => r[c]).filter((v) => v !== null && v !== undefined);
    if (!vals.length) return 'text';
    if (vals.every((v) => typeof v === 'boolean')) return 'bool';
    if (vals.every((v) => Number.isInteger(v))) return vals.some((v) => Math.abs(v) > 2147483647) ? 'bigint' : 'int';
    if (vals.every((v) => typeof v === 'number')) return 'float';
    if (vals.some((v) => typeof v === 'object')) return 'json';
    if (vals.every((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v))) return 'datetime';
    if (vals.every((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))) return 'date';
    return 'text';
  });
}
export function createTable(table, columns, kinds, dialect = 'postgres') {
  const types = SQL_TYPES[dialect] || SQL_TYPES.postgres;
  const cols = columns.map((c, i) => `  ${sqlColumn(c, dialect)} ${types[kinds[i]] || types.text}`).join(',\n');
  const head = dialect === 'sqlserver' || dialect === 'oracle' ? `CREATE TABLE ${sqlIdent(table, dialect)}` : `CREATE TABLE IF NOT EXISTS ${sqlIdent(table, dialect)}`;
  return `${head} (\n${cols}\n);\n\n`;
}

/**
 * A streaming writer: head(), then row(row, index) for each row, then tail().
 * opts: { pretty, header, table, dialect, create, batch, kinds, rootTag, rowTag }
 */
export function createWriter(format, columns, opts = {}) {
  switch (format) {
    case 'json': {
      const pretty = opts.pretty !== false;
      return {
        head: () => '[',
        row: (r, i) => (i ? ',' : '') + (pretty ? '\n' + JSON.stringify(r, null, 2).replace(/^/gm, '  ') : JSON.stringify(r)),
        tail: () => (pretty ? '\n]\n' : ']'),
      };
    }
    case 'ndjson': return { head: () => '', row: (r) => JSON.stringify(r) + '\n', tail: () => '' };
    case 'csv': case 'tsv': {
      const sep = format === 'tsv' ? '\t' : (opts.delimiter || ',');
      return {
        head: () => (opts.header === false ? '' : delimited(columns, sep) + '\n'),
        row: (r) => { const f = flatten(r); return delimited(columns.map((c) => f[c]), sep) + '\n'; },
        tail: () => '',
      };
    }
    case 'xml': {
      const root = xmlName(opts.rootTag || 'rows'), tag = opts.rowTag || 'row';
      return { head: () => `<?xml version="1.0" encoding="UTF-8"?>\n<${root}>\n`, row: (r) => toXml(r, tag), tail: () => `</${root}>\n` };
    }
    case 'yaml': return { head: () => '', row: (r) => yamlDump([r], { lineWidth: -1, noRefs: true }), tail: () => '' };
    case 'sql': {
      const dialect = opts.dialect || 'postgres';
      const table = sqlIdent(opts.table || 'data', dialect);
      const cols = columns.map((c) => sqlColumn(c, dialect)).join(', ');
      // Oracle has no multi-row VALUES; SQL Server allows at most 1000 rows per INSERT.
      const batch = dialect === 'oracle' ? 1 : Math.max(1, Math.min(Number(opts.batch) || 500, dialect === 'sqlserver' ? 1000 : 10000));
      const kinds = opts.kinds || [];
      let open = false;
      return {
        head: () => (opts.create ? createTable(opts.table || 'data', columns, opts.kinds || columns.map(() => 'text'), dialect) : ''),
        row: (r, i) => {
          const f = flatten(r);
          const values = `(${columns.map((c, n) => sqlTemporal(f[c], kinds[n], dialect) ?? sqlValue(f[c], dialect)).join(', ')})`;
          if (i % batch === 0) { const s = `${open ? ';\n' : ''}INSERT INTO ${table} (${cols}) VALUES\n  ${values}`; open = true; return s; }
          return `,\n  ${values}`;
        },
        tail: () => (open ? ';\n' : ''),
      };
    }
    default: throw new Error(`Unknown format: ${format}`);
  }
}

/** Whole output as one string (for small results and tests). */
export function writeAll(format, rows, opts = {}, fields = []) {
  const columns = columnsOf(rows);
  const w = createWriter(format, columns, { ...opts, kinds: columnKinds(columns, rows.slice(0, 200), fields) });
  let s = w.head();
  rows.forEach((r, i) => { s += w.row(r, i); });
  return s + w.tail();
}

/* --------------------------------------------------------------------------------------- */
/* Presets                                                                                  */
/* --------------------------------------------------------------------------------------- */

let uid = 0;
export const newField = (name, type, opts = {}, nullPct = 0) => ({ id: `f${Date.now().toString(36)}${(uid++).toString(36)}`, name, type, opts: { ...defaultOpts(type), ...opts }, nullPct });

export const PRESETS = [
  { name: 'Users', fields: () => [
    newField('id', 'sequence'), newField('firstName', 'firstName'), newField('lastName', 'lastName'),
    newField('email', 'template', { template: '{firstName|lower}.{lastName|lower}@example.com' }), newField('phone', 'phone', {}, 10),
    newField('address.street', 'street'), newField('address.city', 'city'), newField('address.country', 'countryCode'),
    newField('role', 'enum', { values: 'user:8, admin:1, auditor:1' }), newField('active', 'boolean', { percent: 85 }), newField('createdAt', 'datetime'),
  ] },
  { name: 'Orders', fields: () => [
    newField('id', 'uuid'), newField('orderNo', 'sequence', { start: 10001, prefix: 'ORD-' }), newField('customerId', 'int', { min: 1, max: 5000 }),
    newField('status', 'enum', { values: 'pending:2, paid:5, shipped:4, cancelled:1' }), newField('items[1-4].sku', 'pattern', { pattern: '[A-Z]{2}-[0-9]{4}' }),
    newField('items[1-4].qty', 'int', { min: 1, max: 5 }), newField('items[1-4].price', 'price', { min: 5, max: 250 }),
    newField('items[1-4].lineTotal', 'formula', { formula: 'round(price * qty, 2)' }), newField('currency', 'enum', { values: 'EUR, USD, GBP' }), newField('placedAt', 'past', { years: 1 }),
  ] },
  { name: 'Products', fields: () => [
    newField('sku', 'pattern', { pattern: '[A-Z]{3}-[0-9]{5}' }), newField('name', 'product'), newField('description', 'productDescription'), newField('department', 'department'),
    newField('price', 'price'), newField('stock', 'int', { min: 0, max: 500 }), newField('tags[0-3]', 'word'), newField('rating', 'float', { min: 1, max: 5, decimals: 1 }, 15),
  ] },
  { name: 'Access log', fields: () => [
    newField('timestamp', 'recent', { days: 2 }), newField('ip', 'ipv4'), newField('method', 'enum', { values: 'GET:8, POST:3, PUT:1, DELETE:1' }),
    newField('resource', 'enum', { values: 'users:3, orders:2, products' }), newField('path', 'template', { template: '/api/v1/{resource}/{row}' }), newField('status', 'enum', { values: '200:12, 201:2, 301:1, 400:1, 401:1, 404:2, 500:1' }),
    newField('durationMs', 'int', { min: 3, max: 2500 }), newField('userAgent', 'userAgent'),
  ] },
  { name: 'Companies', fields: () => [
    newField('id', 'sequence'), newField('name', 'company'), newField('domain', 'domain'), newField('city', 'city'), newField('country', 'country'),
    newField('employees', 'int', { min: 5, max: 20000 }), newField('founded', 'int', { min: 1950, max: 2024 }),
  ] },
  { name: 'Blog posts', fields: () => [
    newField('id', 'sequence'), newField('title', 'sentence'), newField('slug', 'slug'), newField('author', 'fullName'), newField('body', 'paragraph'),
    newField('views', 'int', { min: 0, max: 50000 }), newField('published', 'boolean'), newField('publishedAt', 'past', { years: 2 }),
  ] },
  { name: 'Addresses', fields: () => [
    newField('id', 'sequence'), newField('name', 'fullName'), newField('street', 'street'), newField('city', 'city'), newField('state', 'state'),
    newField('zip', 'zip'), newField('countryCode', 'countryCode'), newField('latitude', 'latitude'), newField('longitude', 'longitude'),
  ] },
  { name: 'Transactions', fields: () => [
    newField('id', 'uuid'), newField('account', 'iban'), newField('amount', 'float', { min: -2000, max: 5000, decimals: 2 }), newField('currency', 'currencyCode'),
    newField('description', 'words', {}), newField('type', 'transactionType'), newField('bookedAt', 'past', { years: 1 }),
  ] },
];

export const SAMPLE_SCHEMA = JSON.stringify({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['id', 'email', 'name', 'createdAt'],
  properties: {
    id: { type: 'integer' },
    email: { type: 'string', format: 'email' },
    name: { type: 'string' },
    age: { type: 'integer', minimum: 18, maximum: 90 },
    plan: { enum: ['free', 'pro', 'team'] },
    tags: { type: 'array', items: { type: 'string', pattern: '[a-z]{4,8}' }, maxItems: 3 },
    address: { $ref: '#/$defs/address' },
    createdAt: { type: 'string', format: 'date-time' },
  },
  $defs: { address: { type: 'object', required: ['city', 'country'], properties: { street: { type: 'string' }, city: { type: 'string' }, country: { type: 'string', minLength: 2, maxLength: 2 } } } },
}, null, 2);
