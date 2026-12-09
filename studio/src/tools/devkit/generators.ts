import { defineTool } from '~/core/types';
import { count, entropyBits, randomBytes, randomFrom } from './_random';

export const CHARSETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>?/~',
};
const LOOKALIKES = /[0O1lI|]/g;

/** Build the alphabet for the random string mode from its options. */
export function buildAlphabet(o: { lower?: boolean; upper?: boolean; digits?: boolean; symbols?: boolean; custom?: string; noLookalikes?: boolean }): string {
  let a = o.custom?.trim() ? o.custom.trim()
    : (o.lower ? CHARSETS.lower : '') + (o.upper ? CHARSETS.upper : '') + (o.digits ? CHARSETS.digits : '') + (o.symbols ? CHARSETS.symbols : '');
  if (o.noLookalikes) a = a.replace(LOOKALIKES, '');
  return [...new Set([...a])].join('');
}

export const UUID_NAMESPACES: Record<string, string> = {
  dns: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  url: '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
  oid: '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
  x500: '6ba7b814-9dad-11d1-80b4-00c04fd430c8',
};

export async function makeUuids(o: { version: string; count: number; name?: string; namespace?: string; customNs?: string; upper?: boolean | undefined; hyphens?: boolean; braces?: boolean }): Promise<string[]> {
  const u = await import('uuid');
  let gen: () => string;
  if (o.version === 'v1') gen = () => u.v1();
  else if (o.version === 'v6') gen = () => u.v6();
  else if (o.version === 'v7') gen = () => u.v7();
  else if (o.version === 'nil') gen = () => u.NIL;
  else if (o.version === 'max') gen = () => u.MAX;
  else if (o.version === 'ulid') { const make = ulidFactory(); return Array.from({ length: o.count }, () => (o.upper === false ? make().toLowerCase() : make())); }
  else if (o.version === 'v5' || o.version === 'v3') {
    const ns = o.namespace === 'custom' ? (o.customNs ?? '').trim() : UUID_NAMESPACES[o.namespace ?? 'dns'];
    if (!u.validate(ns)) throw new Error('The namespace must be a valid UUID, for example 6ba7b810-9dad-11d1-80b4-00c04fd430c8.');
    const names = (o.name ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
    if (!names.length) throw new Error('Enter a name. Version 3 and 5 UUIDs are derived from a name and a namespace.');
    const f = o.version === 'v5' ? u.v5 : u.v3;
    return names.map((n) => fmtUuid(f(n, ns), o));
  } else gen = () => u.v4();
  return Array.from({ length: o.count }, () => fmtUuid(gen(), o));
}
function fmtUuid(s: string, o: { upper?: boolean; hyphens?: boolean; braces?: boolean }) {
  if (o.hyphens === false) s = s.replace(/-/g, '');
  if (o.upper) s = s.toUpperCase();
  return o.braces ? `{${s}}` : s;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** ULID: 48-bit millisecond time then 80 random bits, in Crockford Base32. */
export function ulid(timeMs: number, random: Uint8Array): string {
  if (!Number.isInteger(timeMs) || timeMs < 0 || timeMs > 0xffffffffffff) throw new Error('A ULID time must be between 0 and 281474976710655 ms.');
  let t = '', n = timeMs;
  for (let i = 0; i < 10; i++) { t = CROCKFORD[n % 32] + t; n = Math.floor(n / 32); }
  let v = 0n;
  for (let i = 0; i < 10; i++) v = (v << 8n) | BigInt(random[i] ?? 0);
  let r = '';
  for (let i = 0; i < 16; i++) { r = CROCKFORD[Number(v & 31n)] + r; v >>= 5n; }
  return t + r;
}
/** ULIDs that stay ordered within one millisecond: the random part goes up by one, as the specification describes. */
export function ulidFactory(now: () => number = Date.now, rand: () => Uint8Array = () => randomBytes(10)): () => string {
  let lastT = -1, lastR = new Uint8Array(10);
  return () => {
    const t = now();
    if (t <= lastT) {
      const r = lastR.slice();
      let i = 9;
      while (i >= 0 && r[i] === 255) { r[i] = 0; i--; }
      if (i >= 0) r[i]++;
      lastR = r;
      return ulid(lastT, r);
    }
    lastT = t; lastR = rand().slice(0, 10);
    return ulid(t, lastR);
  };
}

const VARIANTS = ['NCS (reserved)', 'RFC 9562 / RFC 4122', 'Microsoft (reserved)', 'Future (reserved)'];
/** What a UUID or ULID says about itself: version, variant, and the time and node where the layout carries them. */
export function inspectId(input: string): { label: string; value: string; hint?: string }[] {
  const raw = input.trim().replace(/^urn:uuid:/i, '').replace(/^\{|\}$/g, '');
  if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(raw)) {
    const up = raw.toUpperCase();
    let ms = 0;
    for (const ch of up.slice(0, 10)) ms = ms * 32 + CROCKFORD.indexOf(ch);
    let v = 0n;
    for (const ch of up) v = (v << 5n) | BigInt(CROCKFORD.indexOf(ch));
    const hex = v.toString(16).padStart(32, '0');
    return [
      { label: 'Kind', value: 'ULID' }, { label: 'Time', value: new Date(ms).toISOString() }, { label: 'Unix time', value: `${ms} ms` },
      { label: 'Random part', value: up.slice(10) }, { label: 'As a UUID', value: hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') },
    ];
  }
  const hex = raw.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error('Enter a UUID (32 hex digits, with or without hyphens) or a 26-character ULID.');
  const canonical = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  const rows: { label: string; value: string; hint?: string }[] = [{ label: 'Canonical form', value: canonical }];
  if (/^0+$/.test(hex)) return [...rows, { label: 'Kind', value: 'Nil UUID (all zeros)' }];
  if (/^f+$/.test(hex)) return [...rows, { label: 'Kind', value: 'Max UUID (all ones)' }];
  const version = parseInt(hex[12], 16), vn = parseInt(hex[16], 16);
  const variant = vn < 8 ? 0 : vn < 12 ? 1 : vn < 14 ? 2 : 3;
  rows.push({ label: 'Variant', value: VARIANTS[variant] });
  if (variant !== 1) return rows;
  const names: Record<number, string> = { 1: 'time and node', 2: 'DCE security', 3: 'name, MD5', 4: 'random', 5: 'name, SHA-1', 6: 'reordered time', 7: 'Unix time, ordered', 8: 'custom' };
  rows.push({ label: 'Version', value: names[version] ? `${version} (${names[version]})` : `${version} (not defined)` });
  const GREG = 122192928000000000n; // 100 ns ticks between 1582-10-15 and 1970-01-01
  let ms: number | null = null;
  if (version === 1) ms = Number((BigInt(`0x${hex.slice(13, 16)}${hex.slice(8, 12)}${hex.slice(0, 8)}`) - GREG) / 10000n);
  else if (version === 6) ms = Number((BigInt(`0x${hex.slice(0, 12)}${hex.slice(13, 16)}`) - GREG) / 10000n);
  else if (version === 7) ms = parseInt(hex.slice(0, 12), 16);
  if (ms !== null) {
    const d = new Date(ms);
    rows.push({ label: 'Time', value: isNaN(d.getTime()) ? 'Out of range' : d.toISOString() }, { label: 'Unix time', value: `${ms} ms` });
  }
  if (version === 1 || version === 6) {
    const node = hex.slice(20);
    rows.push({ label: 'Clock sequence', value: String(parseInt(hex.slice(16, 20), 16) & 0x3fff) },
      { label: 'Node', value: node.match(/.{2}/g)!.join(':'), hint: parseInt(node.slice(0, 2), 16) & 1 ? 'Random node (multicast bit set), not a network card address' : 'May be a network card (MAC) address' });
  }
  if (version === 4) rows.push({ label: 'Random bits', value: '122' });
  if (version === 7) rows.push({ label: 'Random bits', value: '74 (some generators use part of them as a counter)' });
  rows.push({ label: 'As an integer', value: BigInt(`0x${hex}`).toString() }, { label: 'URN', value: `urn:uuid:${canonical}` });
  return rows;
}

const NANO_ALPHABETS: Record<string, string> = {
  default: 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict',
  alnum: CHARSETS.digits + CHARSETS.upper + CHARSETS.lower,
  lower: CHARSETS.digits + CHARSETS.lower,
  nolook: '346789ABCDEFGHJKLMNPQRTUVWXYabcdefghijkmnpqrtwxyz',
  hex: '0123456789abcdef',
  digits: CHARSETS.digits,
};

const countOpt = (def = 5) => ({ id: 'count', label: 'How many', kind: 'number' as const, default: def, min: 1, max: 5000, step: 1 });
const AGAIN = 'Press Cmd/Ctrl+Enter for a new set.';

export default defineTool({
  id: 'id-generators', name: 'ID and String Generators', category: 'developer', icon: 'Fingerprint',
  description: 'UUIDs (versions 1, 3, 4, 5, 6, 7), ULIDs, Nano IDs and random strings, one or in bulk, plus a decoder that reads the version, time and node out of a UUID or ULID.',
  keywords: ['guid', 'unique id', 'random', 'ulid', 'uuid decoder', 'uuid inspector', 'uuid validator'],
  modes: [
    { id: 'uuid-generator', name: 'UUID and ULID',
      help: {
        summary: 'Generates UUIDs, the 36-character identifiers (such as 3f2b8c1e-...) that programs use to label records so that two never collide, and ULIDs, a shorter sortable alternative. It can also decode an existing UUID or ULID to show its version and the time hidden inside it.',
        steps: [
          'Choose a version. Use v4 for a plain random ID, or v7 if the IDs should sort by creation time (good for database keys).',
          'Set how many you need, up to 5,000, and the formatting.',
          'Copy or download the list. Press Cmd/Ctrl+Enter for a new set.',
          'To decode an ID you already have, paste it into "Inspect a UUID or ULID" and open the Decoded tab.',
        ],
        example: { input: 'Version v5, namespace DNS, name example.com', output: 'cfbff0d1-9375-5685-968c-48ce8b15ae17', note: 'v3 and v5 always give the same UUID for the same name and namespace.' },
        notes: [
          'v1, v6, v7 and ULID contain the time they were made, readable by anyone who has the ID. Do not use them where the creation time must stay private.',
          'v1 and v6 here use a random node value, not this computer\'s network address.',
          'v3 and v5 are not random: they are a fingerprint of the name. Use them to get a stable ID for a known string, never as a secret.',
          'UUIDs identify things; they are not passwords or access tokens. For a secret, use Random string or a key generator.',
        ],
      },
      description: `Version 1, 4, 6 and 7 UUIDs and ULIDs are generated; version 3 and 5 are derived from a name. Paste an existing UUID or ULID into Inspect to decode it. ${AGAIN}`,
      keywords: ['guid', 'uuid v4', 'uuid v7', 'uuid v5', 'uuid v1', 'bulk uuid', 'ulid', 'uuid decode', 'uuid validate', 'uuid timestamp'],
      options: [
        { id: 'version', label: 'Version', kind: 'select', default: 'v4', choices: [
          { value: 'v4', label: 'v4 (random)' }, { value: 'v7', label: 'v7 (time ordered)' }, { value: 'v1', label: 'v1 (time and node)' },
          { value: 'v6', label: 'v6 (reordered v1)' }, { value: 'v5', label: 'v5 (name, SHA-1)' }, { value: 'v3', label: 'v3 (name, MD5)' }, { value: 'ulid', label: 'ULID (time ordered, Base32)' }, { value: 'nil', label: 'Nil (all zeros)' }, { value: 'max', label: 'Max (all ones)' }] },
        { ...countOpt(), showIf: (o) => !['v5', 'v3', 'nil', 'max'].includes(o.version) },
        { id: 'namespace', label: 'Namespace', kind: 'select', default: 'dns', help: 'Says what kind of name you are giving: DNS for a domain name, URL for a web address. The same name in a different namespace gives a different UUID.', showIf: (o) => o.version === 'v5' || o.version === 'v3',
          choices: [{ value: 'dns', label: 'DNS' }, { value: 'url', label: 'URL' }, { value: 'oid', label: 'OID' }, { value: 'x500', label: 'X.500' }, { value: 'custom', label: 'Custom UUID' }] },
        { id: 'customNs', label: 'Namespace UUID', kind: 'text', placeholder: '6ba7b810-9dad-11d1-80b4-00c04fd430c8', showIf: (o) => (o.version === 'v5' || o.version === 'v3') && o.namespace === 'custom' },
        { id: 'name', label: 'Names (one per line)', kind: 'text', multiline: true, default: 'example.com', showIf: (o) => o.version === 'v5' || o.version === 'v3' },
        { id: 'upper', label: 'Uppercase', kind: 'toggle', showIf: (o) => o.version !== 'ulid' },
        { id: 'hyphens', label: 'Hyphens', kind: 'toggle', default: true, showIf: (o) => o.version !== 'ulid' },
        { id: 'braces', label: 'Wrap in braces', kind: 'toggle', help: 'Writes {uuid}, the form used by Windows and .NET.', showIf: (o) => o.version !== 'ulid' },
        { id: 'inspect', label: 'Inspect a UUID or ULID', kind: 'text', placeholder: 'Paste one to decode its version and time', help: 'Adds a Decoded tab. Leave empty to only generate.' },
      ],
      run: async ({ opt }) => {
        const isUlid = opt.version === 'ulid';
        const list = await makeUuids({ ...opt, upper: isUlid ? undefined : opt.upper, version: opt.version, count: ['nil', 'max'].includes(opt.version) ? 1 : count(opt.count, 1, 5000) });
        const ids = { kind: 'code' as const, filename: isUlid ? 'ulids.txt' : 'uuids.txt', value: list.join('\n') };
        const probe = String(opt.inspect ?? '').trim();
        if (!probe) return ids;
        return { kind: 'multi', parts: [{ title: 'Decoded', output: { kind: 'kv', rows: inspectId(probe) } }, { title: 'Generated', output: ids }] };
      } },
    { id: 'nanoid-generator', name: 'Nano ID',
      help: {
        summary: 'Generates Nano IDs: short random identifiers that are safe to put in URLs. At the default 21 characters they are about as collision-proof as a UUID but much shorter.',
        example: { output: '8UkvZZk7C8PHrom1gG8I7\nQVWvLO6j_eJwXv8cTbR5I', note: 'Random each time: 21 characters from A-Z a-z 0-9 _ -, 126 bits each.' },
        steps: [
          'Choose the length and how many.',
          'Pick an alphabet, or type your own characters.',
          'Check the Strength tab before shortening the length: it shows how many IDs you can make before a clash becomes likely.',
        ],
        notes: [
          'Shorter IDs and smaller alphabets collide sooner. "IDs for a 1% collision chance" is the number of IDs after which there is a 1 in 100 chance that two are the same.',
          'The standard alphabet includes _ and -, so an ID can start or end with either. Choose "Letters and digits" if that is a problem.',
          'Repeated characters in a custom alphabet are counted once.',
        ],
      },
      description: `Short URL-safe identifiers. ${AGAIN}`, keywords: ['nanoid', 'short id'],
      options: [
        { id: 'length', label: 'Length', kind: 'range', default: 21, min: 4, max: 64, unit: ' chars' },
        countOpt(),
        { id: 'alphabet', label: 'Alphabet', kind: 'select', default: 'default', choices: [
          { value: 'default', label: 'Standard (A-Z a-z 0-9 _ -)' }, { value: 'alnum', label: 'Letters and digits' }, { value: 'lower', label: 'Lowercase and digits' },
          { value: 'nolook', label: 'No look-alike characters' }, { value: 'hex', label: 'Hex' }, { value: 'digits', label: 'Digits only' }, { value: 'custom', label: 'Custom' }] },
        { id: 'custom', label: 'Custom alphabet', kind: 'text', default: 'abcdef123456', showIf: (o) => o.alphabet === 'custom' },
      ],
      run: async ({ opt }) => {
        const { customAlphabet } = await import('nanoid');
        const alphabet = opt.alphabet === 'custom' ? [...new Set([...String(opt.custom)])].join('') : NANO_ALPHABETS[opt.alphabet];
        if (alphabet.length < 2) throw new Error('A custom alphabet needs at least 2 different characters.');
        if (alphabet.length > 256) throw new Error('A custom alphabet can have at most 256 characters.');
        const len = count(opt.length, 1, 256, 'a length');
        const make = customAlphabet(alphabet, len);
        const ids = Array.from({ length: count(opt.count, 1, 5000) }, () => make());
        return { kind: 'multi', parts: [
          { title: 'IDs', output: { kind: 'code', value: ids.join('\n'), filename: 'nanoids.txt' } },
          { title: 'Strength', output: { kind: 'kv', rows: [
            { label: 'Entropy per ID', value: `${entropyBits(alphabet.length, len).toFixed(1)} bits` },
            { label: 'Alphabet size', value: String(alphabet.length) },
            { label: 'IDs for a 1% collision chance', value: `about ${Math.sqrt(2 * Math.pow(2, entropyBits(alphabet.length, len)) * 0.01005).toExponential(2)}`, hint: 'Birthday bound' },
          ] } },
        ] };
      } },
    { id: 'random-string', name: 'Random string',
      help: {
        summary: 'Generates random strings from the kinds of characters you choose. Use it for tokens, API keys, test data or passwords. The randomness comes from the browser\'s cryptographic generator, so the output is suitable for secrets.',
        example: { output: 'tNwEnhUVUSgU9mR5E5uFSckC\nK2K33D6RPG4mcx1Xr9EQi3MD', note: 'Random each time: 24 letters and digits, about 143 bits each.' },
        steps: [
          'Set the length and how many strings.',
          'Turn the character sets on or off, or type the exact characters to use.',
          'Copy the strings. The Strength tab shows the entropy, a measure of how hard a string is to guess.',
        ],
        notes: [
          'Each character is picked independently, so a string is not guaranteed to contain one of every chosen kind. If a password rule demands a digit and a symbol, check the result or generate again.',
          'As a rough guide, 128 bits of entropy or more is strong enough for any secret.',
          'The prefix is added in front and is not counted in the length or the entropy.',
          'Nothing is stored. Once you leave or regenerate, the strings are gone.',
        ],
      },
      description: `Cryptographically random strings from the character sets you choose. ${AGAIN}`, keywords: ['random text', 'token', 'password'],
      options: [
        { id: 'length', label: 'Length', kind: 'range', default: 24, min: 1, max: 256, unit: ' chars' },
        countOpt(),
        { id: 'lower', label: 'Lowercase a-z', kind: 'toggle', default: true },
        { id: 'upper', label: 'Uppercase A-Z', kind: 'toggle', default: true },
        { id: 'digits', label: 'Digits 0-9', kind: 'toggle', default: true },
        { id: 'symbols', label: 'Symbols', kind: 'toggle' },
        { id: 'noLookalikes', label: 'Leave out look-alikes', help: '0 O 1 l I |', kind: 'toggle' },
        { id: 'custom', label: 'Custom characters', kind: 'text', help: 'When filled in, only these characters are used.' },
        { id: 'prefix', label: 'Prefix', kind: 'text', placeholder: 'for example usr_' },
      ],
      run: ({ opt }) => {
        const alphabet = buildAlphabet(opt);
        if (!alphabet) throw new Error('Turn on at least one character set, or enter custom characters.');
        const len = count(opt.length, 1, 4096, 'a length');
        const list = Array.from({ length: count(opt.count, 1, 5000) }, () => (opt.prefix ?? '') + randomFrom(alphabet, len));
        return { kind: 'multi', parts: [
          { title: 'Strings', output: { kind: 'code', value: list.join('\n'), filename: 'random-strings.txt' } },
          { title: 'Strength', output: { kind: 'kv', rows: [
            { label: 'Entropy per string', value: `${entropyBits(alphabet.length, len).toFixed(1)} bits` },
            { label: 'Alphabet size', value: String(alphabet.length) },
            { label: 'Alphabet', value: alphabet },
          ] } },
        ] };
      } },
  ],
});
