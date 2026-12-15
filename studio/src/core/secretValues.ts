/**
 * Secret variable values, held in memory (state/secrets.ts loads them from the secure store and
 * saves changes back). The app's saved data keeps a secret variable's name and a marker only:
 *
 *   { key: 'token', value: '', secret: true, sid: 'v.k3j…', stored: 'keychain' }
 *
 * - `sid`: the value's id in the secure store, kept with the variable (stable across renames).
 * - `stored`: where the value is. 'keychain': the engine's store on this computer (the system
 *   keychain, shared by the desktop app and the VS Code extension; backend/studio/secrets_routes.py).
 *   'host': the editor's own secret storage (VS Code SecretStorage), used while no engine runs.
 *   'memory': not kept at all (the web app's "memory only" choice).
 *   No marker: the value is saved with the variable, as before (the web app, or no keychain found).
 * - `rev`: changes whenever the value changes, so another window knows to read it again.
 *
 * Pure: no store, no React. state/store.ts uses `forStorage` and `withSecretValues` when it saves and
 * loads, and core/variables.ts reads values through `valueOf`.
 */
import type { Variable, Environment } from './variables';

export type SecretHome = 'keychain' | 'host' | 'memory';
/** Where secret values are kept now, for the UI. */
export type SecureWhere = 'keychain' | 'encrypted-file' | 'host' | 'browser' | 'memory-only' | 'plain' | 'none';
export interface SecretStatus {
  /** loading: reading the secure store. ready: values are in memory. unavailable: no secure store (now). */
  phase: 'starting' | 'loading' | 'ready' | 'unavailable';
  where: SecureWhere;
  /** Why the secure store could not be used or a save failed (no values in it). */
  error?: string;
  /** The error is the system keychain refusing or not answering (yet): offer "Try again". */
  keychain?: boolean;
  /** macOS: values an older version kept in the keychain wait for Unlock or Start fresh. */
  legacy?: { state: string; message: string };
}

const values = new Map<string, string>();
let status: SecretStatus = { phase: 'starting', where: 'none' };
const listeners = new Set<() => void>();
let loadedWaiters: (() => void)[] = [];

export const secretValues = {
  get: (id: string) => values.get(id),
  has: (id: string) => values.has(id),
  set: (id: string, v: string) => { values.set(id, v); },
  delete: (id: string) => { values.delete(id); },
  ids: () => [...values.keys()],
  clear: () => values.clear(),
};

export const getSecretStatus = (): SecretStatus => status;
export function setSecretStatus(next: Partial<SecretStatus>): void {
  status = { ...status, ...next };
  if (next.phase === 'ready' && !('error' in next)) status = { ...status, error: undefined };
  if (!status.error) status = { ...status, keychain: undefined };
  if (status.phase !== 'starting' && status.phase !== 'loading') { const w = loadedWaiters; loadedWaiters = []; w.forEach((f) => f()); }
  listeners.forEach((l) => l());
}
export function subscribeSecretStatus(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** Settles once secret values are loaded (or it is known they cannot be), or after `timeoutMs`. */
export function whenSecretsLoaded(timeoutMs = 8000): Promise<void> {
  if (status.phase !== 'starting' && status.phase !== 'loading') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, timeoutMs);
    loadedWaiters.push(() => { clearTimeout(t); resolve(); });
  });
}

/** A secret whose value lives in a secure store rather than with the variable. */
export const isStoredSecret = (v: Variable): boolean => !!(v.secret && v.sid && v.stored);

/** The value to use for a variable; undefined for a stored secret whose value is not in memory (yet). */
export function valueOf(v: Variable): string | undefined {
  if (!isStoredSecret(v)) return v.value;
  return values.has(v.sid!) ? values.get(v.sid!) : (v.value || undefined);
}

/** True when a variable's secret value is not available now (loading, or kept elsewhere). */
export const secretPending = (v: Variable): boolean => valueOf(v) === undefined;

/** Names of secret variables whose values are not available now, in these environments. */
export function pendingSecretNames(envs: Environment[]): string[] {
  return [...new Set(envs.flatMap((e) => e.vars.filter((v) => v.key && secretPending(v)).map((v) => v.key)))];
}

/** Environments as they are saved: stored secrets without their values. */
export function forStorage(envs: Environment[]): Environment[] {
  if (!Array.isArray(envs)) return envs;
  return envs.map((e) => (e?.vars?.some(isStoredSecret) ? { ...e, vars: e.vars.map((v) => (isStoredSecret(v) && v.value !== '' ? { ...v, value: '' } : v)) } : e));
}

/** Environments as loaded: stored secrets get their values from memory where known. */
export function withSecretValues(envs: Environment[]): Environment[] {
  if (!Array.isArray(envs)) return envs;
  let changed = false;
  const out = envs.map((e) => {
    if (!e?.vars?.some(isStoredSecret)) return e;
    let ec = false;
    const vars = e.vars.map((v) => {
      if (!isStoredSecret(v) || !values.has(v.sid!)) return v;
      const val = values.get(v.sid!)!;
      if (val === v.value) return v;
      ec = true;
      return { ...v, value: val };
    });
    if (!ec) return e;
    changed = true;
    return { ...e, vars };
  });
  return changed ? out : envs;
}

/** Why some {{names}} are missing when they are secret variables whose values are not here, or undefined. */
export function pendingSecretNote(missing: string[], envs: Environment[]): string | undefined {
  const pending = new Set(pendingSecretNames(envs));
  if (!missing.some((n) => pending.has(n))) return undefined;
  if (status.phase === 'starting' || status.phase === 'loading') return 'Secret values are still loading from the system keychain. Run again in a moment.';
  if (status.error) return status.error;
  return 'This secret variable\'s value is not available here (it may be kept by another app on this computer). Enter it again in Variables.';
}

/** Tests: forget everything. */
export function resetSecretValuesForTests(): void {
  values.clear();
  status = { phase: 'starting', where: 'none' };
  loadedWaiters = [];
}
