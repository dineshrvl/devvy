/**
 * Connections used by the carried-over DevOps, data and AI screens (LLM, Git, Kafka, Filebeat,
 * Vector, data sources, code execution hosts). They keep the v1 localStorage keys, with one
 * change: secret fields (tokens, passwords, API keys) are not written to disk.
 *
 *  - A secret field that holds a {{variable}} reference is stored as written and resolved from
 *    the app's variables when it is used. This is the way to keep a secret across sessions.
 *  - A secret typed in directly is held in memory until the app closes, unless the user turns
 *    on "Remember secrets on this device". Then, where there is a secure store (the desktop app,
 *    the VS Code extension: state/secrets.ts), the saved list still has its secrets blanked and the
 *    whole list, secrets included, is kept in the system keychain under `conn.<key>`. Where there is
 *    none (the web app, or no keychain found), it is stored in plain text, as v1 did, and the notice
 *    says so.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { activeVars, useStore } from '~/state/store';
import { resolveTemplate } from '~/core/variables';
import { secretValues, subscribeSecretStatus } from '~/core/secretValues';
import { deleteSecret, onSecretsReady, putSecret, secureAvailable } from '~/state/secrets';

export const CONNECTION_KEYS = {
  llm: 'llm_config', git: 'git_repositories', kafka: 'kafka_configs', filebeat: 'filebeat_configs',
  vector: 'vector_configs', datasource: 'datasource_configs', execution: 'execution_configs', s3: 's3_profiles', ssh: 'ssh_hosts',
} as const;
export type ConnectionKey = (typeof CONNECTION_KEYS)[keyof typeof CONNECTION_KEYS];

const KEEP_FLAG = 'devvy:connections:keep-secrets';
const SECRET_FIELD = /(token|password|passwd|passphrase|secret|api[-_ ]?key|credential|private[-_ ]?key|authorization)/i;
const REFERENCE = /\{\{\s*[A-Za-z_][\w.-]*\s*\}\}/;

export const isSecretField = (name: string) => SECRET_FIELD.test(name);
/** True when the whole value comes from variables, so storing it reveals nothing. */
export const isReference = (value: unknown) => typeof value === 'string' && REFERENCE.test(value);

export function keepSecrets(): boolean {
  try { return localStorage.getItem(KEEP_FLAG) === '1'; } catch { return false; }
}

/** Copy of a value with directly typed secrets blanked. */
export function scrubSecrets<T>(value: T, parentKey = ''): T {
  if (Array.isArray(value)) return value.map((v) => scrubSecrets(v, parentKey)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && isSecretField(k)) out[k] = isReference(v) ? v : '';
      else if (isSecretField(k) && v && typeof v === 'object') out[k] = Array.isArray(v) ? [] : {};
      else out[k] = scrubSecrets(v, k);
    }
    return out as T;
  }
  return value;
}

/** True when the value holds a directly typed secret (one that scrubbing would blank). */
export function hasTypedSecret(value: unknown): boolean {
  try { return JSON.stringify(scrubSecrets(value)) !== JSON.stringify(value); } catch { return false; }
}

const memory = new Map<string, unknown>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => { version++; listeners.forEach((l) => l()); };

const secureId = (key: string) => `conn.${key}`;

function readStored(key: string): unknown {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : undefined; } catch { return undefined; }
}
/** The list as kept in the secure store (secrets included), if it is there. */
function readSecure(key: string): unknown {
  const raw = secretValues.get(secureId(key));
  try { return raw ? JSON.parse(raw) : undefined; } catch { return undefined; }
}
function store(key: string, value: unknown) {
  const keep = keepSecrets();
  const secure = keep && secureAvailable();
  try { localStorage.setItem(key, JSON.stringify(keep && !secure ? value : scrubSecrets(value))); } catch { /* quota or private mode */ }
  if (secure) {
    if (hasTypedSecret(value)) putSecret(secureId(key), JSON.stringify(value));
    else if (secretValues.has(secureId(key))) deleteSecret(secureId(key));
  }
}

/** Where remembered connection secrets are kept now: the system keychain, or this device's storage in plain text. */
export const connectionSecretsSecure = (): boolean => secureAvailable();

/** The saved connections for a key, with secrets typed this session (or kept in the keychain) included. */
export function readConnections<T = any>(key: string, fallback?: T): T {
  if (memory.has(key)) return memory.get(key) as T;
  const stored = readStored(key);
  if (keepSecrets()) {
    const secure = readSecure(key);
    if (secure !== undefined) { memory.set(key, secure); return secure as T; }
  }
  if (stored === undefined) return (fallback ?? (key === CONNECTION_KEYS.llm ? {} : [])) as T;
  // Secrets that v1 (or an earlier build) wrote in plain text: keep them for this session and take
  // them off disk (into the keychain, when they are to be remembered and there is one).
  if (hasTypedSecret(stored) && (!keepSecrets() || secureAvailable())) { memory.set(key, stored); store(key, stored); }
  return stored as T;
}

/**
 * Remembered connection secrets: once the secure store is loaded, take them from it, and move any
 * that are still saved in plain text into it. Call once at start (app-main.tsx).
 */
export function watchConnectionSecrets(): void {
  const sweep = () => {
    if (keepSecrets() && secureAvailable()) {
      for (const key of Object.values(CONNECTION_KEYS)) {
        const stored = readStored(key);
        // Still in plain text (saved before, or while there was no keychain): into the keychain.
        if (stored !== undefined && hasTypedSecret(stored)) { memory.set(key, stored); store(key, stored); }
        else if (!memory.has(key)) { const secure = readSecure(key); if (secure !== undefined) memory.set(key, secure); }
      }
    }
    emit();
  };
  onSecretsReady(sweep);
  subscribeSecretStatus(() => emit());
  sweep();
}

export function writeConnections(key: string, value: unknown) {
  memory.set(key, value);
  store(key, value);
  emit();
}

/** Turn storing secrets on or off. Turning it off removes typed secrets from disk at once. */
export function setKeepSecrets(on: boolean) {
  try { if (on) localStorage.setItem(KEEP_FLAG, '1'); else localStorage.removeItem(KEEP_FLAG); } catch { /* ignore */ }
  for (const key of Object.values(CONNECTION_KEYS)) {
    const value = memory.has(key) ? memory.get(key) : readStored(key);
    if (value !== undefined) { memory.set(key, value); store(key, value); }
    // Turned off: what the keychain kept goes too.
    if (!on && secretValues.has(secureId(key))) deleteSecret(secureId(key));
  }
  emit();
}

/** Replace {{name}} in every string of a connection with the active environment's variables. */
export function resolveConnection<T>(cfg: T): { value: T; missing: string[] } {
  const vars = activeVars(useStore.getState());
  const missing = new Set<string>();
  const walk = (v: any): any => {
    if (typeof v === 'string') { const r = resolveTemplate(v, vars); r.missing.forEach((m) => missing.add(m)); return r.text; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(cfg), missing: [...missing] };
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Live view of one connection list. Updates when Connections saves, in any open tab of the app. */
export function useConnections<T = any>(key: string, fallback?: T): [T, (value: T) => void] {
  useSyncExternalStore(subscribe, () => version);
  const set = useCallback((value: T) => writeConnections(key, value), [key]);
  return [readConnections<T>(key, fallback), set];
}

export function useKeepSecrets(): [boolean, (on: boolean) => void] {
  useSyncExternalStore(subscribe, () => version);
  return [keepSecrets(), setKeepSecrets];
}
