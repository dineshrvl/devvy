/**
 * vCard (.vcf) 2.1, 3.0 and 4.0: read and write contacts, with line folding, escaping, quoted-printable,
 * photos, and the column layouts of Google Contacts and Outlook CSV exports. Plain code, no dependencies.
 */

export interface Typed { value: string; type: string }
export interface Address { type: string; pobox: string; ext: string; street: string; city: string; region: string; postal: string; country: string }
export interface Photo { data?: Uint8Array; mime?: string; uri?: string }
export interface Contact {
  fn: string; family: string; given: string; middle: string; prefix: string; suffix: string; nickname: string;
  org: string; department: string; title: string; emails: Typed[]; phones: Typed[]; addresses: Address[]; urls: string[];
  bday: string; note: string; categories: string[]; photo?: Photo; uid?: string;
}
export const emptyContact = (): Contact => ({ fn: '', family: '', given: '', middle: '', prefix: '', suffix: '', nickname: '', org: '', department: '', title: '', emails: [], phones: [], addresses: [], urls: [], bday: '', note: '', categories: [] });
export const emptyAddress = (type = ''): Address => ({ type, pobox: '', ext: '', street: '', city: '', region: '', postal: '', country: '' });

// ---------------------------------------------------------------- escaping, folding

/** Text value escaping (RFC 6350 3.4): backslash, comma, semicolon and line breaks. */
export const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
export function unescapeText(s: string): string {
  return s.replace(/\\([\\,;nN:])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}
/** Split on a separator that is not escaped with a backslash. */
export function splitEscaped(s: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) { cur += s[i] + s[i + 1]; i++; continue; }
    if (s[i] === sep) { out.push(cur); cur = ''; continue; }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

const enc = new TextEncoder();
/** Fold a content line at 75 octets (UTF-8), never inside a character: continuation lines start with one space. */
export function foldLine(line: string): string {
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length ? 74 : 75;
    if (bytes + n > limit) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
/** Undo folding: a line break followed by a space or tab joins the lines. */
export const unfold = (s: string) => s.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '');

// ---------------------------------------------------------------- content lines

export interface Prop { group: string; name: string; params: Record<string, string[]>; value: string }

/** One content line: group.NAME;PARAM=a,b;TYPE=x:value (parameter values may be quoted). */
export function parseLine(line: string): Prop | null {
  let i = 0, inQ = false;
  for (; i < line.length; i++) { const c = line[i]; if (c === '"') inQ = !inQ; else if (c === ':' && !inQ) break; }
  if (i >= line.length) return null;
  const head = line.slice(0, i), value = line.slice(i + 1);
  const parts = head.match(/(?:[^;"]|"[^"]*")+/g) ?? [];
  const [gn = '', ...ps] = parts;
  const dot = gn.lastIndexOf('.');
  const params: Record<string, string[]> = {};
  for (const p of ps) {
    const eq = p.indexOf('=');
    // vCard 2.1 allows bare types: TEL;CELL;HOME:…
    const k = (eq < 0 ? 'TYPE' : p.slice(0, eq)).trim().toUpperCase();
    const v = eq < 0 ? p : p.slice(eq + 1);
    const vals = (v.match(/(?:[^,"]|"[^"]*")+/g) ?? []).map((x) => x.replace(/^"|"$/g, ''));
    (params[k] ??= []).push(...vals);
  }
  return { group: dot > 0 ? gn.slice(0, dot) : '', name: (dot > 0 ? gn.slice(dot + 1) : gn).trim().toUpperCase(), params, value };
}

function decodeQp(s: string, charset: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(s.charCodeAt(i) & 255);
  }
  try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)); } catch { return new TextDecoder('utf-8').decode(new Uint8Array(bytes)); }
}
const b64bytes = (s: string) => { const bin = atob(s.replace(/\s+/g, '')); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; };
export const bytesB64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

const TYPE_WORDS = ['work', 'home', 'cell', 'mobile', 'fax', 'pager', 'main', 'other', 'iphone', 'voice', 'text', 'video', 'internet', 'pref', 'x-mobile'];
function typeOf(p: Prop): string {
  const t = (p.params.TYPE ?? []).flatMap((x) => x.split(',')).map((x) => x.toLowerCase()).filter((x) => x && x !== 'internet' && x !== 'voice' && x !== 'pref');
  const out = t.filter((x) => TYPE_WORDS.includes(x) || /^x-/.test(x)).map((x) => (x === 'mobile' || x === 'x-mobile' || x === 'iphone' ? 'cell' : x));
  return [...new Set(out)].join(',');
}
const IMG_MIME: Record<string, string> = { jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

/** Every contact in a .vcf file (any version; several cards in one file). */
export function parseVcards(text: string): Contact[] {
  const src = unfold(text.replace(/^\uFEFF/, ''));
  // vCard 2.1 quoted-printable soft line breaks: a line ending in "=" continues on the next.
  const lines = src.split('\n').reduce<string[]>((acc, l) => {
    const prev = acc[acc.length - 1];
    if (prev !== undefined && /QUOTED-PRINTABLE/i.test(prev.split(':')[0]) && prev.endsWith('=')) acc[acc.length - 1] = prev.slice(0, -1) + l;
    else acc.push(l);
    return acc;
  }, []);
  const out: Contact[] = [];
  let c: Contact | null = null;
  const labels = new Map<string, string>();
  const pending: { group: string; list: Typed[]; idx: number }[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim()) continue;
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN' && /^vcard$/i.test(p.value.trim())) { c = emptyContact(); labels.clear(); pending.length = 0; continue; }
    if (p.name === 'END' && /^vcard$/i.test(p.value.trim())) {
      if (c) {
        for (const x of pending) { const l = labels.get(x.group); if (l) x.list[x.idx].type = l; }
        if (!c.fn) c.fn = [c.prefix, c.given, c.middle, c.family, c.suffix].filter(Boolean).join(' ') || c.org || c.emails[0]?.value || '';
        out.push(c);
      }
      c = null; continue;
    }
    if (!c) continue;
    const encoding = (p.params.ENCODING?.[0] ?? '').toUpperCase();
    const charset = p.params.CHARSET?.[0] ?? '';
    let value = encoding === 'QUOTED-PRINTABLE' ? decodeQp(p.value, charset) : p.value;
    const text1 = () => unescapeText(value);
    switch (p.name) {
      case 'FN': c.fn = text1(); break;
      case 'N': { const [fam = '', giv = '', mid = '', pre = '', suf = ''] = splitEscaped(value, ';').map(unescapeText); Object.assign(c, { family: fam, given: giv, middle: mid, prefix: pre, suffix: suf }); break; }
      case 'NICKNAME': c.nickname = splitEscaped(value, ',').map(unescapeText).join(', '); break;
      case 'ORG': { const [o = '', ...dep] = splitEscaped(value, ';').map(unescapeText); c.org = o; c.department = dep.filter(Boolean).join(', '); break; }
      case 'TITLE': c.title = text1(); break;
      case 'EMAIL': c.emails.push({ value: text1().replace(/^mailto:/i, ''), type: typeOf(p) }); if (p.group) pending.push({ group: p.group, list: c.emails, idx: c.emails.length - 1 }); break;
      case 'TEL': c.phones.push({ value: text1().replace(/^tel:/i, ''), type: typeOf(p) }); if (p.group) pending.push({ group: p.group, list: c.phones, idx: c.phones.length - 1 }); break;
      case 'ADR': {
        const [pobox = '', ext = '', street = '', city = '', region = '', postal = '', country = ''] = splitEscaped(value, ';').map(unescapeText);
        c.addresses.push({ type: typeOf(p), pobox, ext, street, city, region, postal, country }); break;
      }
      case 'URL': c.urls.push(text1()); break;
      case 'BDAY': c.bday = normaliseDate(value.trim()); break;
      case 'NOTE': c.note = text1(); break;
      case 'CATEGORIES': c.categories = splitEscaped(value, ',').map(unescapeText).filter(Boolean); break;
      case 'UID': c.uid = value.trim(); break;
      case 'X-ABLABEL': labels.set(p.group, text1().replace(/^_\$!<(.*)>!\$_$/, '$1').toLowerCase()); break;
      case 'PHOTO': {
        value = value.trim();
        const m = /^data:([^;,]+)?(;base64)?,(.*)$/is.exec(value);
        if (m) { c.photo = { mime: m[1] || 'image/jpeg', data: m[2] ? b64bytes(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3])) }; break; }
        if (encoding === 'B' || encoding === 'BASE64') {
          const t = (p.params.TYPE?.[0] ?? 'jpeg').toLowerCase().replace(/^image\//, '');
          try { c.photo = { mime: IMG_MIME[t] ?? 'image/jpeg', data: b64bytes(value) }; } catch { /* a broken photo is left out */ }
          break;
        }
        if (/^https?:/i.test(value) || (p.params.VALUE?.[0] ?? '').toLowerCase() === 'uri') c.photo = { uri: value };
        break;
      }
      default: break;
    }
  }
  return out;
}

/** BDAY in any of the usual forms (19850412, 1985-04-12, --0412) as YYYY-MM-DD or --MM-DD. */
export function normaliseDate(v: string): string {
  let m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^--(\d{2})-?(\d{2})/.exec(v);
  if (m) return `--${m[1]}-${m[2]}`;
  return v;
}

// ---------------------------------------------------------------- writing

export type VcardVersion = '3.0' | '4.0';

function sniffMime(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp';
  return 'image/jpeg';
}

/** One contact as a vCard: CRLF line ends, folded at 75 octets, values escaped. */
export function writeVcard(c: Contact, version: VcardVersion = '3.0'): string {
  const v4 = version === '4.0';
  const L: string[] = ['BEGIN:VCARD', `VERSION:${version}`];
  const t = (types: string) => {
    const list = types.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!list.length) return '';
    return v4 ? `;TYPE=${list.length > 1 ? `"${list.join(',')}"` : list[0]}` : `;TYPE=${list.map((x) => x.toUpperCase()).join(',')}`;
  };
  const fn = c.fn || [c.prefix, c.given, c.middle, c.family, c.suffix].filter(Boolean).join(' ') || c.org || c.emails[0]?.value || 'Unnamed';
  L.push(`FN:${escapeText(fn)}`);
  L.push(`N:${[c.family, c.given, c.middle, c.prefix, c.suffix].map((x) => escapeText(x ?? '')).join(';')}`);
  if (c.nickname) L.push(`NICKNAME:${c.nickname.split(/\s*,\s*/).map(escapeText).join(',')}`);
  if (c.org || c.department) L.push(`ORG:${escapeText(c.org)}${c.department ? `;${escapeText(c.department)}` : ''}`);
  if (c.title) L.push(`TITLE:${escapeText(c.title)}`);
  for (const e of c.emails) if (e.value) L.push(v4 ? `EMAIL${t(e.type)}:${escapeText(e.value)}` : `EMAIL;TYPE=INTERNET${t(e.type).replace(/^;TYPE=/, ',')}:${escapeText(e.value)}`);
  // vCard 4 makes TEL a tel: URI by default; VALUE=text keeps the number exactly as it was written.
  for (const p of c.phones) if (p.value) L.push(`TEL${v4 ? ';VALUE=text' : ''}${t(p.type)}:${escapeText(p.value)}`);
  for (const a of c.addresses) {
    if (![a.pobox, a.ext, a.street, a.city, a.region, a.postal, a.country].some(Boolean)) continue;
    L.push(`ADR${t(a.type)}:${[a.pobox, a.ext, a.street, a.city, a.region, a.postal, a.country].map((x) => escapeText(x ?? '')).join(';')}`);
  }
  for (const u of c.urls) if (u) L.push(`URL:${u}`);
  if (c.bday) L.push(`BDAY:${v4 ? c.bday.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1$2$3').replace(/^--(\d{2})-(\d{2})$/, '--$1$2') : c.bday}`);
  if (c.categories.length) L.push(`CATEGORIES:${c.categories.map(escapeText).join(',')}`);
  if (c.note) L.push(`NOTE:${escapeText(c.note)}`);
  if (c.photo?.data?.length) {
    const mime = c.photo.mime || sniffMime(c.photo.data);
    L.push(v4 ? `PHOTO:data:${mime};base64,${bytesB64(c.photo.data)}` : `PHOTO;ENCODING=b;TYPE=${mime.replace(/^image\//, '').toUpperCase()}:${bytesB64(c.photo.data)}`);
  } else if (c.photo?.uri) L.push(v4 ? `PHOTO:${c.photo.uri}` : `PHOTO;VALUE=uri:${c.photo.uri}`);
  if (c.uid) L.push(`UID:${c.uid}`);
  L.push('END:VCARD');
  return L.map(foldLine).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- sheets: Google, Outlook and any columns

export type Field = 'fn' | 'given' | 'family' | 'middle' | 'prefix' | 'suffix' | 'nickname' | 'org' | 'department' | 'title'
  | 'email' | 'email-work' | 'email-home' | 'phone' | 'mobile' | 'phone-work' | 'phone-home' | 'fax'
  | 'street' | 'city' | 'region' | 'postal' | 'country' | 'street-work' | 'city-work' | 'region-work' | 'postal-work' | 'country-work'
  | 'url' | 'bday' | 'note' | 'categories' | 'photo' | 'skip';

export const FIELDS: Field[] = ['fn', 'given', 'family', 'middle', 'prefix', 'suffix', 'nickname', 'org', 'department', 'title', 'email', 'email-work', 'email-home', 'phone', 'mobile', 'phone-work', 'phone-home', 'fax',
  'street', 'city', 'region', 'postal', 'country', 'street-work', 'city-work', 'region-work', 'postal-work', 'country-work', 'url', 'bday', 'note', 'categories', 'photo', 'skip'];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Column name (normalised) to field, for the usual names in Google, Outlook, Apple and hand-made sheets. */
const GUESS: [RegExp, Field][] = [
  [/^(full name|name|display name|contact|contact name|fn)$/, 'fn'],
  [/^(first name|given name|first|forename|given)$/, 'given'], [/^(last name|family name|surname|last|family)$/, 'family'],
  [/^(middle name|additional name|middle)$/, 'middle'], [/^(title prefix|name prefix|prefix|salutation)$/, 'prefix'], [/^(name suffix|suffix)$/, 'suffix'],
  [/^(nickname|nick name)$/, 'nickname'],
  [/^(company|organization|organisation|organization name|organization 1 name|org|employer|business)$/, 'org'], [/^(department|organization department|organization 1 department)$/, 'department'],
  [/^(job title|title|organization title|organization 1 title|position|role)$/, 'title'],
  [/^(e mail address|email address|email|e mail|mail|e mail 1 value|email 1|primary email)$/, 'email'], [/^(work email|business email|e mail 2 address)$/, 'email-work'], [/^(home email|personal email|e mail 3 address)$/, 'email-home'],
  [/^(mobile phone|mobile|cell|cell phone|mobile number|cellphone)$/, 'mobile'], [/^(business phone|work phone|office phone|work)$/, 'phone-work'], [/^(home phone|home)$/, 'phone-home'],
  [/^(phone|telephone|phone number|tel|primary phone|phone 1 value|other phone)$/, 'phone'], [/^(business fax|fax|home fax)$/, 'fax'],
  [/^(home street|street|address|street address|address 1 street|address line 1|address 1)$/, 'street'], [/^(home city|city|town|address 1 city)$/, 'city'],
  [/^(home state|state|region|province|county|address 1 region)$/, 'region'], [/^(home postal code|postal code|zip|zip code|postcode|address 1 postal code)$/, 'postal'],
  [/^(home country region|country|country region|address 1 country)$/, 'country'],
  [/^(business street|work street|address 2 street)$/, 'street-work'], [/^(business city|work city|address 2 city)$/, 'city-work'], [/^(business state|work state|address 2 region)$/, 'region-work'],
  [/^(business postal code|work postal code|address 2 postal code)$/, 'postal-work'], [/^(business country region|work country|address 2 country)$/, 'country-work'],
  [/^(web page|website|url|web site|homepage|website 1 value)$/, 'url'], [/^(birthday|bday|date of birth|dob|birth date)$/, 'bday'],
  [/^(notes|note|comments|comment)$/, 'note'], [/^(categories|groups|labels|group membership|category)$/, 'categories'], [/^(photo|picture|image|avatar|photo url)$/, 'photo'],
];

/** Pick the field for each column: the mapping text wins, then the usual names, then Google's numbered columns. */
export function guessFields(headers: string[], mapping = ''): Field[] {
  const over = new Map<string, Field>();
  for (const line of mapping.split(/\n|;/)) {
    const m = /^\s*(.+?)\s*(?:=|->|:)\s*([a-z-]+)\s*$/i.exec(line);
    if (m && (FIELDS as string[]).includes(m[2].toLowerCase())) over.set(norm(m[1]), m[2].toLowerCase() as Field);
  }
  return headers.map((h) => {
    const n = norm(h);
    // Google's numbered columns (E-mail 1 - Value, Address 1 - City…) are read as groups by googlePairs.
    if (/^(e-?mail|phone|website|address)\s*\d+\s*-/i.test(h.trim()) && !over.has(n)) return 'skip';
    if (over.has(n)) return over.get(n)!;
    for (const [re, f] of GUESS) if (re.test(n)) return f;
    return 'skip';
  });
}

/** Google's "E-mail 1 - Label / E-mail 1 - Value" style column pairs, read as typed lists. */
function googlePairs(headers: string[], row: string[], c: Contact) {
  const groups = new Map<string, { label?: string; value?: string }>();
  headers.forEach((h, i) => {
    const m = /^(e-?mail|phone|website)\s*(\d+)\s*-\s*(type|label|value)$/i.exec(h.trim());
    if (!m) return;
    const key = `${m[1].toLowerCase().replace('-', '')}${m[2]}`;
    const g = groups.get(key) ?? {};
    if (/value/i.test(m[3])) g.value = row[i]; else g.label = row[i];
    groups.set(key, g);
  });
  for (const [key, g] of groups) {
    const vals = (g.value ?? '').split(/\s*:::\s*/).filter(Boolean);
    const type = (g.label ?? '').replace(/^\*\s*/, '').toLowerCase().replace('mobile', 'cell');
    for (const v of vals) {
      if (key.startsWith('email')) c.emails.push({ value: v, type });
      else if (key.startsWith('phone')) c.phones.push({ value: v, type });
      else c.urls.push(v);
    }
  }
  // Google's numbered addresses
  const addr = new Map<string, Address>();
  headers.forEach((h, i) => {
    const m = /^address\s*(\d+)\s*-\s*(type|label|street|city|region|postal code|country|po box|extended address)$/i.exec(h.trim());
    if (!m || !row[i]) return;
    const a = addr.get(m[1]) ?? emptyAddress();
    const k = m[2].toLowerCase();
    if (k === 'type' || k === 'label') a.type = row[i].replace(/^\*\s*/, '').toLowerCase();
    else if (k === 'postal code') a.postal = row[i]; else if (k === 'po box') a.pobox = row[i]; else if (k === 'extended address') a.ext = row[i];
    else (a as unknown as Record<string, string>)[k] = row[i];
    addr.set(m[1], a);
  });
  c.addresses.push(...addr.values());
}

/** Contacts from sheet rows (the first row is the header). Photos named in a photo column are looked up in `photos`. */
export function rowsToContacts(rows: string[][], o: { mapping?: string; photos?: Map<string, Photo> } = {}): { contacts: Contact[]; fields: Field[] } {
  const [headers = [], ...body] = rows;
  const fields = guessFields(headers, o.mapping);
  const contacts: Contact[] = [];
  for (const row of body) {
    if (!row.some((v) => String(v ?? '').trim())) continue;
    const c = emptyContact();
    const home = emptyAddress('home'), work = emptyAddress('work');
    fields.forEach((f, i) => {
      const v = String(row[i] ?? '').trim();
      if (!v) return;
      switch (f) {
        case 'fn': case 'given': case 'family': case 'middle': case 'prefix': case 'suffix': case 'nickname': case 'org': case 'department': case 'title': case 'note': c[f] = v; break;
        case 'email': case 'email-work': case 'email-home': for (const e of v.split(/\s*(?:;|:::)\s*/)) if (e) c.emails.push({ value: e, type: f === 'email' ? '' : f.slice(6) }); break;
        case 'phone': case 'mobile': case 'phone-work': case 'phone-home': case 'fax':
          for (const p of v.split(/\s*(?:;|:::)\s*/)) if (p) c.phones.push({ value: p, type: f === 'phone' ? '' : f === 'mobile' ? 'cell' : f === 'fax' ? 'fax' : f.slice(6) }); break;
        case 'street': home.street = v; break; case 'city': home.city = v; break; case 'region': home.region = v; break; case 'postal': home.postal = v; break; case 'country': home.country = v; break;
        case 'street-work': work.street = v; break; case 'city-work': work.city = v; break; case 'region-work': work.region = v; break; case 'postal-work': work.postal = v; break; case 'country-work': work.country = v; break;
        case 'url': c.urls.push(v); break;
        case 'bday': c.bday = sheetDate(v); break;
        case 'categories': c.categories = v.split(/\s*(?:,|;|:::)\s*/).map((x) => x.replace(/^\*\s*/, '')).filter((x) => x && !/^myContacts$/i.test(x)); break;
        case 'photo': {
          const m = /^data:([^;,]+);base64,(.*)$/s.exec(v);
          if (m) c.photo = { mime: m[1], data: b64bytes(m[2]) };
          else if (o.photos?.has(v.toLowerCase())) c.photo = o.photos.get(v.toLowerCase());
          else if (/^https?:\/\//i.test(v)) c.photo = { uri: v };
          break;
        }
        default: break;
      }
    });
    googlePairs(headers, row.map((x) => String(x ?? '')), c);
    for (const a of [home, work]) if (a.street || a.city || a.region || a.postal || a.country) c.addresses.push(a);
    if (!c.fn) c.fn = [c.prefix, c.given, c.middle, c.family, c.suffix].filter(Boolean).join(' ');
    if (!c.fn && !c.org && !c.emails.length && !c.phones.length) continue;
    contacts.push(c);
  }
  return { contacts, fields };
}

/** A birthday cell as YYYY-MM-DD where it can be read (ISO, an Excel serial, d/m/y or m/d/y with a 4-digit year). */
export function sheetDate(v: string): string {
  if (/^\d{5}(\.\d+)?$/.test(v)) { const d = new Date(Math.round((Number(v) - 25569) * 86400000)); return d.toISOString().slice(0, 10); }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(v);
  if (m) { const [a, b] = [Number(m[1]), Number(m[2])]; const [mo, d] = a > 12 ? [b, a] : [a, b]; return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
  m = /^--(\d{2})-?(\d{2})$/.exec(v);
  if (m) return `--${m[1]}-${m[2]}`;
  return normaliseDate(v);
}

export type CsvLayout = 'simple' | 'google' | 'outlook';

const pick = (list: Typed[], want: string[], skip: Set<Typed>) => { const hit = list.find((x) => !skip.has(x) && want.some((w) => x.type.split(',').includes(w))); if (hit) skip.add(hit); return hit?.value ?? ''; };

/** Contacts as sheet rows in a layout Google Contacts, Outlook or any spreadsheet can import. */
export function contactsToRows(list: Contact[], layout: CsvLayout, photoNames: (c: Contact, i: number) => string = () => ''): string[][] {
  if (layout === 'google') {
    const maxE = Math.max(1, ...list.map((c) => c.emails.length)), maxP = Math.max(1, ...list.map((c) => c.phones.length)), maxA = Math.max(1, ...list.map((c) => c.addresses.length));
    const head = ['First Name', 'Middle Name', 'Last Name', 'Name Prefix', 'Name Suffix', 'Nickname', 'Birthday', 'Notes', 'Labels', 'Organization Name', 'Organization Title', 'Organization Department'];
    for (let i = 1; i <= maxE; i++) head.push(`E-mail ${i} - Label`, `E-mail ${i} - Value`);
    for (let i = 1; i <= maxP; i++) head.push(`Phone ${i} - Label`, `Phone ${i} - Value`);
    for (let i = 1; i <= maxA; i++) head.push(`Address ${i} - Label`, `Address ${i} - Street`, `Address ${i} - City`, `Address ${i} - PO Box`, `Address ${i} - Region`, `Address ${i} - Postal Code`, `Address ${i} - Country`, `Address ${i} - Extended Address`);
    head.push('Website 1 - Label', 'Website 1 - Value');
    const label = (t: string) => { const x = t.split(',')[0] ?? ''; return x === 'cell' ? 'Mobile' : x ? x[0].toUpperCase() + x.slice(1) : ''; };
    const rows = list.map((c) => {
      const r = [c.given, c.middle, c.family, c.prefix, c.suffix, c.nickname, c.bday, c.note, [...c.categories, '* myContacts'].join(' ::: '), c.org, c.title, c.department];
      for (let i = 0; i < maxE; i++) r.push(label(c.emails[i]?.type ?? ''), c.emails[i]?.value ?? '');
      for (let i = 0; i < maxP; i++) r.push(label(c.phones[i]?.type ?? ''), c.phones[i]?.value ?? '');
      for (let i = 0; i < maxA; i++) { const a = c.addresses[i]; r.push(label(a?.type ?? ''), a?.street ?? '', a?.city ?? '', a?.pobox ?? '', a?.region ?? '', a?.postal ?? '', a?.country ?? '', a?.ext ?? ''); }
      r.push(c.urls[0] ? 'Website' : '', c.urls[0] ?? '');
      if (!c.given && !c.family && c.fn) r[0] = c.fn;
      return r;
    });
    return [head, ...rows];
  }
  if (layout === 'outlook') {
    const head = ['Title', 'First Name', 'Middle Name', 'Last Name', 'Suffix', 'Company', 'Department', 'Job Title', 'E-mail Address', 'E-mail 2 Address', 'E-mail 3 Address',
      'Business Phone', 'Home Phone', 'Mobile Phone', 'Other Phone', 'Business Fax', 'Business Street', 'Business City', 'Business State', 'Business Postal Code', 'Business Country/Region',
      'Home Street', 'Home City', 'Home State', 'Home Postal Code', 'Home Country/Region', 'Birthday', 'Web Page', 'Notes', 'Categories'];
    const rows = list.map((c) => {
      const used = new Set<Typed>();
      const work = c.addresses.find((a) => a.type.includes('work')) ?? emptyAddress();
      const home = c.addresses.find((a) => a !== work && !a.type.includes('work')) ?? emptyAddress();
      const bp = pick(c.phones, ['work'], used), hp = pick(c.phones, ['home'], used), mp = pick(c.phones, ['cell'], used), fax = pick(c.phones, ['fax'], used);
      const op = c.phones.find((p) => !used.has(p))?.value ?? '';
      const [given, family] = c.given || c.family ? [c.given, c.family] : [c.fn, ''];
      return [c.prefix, given, c.middle, family, c.suffix, c.org, c.department, c.title, c.emails[0]?.value ?? '', c.emails[1]?.value ?? '', c.emails[2]?.value ?? '',
        bp, hp, mp, op, fax, work.street, work.city, work.region, work.postal, work.country, home.street, home.city, home.region, home.postal, home.country,
        /^\d{4}-\d{2}-\d{2}$/.test(c.bday) ? `${Number(c.bday.slice(5, 7))}/${Number(c.bday.slice(8, 10))}/${c.bday.slice(0, 4)}` : c.bday, c.urls[0] ?? '', c.note, c.categories.join(';')];
    });
    return [head, ...rows];
  }
  const head = ['Name', 'First name', 'Last name', 'Company', 'Job title', 'Email', 'Email 2', 'Mobile', 'Phone', 'Work phone', 'Street', 'City', 'Region', 'Postal code', 'Country', 'Website', 'Birthday', 'Notes', 'Groups', 'Photo'];
  const rows = list.map((c, i) => {
    const used = new Set<Typed>();
    const mobile = pick(c.phones, ['cell'], used), work = pick(c.phones, ['work'], used);
    const phone = c.phones.find((p) => !used.has(p))?.value ?? '';
    const a = c.addresses[0] ?? emptyAddress();
    return [c.fn, c.given, c.family, c.org, c.title, c.emails[0]?.value ?? '', c.emails.slice(1).map((e) => e.value).join('; '), mobile, phone, work,
      [a.street, a.ext].filter(Boolean).join(', '), a.city, a.region, a.postal, a.country, c.urls.join('; '), c.bday, c.note, c.categories.join(', '), photoNames(c, i) || c.photo?.uri || ''];
  });
  return [head, ...rows];
}
