/**
 * UI Recorder logic: the agent that watches a page and describes what the user did in terms a
 * test can find again (test id, id, role and name, label, placeholder, text, then CSS), the
 * recording bar shown in a recorder window, and the writers that turn the recorded steps into
 * Playwright, Cypress and Selenium code.
 */

export interface Locator {
  testId?: string; testIdAttr?: string; id?: string; role?: string; name?: string; label?: string; placeholder?: string; text?: string; tag: string; css: string;
  /** A Playwright locator taken as is from an imported script (after `page.`), when it is more than one call. */
  raw?: string;
}
export type StepType = 'navigate' | 'click' | 'dblclick' | 'fill' | 'check' | 'uncheck' | 'select' | 'press' | 'url' | 'submit' | 'assertText' | 'assertVisible';
export interface Step { type: StepType; url?: string; locator?: Locator; value?: string; key?: string; at: number }
export const STEP_TYPES: StepType[] = ['navigate', 'click', 'dblclick', 'fill', 'check', 'uncheck', 'select', 'press', 'url', 'submit', 'assertText', 'assertVisible'];

export interface AgentOptions {
  /** Send typing this long after the last key (ms), instead of on every key. Other events send it at once. */
  debounceMs?: number;
  /** Start paused: nothing is sent until setPaused(false). */
  paused?: boolean;
  /** Called after an assertion was picked by clicking. */
  onAssertDone?: () => void;
}
/** Stops watching. Also steers the agent: pause, pick an element to assert, send pending typing. */
export interface AgentHandle {
  (): void;
  setPaused(on: boolean): void;
  setAssert(mode: 'text' | 'visible' | null): void;
  flush(): void;
}

/**
 * Runs inside the recorded page. It must stay self-contained (no outside references): its source
 * text is also handed to the user as a snippet, and runs as the recorder window's start-up script.
 * Password fields (type=password, or autocomplete naming a password) are never read: their steps
 * carry the placeholder `<password>`.
 */
export function recorderAgent(win: any, emit: (step: any) => void, opts?: AgentOptions): AgentHandle {
  const doc: Document = win.document;
  const o: AgentOptions = opts || {};
  const debounce = Math.max(0, Number(o.debounceMs) || 0);
  let paused = !!o.paused;
  let assertMode: string | null = null;
  let lastSent: any = null;
  const clean = (s: any) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const short = (s: string) => (s.length > 80 ? '' : s);
  const esc = (s: string) => (win.CSS && win.CSS.escape ? win.CSS.escape(s) : s.replace(/([^\w-])/g, '\\$1'));
  const TEST_ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa'];
  // Ids with long digit runs, or from UI libraries, are usually generated per render and would not match next time.
  const stableId = (id: string | null) => !!id && !/\d{4,}|^:|^radix-|^react-|^headlessui-|^mui-|^ember\d|^ext-gen/.test(id) && doc.querySelectorAll('#' + esc(id)).length === 1;
  const ours = (el: any) => !!(el && el.nodeType === 1 && el.closest && el.closest('[data-devvy-recorder]'));
  const secret = (el: any) => {
    const type = (el.getAttribute('type') || '').toLowerCase();
    return type === 'password' || /password/i.test(el.getAttribute('autocomplete') || '');
  };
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
    if (tag === 'form') return el.hasAttribute('aria-label') || el.hasAttribute('name') ? 'form' : '';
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
    if (by) { const t = by.split(/\s+/).map((i) => { const n = doc.getElementById(i); return clean(n ? n.textContent : ''); }).join(' ').trim(); if (t) return t; }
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
      if (stableId(id)) { parts.unshift('#' + esc(id as string)); break; }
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
    const id = el.getAttribute('id');
    if (id && stableId(id)) loc.id = id;
    const role = roleOf(el);
    if (role) { loc.role = role; const n = nameOf(el, role); if (n) loc.name = n; }
    const tag = loc.tag;
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      const l = labelOf(el); if (l) loc.label = l;
      const p = clean(el.getAttribute('placeholder')); if (p) loc.placeholder = p;
    } else if (tag !== 'form') {
      const t = short(clean(el.textContent)); if (t && el.children.length <= 3) loc.text = t;
    }
    return loc;
  };
  const send = (step: any) => {
    if (paused) return;
    step.at = Date.now(); step.url = step.url || win.location.href;
    lastSent = step;
    try { emit(step); } catch (e) { /* the listener went away */ }
  };

  // Typing: one step per field, sent after a pause in typing (or at once without debounceMs).
  let pending: any = null;
  let timer: any = null;
  const flush = () => {
    if (timer) { win.clearTimeout(timer); timer = null; }
    if (!pending) return;
    const p = pending; pending = null;
    const el = p.el;
    send({ type: 'fill', locator: p.loc, value: secret(el) ? '<password>' : el.isContentEditable && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' ? clean(el.textContent) : el.value });
  };
  const typed = (el: any) => {
    if (pending && pending.el !== el) flush();
    if (!pending) pending = { el: el, loc: describe(el) };
    if (!debounce) { flush(); return; }
    if (timer) win.clearTimeout(timer);
    timer = win.setTimeout(flush, debounce);
  };

  const quote = (el: Element) => clean(el.textContent).slice(0, 200);
  const onAssert = (e: any) => {
    if (!assertMode || ours(e.target)) return false;
    e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (e.type !== 'click') return true;
    const node = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement;
    if (!node) return true;
    const el = assertMode === 'text' ? node : target(node) || node;
    flush();
    send(assertMode === 'text' ? { type: 'assertText', locator: describe(el), value: quote(el) } : { type: 'assertVisible', locator: describe(el) });
    assertMode = null;
    if (hover) { hover.style.outline = hoverOutline; hover = null; }
    try { if (o.onAssertDone) o.onAssertDone(); } catch (err) { /* the bar went away */ }
    return true;
  };
  let hover: any = null;
  let hoverOutline = '';
  const onOver = (e: any) => {
    if (!assertMode || ours(e.target) || !e.target || e.target.nodeType !== 1) return;
    if (hover) hover.style.outline = hoverOutline;
    hover = e.target; hoverOutline = hover.style.outline; hover.style.outline = '2px solid #e5484d';
  };
  const block = (e: any) => { onAssert(e); };

  const onClick = (e: any) => {
    if (onAssert(e) || ours(e.target)) return;
    const el = target(e.target);
    if (!el) return;
    let control: Element = el;
    if (el.tagName === 'LABEL') { const inner = (el as HTMLLabelElement).control; if (inner) control = inner; }
    const tag = control.tagName.toLowerCase();
    const type = (control.getAttribute('type') || '').toLowerCase();
    if (tag === 'select') return; // recorded on change
    if (tag === 'input' && (type === 'checkbox' || type === 'radio')) return; // recorded on change
    if (el.tagName === 'LABEL' && control !== el) return; // the control's own event follows
    flush();
    send({ type: e.detail === 2 ? 'dblclick' : 'click', locator: describe(control) });
  };
  const onChange = (e: any) => {
    const el: any = e.target;
    if (!el || !el.tagName || ours(el)) return;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'select') { flush(); send({ type: 'select', locator: describe(el), value: Array.prototype.map.call(el.selectedOptions, (x: any) => x.label || x.value).join(',') }); }
    else if (tag === 'input' && (type === 'checkbox' || type === 'radio')) { flush(); send({ type: el.checked ? 'check' : 'uncheck', locator: describe(el) }); }
    else if (pending && pending.el === el) flush();
  };
  const onInput = (e: any) => {
    const el: any = e.target;
    if (!el || !el.tagName || ours(el)) return;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'textarea' || (tag === 'input' && ['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'range', 'color'].indexOf(type) < 0) || el.isContentEditable) typed(el);
  };
  const onKey = (e: any) => {
    if (['Enter', 'Escape'].indexOf(e.key) < 0) return;
    const el = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!el || ours(el)) return;
    flush();
    send({ type: 'press', locator: describe(el), key: e.key });
  };
  const onSubmit = (e: any) => {
    const form = e.target;
    if (!form || ours(form)) return;
    flush();
    // A submit that follows a click or Enter is already recorded by them.
    if (lastSent && (lastSent.type === 'click' || lastSent.type === 'press') && Date.now() - lastSent.at < 1500) return;
    send({ type: 'submit', locator: describe(form) });
  };
  const onLeave = () => flush();

  // Pages that change their address without loading (single-page apps).
  let lastUrl = win.location.href;
  const urlChanged = () => { const u = win.location.href; if (u !== lastUrl) { lastUrl = u; flush(); send({ type: 'url', url: u }); } };
  const hist = win.history;
  const origPush = hist && hist.pushState;
  const origReplace = hist && hist.replaceState;
  if (hist && origPush) {
    hist.pushState = function (this: any, ...args: any[]) { const r = origPush.apply(this, args); urlChanged(); return r; };
    hist.replaceState = function (this: any, ...args: any[]) { const r = origReplace.apply(this, args); urlChanged(); return r; };
  }

  const docEvents: [string, any][] = [['click', onClick], ['change', onChange], ['input', onInput], ['keydown', onKey], ['submit', onSubmit], ['mouseover', onOver]];
  const winEvents: [string, any][] = [['mousedown', block], ['mouseup', block], ['pointerdown', block], ['pointerup', block], ['popstate', urlChanged], ['hashchange', urlChanged], ['pagehide', onLeave], ['beforeunload', onLeave]];
  docEvents.forEach((x) => doc.addEventListener(x[0], x[1], true));
  winEvents.forEach((x) => win.addEventListener(x[0], x[1], true));
  const onHidden = () => { if (doc.visibilityState === 'hidden') flush(); };
  doc.addEventListener('visibilitychange', onHidden);
  send({ type: 'url', url: win.location.href });

  const handle: any = () => {
    flush();
    docEvents.forEach((x) => doc.removeEventListener(x[0], x[1], true));
    winEvents.forEach((x) => win.removeEventListener(x[0], x[1], true));
    doc.removeEventListener('visibilitychange', onHidden);
    if (hist && origPush) { hist.pushState = origPush; hist.replaceState = origReplace; }
    if (hover) { hover.style.outline = hoverOutline; hover = null; }
  };
  handle.flush = flush;
  handle.setPaused = (on: boolean) => {
    if (on) { flush(); paused = true; return; }
    if (!paused) return;
    paused = false; lastUrl = win.location.href;
    send({ type: 'url', url: lastUrl });
  };
  handle.setAssert = (mode: 'text' | 'visible' | null) => {
    assertMode = mode === 'text' || mode === 'visible' ? mode : null;
    if (!assertMode && hover) { hover.style.outline = hoverOutline; hover = null; }
  };
  return handle as AgentHandle;
}

/** What the recording bar asks for. */
export interface BarControls { paused: boolean; pause(on: boolean): void; assert(mode: 'text' | 'visible' | null): void; stop(): void }

/**
 * The slim bar shown in the recorded page of a recorder window: Pause, Assert text, Assert visible
 * and Stop. It lives in a shadow root under an element marked data-devvy-recorder, which the agent
 * ignores, so the page's styles do not reach it and its clicks are not recorded. Self-contained.
 */
export function recorderBar(win: any, ctl: BarControls): { setAssert(mode: string | null): void; setPaused(on: boolean): void; remove(): void } {
  const doc: Document = win.document;
  const host = doc.createElement('div');
  host.setAttribute('data-devvy-recorder', '');
  host.style.cssText = 'all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483647;';
  const root: any = host.attachShadow ? host.attachShadow({ mode: 'closed' }) : host;
  const box = doc.createElement('div');
  box.setAttribute('role', 'toolbar');
  box.setAttribute('aria-label', 'Devvy recorder');
  box.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:10px;background:#18181b;color:#fafafa;font:12px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35);';
  const dot = doc.createElement('span');
  dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#e5484d;display:inline-block;';
  const label = doc.createElement('span');
  const btn = (text: string, title: string) => {
    const b = doc.createElement('button');
    b.type = 'button'; b.textContent = text; b.title = title;
    b.style.cssText = 'all:initial;cursor:pointer;font:inherit;color:#fafafa;background:#27272a;border:1px solid #3f3f46;border-radius:6px;padding:3px 8px;';
    box.appendChild(b);
    return b;
  };
  box.appendChild(dot); box.appendChild(label);
  const pauseBtn = btn('Pause', 'Pause or resume recording');
  const textBtn = btn('Assert text', 'Click an element to check its text');
  const visBtn = btn('Assert visible', 'Click an element to check that it is shown');
  const stopBtn = btn('Stop', 'Stop recording and close this window');
  root.appendChild(box);
  let paused = !!ctl.paused;
  let mode: string | null = null;
  const draw = () => {
    label.textContent = mode ? 'Click the element to check' : paused ? 'Paused' : 'Recording';
    dot.style.background = paused ? '#a1a1aa' : '#e5484d';
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    textBtn.style.background = mode === 'text' ? '#3b82f6' : '#27272a';
    visBtn.style.background = mode === 'visible' ? '#3b82f6' : '#27272a';
  };
  const choose = (m: string) => { mode = mode === m ? null : m; ctl.assert(mode as any); draw(); };
  pauseBtn.addEventListener('click', () => { paused = !paused; if (paused && mode) { mode = null; ctl.assert(null); } ctl.pause(paused); draw(); });
  textBtn.addEventListener('click', () => choose('text'));
  visBtn.addEventListener('click', () => choose('visible'));
  stopBtn.addEventListener('click', () => ctl.stop());
  draw();
  (doc.body || doc.documentElement).appendChild(host);
  return {
    setAssert(m: string | null) { mode = m; draw(); },
    setPaused(on: boolean) { paused = on; draw(); },
    remove() { host.remove(); },
  };
}

/**
 * The recorder window's start-up script (desktop app, src-tauri/src/recorder.rs). The app's webview
 * runs it at the start of every page load in that window, so the agent and the bar come back after
 * each navigation. Steps go to the app through the one command that window may call, `recorder_event`.
 * Pause is kept for the window's tab in sessionStorage, so it lasts across page loads.
 */
export function recorderWindowScript(): string {
  return `;(function () {
  if (window.top !== window || window.__devvyRecorder) return;
  var ipc = window.__TAURI_INTERNALS__;
  function post(ev) { try { if (ipc && ipc.invoke) { var p = ipc.invoke('recorder_event', { event: ev }); if (p && p.catch) p.catch(function () {}); } } catch (e) { /* the app went away */ } }
  var KEY = '__devvyRecorderPaused';
  var paused = false;
  try { paused = window.sessionStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }
  var bar = null;
  var agent = (${recorderAgent.toString()})(window, function (step) { post({ kind: 'step', step: step }); }, { debounceMs: 700, paused: paused, onAssertDone: function () { if (bar) bar.setAssert(null); } });
  window.__devvyRecorder = agent;
  function mount() {
    if (bar) return;
    bar = (${recorderBar.toString()})(window, {
      paused: paused,
      pause: function (on) { paused = on; try { window.sessionStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* storage blocked */ } agent.setPaused(on); post({ kind: 'pause', paused: on }); },
      assert: function (mode) { agent.setAssert(mode); },
      stop: function () { agent.flush(); post({ kind: 'stop' }); }
    });
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();`;
}

/**
 * The agent as a snippet to paste into the console of a page opened from this app (web app). Steps
 * go to the window that opened the page; a page opened some other way keeps them in
 * window.__devvySteps, to copy back with copy(JSON.stringify(__devvySteps)).
 */
export function agentSnippet(): string {
  return `(${recorderAgent.toString()})(window, function (step) { if (window.opener) window.opener.postMessage({ devvyRecorder: 1, step: step }, '*'); else (window.__devvySteps = window.__devvySteps || []).push(step); }); console.log(window.opener ? 'Devvy recorder is watching this page. Paste again after a full page load.' : 'Devvy recorder is keeping the steps in this page. When done, run copy(JSON.stringify(__devvySteps)) and paste them into the UI Recorder.');`;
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

const idSel = (id: string) => (/^[A-Za-z_][\w-]*$/.test(id) ? `#${id}` : attrSel('id', id));

/** Playwright locator expression (JavaScript): test id, then id, role and name, label, placeholder, text, CSS. */
export function playwrightLocator(l: Locator, py = false): string {
  const s = py ? pq : q;
  if (l.raw && !py) return `page.${l.raw}`;
  if (l.testId) return l.testIdAttr && l.testIdAttr !== 'data-testid' ? `page.locator(${s(attrSel(l.testIdAttr, l.testId))})` : `page.${py ? 'get_by_test_id' : 'getByTestId'}(${s(l.testId)})`;
  if (l.id) return `page.locator(${s(idSel(l.id))})`;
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
    else if (st.type === 'submit') lines.push(`  await ${loc}.evaluate((form) => form.requestSubmit());`);
    else if (st.type === 'assertVisible') lines.push(`  await expect(${loc}).toBeVisible();`);
    else if (st.type === 'assertText') lines.push(`  await expect(${loc}).toContainText(${q(st.value ?? '')});`);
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
    else if (st.type === 'submit') lines.push(`    ${loc}.evaluate("form => form.requestSubmit()")`);
    else if (st.type === 'assertVisible') lines.push(`    expect(${loc}).to_be_visible()`);
    else if (st.type === 'assertText') lines.push(`    expect(${loc}).to_contain_text(${pq(st.value ?? '')})`);
  }
  if (steps.length === 0) lines.push('    pass');
  return `${lines.join('\n')}\n`;
}

/** A CSS selector that needs no test framework support for roles: test id attribute, then the recorded CSS path. */
export function cssLocator(l: Locator): string {
  if (l.testId) return attrSel(l.testIdAttr ?? 'data-testid', l.testId);
  if (l.id) return idSel(l.id);
  return l.css;
}
function cypressGet(l: Locator): string {
  if (l.testId || l.id) return `cy.get(${q(cssLocator(l))})`;
  if ((l.role === 'button' || l.role === 'link' || l.role === 'heading') && l.name && !['input'].includes(l.tag)) return `cy.contains(${q(l.tag)}, ${q(l.name)})`;
  if (l.placeholder) return `cy.get(${q(`${l.tag}${attrSel('placeholder', l.placeholder)}`)})`;
  // Steps imported from a Playwright script may have no CSS path: find them by what they show.
  if (!l.css && (l.name || l.text || l.label)) return `cy.contains(${q(l.name ?? l.text ?? l.label ?? '')})`;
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
    else if (st.type === 'submit') lines.push(`    ${g}.submit();`);
    else if (st.type === 'assertVisible') lines.push(`    ${g}.should('be.visible');`);
    else if (st.type === 'assertText') lines.push(`    ${g}.should('contain.text', ${q(st.value ?? '')});`);
  }
  lines.push('  });', '});');
  return `${lines.join('\n')}\n`;
}

function selenium(steps: Step[]): string {
  const lines = ['import os', '', 'from selenium import webdriver', 'from selenium.webdriver.common.action_chains import ActionChains', 'from selenium.webdriver.common.by import By', 'from selenium.webdriver.common.keys import Keys',
    'from selenium.webdriver.support import expected_conditions as EC', 'from selenium.webdriver.support.ui import Select, WebDriverWait', '', '',
    'def test_recorded_flow():', '    driver = webdriver.Chrome()', '    wait = WebDriverWait(driver, 10)', '', '    def find(css):', '        return wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, css)))', '', '    def see(css):', '        return wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, css)))', '', '    try:'];
  for (const st of steps) {
    if (st.locator && !cssLocator(st.locator)) { lines.push(`        # TODO: ${stepLabel(st)} (no CSS selector was recorded for it)`); continue; }
    const f = st.locator ? `find(${pq(cssLocator(st.locator))})` : '';
    if (st.type === 'navigate') lines.push(`        driver.get(${pq(st.url ?? '')})`);
    else if (st.type === 'url') lines.push(`        wait.until(EC.url_to_be(${pq(st.url ?? '')}))`);
    else if (st.type === 'click') lines.push(`        ${f}.click()`);
    else if (st.type === 'dblclick') lines.push(`        ActionChains(driver).double_click(${f}).perform()`);
    else if (st.type === 'fill') lines.push(`        field = ${f}`, '        field.clear()', st.value === '<password>' ? '        field.send_keys(os.environ.get("TEST_PASSWORD", ""))  # the password was not recorded' : `        field.send_keys(${pq(st.value ?? '')})`);
    else if (st.type === 'check' || st.type === 'uncheck') lines.push(`        box = ${f}`, `        if box.is_selected() != ${st.type === 'check' ? 'True' : 'False'}:`, '            box.click()');
    else if (st.type === 'select') lines.push(`        Select(${f}).select_by_visible_text(${pq(st.value ?? '')})`);
    else if (st.type === 'press') lines.push(`        ${f}.send_keys(Keys.${st.key === 'Escape' ? 'ESCAPE' : 'ENTER'})`);
    else if (st.type === 'submit') lines.push(`        driver.find_element(By.CSS_SELECTOR, ${pq(cssLocator(st.locator!))}).submit()`);
    else if (st.type === 'assertVisible') lines.push(`        assert see(${pq(cssLocator(st.locator!))}).is_displayed()`);
    else if (st.type === 'assertText') lines.push(`        assert ${pq(st.value ?? '')} in see(${pq(cssLocator(st.locator!))}).text`);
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
  const what = l ? (l.raw ? l.raw : l.testId ? `[${l.testId}]` : l.name ? `${l.role} "${l.name}"` : l.label ? `field "${l.label}"` : l.placeholder ? `field "${l.placeholder}"` : l.text ? `"${l.text}"` : l.css) : '';
  switch (s.type) {
    case 'navigate': return `Open ${s.url}`;
    case 'url': return `Page is now ${s.url}`;
    case 'fill': return `Type ${s.value === '<password>' ? 'a password' : JSON.stringify(s.value)} into ${what}`;
    case 'select': return `Choose "${s.value}" in ${what}`;
    case 'press': return `Press ${s.key} in ${what}`;
    case 'check': return `Check ${what}`;
    case 'uncheck': return `Uncheck ${what}`;
    case 'submit': return `Submit ${what}`;
    case 'assertVisible': return `Check ${what} is shown`;
    case 'assertText': return `Check ${what} has text ${JSON.stringify(s.value ?? '')}`;
    case 'dblclick': return `Double-click ${what}`;
    default: return `Click ${what}`;
  }
}
