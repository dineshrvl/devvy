import type { Variable } from './variables';

/**
 * Variables from a file: a .env (NAME=value lines), or a YAML or JSON map such as a tool's own
 * credentials.yaml. Nested keys are joined with "_" (lists count from 1), names are lower-cased with
 * anything but letters, digits and _ turned into _, and an optional prefix goes in front: with the prefix
 * "billing_", `EU-Prod: {username: …}` becomes billing_eu_prod_username. Values that look like
 * passwords, tokens or keys (by name) are marked secret. Empty values and placeholders (CHANGE_ME) are skipped.
 */
export interface ImportedVariables { vars: Variable[]; skipped: number }

const SECRET = /pass|pwd|secret|token|key|credential|auth/i;
const PLACEHOLDER = /^(change_?me|todo|xxx+|<.*>|\*+)$/i;

export const variableName = (parts: string[], prefix = ''): string =>
  (prefix + parts.join('_')).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');

function flatten(data: unknown, path: string[], out: [string[], string][]): void {
  if (data === null || data === undefined) return;
  if (Array.isArray(data)) { data.forEach((v, i) => flatten(v, [...path, String(i + 1)], out)); return; }
  if (typeof data === 'object' && !(data instanceof Date)) { for (const [k, v] of Object.entries(data as Record<string, unknown>)) flatten(v, [...path, k], out); return; }
  out.push([path, data instanceof Date ? data.toISOString() : String(data)]);
}

function parseEnvLines(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const t = raw.trim();
    if (!t || t.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(.*)$/.exec(t);
    if (!m) throw new Error(`Not a NAME=value line: "${t.slice(0, 40)}"`);
    let v = m[2].trim();
    if (/^(["'`]).*\1$/.test(v)) v = v.slice(1, -1); else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

export async function variablesFromFile(name: string, text: string, prefix = ''): Promise<ImportedVariables> {
  const low = name.toLowerCase();
  let data: unknown;
  if (/\.json$/.test(low) || /^\s*[{[]/.test(text)) data = JSON.parse(text);
  else if (/\.ya?ml$/.test(low)) { const yaml = await import('js-yaml'); data = yaml.load(text); }
  else data = parseEnvLines(text);
  if (!data || typeof data !== 'object') throw new Error('The file has no names and values in it.');
  const pairs: [string[], string][] = [];
  flatten(data, [], pairs);
  let skipped = 0;
  const vars: Variable[] = [];
  for (const [path, value] of pairs) {
    const key = variableName(path, prefix);
    if (!key || !value.trim() || PLACEHOLDER.test(value.trim())) { skipped++; continue; }
    vars.push({ key, value, ...(SECRET.test(path.join('_')) ? { secret: true } : {}) });
  }
  return { vars, skipped };
}

/** The environment's variables with the imported ones: same names are replaced (and stay secret if they were). */
export function mergeVariables(current: Variable[], incoming: Variable[]): Variable[] {
  const out = current.map((v) => ({ ...v }));
  for (const n of incoming) {
    const i = out.findIndex((v) => v.key === n.key);
    if (i >= 0) out[i] = { ...out[i], value: n.value, secret: out[i].secret || n.secret };
    else out.push(n);
  }
  return out;
}
