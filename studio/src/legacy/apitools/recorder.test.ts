/**
 * The recorder window's script (desktop app) as the page runs it, and Playwright scripts read back
 * into steps. The agent's basics (locators, writers) are tested in tools/devvy/openapi.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldSteps, generateRecording, recorderAgent, recorderWindowScript, type Step } from './recorder';
import { locatorFrom, parsePlaywrightScript } from './codegenImport';

type W = Window & { __TAURI_INTERNALS__?: unknown; __devvyRecorder?: any };

describe('recorder window script', () => {
  let sent: any[];
  const w = window as W;
  const steps = () => sent.filter((e) => e.kind === 'step').map((e) => e.step);
  const acts = () => steps().filter((s) => s.type !== 'url');
  const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  const type = (el: HTMLInputElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const bar = () => document.querySelector('[data-devvy-recorder]') as HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    sessionStorage.clear();
    w.__TAURI_INTERNALS__ = { invoke: vi.fn((cmd: string, args: any) => { expect(cmd).toBe('recorder_event'); sent.push(args.event); return Promise.resolve(); }) };
    document.body.innerHTML = '';
  });
  afterEach(() => {
    w.__devvyRecorder?.();
    delete w.__devvyRecorder;
    delete w.__TAURI_INTERNALS__;
    document.body.innerHTML = '';
    vi.useRealTimers();
  });
  const run = (html: string) => { document.body.innerHTML = html; new Function(recorderWindowScript())(); };

  it('runs once per page, in the top frame, and sends the page address first', () => {
    run('<p>hi</p>');
    new Function(recorderWindowScript())();
    expect(sent).toEqual([{ kind: 'step', step: expect.objectContaining({ type: 'url', url: window.location.href }) }]);
    expect(document.querySelectorAll('[data-devvy-recorder]')).toHaveLength(1);
  });

  it('records clicks, typing (debounced), choices, check boxes and Enter', () => {
    run(`<form id="f"><label for="u">User</label><input id="u"><select data-testid="lang"><option>English</option><option>Deutsch</option></select>
      <input type="checkbox" aria-label="Remember me"></form><button>Go</button>`);
    const u = document.querySelector('#u') as HTMLInputElement;
    type(u, 'a'); type(u, 'ad'); type(u, 'ada');
    expect(acts()).toEqual([]); // still typing
    vi.advanceTimersByTime(800);
    expect(acts()).toEqual([expect.objectContaining({ type: 'fill', value: 'ada' })]);
    type(u, 'ada l');
    click(document.querySelector('button')!); // sends the pending typing first
    const sel = document.querySelector('select')!; sel.selectedIndex = 1; sel.dispatchEvent(new Event('change', { bubbles: true }));
    const box = document.querySelector('[type=checkbox]') as HTMLInputElement; box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
    u.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(acts().map((s) => [s.type, s.value ?? s.key ?? ''])).toEqual([
      ['fill', 'ada'], ['fill', 'ada l'], ['click', ''], ['select', 'Deutsch'], ['check', ''], ['press', 'Enter']]);
    const out = generateRecording(foldSteps(acts() as Step[]), 'playwright-ts');
    expect(out).toContain("await page.locator('#u').fill('ada l');");
    expect(out).toContain("await page.getByRole('button', { name: 'Go' }).click();");
    expect(out).toContain("await page.getByTestId('lang').selectOption({ label: 'Deutsch' });");
    expect(out).toContain("await page.getByRole('checkbox', { name: 'Remember me' }).check();");
  });

  it('never reads password fields', () => {
    run(`<input type="password" id="p1"><input id="p2" autocomplete="current-password"><input id="p3" autocomplete="new-password" name="pw">`);
    for (const id of ['p1', 'p2', 'p3']) type(document.getElementById(id) as HTMLInputElement, 'hunter2');
    vi.advanceTimersByTime(1000);
    expect(acts().map((s) => s.value)).toEqual(['<password>', '<password>', '<password>']);
    expect(JSON.stringify(sent)).not.toContain('hunter2');
  });

  it('prefers test id, then id, then aria-label and role, then text, then a CSS path', () => {
    run(`<button data-testid="save" id="s">Save</button><button id="next">Next</button><button aria-label="Close dialog">x</button>
      <a href="/a">Read more</a><div><span>Plain</span><span>Other</span></div><button id="btn-12345">Gen</button>`);
    for (const sel of ['[data-testid=save]', '#next', '[aria-label="Close dialog"]', 'a', 'div span:first-child', '#btn-12345']) click(document.querySelector(sel)!);
    const ts = generateRecording(foldSteps(acts() as Step[]), 'playwright-ts');
    expect(ts.split('\n').filter((l) => l.includes('.click()')).map((l) => l.trim())).toEqual([
      "await page.getByTestId('save').click();",
      "await page.locator('#next').click();",
      "await page.getByRole('button', { name: 'Close dialog' }).click();",
      "await page.getByRole('link', { name: 'Read more' }).click();",
      "await page.getByText('Plain', { exact: true }).click();",
      // A generated id is not trusted: role and name instead.
      "await page.getByRole('button', { name: 'Gen' }).click();",
    ]);
  });

  it('records form submits that no click or Enter caused, and address changes of single-page apps', () => {
    run('<form name="search" aria-label="Search"><input name="q"></form>');
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    history.pushState({}, '', '/results?q=1');
    expect(acts().map((s) => s.type)).toEqual(['submit']);
    expect(steps().at(-1)).toMatchObject({ type: 'url', url: expect.stringContaining('/results?q=1') });
    history.replaceState({}, '', '/');
  });

  it('has a bar whose clicks are not recorded: Pause, Assert and Stop', () => {
    run('<h1 id="title">Welcome back</h1><button id="b">Buy</button>');
    expect(bar()).toBeTruthy();
    const api = w.__devvyRecorder;
    // Assert text: the next click picks the element and does not reach the page.
    const pageClick = vi.fn();
    document.querySelector('#b')!.addEventListener('click', pageClick);
    api.setAssert('text');
    click(document.querySelector('#title')!);
    api.setAssert('visible');
    click(document.querySelector('#b')!);
    expect(pageClick).not.toHaveBeenCalled();
    expect(acts()).toEqual([
      expect.objectContaining({ type: 'assertText', value: 'Welcome back', locator: expect.objectContaining({ id: 'title' }) }),
      expect.objectContaining({ type: 'assertVisible', locator: expect.objectContaining({ id: 'b' }) }),
    ]);
    const out = generateRecording(foldSteps(acts() as Step[]), 'playwright-ts');
    expect(out).toContain("await expect(page.locator('#title')).toContainText('Welcome back');");
    expect(out).toContain("await expect(page.locator('#b')).toBeVisible();");
    // Paused: nothing is sent; resuming sends the address again.
    api.setPaused(true);
    click(document.querySelector('#b')!);
    expect(acts()).toHaveLength(2);
    api.setPaused(false);
    expect(steps().at(-1).type).toBe('url');
  });
});

describe('agent options', () => {
  it('debounces typing per field and flushes on detach', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<input id="a"><input id="b">';
    const got: any[] = [];
    const h = recorderAgent(window, (s) => got.push(s), { debounceMs: 500 });
    const a = document.querySelector('#a') as HTMLInputElement; const b = document.querySelector('#b') as HTMLInputElement;
    a.value = 'x'; a.dispatchEvent(new Event('input', { bubbles: true }));
    b.value = 'y'; b.dispatchEvent(new Event('input', { bubbles: true })); // another field: the first is sent
    expect(got.filter((s) => s.type === 'fill').map((s) => s.value)).toEqual(['x']);
    h();
    expect(got.filter((s) => s.type === 'fill').map((s) => s.value)).toEqual(['x', 'y']);
    vi.useRealTimers();
  });
});

describe('Playwright scripts read back as steps', () => {
  const script = `const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    headless: false
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('https://example.com/login');
  await page.getByLabel('Email').click();
  await page.getByLabel('Email').fill('ada@example.com');
  await page.getByPlaceholder('Password').fill('it\\'s secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('https://example.com/home');
  await page.getByTestId('lang').selectOption('de');
  await page.locator('#remember').check();
  await page.getByText('Welcome').click();
  await page.getByRole('row', { name: 'Ada' }).getByRole('button').first().click();
  await page.locator('#q').press('Enter');
  await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();
  await expect(page.locator('.total')).toContainText('42');
  const page1Promise = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Help' }).click();
  const page1 = await page1Promise;
  await page1.getByRole('link', { name: 'FAQ' }).dblclick();
  await page.mouse.wheel(0, 300);

  // ---------------------
  await context.close();
  await browser.close();
})();`;

  it('understands goto, actions, assertions and locators, and lists what it skipped', () => {
    const { steps, skipped } = parsePlaywrightScript(script);
    expect(steps.map((s) => s.type)).toEqual(['navigate', 'click', 'fill', 'fill', 'click', 'url', 'select', 'check', 'click', 'click', 'press', 'assertVisible', 'assertText', 'click', 'dblclick']);
    expect(steps[0].url).toBe('https://example.com/login');
    expect(steps[3]).toMatchObject({ value: "it's secret", locator: { placeholder: 'Password', css: '[placeholder="Password"]' } });
    expect(steps[4].locator).toMatchObject({ role: 'button', name: 'Sign in', tag: 'button' });
    expect(steps[6]).toMatchObject({ value: 'de', locator: { testId: 'lang' } });
    expect(steps[7].locator).toMatchObject({ id: 'remember', css: '#remember' });
    expect(steps[8].locator?.raw).toBe("getByText('Welcome')"); // not exact: kept as written
    expect(steps[9].locator?.raw).toBe("getByRole('row', { name: 'Ada' }).getByRole('button').first()");
    expect(steps[10]).toMatchObject({ key: 'Enter' });
    expect(steps[12]).toMatchObject({ value: '42', locator: { css: '.total' } });
    expect(skipped).toEqual(['await page.mouse.wheel(0, 300);']);
  });

  it('writes the imported steps for every framework', () => {
    const steps = foldSteps(parsePlaywrightScript(script).steps);
    const ts = generateRecording(steps, 'playwright-ts');
    expect(ts).toContain("await page.getByLabel('Email').fill('ada@example.com');");
    expect(ts).toContain("await page.getByRole('row', { name: 'Ada' }).getByRole('button').first().click();");
    expect(ts).toContain("await page.getByText('Welcome').click();");
    expect(ts).toContain("await expect(page.locator('.total')).toContainText('42');");
    expect(generateRecording(steps, 'playwright-python')).toContain('page.get_by_label("Email").fill("ada@example.com")');
    expect(generateRecording(steps, 'cypress')).toContain("cy.contains('button', 'Sign in').click();");
    const se = generateRecording(steps, 'selenium-python');
    expect(se).toContain('box = find("#remember")');
    expect(se).toContain('# TODO: Type "ada@example.com" into field "Email" (no CSS selector was recorded for it)');
  });

  it('reads single locators', () => {
    expect(locatorFrom("getByRole('button', { name: 'Save', exact: true })")).toMatchObject({ role: 'button', name: 'Save', raw: "getByRole('button', { name: 'Save', exact: true })" });
    expect(locatorFrom('locator("div > a")')).toMatchObject({ css: 'div > a' });
    expect(locatorFrom('frameLocator("#x").locator("a")')).toBeNull();
    expect(locatorFrom('getByText(`a${b}`)')).toBeNull();
    expect(parsePlaywrightScript('')).toEqual({ steps: [], skipped: [] });
  });
});
