export interface Variable { key: string; value: string; secret?: boolean }
export interface Environment { id: string; name: string; vars: Variable[] }

const TOKEN = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

/** Replace {{name}} with its value. Unknown names are left as written and reported. */
export function resolveTemplate(text: string, vars: Variable[]): { text: string; missing: string[] } {
  if (!text || text.indexOf('{{') === -1) return { text, missing: [] };
  const map = new Map(vars.map((v) => [v.key, v.value]));
  const missing = new Set<string>();
  const out = text.replace(TOKEN, (whole, name: string) => {
    if (map.has(name)) return map.get(name)!;
    missing.add(name);
    return whole;
  });
  return { text: out, missing: [...missing] };
}
