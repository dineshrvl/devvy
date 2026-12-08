/**
 * The admin lock for tool access: a PIN or password, kept only as a salted PBKDF2-SHA256 hash
 * (WebCrypto). While a lock is set, changing the policy or the active role needs it.
 *
 * This deters casual changes. It is not a security boundary against someone with full control of
 * the device: they can clear the app's storage or edit it. The UI says so.
 */
import type { AdminLock } from './policy';

export const LOCK_ITERATIONS = 210_000;
export const MIN_PIN = 4;

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin.normalize('NFKC')) as BufferSource, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return new Uint8Array(bits);
}

/** A new lock for a PIN or password. Throws when it is too short. */
export async function makeLock(pin: string, iterations = LOCK_ITERATIONS): Promise<AdminLock> {
  if (pin.length < MIN_PIN) throw new Error(`Use at least ${MIN_PIN} characters.`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { alg: 'PBKDF2-SHA256', iterations, salt: b64u(salt), hash: b64u(await derive(pin, salt, iterations)) };
}

/** Whether a PIN opens a lock. Compares in constant time. */
export async function checkPin(lock: AdminLock, pin: string): Promise<boolean> {
  if (!pin) return false;
  const got = await derive(pin, unb64u(lock.salt), lock.iterations);
  const want = unb64u(lock.hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
