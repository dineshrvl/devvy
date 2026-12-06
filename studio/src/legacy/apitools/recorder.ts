/**
 * UI Recorder logic: the agent that watches a page and describes what the user did in terms a
 * test can find again (test id, role and name, label, placeholder, text, then CSS), and the
 * writers that turn the recorded steps into Playwright, Cypress and Selenium code.
 */

export interface Locator { testId?: string; testIdAttr?: string; role?: string; name?: string; label?: string; placeholder?: string; text?: string; tag: string; css: string }
export type StepType = 'navigate' | 'click' | 'dblclick' | 'fill' | 'check' | 'uncheck' | 'select' | 'press' | 'url';
export interface Step { type: StepType; url?: string; locator?: Locator; value?: string; key?: string; at: number }

/**
 * Runs inside the recorded page. It must stay self-contained (no outside references): its source
 * text is also handed to the user as a snippet for pages this app cannot reach into.
 */
export function recorderAgent(win: any, emit: (step: any) => void): () => void {
  const doc: Document = win.document;
  const clean = (s: any) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const short = (s: string) => (s.length > 80 ? '' : s);
  const esc = (s: string) => (win.CSS && win.CSS.escape ? win.CSS.escape(s) : s.replace(/([^\w-])/g, '\\$1'));
  const TEST_ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa'];
  const roleOf = (el: Element): string => {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'a' && el.hasAttribute('href')) return 'link';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'img') return 'img';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'input') {
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
      if (type === 'range') return 'slider';
      if (type === 'search') return 'searchbox';
      if (type === 'number') return 'spinbutton';
      if (['', 'text', 'email', 'tel', 'url'].indexOf(type) >= 0) return 'textbox';
    }
    return '';
  };
  const labelOf = (el: Element): string => {
    const id = el.getAttribute('id');
    if (id) { const l = doc.querySelector('label[for="' + id.replace(/"/g, '\\"') + '"]'); if (l) return clean(l.textContent); }
    const wrap = el.closest('label');
    if (wrap) { const copy = wrap.cloneNode(true) as Element; copy.querySelectorAll('input,select,textarea').forEach((n) => n.remove()); return clean(copy.textContent); }
    return '';
  };
  const nameOf = (el: Element, role: string): string => {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) { const t = by.split(/\s+/).map((i) => clean(doc.getElementById(i)?.textContent)).join(' ').trim(); if (t) return t; }
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (type === 'button' || type === 'submit' || type === 'reset') return clean((el as HTMLInputElement).value);
      const l = labelOf(el);
      if (l) return l;
      return clean(el.getAttribute('placeholder') || el.getAttribute('title'));
    }
    if (tag === 'img') return clean(el.getAttribute('alt'));
    if (role === 'button' || role === 'link' || role === 'heading' || role === 'tab' || role === 'menuitem' || role === 'option') return short(clean(el.textContent)) || clean(el.getAttribute('title'));
    return clean(el.getAttribute('title'));
  };
  const cssOf = (el: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = el;
    for (let depth = 0; cur && cur.nodeType === 1 && depth < 5; depth++) {
      const tag = cur.tagName.toLowerCase();
      const id = cur.getAttribute('id');
      // Ids with long digit runs are usually generated per render and would not match next time.
      if (id && !/\d{4,}|^:|^radix-|^react-/.test(id) && doc.querySelectorAll('#' + esc(id)).length === 1) { parts.unshift('#' + esc(id)); break; }
      const nameAttr = cur.getAttribute('name');
      if (nameAttr && depth === 0 && doc.querySelectorAll(tag + '[name="' + nameAttr.replace(/"/g, '\\"') + '"]').length === 1) { parts.unshift(tag + '[name="' + nameAttr.replace(/"/g, '\\"') + '"]'); break; }
      let part = tag;
      const parent: Element | null = cur.parentElement;
      if (parent) {
        const same = Array.prototype.filter.call(parent.children, (c: Element) => c.tagName === cur!.tagName);
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
      }
      parts.unshift(part);
      if (tag === 'body' || tag === 'html') break;
      cur = parent;
    }
    return parts.join(' > ');
  };
  // The element a user meant: the nearest control around what was actually hit.
  const target = (node: any): Element | null => {
    const el: Element | null = node && node.nodeType === 1 ? node : node && node.parentElement;
    if (!el) return null;
    return el.closest('button,a[href],input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],[data-testid],[data-test],[data-cy]') || el;
  };
  const describe = (el: Element) => {
    const loc: any = { tag: el.tagName.toLowerCase(), css: cssOf(el) };
    for (const a of TEST_ATTRS) { const v = el.getAttribute(a); if (v) { loc.testId = v; loc.testIdAttr = a; break; } }
    const role = roleOf(el);
    if (role) { loc.role = role; const n = nameOf(el, role); if (n) loc.name = n; }
    const tag = loc.tag;
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      const l = labelOf(el); if (l) loc.label = l;
      const p = clean(el.getAttribute('placeholder')); if (p) loc.placeholder = p;
    } else {
      const t = short(clean(el.textContent)); if (t && el.children.length <= 3) loc.text = t;
    }
    return loc;
  };
  const send = (step: any) => { step.at = Date.now(); step.url = step.url || win.location.href; try { emit(step); } catch (e) { /* the listener went away */ } };

  const onClick = (e: any) => {
    const el = target(e.target);
    if (!el) return;
    let control: Element = el;
    if (el.tagName === 'LABEL') { const inner = (el as HTMLLabelElement).control; if (inner) control = inner; }
    const tag = control.tagName.toLowerCase();
    const type = (control.getAttribute('type') || '').toLowerCase();
    if (tag === 'select') return; // recorded on change
    if (tag === 'input' && (type === 'checkbox' || type === 'radio')) return; // recorded on change
    if (el.tagName === 'LABEL' && control !== el) return; // the control's own event follows
    send({ type: e.detail === 2 ? 'dblclick' : 'click', locator: describe(control) });
  };
  const onChange = (e: any) => {
    const el: any = e.target;
    if (!el || !el.tagName) return;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'select') send({ type: 'select', locator: describe(el), value: Array.prototype.map.call(el.selectedOptions, (o: any) => o.label || o.value).join(',') });
    else if (tag === 'input' && (type === 'checkbox' || type === 'radio')) send({ type: el.checked ? 'check' : 'uncheck', locator: describe(el) });
  };
  const onInput = (e: any) => {
    const el: any = e.target;
    if (!el || !el.tagName) return;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'textarea' || (tag === 'input' && ['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'range', 'color'].indexOf(type) < 0)) {
      // Passwords are recorded as a placeholder, never as typed.
      send({ type: 'fill', locator: describe(el), value: type === 'password' ? '<password>' : el.value });
    } else if (el.isContentEditable) send({ type: 'fill', locator: describe(el), value: clean(el.textContent) });
  };
  const onKey = (e: any) => {
    if (['Enter', 'Escape', 'Tab'].indexOf(e.key) < 0) return;
    if (e.key === 'Tab') return;
    const el = e.target && e.target.nodeType === 1 ? e.target : null;
    if (el) send({ type: 'press', locator: describe(el), key: e.key });
  };
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('change', onChange, true);
  doc.addEventListener('input', onInput, true);
  doc.addEventListener('keydown', onKey, true);
  send({ type: 'url', url: win.location.href });
  return () => {
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('change', onChange, true);
    doc.removeEventListener('input', onInput, true);
    doc.removeEventListener('keydown', onKey, true);
  };
}

/** The agent as a snippet to paste into the console of a page opened from this app. */
export function agentSnippet(): string {
  return `(${recorderAgent.toString()})(window, function (step) { if (window.opener) window.opener.postMessage({ devvyRecorder: 1, step: step }, '*'); else console.warn('Devvy recorder: this window was not opened from Devvy, so steps have nowhere to go.'); }); console.log('Devvy recorder is watching this page. Paste again after a full page load.');`;
}

const sameLocator = (a?: Locator, b?: Locator) => !!a && !!b && a.css === b.css && a.testId === b.testId && a.name === b.name;

/**
 * Tidy the raw event stream: typing becomes one fill per field, the click that focused a field
 * before typing is dropped, and a page change becomes "open this URL" at the start or "the URL
 * is now ..." after an action.
 */
export function foldSteps(raw: Step[]): Step[] {
  const out: Step[] = [];
  let lastUrl = '';
  for (const s of raw) {
    const prev = out[out.length - 1];
    if (s.type === 'url') {
      const url = s.url ?? '';
      if (!url || url === lastUrl) continue;
      const afterAction = prev && prev.type !== 'navigate' && prev.type !== 'url' && s.at - prev.at < 5000;
      out.push({ type: out.length === 0 || !afterAction ? 'navigate' : 'url', url, at: s.at });
      lastUrl = url;
      continue;
    }
    if (s.type === 'fill') {
      if (prev?.type === 'fill' && sameLocator(prev.locator, s.locator)) { out[out.length - 1] = s; continue; }
      if (prev?.type === 'click' && sameLocator(prev.locator, s.locator)) { out[out.length - 1] = s; continue; }
    }
    if (s.type === 'click' && prev?.type === 'click' && sameLocator(prev.locator, s.locator) && s.at - prev.at < 400) continue; // second half of a double click
    if (s.type === 'dblclick' && prev?.type === 'click' && sameLocator(prev.locator, s.locator)) { out[out.length - 1] = s; continue; }
    out.push(s);
  }
  return out;
}

/* --------------------------------------- writers ---------------------------------------- */

export type RecorderTarget = 'playwright-ts' | 'playwright-js' | 'playwright-python' | 'cypress' | 'selenium-python';
export const RECORDER_TARGETS: { id: RecorderTarget; label: string; file: string; language: string }[] = [
  { id: 'playwright-ts', label: 'Playwright Test (TypeScript)', file: 'recording.spec.ts', language: 'typescript' },
  { id: 'playwright-js', label: 'Playwright Test (JavaScript)', file: 'recording.spec.js', language: 'javascript' },
  { id: 'playwright-python', label: 'Playwright (Python, pytest)', file: 'test_recording.py', language: 'python' },
  { id: 'cypress', label: 'Cypress', file: 'recording.cy.js', language: 'javascript' },
  { id: 'selenium-python', label: 'Selenium (Python)', file: 'test_recording_selenium.py', language: 'python' },
];

const q = (s: string) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
const pq = (s: string) => JSON.stringify(String(s));
const attrSel = (attr: string, v: string) => `[${attr}="${String(v).replace(/"/g, '\\"')}"]`;

/** Playwright locator expression (JavaScript): test id, then role and name, label, placeholder, text, CSS. */
export function playwrightLocator(l: Locator, py = false): string {
  const s = py ? pq : q;
  if (l.testId) return l.testIdAttr && l.testIdAttr !== 'data-testid' ? `page.locator(${s(attrSel(l.testIdAttr, l.testId))})` : `page.${py ? 'get_by_test_id' : 'getByTestId'}(${s(l.testId)})`;
  if (l.role && l.name) return py ? `page.get_by_role(${s(l.role)}, name=${s(l.name)})` : `page.getByRole(${s(l.role)}, { name: ${s(l.name)} })`;
  if (l.label) return `page.${py ? 'get_by_label' : 'getByLabel'}(${s(l.label)})`;
  if (l.placeholder) return `page.${py ? 'get_by_placeholder' : 'getByPlaceholder'}(${s(l.placeholder)})`;
  if (l.text) return `page.${py ? 'get_by_text' : 'getByText'}(${s(l.text)}${py ? ', exact=True' : ', { exact: true }'})`;
  return `page.locator(${s(l.css)})`;
}

function playwrightJs(steps: Step[], ts: boolean): string {
  const lines = ["import { test, expect } from '@playwright/test';", '', "test('recorded flow', async ({ page }) => {"];
  for (const st of steps) {
    const loc = st.locator ? playwrightLocator(st.locator) : '';
    if (st.type === 'navigate') lines.push(`  await page.goto(${q(st.url ?? '')});`);
    else if (st.type === 'url') lines.push(`  await expect(page).toHaveURL(${q(st.url ?? '')});`);
    else if (st.type === 'click') lines.push(`  await ${loc}.click();`);
    else if (st.type === 'dblclick') lines.push(`  await ${loc}.dblclick();`);
    else if (st.type === 'fill') lines.push(st.value === '<password>' ? `  await ${loc}.fill(process.env.TEST_PASSWORD ?? ''); // the password was not recorded` : `  await ${loc}.fill(${q(st.value ?? '')});`);
    else if (st.type === 'check') lines.push(`  await ${loc}.check();`);
    else if (st.type === 'uncheck') lines.push(`  await ${loc}.uncheck();`);
    else if (st.type === 'select') lines.push(`  await ${loc}.selectOption({ label: ${q(st.value ?? '')} });`);
    else if (st.type === 'press') lines.push(`  await ${loc}.press(${q(st.key ?? 'Enter')});`);
  }
  lines.push('});');
  void ts;
  return `${lines.join('\n')}\n`;
}

function playwrightPy(steps: Step[]): string {
  const lines = ['import os', '', 'from playwright.sync_api import Page, expect', '', '', 'def test_recorded_flow(page: Page) -> None:'];
  for (const st of steps) {
    const loc = st.locator ? playwrightLocator(st.locator, true) : '';
    if (st.type === 'navigate') lines.push(`    page.goto(${pq(st.url ?? '')})`);
    else if (st.type === 'url') lines.push(`    expect(page).to_have_url(${pq(st.url ?? '')})`);
    else if (st.type === 'click') lines.push(`    ${loc}.click()`);
    else if (st.type === 'dblclick') lines.push(`    ${loc}.dblclick()`);
    else if (st.type === 'fill') lines.push(st.value === '<password>' ? `    ${loc}.fill(os.environ.get("TEST_PASSWORD", ""))  # the password was not recorded` : `    ${loc}.fill(${pq(st.value ?? '')})`);
    else if (st.type === 'check') lines.push(`    ${loc}.check()`);
    else if (st.type === 'uncheck') lines.push(`    ${loc}.uncheck()`);
    else if (st.type === 'select') lines.push(`    ${loc}.select_option(label=${pq(st.value ?? '')})`);
    else if (st.type === 'press') lines.push(`    ${loc}.press(${pq(st.key ?? 'Enter')})`);
  }
  if (steps.length === 0) lines.push('    pass');
  return `${lines.join('\n')}\n`;
}

/** A CSS selector that needs no test framework support for roles: test id attribute, then the recorded CSS path. */
export function cssLocator(l: Locator): string {
  if (l.testId) return attrSel(l.testIdAttr ?? 'data-testid', l.testId);
  return l.css;
}
function cypressGet(l: Locator): string {
  if (l.testId) return `cy.get(${q(cssLocator(l))})`;
  if ((l.role === 'button' || l.role === 'link' || l.role === 'heading') && l.name && !['input'].includes(l.tag)) return `cy.contains(${q(l.tag)}, ${q(l.name)})`;
  if (l.placeholder) return `cy.get(${q(`${l.tag}${attrSel('placeholder', l.placeholder)}`)})`;
  return `cy.get(${q(l.css)})`;
}
function cypress(steps: Step[]): string {
  const lines = ["describe('recorded flow', () => {", "  it('replays the recording', () => {"];
  for (const st of steps) {
    const g = st.locator ? cypressGet(st.locator) : '';
    if (st.type === 'navigate') lines.push(`    cy.visit(${q(st.url ?? '')});`);
    else if (st.type === 'url') lines.push(`    cy.url().should('eq', ${q(st.url ?? '')});`);
    else if (st.type === 'click') lines.push(`    ${g}.click();`);
    else if (st.type === 'dblclick') lines.push(`    ${g}.dblclick();`);
    else if (st.type === 'fill') lines.push(st.value === '<password>' ? `    ${g}.clear().type(Cypress.env('TEST_PASSWORD'), { log: false }); // the password was not recorded` : st.value ? `    ${g}.clear().type(${q((st.value ?? '').replace(/\{/g, '{{}'))});` : `    ${g}.clear();`);
    else if (st.type === 'check') lines.push(`    ${g}.check();`);
    else if (st.type === 'uncheck') lines.push(`    ${g}.uncheck();`);
    else if (st.type === 'select') lines.push(`    ${g}.select(${q(st.value ?? '')});`);
    else if (st.type === 'press') lines.push(`    ${g}.type(${q(st.key === 'Escape' ? '{esc}' : '{enter}')});`);
  }
  lines.push('  });', '});');
  return `${lines.join('\n')}\n`;
}

function selenium(steps: Step[]): string {
  const lines = ['import os', '', 'from selenium import webdriver', 'from selenium.webdriver.common.action_chains import ActionChains', 'from selenium.webdriver.common.by import By', 'from selenium.webdriver.common.keys import Keys',
    'from selenium.webdriver.support import expected_conditions as EC', 'from selenium.webdriver.support.ui import Select, WebDriverWait', '', '',
    'def test_recorded_flow():', '    driver = webdriver.Chrome()', '    wait = WebDriverWait(driver, 10)', '', '    def find(css):', '        return wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, css)))', '', '    try:'];
  for (const st of steps) {
    const f = st.locator ? `find(${pq(cssLocator(st.locator))})` : '';
    if (st.type === 'navigate') lines.push(`        driver.get(${pq(st.url ?? '')})`);
    else if (st.type === 'url') lines.push(`        wait.until(EC.url_to_be(${pq(st.url ?? '')}))`);
    else if (st.type === 'click') lines.push(`        ${f}.click()`);
    else if (st.type === 'dblclick') lines.push(`        ActionChains(driver).double_click(${f}).perform()`);
    else if (st.type === 'fill') lines.push(`        field = ${f}`, '        field.clear()', st.value === '<password>' ? '        field.send_keys(os.environ.get("TEST_PASSWORD", ""))  # the password was not recorded' : `        field.send_keys(${pq(st.value ?? '')})`);
    else if (st.type === 'check' || st.type === 'uncheck') lines.push(`        box = ${f}`, `        if box.is_selected() != ${st.type === 'check' ? 'True' : 'False'}:`, '            box.click()');
    else if (st.type === 'select') lines.push(`        Select(${f}).select_by_visible_text(${pq(st.value ?? '')})`);
    else if (st.type === 'press') lines.push(`        ${f}.send_keys(Keys.${st.key === 'Escape' ? 'ESCAPE' : 'ENTER'})`);
  }
  if (!steps.length) lines.push('        pass');
  lines.push('    finally:', '        driver.quit()');
  return `${lines.join('\n')}\n`;
}

export function generateRecording(steps: Step[], target: RecorderTarget): string {
  switch (target) {
    case 'playwright-js': return playwrightJs(steps, false);
    case 'playwright-python': return playwrightPy(steps);
    case 'cypress': return cypress(steps);
    case 'selenium-python': return selenium(steps);
    default: return playwrightJs(steps, true);
  }
}

/** One line describing a step, for the step list. */
export function stepLabel(s: Step): string {
  const l = s.locator;
  const what = l ? (l.testId ? `[${l.testId}]` : l.name ? `${l.role} "${l.name}"` : l.label ? `field "${l.label}"` : l.placeholder ? `field "${l.placeholder}"` : l.text ? `"${l.text}"` : l.css) : '';
  switch (s.type) {
    case 'navigate': return `Open ${s.url}`;
    case 'url': return `Page is now ${s.url}`;
    case 'fill': return `Type ${s.value === '<password>' ? 'a password' : JSON.stringify(s.value)} into ${what}`;
    case 'select': return `Choose "${s.value}" in ${what}`;
    case 'press': return `Press ${s.key} in ${what}`;
    case 'check': return `Check ${what}`;
    case 'uncheck': return `Uncheck ${what}`;
    case 'dblclick': return `Double-click ${what}`;
    default: return `Click ${what}`;
  }
}
