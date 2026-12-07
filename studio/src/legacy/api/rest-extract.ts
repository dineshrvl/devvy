/**
 * API Client: the Extract tab. Each rule copies one value from a response (a JSON path, a header,
 * a cookie, a regex match or the status code) into a variable, so one request can log in and the
 * next can use the token. The engine runs the rules after the checks and before the post-response
 * script; the values become environment changes, exactly like pm.environment.set in a script.
 */
import { JSONPath } from 'jsonpath-plus';
import { getHeader, parseCookies, type ExtractRule, type ExtractFrom } from './rest-model';

export const EXTRACT_SOURCES: { value: ExtractFrom; label: string; placeholder: string }[] = [
  { value: 'json', label: 'JSON path', placeholder: '$.data.access_token' },
  { value: 'header', label: 'Header', placeholder: 'X-Request-Id' },
  { value: 'cookie', label: 'Cookie', placeholder: 'session' },
  { value: 'regex', label: 'Regex on body', placeholder: '"token":"([^"]+)"' },
  { value: 'status', label: 'Status code', placeholder: '' },
];

export interface Extraction { name: string; value?: string; error?: string }
const VAR_NAME = /^[A-Za-z_][\w.-]*$/;
const asText = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/** A JSONPath with $ added when it is left out, so data.token and [0].id work too. */
export const fullPath = (expr: string) => { const e = expr.trim(); return e.startsWith('$') ? e : e.startsWith('[') ? `$${e}` : `$.${e}`; };

/** Every match of a JSONPath in a parsed value. Throws a plain message for a bad path. */
export function jsonPathAll(value: unknown, expr: string): unknown[] {
  try { return JSONPath({ path: fullPath(expr), json: value as any, wrap: true, eval: false }) as unknown[]; }
  catch (e) { throw new Error(`"${expr}" is not a valid JSON path: ${(e as Error).message}`); }
}

/** The value a rule takes from a response, or undefined when nothing matches. Throws for a bad expression. */
export function extractValue(rule: Pick<ExtractRule, 'from' | 'expr'>, res: { status: number; headers: [string, string][] }, bodyText: string): string | undefined {
  const expr = (rule.expr ?? '').trim();
  switch (rule.from) {
    case 'status': return String(res.status);
    case 'header': return expr ? getHeader(res.headers, expr) : undefined;
    case 'cookie': return expr ? parseCookies(res.headers).find((c) => c.name === expr)?.value : undefined;
    case 'regex': {
      if (!expr) return undefined;
      let re: RegExp;
      try { re = new RegExp(expr, 's'); } catch (e) { throw new Error(`"${expr}" is not a valid regular expression: ${(e as Error).message}`); }
      const m = re.exec(bodyText);
      return m ? m[1] ?? m[0] : undefined;
    }
    default: {
      if (!expr) return undefined;
      let json: unknown;
      try { json = JSON.parse(bodyText); } catch { throw new Error('The response body is not JSON, so a JSON path cannot be read from it.'); }
      const hits = jsonPathAll(json, expr);
      return hits.length ? asText(hits[0]) : undefined;
    }
  }
}

/** Run every enabled rule that has a variable name. Never throws: a rule that fails carries an error. */
export function runExtraction(rules: ExtractRule[] | undefined, res: { status: number; headers: [string, string][] }, bodyText: string): Extraction[] {
  const out: Extraction[] = [];
  for (const r of rules ?? []) {
    const name = (r.name ?? '').trim();
    if (!r.enabled || !name) continue;
    if (!VAR_NAME.test(name)) { out.push({ name, error: 'a variable name starts with a letter or _ and uses letters, digits, _ . -' }); continue; }
    try { const value = extractValue(r, res, bodyText); out.push(value === undefined ? { name, error: 'nothing matched' } : { name, value }); }
    catch (e) { out.push({ name, error: (e as Error).message }); }
  }
  return out;
}

/* ---------------------------------------- Postman export ---------------------------------------- */

const js = (s: string) => JSON.stringify(s);
/** $.a.b[0].c as optional property accesses (?.["a"]?.["b"]?.[0]?.["c"]), or null when the path needs JSONPath (wildcards, filters, unions). */
export function chain(expr: string): string | null {
  const p = fullPath(expr);
  const part = /^(?:\.([A-Za-z_$][\w$]*)|\[(\d+)\]|\[(['"])((?:(?!\3).)+)\3\])/;
  let rest = p.slice(1); let out = '';
  while (rest) {
    const m = part.exec(rest);
    if (!m) return null;
    out += m[2] !== undefined ? `?.[${m[2]}]` : `?.[${js(m[1] ?? m[4])}]`;
    rest = rest.slice(m[0].length);
  }
  return out;
}

/**
 * The rules as lines of a Postman test script (pm.environment.set), so an exported collection
 * keeps working in Postman. A JSON path that Postman cannot follow without a library is left as a comment.
 */
export function extractScript(rules: ExtractRule[] | undefined): string {
  const lines: string[] = [];
  for (const r of rules ?? []) {
    const name = (r.name ?? '').trim();
    if (!r.enabled || !VAR_NAME.test(name)) continue;
    const expr = (r.expr ?? '').trim();
    let value: string | null = null;
    if (r.from === 'status') value = 'String(pm.response.code)';
    else if (r.from === 'header' && expr) value = `pm.response.headers.get(${js(expr)})`;
    else if (r.from === 'cookie' && expr) value = `pm.cookies.get(${js(expr)})`;
    else if (r.from === 'regex' && expr) value = `((m) => m && (m[1] ?? m[0]))(new RegExp(${js(expr)}, 's').exec(pm.response.text()))`;
    else if (r.from === 'json' && expr) {
      const c = chain(expr);
      if (c === null) { lines.push(`// Extract ${name} from the JSON path ${expr}: not converted, Postman has no JSONPath.`); continue; }
      value = `((v) => (v === undefined || typeof v === 'string' ? v : JSON.stringify(v)))((() => { try { return pm.response.json()${c}; } catch (e) { return undefined; } })())`;
    }
    if (value) lines.push(`{ const v = ${value}; if (v !== undefined && v !== null) pm.environment.set(${js(name)}, v); }`);
  }
  return lines.length ? ['// Extract rules', ...lines].join('\n') : '';
}
