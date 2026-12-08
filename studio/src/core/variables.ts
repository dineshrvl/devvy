import { valueOf } from './secretValues';

/**
 * An environment variable. A secret one (`secret: true`) keeps its value in a secure store where
 * there is one: then `sid` and `stored` say where, and the saved copy has an empty value
 * (core/secretValues.ts, state/secrets.ts).
 */
export interface Variable {
  key: string;
  value: string;
  secret?: boolean;
  /** The secret value's id in the secure store. */
  sid?: string;
  /** Where the secret value is kept: the keychain (through the engine), the editor's secret storage, or memory only. */
  stored?: 'keychain' | 'host' | 'memory';
  /** Changes with the value, so other windows read it again. */
  rev?: number;
}
export interface Environment { id: string; name: string; vars: Variable[] }

const TOKEN = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

/**
 * Replace {{name}} with its value. Unknown names are left as written and reported, and so are
 * secret variables whose values are not loaded yet (or are kept where this window cannot read them).
 */
export function resolveTemplate(text: string, vars: Variable[]): { text: string; missing: string[] } {
  if (!text || text.indexOf('{{') === -1) return { text, missing: [] };
  const map = new Map(vars.map((v) => [v.key, valueOf(v)]));
  const missing = new Set<string>();
  const out = text.replace(TOKEN, (whole, name: string) => {
    const val = map.get(name);
    if (val !== undefined) return val;
    missing.add(name);
    return whole;
  });
  return { text: out, missing: [...missing] };
}
