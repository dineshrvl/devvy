import { defineTool } from '~/core/types';
import { count, entropyBits, fromBase64, randomBytes, randomFrom, toBase64, toHex } from './_random';

/* ---------- PEM ---------- */
export function pem(label: string, der: ArrayBuffer | Uint8Array): string {
  const b64 = toBase64(der instanceof Uint8Array ? der : new Uint8Array(der));
  return `-----BEGIN ${label}-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END ${label}-----\n`;
}

/* ---------- SSH wire format ---------- */
const te = new TextEncoder();
const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export const sshString = (v: Uint8Array | string) => { const b = typeof v === 'string' ? te.encode(v) : v; return concat(u32(b.length), b); };
/** A positive big integer: leading zeros removed, one zero byte added when the top bit is set. */
export function sshMpint(v: Uint8Array): Uint8Array {
  let i = 0;
  while (i < v.length - 1 && v[i] === 0) i++;
  let b = v.subarray(i);
  if (b.length === 1 && b[0] === 0) return u32(0);
  if (b[0] & 0x80) b = concat(new Uint8Array([0]), b);
  return sshString(b);
}

export type SshType = 'ed25519' | 'rsa' | 'ecdsa';
const EC_CURVE: Record<string, { ssh: string; size: number }> = { 'P-256': { ssh: 'nistp256', size: 32 }, 'P-384': { ssh: 'nistp384', size: 48 }, 'P-521': { ssh: 'nistp521', size: 66 } };
const pad = (b: Uint8Array, size: number) => (b.length >= size ? b : concat(new Uint8Array(size - b.length), b));

/** Public key blob and the private fields (in OpenSSH order) from a private JWK. */
export function sshParts(jwk: JsonWebKey): { type: string; pub: Uint8Array; priv: Uint8Array } {
  const f = (k: keyof JsonWebKey) => fromBase64(String(jwk[k] ?? ''));
  if (jwk.kty === 'OKP' && jwk.crv === 'Ed25519') {
    const pubKey = f('x'), seed = f('d');
    return { type: 'ssh-ed25519', pub: concat(sshString('ssh-ed25519'), sshString(pubKey)),
      priv: concat(sshString('ssh-ed25519'), sshString(pubKey), sshString(concat(seed, pubKey))) };
  }
  if (jwk.kty === 'RSA') {
    return { type: 'ssh-rsa', pub: concat(sshString('ssh-rsa'), sshMpint(f('e')), sshMpint(f('n'))),
      priv: concat(sshString('ssh-rsa'), sshMpint(f('n')), sshMpint(f('e')), sshMpint(f('d')), sshMpint(f('qi')), sshMpint(f('p')), sshMpint(f('q'))) };
  }
  if (jwk.kty === 'EC' && EC_CURVE[jwk.crv ?? '']) {
    const c = EC_CURVE[jwk.crv!], type = `ecdsa-sha2-${c.ssh}`;
    const q = concat(new Uint8Array([4]), pad(f('x'), c.size), pad(f('y'), c.size));
    return { type, pub: concat(sshString(type), sshString(c.ssh), sshString(q)),
      priv: concat(sshString(type), sshString(c.ssh), sshString(q), sshMpint(f('d'))) };
  }
  throw new Error('This key type cannot be written in OpenSSH format.');
}

/** An unencrypted private key file in the current OpenSSH format (openssh-key-v1). */
export function opensshPrivateKey(jwk: JsonWebKey, comment: string, check = randomBytes(4)): string {
  const { pub, priv } = sshParts(jwk);
  let body = concat(check, check, priv, sshString(comment));
  const padLen = (8 - (body.length % 8)) % 8;
  body = concat(body, Uint8Array.from({ length: padLen }, (_, i) => i + 1));
  const blob = concat(te.encode('openssh-key-v1\0'), sshString('none'), sshString('none'), sshString(''), u32(1), sshString(pub), sshString(body));
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${toBase64(blob).match(/.{1,70}/g)!.join('\n')}\n-----END OPENSSH PRIVATE KEY-----\n`;
}
export function opensshPublicKey(jwk: JsonWebKey, comment: string): string {
  const { type, pub } = sshParts(jwk);
  return `${type} ${toBase64(pub)}${comment.trim() ? ` ${comment.trim()}` : ''}`;
}
export async function sshFingerprint(jwk: JsonWebKey): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', sshParts(jwk).pub as BufferSource));
  return `SHA256:${toBase64(d).replace(/=+$/, '')}`;
}

/* ---------- generation ---------- */
export type KeyAlgo = 'RSA' | 'ECDSA' | 'ECDH' | 'Ed25519' | 'X25519';
interface Pair { privateJwk: JsonWebKey; publicJwk: JsonWebKey; pkcs8: Uint8Array; spki: Uint8Array }

async function ed25519ViaForge(): Promise<Pair> {
  const forge = (await import('node-forge')).default;
  const kp = forge.pki.ed25519.generateKeyPair();
  const pubKey = new Uint8Array(kp.publicKey), seed = new Uint8Array(kp.privateKey).subarray(0, 32);
  const b64u = (b: Uint8Array) => toBase64(b, true);
  // Fixed DER prefixes for Ed25519 PKCS#8 and SPKI (RFC 8410).
  const pkcs8 = concat(new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]), seed);
  const spki = concat(new Uint8Array([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), pubKey);
  return { pkcs8, spki, publicJwk: { kty: 'OKP', crv: 'Ed25519', x: b64u(pubKey) }, privateJwk: { kty: 'OKP', crv: 'Ed25519', x: b64u(pubKey), d: b64u(seed) } };
}

export async function generatePair(o: { algo: KeyAlgo; bits?: number; curve?: string; rsaUse?: 'sign' | 'encrypt'; hash?: string }): Promise<Pair> {
  const s = crypto.subtle;
  let params: any, usages: KeyUsage[];
  switch (o.algo) {
    case 'RSA':
      params = { name: o.rsaUse === 'encrypt' ? 'RSA-OAEP' : 'RSASSA-PKCS1-v1_5', modulusLength: o.bits ?? 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: o.hash ?? 'SHA-256' };
      usages = o.rsaUse === 'encrypt' ? ['encrypt', 'decrypt'] : ['sign', 'verify']; break;
    case 'ECDSA': params = { name: 'ECDSA', namedCurve: o.curve ?? 'P-256' }; usages = ['sign', 'verify']; break;
    case 'ECDH': params = { name: 'ECDH', namedCurve: o.curve ?? 'P-256' }; usages = ['deriveBits']; break;
    case 'Ed25519': params = { name: 'Ed25519' }; usages = ['sign', 'verify']; break;
    case 'X25519': params = { name: 'X25519' }; usages = ['deriveBits']; break;
  }
  let kp: CryptoKeyPair;
  try { kp = await s.generateKey(params, true, usages) as CryptoKeyPair; }
  catch (e) {
    if (o.algo === 'Ed25519') return ed25519ViaForge();
    if (o.algo === 'X25519') throw new Error('This browser cannot generate X25519 keys yet. Choose ECDH or Ed25519.');
    throw new Error(`The key could not be generated: ${(e as Error).message}`);
  }
  const [pkcs8, spki, privateJwk, publicJwk] = await Promise.all([s.exportKey('pkcs8', kp.privateKey), s.exportKey('spki', kp.publicKey), s.exportKey('jwk', kp.privateKey), s.exportKey('jwk', kp.publicKey)]);
  return { pkcs8: new Uint8Array(pkcs8), spki: new Uint8Array(spki), privateJwk, publicJwk };
}

async function spkiFingerprint(spki: Uint8Array) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', spki as BufferSource));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join(':');
}
const cleanJwk = (j: JsonWebKey) => { const { key_ops, ext, ...rest } = j as any; return JSON.stringify(rest, null, 2); };
const code = (value: string, filename: string, language?: string) => ({ kind: 'code' as const, value, filename, language });

/* ---------- secrets ---------- */
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export function makeSecret(format: string, bytes: number, prefix = ''): string {
  switch (format) {
    case 'hex': return prefix + toHex(randomBytes(bytes));
    case 'base64': return prefix + toBase64(randomBytes(bytes));
    case 'base64url': return prefix + toBase64(randomBytes(bytes), true);
    case 'base32': { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; return prefix + randomFrom(A, Math.ceil(bytes * 8 / 5)); }
    default: return prefix + randomFrom(B62, Math.ceil(bytes * 8 / Math.log2(62)));
  }
}

const AGAIN = 'Press Cmd/Ctrl+Enter for a new one.';
const SIZES = [{ value: '2048', label: '2048 bits' }, { value: '3072', label: '3072 bits' }, { value: '4096', label: '4096 bits' }];

export default defineTool({
  id: 'key-generators', name: 'Key and Secret Generators', category: 'security', icon: 'KeySquare',
  description: 'Key pairs, RSA keys, SSH keys and random secrets, generated on this device.',
  keywords: ['public key', 'private key', 'pem', 'openssh', 'api key'],
  modes: [
    { id: 'key-pair-generator', name: 'Key pair',
      help: {
        summary: 'Generates a public and private key pair. The private key is kept secret and used to sign or decrypt; the public key is shared so others can verify or encrypt. Use it for signing JWTs, API request signing or testing cryptography code.',
        steps: [
          'Choose the algorithm. ECDSA P-256 and Ed25519 are modern choices for signing; RSA is the most widely supported.',
          'Copy or download the private and public key. Each is given as PEM (the BEGIN ... END text block) and as JWK (a JSON form).',
          'Press Cmd/Ctrl+Enter for a new pair.',
        ],
        notes: [
          'The key is made by this browser and never leaves this device. It is not saved: copy or download it before you leave or regenerate.',
          'The private key is not protected by a passphrase. Store it somewhere safe and never commit it to a repository.',
          'Formats are PKCS#8 for the private key and SPKI for the public key, which most libraries and OpenSSL read. For an SSH login key, use SSH key.',
          'ECDH and X25519 keys are for key agreement (two parties deriving a shared secret), not for signing.',
          'X25519 needs a recent browser. Where it is missing you get an error and can choose ECDH.',
        ],
      },
      description: `Public and private keys from the browser's own cryptography. Nothing leaves this device. ${AGAIN}`,
      keywords: ['ecdsa', 'ed25519', 'x25519', 'ecdh', 'pem', 'jwk', 'public private key'],
      options: [
        { id: 'algo', label: 'Algorithm', kind: 'select', default: 'ECDSA', choices: [
          { value: 'ECDSA', label: 'ECDSA (signing)' }, { value: 'Ed25519', label: 'Ed25519 (signing)' }, { value: 'RSA', label: 'RSA' },
          { value: 'ECDH', label: 'ECDH (key agreement)' }, { value: 'X25519', label: 'X25519 (key agreement)' }] },
        { id: 'curve', label: 'Curve', kind: 'select', default: 'P-256', help: 'P-256 is the most widely supported and is what the ES256 JWT algorithm uses. P-384 and P-521 are larger.', choices: ['P-256', 'P-384', 'P-521'].map((v) => ({ value: v, label: v })), showIf: (o) => o.algo === 'ECDSA' || o.algo === 'ECDH' },
        { id: 'bits', label: 'Key size', kind: 'select', default: '2048', choices: SIZES, showIf: (o) => o.algo === 'RSA' },
        { id: 'rsaUse', label: 'Use', kind: 'select', default: 'sign', help: 'What the key will be used for. It is recorded in the JWK.', choices: [{ value: 'sign', label: 'Signing' }, { value: 'encrypt', label: 'Encryption' }], showIf: (o) => o.algo === 'RSA' },
      ],
      run: async ({ opt }) => {
        const p = await generatePair({ algo: opt.algo, curve: opt.curve, bits: Number(opt.bits), rsaUse: opt.rsaUse });
        return { kind: 'multi', parts: [
          { title: 'Private key', output: code(pem('PRIVATE KEY', p.pkcs8), 'private.pem') },
          { title: 'Public key', output: code(pem('PUBLIC KEY', p.spki), 'public.pem') },
          { title: 'Private JWK', output: code(cleanJwk(p.privateJwk), 'private.jwk.json', 'json') },
          { title: 'Public JWK', output: code(cleanJwk(p.publicJwk), 'public.jwk.json', 'json') },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Algorithm', value: opt.algo === 'RSA' ? `RSA ${opt.bits} bits` : opt.algo === 'ECDSA' || opt.algo === 'ECDH' ? `${opt.algo} ${opt.curve}` : opt.algo },
            { label: 'Private key format', value: 'PKCS#8, PEM' }, { label: 'Public key format', value: 'SPKI (X.509), PEM' },
            { label: 'Public key SHA-256', value: await spkiFingerprint(p.spki) },
          ] } },
        ] };
      } },
    { id: 'rsa-key-generator', name: 'RSA key',
      help: {
        summary: 'Generates an RSA key pair, the long-established public-key algorithm that almost every system accepts. Gives the keys as PEM, plus the public key in SSH and JWK form.',
        steps: [
          'Choose the key size. 2048 bits is the accepted minimum; 3072 or 4096 gives more margin and is slower.',
          'Choose the private key layout your software expects.',
          'Copy or download the keys.',
        ],
        notes: [
          'The key is made by this browser and never leaves this device. It is not saved: copy or download it before you leave or regenerate.',
          'PKCS#8 begins "BEGIN PRIVATE KEY" and is the modern default. PKCS#1 begins "BEGIN RSA PRIVATE KEY" and is what older tools and some libraries want. The key itself is the same.',
          'The private key has no passphrase.',
          '4096-bit keys can take several seconds to generate.',
        ],
      },
      description: `RSA keys in PKCS#8 or the older PKCS#1 layout. 4096 bits can take a few seconds. ${AGAIN}`, keywords: ['rsa 2048', 'rsa 4096', 'pkcs1', 'pkcs8', 'openssl genrsa'],
      options: [
        { id: 'bits', label: 'Key size', kind: 'select', default: '2048', choices: SIZES },
        { id: 'format', label: 'Private key layout', kind: 'select', default: 'pkcs8', choices: [{ value: 'pkcs8', label: 'PKCS#8 (BEGIN PRIVATE KEY)' }, { value: 'pkcs1', label: 'PKCS#1 (BEGIN RSA PRIVATE KEY)' }] },
        { id: 'rsaUse', label: 'Use', kind: 'select', default: 'sign', choices: [{ value: 'sign', label: 'Signing' }, { value: 'encrypt', label: 'Encryption' }], help: 'Only changes the usage recorded in the JWK. The PEM files are the same.' },
      ],
      run: async ({ opt }) => {
        const p = await generatePair({ algo: 'RSA', bits: Number(opt.bits), rsaUse: opt.rsaUse });
        let priv = pem('PRIVATE KEY', p.pkcs8), pubKey = pem('PUBLIC KEY', p.spki);
        if (opt.format === 'pkcs1') {
          const forge = (await import('node-forge')).default;
          priv = forge.pki.privateKeyToPem(forge.pki.privateKeyFromPem(priv)).replace(/\r\n/g, '\n');
          pubKey = forge.pki.publicKeyToRSAPublicKeyPem(forge.pki.publicKeyFromPem(pubKey)).replace(/\r\n/g, '\n');
        }
        return { kind: 'multi', parts: [
          { title: 'Private key', output: code(priv, 'rsa-private.pem') },
          { title: 'Public key', output: code(pubKey, 'rsa-public.pem') },
          { title: 'SSH public key', output: code(opensshPublicKey(p.privateJwk, ''), 'rsa.pub') },
          { title: 'JWK', output: code(cleanJwk(p.publicJwk), 'rsa-public.jwk.json', 'json') },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Modulus', value: `${opt.bits} bits` }, { label: 'Public exponent', value: '65537' },
            { label: 'Public key SHA-256', value: await spkiFingerprint(p.spki) },
            { label: 'SSH fingerprint', value: await sshFingerprint(p.privateJwk) },
          ] } },
        ] };
      } },
    { id: 'ssh-key-generator', name: 'SSH key',
      help: {
        summary: 'Generates an SSH key pair in OpenSSH format, for logging in to servers and for Git hosting such as GitHub without a password. This does the same job as the ssh-keygen command.',
        steps: [
          'Choose the type. Ed25519 is recommended unless the server is too old to accept it.',
          'Set the comment, a label that helps you recognise the key later.',
          'Save the private key as the file named in Details (for example ~/.ssh/id_ed25519) and restrict it with chmod 600.',
          'Add the one-line public key to the server\'s ~/.ssh/authorized_keys file, or paste it into your Git host\'s SSH key settings.',
        ],
        notes: [
          'The key is made by this browser and never leaves this device. It is not saved: copy or download it before you leave or regenerate.',
          'The private key has no passphrase, so anyone who gets the file can use it. Add one after saving with: ssh-keygen -p -f ~/.ssh/id_ed25519',
          'Only ever share the public key (the .pub line). Never send or upload the private key.',
          'The same key is also given as PKCS#8 PEM for tools that do not read the OpenSSH format.',
        ],
      },
      description: `An OpenSSH key pair without a passphrase. Add one later with: ssh-keygen -p -f id_ed25519. ${AGAIN}`, keywords: ['ssh-keygen', 'id_rsa', 'id_ed25519', 'authorized_keys', 'openssh'],
      options: [
        { id: 'type', label: 'Type', kind: 'select', default: 'ed25519', choices: [
          { value: 'ed25519', label: 'Ed25519 (recommended)' }, { value: 'rsa', label: 'RSA' }, { value: 'ecdsa', label: 'ECDSA' }] },
        { id: 'bits', label: 'Key size', kind: 'select', default: '4096', choices: SIZES, showIf: (o) => o.type === 'rsa' },
        { id: 'curve', label: 'Curve', kind: 'select', default: 'P-256', choices: ['P-256', 'P-384', 'P-521'].map((v) => ({ value: v, label: v })), showIf: (o) => o.type === 'ecdsa' },
        { id: 'comment', label: 'Comment', kind: 'text', default: 'user@host', help: 'Usually your email or user@machine.' },
      ],
      run: async ({ opt }) => {
        const p = await generatePair(opt.type === 'rsa' ? { algo: 'RSA', bits: Number(opt.bits) } : opt.type === 'ecdsa' ? { algo: 'ECDSA', curve: opt.curve } : { algo: 'Ed25519' });
        const name = `id_${opt.type}`, comment = String(opt.comment ?? '');
        const pubLine = opensshPublicKey(p.privateJwk, comment);
        return { kind: 'multi', parts: [
          { title: 'Private key', output: code(opensshPrivateKey(p.privateJwk, comment), name) },
          { title: 'Public key', output: code(pubLine + '\n', `${name}.pub`) },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Fingerprint', value: await sshFingerprint(p.privateJwk) },
            { label: 'Type', value: sshParts(p.privateJwk).type + (opt.type === 'rsa' ? ` (${opt.bits} bits)` : '') },
            { label: 'Save private key as', value: `~/.ssh/${name}`, hint: `Then run chmod 600 ~/.ssh/${name}` },
            { label: 'Add to a server', value: `echo '${pubLine}' >> ~/.ssh/authorized_keys` },
          ] } },
          { title: 'PEM (PKCS#8)', output: code(pem('PRIVATE KEY', p.pkcs8), `${name}.pem`) },
        ] };
      } },
    { id: 'secret-generator', name: 'Secret',
      help: {
        summary: 'Generates random secrets for use as API keys, session or JWT signing secrets, and tokens. The values come from the system\'s cryptographic random source.',
        steps: [
          'Choose the format the consuming system expects and the strength. 256 bits suits almost everything.',
          'Optionally add a prefix, or turn on ".env lines" to get NAME=value lines ready for a config file.',
          'Copy the secret and store it in a password manager or secret store.',
        ],
        notes: [
          'Nothing is stored. Once you leave or regenerate, the secret cannot be recovered.',
          'Strength is the amount of randomness, not the length of the text. The same 256 bits is 64 characters in hex and 43 or 44 in Base64 or letters and digits.',
          'Base32 is the format authenticator apps accept for two-factor (TOTP) secrets.',
          'The prefix adds no security. It only makes the key recognisable, as in sk_live_.',
        ],
      },
      description: `API keys, signing secrets and tokens from the system random source. ${AGAIN}`, keywords: ['api key', 'token', 'jwt secret', 'hex secret', 'base64 secret', 'env secret', 'openssl rand'],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: 'base62', choices: [
          { value: 'base62', label: 'Letters and digits (API key)' }, { value: 'hex', label: 'Hex' }, { value: 'base64', label: 'Base64' },
          { value: 'base64url', label: 'Base64 URL-safe' }, { value: 'base32', label: 'Base32 (authenticator apps)' }] },
        { id: 'bytes', label: 'Strength', kind: 'select', default: '32', choices: [
          { value: '16', label: '128 bits (16 bytes)' }, { value: '24', label: '192 bits (24 bytes)' }, { value: '32', label: '256 bits (32 bytes)' },
          { value: '48', label: '384 bits (48 bytes)' }, { value: '64', label: '512 bits (64 bytes)' }] },
        { id: 'prefix', label: 'Prefix', kind: 'text', placeholder: 'for example sk_live_' },
        { id: 'count', label: 'How many', kind: 'number', default: 1, min: 1, max: 1000, step: 1 },
        { id: 'env', label: 'Write as .env lines', kind: 'toggle' },
        { id: 'envName', label: 'Variable name', kind: 'text', default: 'API_SECRET', showIf: (o) => !!o.env },
      ],
      run: ({ opt }) => {
        const bytes = Number(opt.bytes), n = count(opt.count, 1, 1000);
        const list = Array.from({ length: n }, () => makeSecret(opt.format, bytes, opt.prefix ?? ''));
        const name = String(opt.envName || 'API_SECRET').replace(/[^A-Za-z0-9_]/g, '_');
        const lines = opt.env ? list.map((s, i) => `${name}${n > 1 ? `_${i + 1}` : ''}=${s}`) : list;
        const bits = opt.format === 'base62' ? entropyBits(62, list[0].length - (opt.prefix ?? '').length) : opt.format === 'base32' ? Math.ceil(bytes * 8 / 5) * 5 : bytes * 8;
        return { kind: 'multi', parts: [
          { title: n > 1 ? 'Secrets' : 'Secret', output: code(lines.join('\n'), opt.env ? '.env' : 'secrets.txt') },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'Entropy', value: `${Math.floor(bits)} bits` },
            { label: 'Length', value: `${list[0].length} characters` },
            { label: 'Good for', value: bytes >= 64 ? 'HS512 signing keys and anything below' : bytes >= 48 ? 'HS384 signing keys and anything below' : bytes >= 32 ? 'HS256 signing keys, API keys, session secrets' : 'API keys and tokens' },
          ] } },
        ] };
      } },
  ],
});
