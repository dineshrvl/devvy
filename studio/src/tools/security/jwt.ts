import { defineTool, type KvRow, type Output } from '~/core/types';
import { text } from '~/tools/_shared/files';

export const SAMPLE_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZS5jb20iLCJzdWIiOiJ1c2VyXzg0MjEiLCJhdWQiOiJkZXZ2eS1hcGkiLCJuYW1lIjoiU2FtIENhcnRlciIsInJvbGUiOiJhZG1pbiIsImlhdCI6MTc2NzIyNTYwMCwibmJmIjoxNzY3MjI1NjAwLCJleHAiOjE3NjcyMjkyMDAsImp0aSI6ImI3ZjNjMmExIn0.76cfiCZuO4ro7NPpb2G3zxuQkQyE7spLm7EDIOVHOn4';

export type Severity = 'High' | 'Medium' | 'Low' | 'Info';
export interface Finding { severity: Severity; message: string }
export interface JwtReport {
  kind: 'JWS' | 'JWE';
  header: Record<string, any>;
  payload: Record<string, any> | null;
  signature: Uint8Array;
  signingInput: string;
  status: string;
  expired: boolean;
  findings: Finding[];
}

const CLAIMS: Record<string, string> = {
  iss: 'Issuer', sub: 'Subject', aud: 'Audience', exp: 'Expires', nbf: 'Not valid before', iat: 'Issued at', jti: 'Token ID',
  azp: 'Authorised party', scope: 'Scope', scp: 'Scope', nonce: 'Nonce', auth_time: 'Signed in at', sid: 'Session ID', name: 'Name', email: 'Email',
  email_verified: 'Email verified', preferred_username: 'Username', given_name: 'Given name', family_name: 'Family name', roles: 'Roles', role: 'Role',
  groups: 'Groups', tid: 'Tenant ID', oid: 'Object ID', client_id: 'Client ID', acr: 'Authentication level', amr: 'Authentication methods', at_hash: 'Access token hash', updated_at: 'Profile updated at',
};
const TIME_CLAIMS = new Set(['exp', 'nbf', 'iat', 'auth_time', 'updated_at']);
const ALGS: Record<string, string> = {
  HS256: 'HMAC with SHA-256 (shared secret)', HS384: 'HMAC with SHA-384 (shared secret)', HS512: 'HMAC with SHA-512 (shared secret)',
  RS256: 'RSA PKCS#1 v1.5 with SHA-256', RS384: 'RSA PKCS#1 v1.5 with SHA-384', RS512: 'RSA PKCS#1 v1.5 with SHA-512',
  PS256: 'RSA-PSS with SHA-256', PS384: 'RSA-PSS with SHA-384', PS512: 'RSA-PSS with SHA-512',
  ES256: 'ECDSA P-256 with SHA-256', ES384: 'ECDSA P-384 with SHA-384', ES512: 'ECDSA P-521 with SHA-512', ES256K: 'ECDSA secp256k1 with SHA-256', EdDSA: 'EdDSA (Ed25519 or Ed448)', none: 'None (unsigned)',
};
/** Secrets that appear in tutorials and defaults. A token signed with one of these can be forged by anyone. */
export const WEAK_SECRETS = ['secret', 'password', 'changeme', 'your-256-bit-secret', 'your-secret-key', 'secretkey', 'mysecret', 'jwt-secret', 'jwt_secret', 'supersecret', 'key', 'test', 'admin', '123456', '12345678', 'qwerty', 'letmein', 'default', 'private', 'token', 'dev', 'development', 'changeit', 'shhhhh', 'keyboard cat', 's3cr3t', 'topsecret', 'example', 'a-string-secret-at-least-256-bits-long', ''];

export function b64urlBytes(s: string): Uint8Array {
  const clean = s.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.replace(/=/g, '').length % 4 === 1) throw new Error('bad base64url');
  const bin = atob(clean.replace(/=/g, '').padEnd(Math.ceil(clean.replace(/=/g, '').length / 4) * 4, '='));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function part(s: string, what: string): Record<string, any> {
  let json: string;
  try { json = new TextDecoder('utf-8', { fatal: true }).decode(b64urlBytes(s)); } catch { throw new Error(`The ${what} is not valid Base64URL text.`); }
  let v: unknown;
  try { v = JSON.parse(json); } catch { throw new Error(`The ${what} decodes, but it is not JSON.`); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`The ${what} is not a JSON object.`);
  return v as Record<string, any>;
}

export function relative(seconds: number): string {
  const a = Math.abs(seconds);
  const [v, unit] = a < 60 ? [a, 'second'] : a < 3600 ? [a / 60, 'minute'] : a < 86400 ? [a / 3600, 'hour'] : a < 86400 * 365 ? [a / 86400, 'day'] : [a / (86400 * 365.25), 'year'];
  const n = Math.round(v as number);
  const str = `${n.toLocaleString()} ${unit}${n === 1 ? '' : 's'}`;
  return seconds >= 0 ? `in ${str}` : `${str} ago`;
}
const duration = (seconds: number) => relative(seconds).replace(/^in /, '').replace(/ ago$/, '');
/** Seconds since 1970 from a time claim. Values that are clearly milliseconds are converted. */
const asSeconds = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? (v > 1e11 ? v / 1000 : v) : null);
export function humanTime(v: unknown, now: number): string {
  const s = asSeconds(v);
  if (s === null) return String(v);
  const d = new Date(s * 1000);
  if (isNaN(d.getTime())) return String(v);
  return `${d.toISOString().replace('.000Z', 'Z')} (${relative(s - now)})`;
}

/** Decodes a token and lists what is wrong or risky about it. `now` is in seconds. Nothing is verified here. */
export function inspectJwt(raw: string, now = Date.now() / 1000): JwtReport {
  const token = raw.trim().replace(/^authorization:\s*/i, '').replace(/^bearer\s+/i, '').replace(/^["']|["']$/g, '').replace(/\s+/g, '');
  const parts = token.split('.');
  if (parts.length !== 3 && parts.length !== 5) throw new Error(`A JWT has three parts separated by dots (five when encrypted). This text has ${parts.length}.`);
  const header = part(parts[0], 'header');
  const findings: Finding[] = [];
  const add = (severity: Severity, message: string) => findings.push({ severity, message });
  if (parts.length === 5) {
    add('Info', `This is an encrypted token (JWE) using ${header.alg ?? 'an unnamed'} key management and ${header.enc ?? 'unnamed'} content encryption. The claims cannot be read without the key.`);
    return { kind: 'JWE', header, payload: null, signature: new Uint8Array(0), signingInput: '', status: 'Encrypted token: only the header is readable', expired: false, findings };
  }
  const payload = part(parts[1], 'payload');
  let signature: Uint8Array;
  try { signature = b64urlBytes(parts[2]); } catch { throw new Error('The signature is not valid Base64URL text.'); }

  const alg = typeof header.alg === 'string' ? header.alg : '';
  const unsigned = alg.toLowerCase() === 'none';
  if (!alg) add('High', 'The header has no "alg". A verifier cannot know how the token was signed.');
  else if (unsigned) add('High', 'Algorithm is "none": the token is unsigned and anyone can change its contents. Verifiers must reject it.');
  else if (!ALGS[alg]) add('Medium', `"${alg}" is not a standard JWT signing algorithm.`);
  if (!unsigned && alg && !signature.length) add('High', `The header says ${alg}, but the signature is empty. The token cannot be verified.`);
  if (unsigned && signature.length) add('Low', 'The token claims to be unsigned but still carries a signature.');
  if (alg.startsWith('HS')) {
    add('Info', `${alg} uses one shared secret for signing and verifying. Anyone who can verify can also issue tokens, so the secret must be long and random.`);
    const expect = { HS256: 32, HS384: 48, HS512: 64 }[alg];
    if (expect && signature.length && signature.length !== expect) add('Medium', `An ${alg} signature is ${expect} bytes. This one is ${signature.length}.`);
  }
  for (const k of ['jku', 'x5u', 'jwk', 'x5c']) if (k in header) add('Medium', `The header carries "${k}", which points the verifier at a key chosen by whoever made the token. A verifier that trusts it can be tricked.`);
  if (typeof header.kid === 'string' && /[\\/'";]|\.\.|\s/.test(header.kid)) add('Medium', 'The "kid" contains path or quote characters. Verifiers that look keys up by file path or SQL query can be attacked through it.');
  if (Array.isArray(header.crit)) add('Info', `The header marks ${header.crit.join(', ')} as critical: verifiers must understand these fields.`);
  if (header.zip) add('Low', 'The header declares compression, which is unusual for signed tokens.');

  const exp = asSeconds(payload.exp), nbf = asSeconds(payload.nbf), iat = asSeconds(payload.iat);
  for (const k of ['exp', 'nbf', 'iat']) {
    if (k in payload && typeof payload[k] !== 'number') add('Medium', `"${k}" should be a number of seconds since 1970, but it is ${JSON.stringify(payload[k])}.`);
    else if (typeof payload[k] === 'number' && payload[k] > 1e11) add('Low', `"${k}" looks like milliseconds. The standard uses seconds, so many verifiers will read it as a date far in the future.`);
  }
  const expired = exp !== null && exp <= now;
  if (expired) add('High', `Expired ${relative(exp! - now)}.`);
  if (!('exp' in payload)) add('Medium', 'There is no "exp" claim, so the token never expires. A leaked copy stays usable for ever.');
  if (nbf !== null && nbf > now) add('Medium', `Not valid yet. It becomes valid ${relative(nbf - now)}.`);
  if (iat !== null && iat > now + 300) add('Low', `"iat" is ${relative(iat - now)}: the token says it was issued in the future. The issuer's clock may be wrong.`);
  if (exp !== null && iat !== null && exp - iat > 86400 * 30) add('Low', `Long lifetime: valid for ${duration(exp - iat)} from issue. Short-lived tokens limit the damage of a leak.`);
  if (exp !== null && nbf !== null && nbf >= exp) add('Medium', 'The token expires before it becomes valid ("nbf" is not before "exp").');
  const sensitive = Object.keys(payload).filter((k) => /pass(word|wd)?$|secret|api[_-]?key|private[_-]?key|ssn|credit|card[_-]?number|cvv|pin$/i.test(k));
  if (sensitive.length) add('Medium', `The payload contains ${sensitive.map((k) => `"${k}"`).join(', ')}. A JWT payload is only encoded, not encrypted: anyone holding the token can read it.`);
  if (!('iss' in payload)) add('Info', 'No issuer ("iss"). Verifiers usually check who issued a token.');
  if (!('aud' in payload)) add('Info', 'No audience ("aud"). Without it a token made for one service may be accepted by another.');

  const status = unsigned ? 'Unsigned token' : expired ? `Expired ${relative(exp! - now)}`
    : nbf !== null && nbf > now ? `Not valid until ${relative(nbf - now).replace(/^in /, '')} from now`
    : exp !== null ? `Not expired: ${duration(exp - now)} left` : 'No expiry set';
  return { kind: 'JWS', header, payload, signature, signingInput: `${parts[0]}.${parts[1]}`, status, expired, findings };
}

const HASH: Record<string, string> = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };
export async function verifyHmac(r: JwtReport, secret: string): Promise<boolean> {
  const hash = HASH[r.header.alg];
  if (!hash) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', (secret ? enc.encode(secret) : new Uint8Array(1)) as BufferSource, { name: 'HMAC', hash }, false, ['sign']);
  // An empty key cannot be imported everywhere, so a single zero byte stands in for it (HMAC pads keys with zeros, so the result is the same).
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(r.signingInput) as BufferSource));
  if (mac.length !== r.signature.length) return false;
  let diff = 0;
  for (let i = 0; i < mac.length; i++) diff |= mac[i] ^ r.signature[i];
  return diff === 0;
}
/** Tries well-known secrets against an HMAC token. Returns the one that matches, or null. */
export async function findWeakSecret(r: JwtReport): Promise<string | null> {
  if (!HASH[r.header.alg] || !r.signature.length) return null;
  for (const s of WEAK_SECRETS) if (await verifyHmac(r, s)) return s;
  return null;
}
/** Checks the signature with a shared secret (HMAC) or a public key in PEM or JWK form. */
export async function verifyWith(token: string, r: JwtReport, key: string): Promise<{ ok: boolean; note: string }> {
  const alg = String(r.header.alg ?? '');
  if (HASH[alg]) return (await verifyHmac(r, key)) ? { ok: true, note: 'Signature matches this secret' } : { ok: false, note: 'Signature does not match this secret' };
  if (alg.toLowerCase() === 'none' || !alg) return { ok: false, note: 'There is no signature to verify' };
  try {
    const jose = await import('jose');
    const k = key.trim();
    const pub = k.startsWith('{') ? await jose.importJWK(JSON.parse(k), alg) : /BEGIN CERTIFICATE/.test(k) ? await jose.importX509(k, alg) : await jose.importSPKI(k, alg);
    await jose.compactVerify(token, pub);
    return { ok: true, note: 'Signature matches this public key' };
  } catch (e) {
    const msg = (e as Error).message || '';
    return { ok: false, note: /signature verification failed/i.test(msg) ? 'Signature does not match this public key' : `The key could not be used: ${msg}` };
  }
}

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
const ORDER: Severity[] = ['High', 'Medium', 'Low', 'Info'];

export default defineTool({
  id: 'jwt-inspect', name: 'JWT Inspector', category: 'security', icon: 'ScanSearch',
  description: 'Decode a JSON Web Token, read its claims with real dates, and see what is expired, unsigned or risky.',
  keywords: ['jwt', 'json web token', 'decode', 'bearer', 'claims', 'oauth'],
  modes: [
    { id: 'jwt-inspect', name: 'Inspect JWT',
      help: {
        summary: 'Opens up a JWT (JSON Web Token) and shows what is inside. A JWT is the long string, usually starting with "eyJ", that websites and APIs use to prove who you are after signing in. This tool decodes its contents, turns the dates into readable times, and lists anything expired, unsigned or risky. Use it to debug a login problem or to review how tokens are issued.',
        steps: [
          'Paste the token. A leading "Bearer" or "Authorization:" is ignored.',
          'Read the Claims tab: who issued the token, who it is for, and when it expires. A claim is one named fact inside the token.',
          'Open Findings for problems, sorted from High to Info.',
          'To check the signature, enter the shared secret (for HS256, HS384 or HS512 tokens) or the public key (for the others) in the options.',
        ],
        notes: [
          'Decoding is not verifying. Anyone can read a JWT and anyone can write one. Only a signature check with the right key shows that the token is genuine and unchanged, and without a key the tool says "Not checked".',
          'A JWT payload is encoded, not encrypted. Do not paste real production tokens into tools you do not trust; this one works entirely on this device.',
          'Expiry is judged against the clock of this device. A wrong clock gives a wrong verdict.',
          'A public key can be given in PEM form (the text block starting "-----BEGIN PUBLIC KEY-----"), as an X.509 certificate or as a JWK (a key written as JSON). Private keys are not needed and should not be pasted.',
          'The weak-secret test tries about 30 secrets from tutorials and defaults, such as "secret". Passing it does not mean the real secret is strong.',
          'Encrypted tokens (JWE, five parts separated by dots) show only their header. The contents cannot be read without the key and this tool does not decrypt them.',
          'The findings are general good-practice checks. Whether an issuer or audience is correct for your system is something only your system can decide.',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'Token', sample: SAMPLE_JWT, placeholder: 'Paste a JWT (eyJ...). A leading "Bearer" is fine.' }],
      options: [
        { id: 'key', label: 'Secret or public key (optional)', kind: 'text', multiline: true, placeholder: 'HMAC secret, PEM public key or JWK', help: 'Checks the signature on this device. Leave empty to only decode. Like other fields, it is kept with this tab on this device until you press Clear.' },
        { id: 'weak', label: 'Test well-known weak secrets', kind: 'toggle', default: true, help: 'For HMAC tokens, tries secrets such as "secret" and "password".' },
      ],
      run: async (ctx) => {
        const src = text(ctx);
        const now = Date.now() / 1000;
        const r = inspectJwt(src, now);
        const token = src.trim().replace(/^authorization:\s*/i, '').replace(/^bearer\s+/i, '').replace(/^["']|["']$/g, '').replace(/\s+/g, '');
        const alg = String(r.header.alg ?? '');
        let verified = 'Not checked. Add the secret or public key in the options to verify it.';
        if (r.kind === 'JWS') {
          const key = String(ctx.opt.key ?? '');
          if (key) {
            const v = await verifyWith(token, r, key);
            verified = v.note;
            r.findings.unshift({ severity: v.ok ? 'Info' : 'High', message: v.ok ? 'The signature is valid for the key you gave.' : `${v.note}. The token was changed, or this is the wrong key.` });
          }
          if (ctx.opt.weak) {
            const weak = await findWeakSecret(r);
            if (weak !== null) r.findings.unshift({ severity: 'High', message: `Signed with the well-known secret ${JSON.stringify(weak)}. Anyone can forge tokens that this secret accepts.` });
          }
        }
        const findings = [...r.findings].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
        const worst = findings[0]?.severity;
        const rows: KvRow[] = [
          { label: 'Status', value: r.status, hint: worst === 'High' || worst === 'Medium' ? `${findings.filter((f) => f.severity === 'High' || f.severity === 'Medium').length} issue(s) to look at in Findings` : 'Decoded only. Decoding does not prove a token is genuine.' },
          { label: 'Algorithm', value: alg ? `${alg}${ALGS[alg] ? `: ${ALGS[alg]}` : ''}` : 'Not stated' },
        ];
        for (const [k, v] of Object.entries(r.header)) if (k !== 'alg') rows.push({ label: k === 'typ' ? 'Type' : k === 'kid' ? 'Key ID' : k === 'enc' ? 'Content encryption' : `Header: ${k}`, value: show(v) });
        if (r.payload) {
          for (const [k, v] of Object.entries(r.payload)) rows.push({ label: CLAIMS[k] ?? k, hint: CLAIMS[k] ? k : undefined, value: TIME_CLAIMS.has(k) ? humanTime(v, now) : show(v) });
          rows.push({ label: 'Signature', value: r.signature.length ? `${r.signature.length} bytes` : 'None', hint: verified });
        }
        const parts: { title: string; output: Output }[] = [
          { title: 'Claims', output: { kind: 'kv', hero: true, rows } },
          { title: `Findings (${findings.filter((f) => f.severity !== 'Info').length})`, output: { kind: 'kv', rows: findings.length ? findings.map((f) => ({ label: f.severity, value: f.message })) : [{ label: 'Info', value: 'Nothing unusual found.' }] } },
          { title: 'Header', output: { kind: 'code', language: 'json', value: JSON.stringify(r.header, null, 2), filename: 'jwt-header.json' } },
        ];
        if (r.payload) parts.push({ title: 'Payload', output: { kind: 'code', language: 'json', value: JSON.stringify(r.payload, null, 2), filename: 'jwt-payload.json' } });
        return { kind: 'multi', parts };
      } },
  ],
});
