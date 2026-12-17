/**
 * REST API Tester: what happens around one send, whatever carries it. Digest auth (a second request
 * answering the server's challenge) and AWS Signature Version 4 signing. Shared by the app
 * (rest-send.ts: the Devvy backend or the browser) and the command-line runner (src/cli/send.ts: Node).
 * Pure: no DOM, no app state.
 */
import type { Built, ResponseData } from './rest-model';
import { digestAuthorization, parseDigestChallenge } from './rest-auth';

/** Sends a request exactly as built (no digest, no signing left to do). */
export type RawSend = (b: Built) => Promise<ResponseData>;

/** Send `b` with `raw`: AWS signing first when the request asks for it, and Digest auth's challenge round. */
export async function sendPrepared(b: Built, raw: RawSend): Promise<ResponseData> {
  if (b.digest) return sendDigest(b, raw);
  return raw(b.sign ? await signAwsV4(b) : b);
}

/**
 * Digest auth (RFC 7616): send once without credentials, read the server's challenge from the
 * 401 answer, then send again with the Authorization header worked out from it.
 */
async function sendDigest(b: Built, raw: RawSend): Promise<ResponseData> {
  const { digest, ...plain } = b;
  const first = await sendPrepared(plain, raw);
  if (first.status !== 401) return first;
  const challenge = first.headers.filter(([k]) => k.toLowerCase() === 'www-authenticate').map(([, v]) => parseDigestChallenge(v)).find(Boolean);
  if (!challenge) {
    const note = first.via === 'browser' ? 'Browsers hide the WWW-Authenticate header unless the server exposes it, so Digest auth needs the Devvy backend.' : 'The server answered 401 without a Digest challenge, so no Digest credentials were sent.';
    return { ...first, notes: [...(first.notes ?? []), note] };
  }
  const u = new URL(b.url);
  const body = b.bytes ? new Uint8Array(await b.bytes.arrayBuffer()) : b.body ?? '';
  const header = await digestAuthorization(challenge, { username: digest!.username, password: digest!.password, method: b.method, uri: `${u.pathname}${u.search}`, body });
  const second = await sendPrepared({ ...plain, headers: [...plain.headers, ['Authorization', header]] }, raw);
  return { ...second, notes: [...(second.notes ?? []), `Digest auth: answered the server's ${challenge.algorithm || 'MD5'} challenge with a second request.`] };
}

/* ---------------------------------------- AWS Signature Version 4 ---------------------------------------- */

const te = new TextEncoder();
const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (data: Uint8Array | string) => hex(await crypto.subtle.digest('SHA-256', (typeof data === 'string' ? te.encode(data) : data) as BufferSource));
async function hmac(key: Uint8Array | string, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', (typeof key === 'string' ? te.encode(key) : key) as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, te.encode(data) as BufferSource));
}
/** RFC 3986 encoding as AWS requires it. */
const awsEncode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Add AWS Signature Version 4 headers (Authorization, X-Amz-Date, and X-Amz-Security-Token /
 * X-Amz-Content-Sha256 where needed). `now` is for tests.
 */
export async function signAwsV4(b: Built, now: Date = new Date()): Promise<Built> {
  const c = b.sign!;
  if (b.multipart) throw new Error('AWS Signature cannot sign a multipart body here: the boundary is chosen when the request is sent. Use a JSON, text, form or file body.');
  const url = new URL(b.url);
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const date = amzDate.slice(0, 8);
  const payload = b.bytes ? new Uint8Array(await b.bytes.arrayBuffer()) : te.encode(b.body ?? '');
  const payloadHash = await sha256(payload);

  const headers = b.headers.filter(([k]) => !['authorization', 'x-amz-date', 'x-amz-security-token', 'x-amz-content-sha256'].includes(k.toLowerCase()));
  headers.push(['X-Amz-Date', amzDate]);
  if (c.sessionToken) headers.push(['X-Amz-Security-Token', c.sessionToken]);
  if (c.service === 's3') headers.push(['X-Amz-Content-Sha256', payloadHash]);

  const signedMap = new Map<string, string[]>();
  signedMap.set('host', [url.host]);
  for (const [k, v] of headers) {
    const n = k.toLowerCase();
    if (n === 'host' || n === 'connection' || n === 'user-agent' || n === 'accept-encoding' || n === 'content-length') continue;
    signedMap.set(n, [...(signedMap.get(n) ?? []), v.trim().replace(/\s+/g, ' ')]);
  }
  const names = [...signedMap.keys()].sort();
  const canonicalHeaders = names.map((n) => `${n}:${signedMap.get(n)!.join(',')}\n`).join('');
  const signedHeaders = names.join(';');

  // S3 keeps the path as sent; every other service encodes each segment once more.
  const path = url.pathname.split('/').map((seg) => { let raw = seg; try { raw = decodeURIComponent(seg); } catch { /* keep */ } return c.service === 's3' ? awsEncode(raw) : awsEncode(awsEncode(raw)); }).join('/') || '/';
  const query = [...url.searchParams.entries()].map(([k, v]) => [awsEncode(k), awsEncode(v)] as const)
    .sort((a, z) => (a[0] < z[0] ? -1 : a[0] > z[0] ? 1 : a[1] < z[1] ? -1 : a[1] > z[1] ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&');

  const canonical = [b.method, path, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${c.region}/${c.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n');
  let key = await hmac(`AWS4${c.secretKey}`, date);
  for (const part of [c.region, c.service, 'aws4_request']) key = await hmac(key, part);
  const signature = hex(await hmac(key, toSign));
  headers.push(['Authorization', `AWS4-HMAC-SHA256 Credential=${c.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`]);
  return { ...b, headers, sign: undefined };
}

