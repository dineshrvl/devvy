/**
 * Host keys of nodes, pinned on first connect (after the user has seen and accepted the fingerprint) and
 * checked on every connect after: a changed key is refused, never accepted silently.
 */
import { createHash } from 'node:crypto';

export interface PinnedKey { type: string; fingerprint: string; addedAt: string }

/** Where pinned keys live (the VS Code adapter uses global state; the CLI a JSON file). */
export interface KnownHostsStore {
  get(hostPort: string): PinnedKey | undefined;
  set(hostPort: string, key: PinnedKey): void | Promise<void>;
  remove(hostPort: string): void | Promise<void>;
}

/** OpenSSH style: SHA256:base64 (no padding) of the key blob. */
export function fingerprint(key: Buffer): string {
  return `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

/** The key type written at the start of an SSH public key blob (ssh-ed25519, ecdsa-sha2-nistp256, ssh-rsa, …). */
export function keyType(key: Buffer): string {
  if (key.length < 4) return 'unknown';
  const n = key.readUInt32BE(0);
  if (n <= 0 || n > 64 || key.length < 4 + n) return 'unknown';
  const t = key.subarray(4, 4 + n).toString('latin1');
  return /^[\w@.-]+$/.test(t) ? t : 'unknown';
}

export const hostKeyId = (host: string, port: number) => (port === 22 ? host.toLowerCase() : `[${host.toLowerCase()}]:${port}`);

export type KeyCheck = { status: 'match' | 'unknown'; key: PinnedKey } | { status: 'mismatch'; key: PinnedKey; pinned: PinnedKey };

export function checkHostKey(store: KnownHostsStore, hostPort: string, key: Buffer): KeyCheck {
  const seen: PinnedKey = { type: keyType(key), fingerprint: fingerprint(key), addedAt: new Date().toISOString() };
  const pinned = store.get(hostPort);
  if (!pinned) return { status: 'unknown', key: seen };
  if (pinned.fingerprint === seen.fingerprint) return { status: 'match', key: seen };
  return { status: 'mismatch', key: seen, pinned };
}

/** A store in a plain object (tests, the CLI's JSON file). */
export class MemoryKnownHosts implements KnownHostsStore {
  constructor(public data: Record<string, PinnedKey> = {}) {}
  get(h: string) { return this.data[h]; }
  set(h: string, k: PinnedKey) { this.data[h] = k; }
  remove(h: string) { delete this.data[h]; }
}
