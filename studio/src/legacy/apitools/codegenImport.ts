/**
 * Turn a script written by Playwright's recorder (`npx playwright codegen --target javascript`, or a
 * Playwright Test file) into UI Recorder steps, so it can be edited and written for other frameworks.
 *
 * Understood: page.goto, click, dblclick, fill, check, uncheck, selectOption, press, expect(...)
 * .toBeVisible / toContainText / toHaveText, and expect(page).toHaveURL. Locators: getByTestId,
 * getByRole (with name), getByLabel, getByPlaceholder, getByText, locator('css'), and chains of
 * them, which are kept as written. Pages opened as popups (page1, page2) count as the page.
 * Anything else is counted in `skipped` and left to the raw script, which the recorder keeps too.
 */
import type { Locator, Step } from './recorder';

export interface ImportResult { steps: Step[]; skipped: string[] }

/** Read a JavaScript string literal starting at s[i] (a quote). Template literals with ${} are not literals. */
function literal(s: string, i: number): { value: string; end: number } | null {
  const quote = s[i];
  if (quote !== "'" && quote !== '"' && quote !== '`') return null;
  let out = '';
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') {
      const n = s[j + 1];
      const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', '`': '`' };
      if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(j + 2, j + 6))) { out += String.fromCharCode(parseInt(s.slice(j + 2, j + 6), 16)); j += 5; continue; }
      out += map[n] ?? n;
      j++;
      continue;
    }
    if (quote === '`' && c === '$' && s[j + 1] === '{') return null;
    if (c === quote) return { value: out, end: j + 1 };
    out += c;
  }
  return null;
}

/** Split `a(...).b(...)` at top-level calls: [{ name, args }]. Null when it is not a plain chain of calls. */
function calls(expr: string): { name: string; args: string }[] | null {
  const out: { name: string; args: string }[] = [];
  let i = 0;
  while (i < expr.length) {
    if (expr[i] === '.') i++;
    const m = /^[A-Za-z_$][\w$]*/.exec(expr.slice(i));
    if (!m) return null;
    const name = m[0];
    i += name.length;
    if (expr[i] !== '(') return null;
    let depth = 0; const start = i;
    for (; i < expr.length; i++) {
      const c = expr[i];
      if (c === "'" || c === '"' || c === '`') { const l = literal(expr, i); if (!l) return null; i = l.end - 1; continue; }
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) { i++; break; } }
    }
    if (depth !== 0) return null;
    out.push({ name, args: expr.slice(start + 1, i - 1).trim() });
  }
  return out;
}

/** The string arguments of a call, and the `name:` / `exact:` of an options object. */
function args(a: string): { strings: string[]; name?: string } {
  const strings: string[] = [];
  let name: string | undefined;
  for (let i = 0; i < a.length; i++) {
    const c = a[i];
    if (c === "'" || c === '"' || c === '`') {
      const l = literal(a, i);
      if (!l) break;
      if (/name\s*:\s*$/.test(a.slice(0, i))) name = l.value; else strings.push(l.value);
      i = l.end - 1;
    }
  }
  return { strings, name };
}

const attr = (k: string, v: string) => `[${k}="${v.replace(/"/g, '\\"')}"]`;

/** A recorder locator for a Playwright locator expression (what follows `page.`). */
export function locatorFrom(expr: string): Locator | null {
  const chain = calls(expr);
  if (!chain || !chain.length) return null;
  const [first] = chain;
  const a = args(first.args);
  const v = a.strings[0];
  const loc: Locator = { tag: '', css: '' };
  switch (first.name) {
    case 'getByTestId': if (v == null) return null; loc.testId = v; loc.testIdAttr = 'data-testid'; loc.css = attr('data-testid', v); break;
    case 'getByRole': if (v == null) return null; loc.role = v; if (a.name != null) loc.name = a.name; break;
    case 'getByLabel': if (v == null) return null; loc.label = v; break;
    case 'getByPlaceholder': if (v == null) return null; loc.placeholder = v; loc.css = attr('placeholder', v); break;
    case 'getByText': if (v == null) return null; loc.text = v; break;
    case 'getByAltText': if (v == null) return null; loc.css = attr('alt', v); break;
    case 'getByTitle': if (v == null) return null; loc.css = attr('title', v); break;
    case 'locator': {
      if (v == null) return null;
      loc.css = v;
      const id = /^#([A-Za-z_][\w-]*)$/.exec(v);
      if (id) loc.id = id[1];
      break;
    }
    default: return null;
  }
  // A role's tag, where it is plain, helps Cypress (cy.contains('button', ...)).
  if (loc.role === 'button' || loc.role === 'link' || loc.role === 'heading') loc.tag = loc.role === 'link' ? 'a' : loc.role === 'heading' ? 'h1' : 'button';
  const plain = chain.length === 1 && !(first.name === 'getByRole' && /exact\s*:/.test(first.args)) && !(first.name === 'getByText' && !/exact\s*:\s*true/.test(first.args));
  if (!plain) loc.raw = expr;
  return loc;
}

const ACTIONS: Record<string, Step['type']> = { click: 'click', dblclick: 'dblclick', fill: 'fill', check: 'check', uncheck: 'uncheck', selectOption: 'select', press: 'press' };

/** Steps from a Playwright script. Never throws: lines it does not understand go to `skipped`. */
export function parsePlaywrightScript(script: string): ImportResult {
  const steps: Step[] = [];
  const skipped: string[] = [];
  let at = 0;
  const add = (s: Omit<Step, 'at'>) => { steps.push({ ...s, at: (at += 1000) } as Step); };
  const statements = String(script ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of statements) {
    let m = /^await\s+page\d*\.goto\(\s*(['"`])/.exec(line);
    if (m) {
      const l = literal(line, line.indexOf(m[1], line.indexOf('goto(')));
      if (l) { add({ type: 'navigate', url: l.value }); continue; }
    }
    m = /^await\s+expect\(\s*page\d*\s*\)\.toHaveURL\(/.exec(line);
    if (m) {
      const l = literal(line, m[0].length);
      if (l) { add({ type: 'url', url: l.value }); continue; }
    }
    m = /^await\s+expect\(\s*page\d*\.(.+)\)\.(toBeVisible|toContainText|toHaveText)\((.*)\);?$/.exec(line);
    if (m) {
      const loc = locatorFrom(m[1]);
      if (loc) {
        if (m[2] === 'toBeVisible') add({ type: 'assertVisible', locator: loc });
        else add({ type: 'assertText', locator: loc, value: args(m[3]).strings[0] ?? '' });
        continue;
      }
    }
    m = /^await\s+page\d*\.(.+)\.(click|dblclick|fill|check|uncheck|selectOption|press)\((.*)\);?$/.exec(line);
    if (m) {
      const loc = locatorFrom(m[1]);
      if (loc) {
        const type = ACTIONS[m[2]];
        const a = args(m[3]);
        if (type === 'fill') add({ type, locator: loc, value: a.strings[0] ?? '' });
        else if (type === 'select') add({ type, locator: loc, value: a.strings[0] ?? '' });
        else if (type === 'press') add({ type, locator: loc, key: a.strings[0] ?? 'Enter' });
        else add({ type, locator: loc });
        continue;
      }
    }
    // Set-up and tear-down Playwright writes around the steps.
    if (/^(const|let|var)\s+\{?\s*\w|^\}?\)?\(?async|^\}\)\(\);?$|^\}\);?$|^import\s|^await\s+(page\d*|context|browser)\.close\(\)|^headless:|^\}\);?$|^\}$|^test\(|^\/\//.test(line)) continue;
    skipped.push(line);
  }
  return { steps, skipped };
}
