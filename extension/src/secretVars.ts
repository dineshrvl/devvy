/**
 * Secret variable values kept by the editor while no Devvy engine runs: the app's request 'secrets'
 * (studio/src/platform/secureStore.ts, hostSecrets). They go to VS Code's SecretStorage
 * (context.secrets), which keeps them in the operating system's keychain: the macOS Keychain, the
 * Secret Service / KWallet on Linux, and on Windows the Credential Manager / DPAPI-encrypted storage
 * VS Code uses there. Once the engine is up the app moves them into the engine's keychain store and
 * deletes them here.
 *
 * SecretStorage cannot list its entries, so the ids in use are kept in one more entry.
 * Kept free of the `vscode` module so it can be tested on its own.
 */
export interface SecretStorageLike {
  get(key: string): Thenable<string | undefined> | Promise<string | undefined>;
  store(key: string, value: string): Thenable<void> | Promise<void>;
  delete(key: string): Thenable<void> | Promise<void>;
}

const PREFIX = 'devvy.secretVariables/';
const INDEX = 'devvy.secretVariables.index';
const ID = /^[A-Za-z0-9_.:-]{1,200}$/;
const MAX_VALUE = 1024 * 1024;
const MAX_BATCH = 2000;

async function readIndex(s: SecretStorageLike): Promise<string[]> {
  try {
    const raw = await s.get(INDEX);
    const ids = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? ids.filter((i): i is string => typeof i === 'string' && ID.test(i)) : [];
  } catch { return []; }
}

async function writeIndex(s: SecretStorageLike, ids: Iterable<string>): Promise<void> {
  const list = [...new Set(ids)].sort();
  if (list.length) await s.store(INDEX, JSON.stringify(list));
  else await s.delete(INDEX);
}

/** One request at a time (several Devvy views share the index entry). */
let chain: Promise<unknown> = Promise.resolve();

/** Answer one 'secrets' request: {op: 'list'} or {op: 'write', put: {id: value}, delete: [id]}. */
export function handleSecrets(s: SecretStorageLike, params: Record<string, unknown>): Promise<unknown> {
  const run = chain.then(() => handle(s, params));
  chain = run.catch(() => undefined);
  return run;
}

async function handle(s: SecretStorageLike, params: Record<string, unknown>): Promise<unknown> {
  const op = params.op;
  if (op === 'list') {
    const values: Record<string, string> = {};
    for (const id of await readIndex(s)) {
      const v = await s.get(PREFIX + id);
      if (v !== undefined) values[id] = v;
    }
    return { values };
  }
  if (op === 'write') {
    const put = params.put && typeof params.put === 'object' && !Array.isArray(params.put) ? params.put as Record<string, unknown> : {};
    const del = Array.isArray(params.delete) ? params.delete : [];
    const entries = Object.entries(put);
    if (entries.length > MAX_BATCH || del.length > MAX_BATCH) throw new Error('Too many secret values at once.');
    for (const [id, v] of entries) {
      if (!ID.test(id)) throw new Error('Not a secret id.');
      if (typeof v !== 'string' || v.length > MAX_VALUE) throw new Error('A secret value is too large.');
    }
    for (const id of del) if (typeof id !== 'string' || !ID.test(id)) throw new Error('Not a secret id.');
    const ids = new Set(await readIndex(s));
    for (const id of del as string[]) { await s.delete(PREFIX + id); ids.delete(id); }
    for (const [id, v] of entries) { await s.store(PREFIX + id, v as string); ids.add(id); }
    await writeIndex(s, ids);
    return { ok: true };
  }
  throw new Error('Unknown secrets request.');
}
