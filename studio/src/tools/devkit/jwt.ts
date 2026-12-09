import { defineTool, Idle } from '~/core/types';
import { fromBase64 } from './_random';
import { jwtInspectMode } from '~/tools/security/jwt';

export interface DecodedJwt { header: Record<string, any>; payload: Record<string, any>; signature: string; signingInput: string }

const b64json = (part: string, what: string) => {
  let textValue: string;
  try { textValue = new TextDecoder('utf-8', { fatal: true }).decode(fromBase64(part)); }
  catch { throw new Error(`The ${what} is not valid Base64URL.`); }
  try { return JSON.parse(textValue); }
  catch { throw new Error(`The ${what} is not valid JSON.`); }
};

/** Split and decode a JWT without checking its signature. */
export function decodeJwt(token: string): DecodedJwt {
  const t = token.trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  const parts = t.split('.');
  if (parts.length === 5) throw new Error('This is an encrypted token (JWE, five parts). Its contents cannot be read without the key.');
  if (parts.length !== 3) throw new Error(`A JWT has three parts separated by dots. This text has ${parts.length}.`);
  const header = b64json(parts[0], 'header'), payload = b64json(parts[1], 'payload');
  if (!header || typeof header !== 'object') throw new Error('The header is not a JSON object.');
  return { header, payload, signature: parts[2], signingInput: `${parts[0]}.${parts[1]}` };
}

export function span(sec: number): string {
  const a = Math.abs(Math.round(sec));
  const d = Math.floor(a / 86400), h = Math.floor((a % 86400) / 3600), m = Math.floor((a % 3600) / 60), s = a % 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, (!d && !h) && `${s}s`].filter(Boolean).join(' ') || '0s';
}

/** Expiry state of a payload at a given time (seconds since the epoch). */
export function expiryStatus(payload: Record<string, any>, now = Date.now() / 1000): { state: 'valid' | 'expired' | 'not-yet-valid' | 'no-expiry'; text: string } {
  if (typeof payload?.nbf === 'number' && now < payload.nbf) return { state: 'not-yet-valid', text: `Not valid yet (starts in ${span(payload.nbf - now)})` };
  if (typeof payload?.exp !== 'number') return { state: 'no-expiry', text: 'No expiry claim (never expires)' };
  return now >= payload.exp ? { state: 'expired', text: `Expired ${span(now - payload.exp)} ago` } : { state: 'valid', text: `Valid, expires in ${span(payload.exp - now)}` };
}

/** Problems a careful reviewer would point out in a token's header and claims. */
export function jwtWarnings(d: DecodedJwt): string[] {
  const out: string[] = [], p = d.payload ?? {}, h = d.header ?? {};
  if (String(h.alg ?? 'none').toLowerCase() === 'none') out.push('alg is "none": the token is unsigned and anyone can forge it.');
  if (typeof p !== 'object' || Array.isArray(p)) { out.push('The payload is not a JSON object, so it carries no claims.'); return out; }
  for (const k of ['exp', 'nbf', 'iat']) {
    const v = p[k];
    if (v === undefined) continue;
    if (typeof v !== 'number') out.push(`${k} must be a number of seconds; it is ${typeof v === 'string' ? 'a string' : typeof v}.`);
    else if (v > 1e11) out.push(`${k} looks like milliseconds. JWT times are in seconds, so this is read as year ${new Date(v * 1000).getUTCFullYear() || 'far in the future'}.`);
  }
  if (typeof p.exp === 'number' && typeof p.iat === 'number' && p.exp <= p.iat) out.push('exp is not after iat: the token was never valid.');
  if (typeof p.exp === 'number' && typeof p.nbf === 'number' && p.exp <= p.nbf) out.push('exp is not after nbf: the token is never valid.');
  if (typeof p.iat === 'number' && p.iat < 1e11 && p.iat > Date.now() / 1000 + 300) out.push('iat is in the future.');
  if (h.jku || h.x5u || h.jwk) out.push(`The header carries its own key reference (${['jku', 'x5u', 'jwk'].filter((k) => h[k]).join(', ')}). Never trust a key the token supplies.`);
  if (h.crit) out.push('The header lists critical extensions (crit) that a verifier must understand.');
  return out;
}

const CLAIMS: Record<string, string> = { iss: 'Issuer', sub: 'Subject', aud: 'Audience', jti: 'Token ID', iat: 'Issued at', nbf: 'Not before', exp: 'Expires' };
const when = (v: unknown) => typeof v === 'number' ? `${new Date(v * 1000).toISOString()}  (${new Date(v * 1000).toLocaleString()})` : String(v);

/** Drop the private members of a JWK so a pasted private key can still check a signature. */
function publicJwk(jwk: any) {
  if (!jwk || typeof jwk !== 'object' || jwk.kty === 'oct') return jwk;
  const { d, p, q, dp, dq, qi, oth, key_ops, ...pub } = jwk;
  return pub;
}

async function keyFor(alg: string, secret: string, base64: boolean, pem: string, forSigning: boolean, kid?: string): Promise<CryptoKey> {
  const jose = await import('jose');
  if (alg.startsWith('HS')) {
    if (!secret) throw new Error('Enter the shared secret.');
    let bytes: Uint8Array;
    try { bytes = base64 ? fromBase64(secret) : new TextEncoder().encode(secret); }
    catch { throw new Error('The secret is not valid Base64.'); }
    if (!bytes.length) throw new Error('Enter the shared secret.');
    return crypto.subtle.importKey('raw', bytes as BufferSource, { name: 'HMAC', hash: `SHA-${alg.slice(2)}` }, false, ['sign', 'verify']);
  }
  let p = pem.trim();
  if (!p) throw new Error(forSigning ? 'Paste a private key in PEM or JWK format.' : 'Paste a public key in PEM or JWK format.');
  if (p.startsWith('{')) {
    // A JWK, or a JWKS (the document served at /.well-known/jwks.json) from which the key is picked by its kid.
    let jwk: any;
    try { jwk = JSON.parse(p); } catch { throw new Error('The key looks like JSON but could not be parsed as a JWK.'); }
    if (Array.isArray(jwk?.keys)) {
      const keys = jwk.keys as any[];
      const hit = (kid !== undefined ? keys.find((k) => k?.kid === kid) : undefined) ?? (keys.length === 1 ? keys[0] : keys.find((k) => k?.alg === alg));
      if (!hit) throw new Error(kid !== undefined ? `The key set has no key with kid "${kid}".` : 'The key set has several keys and the token names none (no kid). Paste the one key to use.');
      jwk = hit;
    }
    if (forSigning && jwk?.d === undefined && jwk?.kty !== 'oct') throw new Error('Signing needs a private JWK (one with a "d" value).');
    try {
      const key = await jose.importJWK(forSigning ? jwk : publicJwk(jwk), alg);
      if (key instanceof Uint8Array) throw new Error('symmetric JWKs belong in the secret field');
      return key as CryptoKey;
    } catch (e) { throw new Error(`The JWK could not be read for ${alg}: ${(e as Error).message}`); }
  }
  if (/BEGIN RSA (PRIVATE|PUBLIC) KEY/.test(p)) {
    // PKCS#1 is not accepted by WebCrypto. Re-wrap it as PKCS#8 / SPKI.
    const forge = (await import('node-forge')).default;
    p = /PRIVATE/.test(p)
      ? forge.pki.privateKeyInfoToPem(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(forge.pki.privateKeyFromPem(p))))
      : forge.pki.publicKeyToPem(forge.pki.publicKeyFromPem(p));
  }
  try {
    if (forSigning) {
      if (!/PRIVATE KEY/.test(p)) throw new Error('Signing needs a private key (-----BEGIN PRIVATE KEY-----).');
      return await jose.importPKCS8(p, alg);
    }
    if (/BEGIN CERTIFICATE/.test(p)) return await jose.importX509(p, alg);
    if (/PRIVATE KEY/.test(p)) throw new Error('Paste the public key, not the private key, to check a signature.');
    return await jose.importSPKI(p, alg);
  } catch (e) {
    throw new Error(`The key could not be read for ${alg}: ${(e as Error).message}`);
  }
}

export async function signJwt(payload: Record<string, any>, o: { alg: string; secret?: string; secretBase64?: boolean; privateKey?: string; header?: Record<string, any> }): Promise<string> {
  const jose = await import('jose');
  const key = await keyFor(o.alg, o.secret ?? '', !!o.secretBase64, o.privateKey ?? '', true);
  return new jose.SignJWT(payload).setProtectedHeader({ typ: 'JWT', ...o.header, alg: o.alg }).sign(key);
}

export async function verifyJwt(token: string, o: { secret?: string; secretBase64?: boolean; publicKey?: string }): Promise<{ ok: boolean; reason?: string }> {
  const jose = await import('jose');
  const t = token.trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  const { header } = decodeJwt(t);
  const alg = String(header.alg ?? '');
  if (!alg || alg === 'none') return { ok: false, reason: 'The token is unsigned (alg "none").' };
  const key = await keyFor(alg, o.secret ?? '', !!o.secretBase64, o.publicKey ?? '', false, typeof header.kid === 'string' ? header.kid : undefined);
  try { await jose.compactVerify(t, key); return { ok: true }; }
  catch (e) { return { ok: false, reason: (e as Error).message }; }
}

const SAMPLE_TOKEN = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSBMb3ZlbGFjZSIsInJvbGUiOiJhZG1pbiIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.zr2vsMd2-DJOKgMuyfBBQYwKPr6DTg8lCm4zzugd42k';
/** The secret the sample token is signed with (also the default secret in Sign). */
export const SAMPLE_SECRET = 'change-this-secret-change-this-secret';
const SAMPLE_PAYLOAD = JSON.stringify({ sub: '1234567890', name: 'Ada Lovelace', role: 'admin' }, null, 2);
const ALG_CHOICES = ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'].map((v) => ({ value: v, label: v }));

export default defineTool({
  id: 'jwt-tools', name: 'JWT', category: 'security', icon: 'KeyRound',
  description: 'Decode, check, review and sign JSON Web Tokens on this device. The security review flags expired, unsigned and weakly signed tokens. Signatures are checked with a shared secret, a PEM key or certificate, a JWK, or a JWKS key set; HS, RS, PS, ES and EdDSA algorithms are supported.',
  keywords: ['json web token', 'bearer', 'jws', 'jwt inspector', 'jwt security'],
  modes: [
    { id: 'jwt-decoder', name: 'Decode',
      help: {
        summary: 'A JWT (JSON Web Token) is the long three-part string, separated by dots, that many sites and APIs use to prove who you are after sign-in. This decodes one so you can read what it claims (who it is for, when it expires) and, if you supply the key, checks whether its signature is genuine.',
        example: { input: 'The sample token (signed with the sample secret)', output: 'Status     Valid, expires 2100-01-01\nSignature  Not checked (add a secret or public key)\nAlgorithm  HS256\nSubject    1234567890', note: 'Enter the sample secret shown under the Secret option to see "Signature is valid".' },
        steps: [
          'Paste the token. A leading "Bearer " and any line breaks are ignored.',
          'Read Summary for the expiry status, algorithm and standard claims. Payload and Header show the full JSON.',
          'To check the signature, enter the shared secret (for HS256, HS384, HS512) or paste the public key, certificate, JWK or JWKS (for RS, PS, ES and EdDSA).',
        ],
        notes: [
          'Anyone can read a JWT: the contents are only Base64URL-encoded, not encrypted. Decoding one proves nothing about who made it. Only a valid signature does.',
          'Signature and Status are separate checks. A token can have a valid signature and still be expired; a server would reject it.',
          'Warnings point out risky tokens: alg "none" (unsigned), times given in milliseconds, or a header that supplies its own key.',
          'Encrypted tokens (JWE, five parts) cannot be read.',
          'The token and keys stay on this device. Even so, treat a live token like a password and avoid pasting production tokens into tools you do not control.',
          'Times are shown in UTC and in this device\'s local time.',
        ],
      },
      description: 'Decoding does not prove a token is genuine. Add the secret or public key to check the signature.', keywords: ['jwt debugger', 'jwt verify', 'token expiry'],
      inputs: [{ id: 'src', kind: 'code', label: 'Token', sample: SAMPLE_TOKEN }],
      options: [
        { id: 'secret', label: 'Secret (HS algorithms)', kind: 'text', placeholder: 'Optional, to check the signature', help: `The sample token is signed with: ${SAMPLE_SECRET}` },
        { id: 'secretBase64', label: 'Secret is Base64', kind: 'toggle', help: 'Turn on if the secret you were given is Base64 text that stands for raw bytes. Leave off to use the characters as typed.' },
        { id: 'publicKey', label: 'Public key: PEM, certificate, JWK or JWKS', kind: 'text', multiline: true, placeholder: '-----BEGIN PUBLIC KEY-----  or  {"kty":"RSA",...}  or  {"keys":[...]}', help: 'From a JWKS (the JSON served at /.well-known/jwks.json) the key matching the token\'s kid is used.' },
      ],
      run: async ({ input, opt }) => {
        if (!input.src?.trim()) throw new Idle();
        const d = decodeJwt(input.src);
        const st = expiryStatus(d.payload);
        const alg = String(d.header.alg ?? 'none');
        let sig = 'Not checked (add a secret or public key)';
        const hasKey = alg.startsWith('HS') ? !!opt.secret : !!String(opt.publicKey ?? '').trim();
        if (alg === 'none') sig = 'Unsigned token (alg "none"). Do not trust it.';
        else if (hasKey) { const v = await verifyJwt(input.src, opt); sig = v.ok ? 'Signature is valid' : `Signature is NOT valid (${v.reason})`; }
        const notes = jwtWarnings(d);
        const rows = [
          { label: 'Status', value: st.text },
          { label: 'Signature', value: sig },
          { label: 'Algorithm', value: alg },
          ...(d.header.kid ? [{ label: 'Key ID', value: String(d.header.kid) }] : []),
          ...(notes.length ? [{ label: 'Warnings', value: notes.join('\n') }] : []),
          ...Object.keys(CLAIMS).filter((k) => d.payload?.[k] !== undefined).map((k) => ({
            label: CLAIMS[k], hint: k,
            value: ['iat', 'nbf', 'exp'].includes(k) ? when(d.payload[k]) : typeof d.payload[k] === 'string' ? d.payload[k] : JSON.stringify(d.payload[k]) })),
        ];
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows } },
          { title: 'Payload', output: { kind: 'code', language: 'json', value: JSON.stringify(d.payload, null, 2), filename: 'payload.json' } },
          { title: 'Header', output: { kind: 'code', language: 'json', value: JSON.stringify(d.header, null, 2), filename: 'header.json' } },
          { title: 'Signature', output: { kind: 'kv', rows: [{ label: 'Base64URL', value: d.signature || '(empty)' }, { label: 'Hex', value: d.signature ? Array.from(fromBase64(d.signature), (x) => x.toString(16).padStart(2, '0')).join('') : '' }, { label: 'Signed text', value: d.signingInput }] } },
        ] };
      } },
    jwtInspectMode,
    { id: 'jwt-generator', name: 'Sign',
      help: {
        summary: 'Creates a signed JWT (JSON Web Token) from a JSON payload, for testing an API or a login flow.',
        example: { input: '{"sub": "1234567890", "name": "Ada Lovelace", "role": "admin"}  with HS256 and a secret', output: 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIi...\nExpiry  Valid, expires in 59m 59s', note: 'iat and exp are added from the options; the Authorization header is shown ready to copy.' },
        steps: [
          'Write the payload as a JSON object, for example {"sub": "123", "role": "admin"}.',
          'Choose the algorithm. HS256 uses one shared secret. The RS, PS, ES and EdDSA families need a private key, which you can make in Key and Secret Generators.',
          'Set how long the token should last, then copy the token or the ready Authorization header from Details.',
        ],
        notes: [
          'The token is only accepted by a server that holds the same secret or the matching public key.',
          'iat (issued at) and exp (expiry) are added for you unless the payload already has them.',
          'For HS algorithms the secret should be at least as long as the hash: 32 bytes for HS256, 48 for HS384, 64 for HS512. Details shows whether yours is.',
          'The default secret is a public sample value. Replace it for anything real.',
          'A new token is made on every run because iat changes.',
        ],
      },
      description: 'The key stays on this device.', keywords: ['create jwt', 'sign token', 'hs256', 'rs256'],
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'Payload (JSON)', sample: SAMPLE_PAYLOAD }],
      options: [
        { id: 'alg', label: 'Algorithm', kind: 'select', default: 'HS256', help: 'HS: one shared secret signs and checks. RS, PS, ES and EdDSA: a private key signs and the public key checks.', choices: ALG_CHOICES },
        { id: 'secret', label: 'Secret', kind: 'text', default: SAMPLE_SECRET, showIf: (o) => String(o.alg).startsWith('HS') },
        { id: 'secretBase64', label: 'Secret is Base64', kind: 'toggle', showIf: (o) => String(o.alg).startsWith('HS') },
        { id: 'privateKey', label: 'Private key (PEM or JWK)', kind: 'text', multiline: true, placeholder: '-----BEGIN PRIVATE KEY-----', help: 'PKCS#8, PKCS#1 for RSA, or a private JWK. Make one in Key Generators.', showIf: (o) => !String(o.alg).startsWith('HS') },
        { id: 'iat', label: 'Add issued-at (iat)', kind: 'toggle', default: true },
        { id: 'expMin', label: 'Expires after', kind: 'number', default: 60, min: 0, unit: 'min', help: '0 adds no expiry. An exp in the payload is kept.' },
        { id: 'kid', label: 'Key ID (kid)', kind: 'text', placeholder: 'Optional', help: 'Written into the header so a verifier with several keys knows which one to use.' },
      ],
      run: async ({ input, opt }) => {
        if (!input.src?.trim()) throw new Idle();
        let payload: any;
        try { payload = JSON.parse(input.src); } catch (e) { throw new Error(`The payload is not valid JSON: ${(e as Error).message}`); }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('The payload must be a JSON object.');
        const now = Math.floor(Date.now() / 1000);
        if (opt.iat && payload.iat === undefined) payload.iat = now;
        if (Number(opt.expMin) > 0 && payload.exp === undefined) payload.exp = now + Math.round(Number(opt.expMin) * 60);
        const alg = String(opt.alg);
        if (!alg.startsWith('HS') && !String(opt.privateKey ?? '').trim()) throw new Idle('Paste a private key to sign with');
        const token = await signJwt(payload, { alg, secret: opt.secret, secretBase64: opt.secretBase64, privateKey: opt.privateKey, header: opt.kid ? { kid: opt.kid } : undefined });
        const secretBytes = alg.startsWith('HS') ? (opt.secretBase64 ? fromBase64(opt.secret).length : new TextEncoder().encode(opt.secret).length) : 0;
        const need = Number(alg.slice(2)) / 8;
        return { kind: 'multi', parts: [
          { title: 'Token', output: { kind: 'code', value: token, filename: 'token.jwt' } },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Algorithm', value: alg },
            { label: 'Length', value: `${token.length} characters` },
            { label: 'Expiry', value: expiryStatus(payload).text },
            ...(alg.startsWith('HS') ? [{ label: 'Secret strength', value: secretBytes >= need ? `${secretBytes} bytes, long enough for ${alg}` : `${secretBytes} bytes. ${alg} should have at least ${need}.` }] : []),
            { label: 'Authorization header', value: `Bearer ${token}` },
          ] } },
          { title: 'Payload', output: { kind: 'code', language: 'json', value: JSON.stringify(payload, null, 2) } },
        ] };
      } },
  ],
});
