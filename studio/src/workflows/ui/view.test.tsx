/** jsdom mount of the Workflows screen: start page, canvas with nodes, a run through the run form, and the sidebar pane. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import { useStore } from '~/state/store';
import { useWorkflows } from '../store';
import { useMemoryStorage } from '../storage';
import { fromTemplate, SAMPLE_JWT, TEMPLATES } from '../templates';
import { BLOCKS, STARTERS } from '../guide';
import { GROUPS } from '../steps';
import WorkflowsView from './WorkflowsView';
import { WorkflowsPane } from './Pane';
import { Inspector } from './Inspector';
import { appCatalog } from '../host';
import { makeStep } from '../ops';
import tool from '~/tools/workflow/workflows';

vi.mock('~/workbench/CodeEditor', () => ({ default: (p: { value?: string }) => createElement('textarea', { 'data-testid': 'editor', readOnly: true, value: p.value ?? '' }) }));
vi.mock('~/platform/api', async (orig) => {
  const real = await orig<typeof import('~/platform/api')>();
  const down = async () => { throw new real.BackendDown(); };
  return { ...real, api: { base: 'http://offline.test', json: down, blob: down, form: down, health: async () => false } };
});

beforeAll(() => {
  // What jsdom lacks and React Flow needs.
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (globalThis as any).DOMMatrixReadOnly ??= class { m22 = 1; constructor() {} };
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  if (!(Element.prototype as any).scrollIntoView) (Element.prototype as any).scrollIntoView = () => {};
});

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  useMemoryStorage();
  useWorkflows.setState({ list: [], loaded: false, openRequest: null });
  localStorage.clear();
  host = document.createElement('div');
  host.style.height = '800px';
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const mount = async (el: React.ReactElement) => { await act(async () => { root.render(createElement(TooltipP.Provider, null, el)); }); await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
const button = (text: string | RegExp) => [...document.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text || b.getAttribute('aria-label') === text : text.test(b.textContent ?? ''))) as HTMLButtonElement | undefined;
const until = async (fn: () => boolean, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await act(async () => { await new Promise((r) => setTimeout(r, 25)); }); } };

describe('Workflows screen', () => {
  it('explains workflows to a first-time user: three starters and one line on each kind of step (#28)', async () => {
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    const start = document.querySelector('[data-testid="workflows-start"]')!;
    expect(start.textContent).toMatch(/A workflow is a chain of steps/);
    const starters = [...start.querySelectorAll('[aria-label="Starter workflows"] [role="listitem"]')];
    expect(starters.map((b) => b.textContent)).toEqual(STARTERS.map((s) => expect.stringContaining(TEMPLATES.find((t) => t.id === s.id)!.name)));
    const kinds = [...start.querySelectorAll('[aria-label="Kinds of step"] li')].map((li) => li.textContent);
    expect(kinds).toEqual(GROUPS.map((g) => `${g.label}: ${BLOCKS[g.id].line}`));
    // The other templates are one click further down.
    expect(button(/Generate TypeScript types from JSON/)).toBeUndefined();
    await act(async () => button(/More templates/)!.click());
    expect(button(/Generate TypeScript types from JSON/)).toBeTruthy();
  });

  it('labels each node\'s inputs and outputs', async () => {
    const wf = fromTemplate(TEMPLATES.find((t) => t.id === 'emails-unique')!);
    useWorkflows.setState({ list: [wf], loaded: true });
    localStorage.setItem('devvy:workflows:last', wf.id);
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    const node = document.querySelector('[data-testid="node-dedupe"]')!;
    expect(node.textContent).toMatch(/Inputs/);
    expect(node.textContent).toMatch(/Outputs/);
    expect(node.querySelector('[aria-label^="Input "]')).toBeTruthy();
    expect(node.querySelector('[aria-label^="Output "]')).toBeTruthy();
    // An input step only gives data out.
    const first = document.querySelector('[data-testid="node-text"]')!;
    expect(first.textContent).not.toMatch(/Inputs/);
    expect(first.textContent).toMatch(/Outputs/);
  });

  it('shows why a step failed on the step itself and in the run log, step by step (#28)', async () => {
    const wf = fromTemplate(TEMPLATES.find((t) => t.id === 'jwt-expiry')!);
    const [h, , s] = SAMPLE_JWT.split('.');
    const expired = `${h}.${btoa(JSON.stringify({ sub: 'x', exp: 1000 })).replace(/=+$/, '')}.${s}`;
    wf.steps = wf.steps.map((x) => (x.id === 'token' ? { ...x, settings: { ...x.settings, default: expired } } : x));
    useWorkflows.setState({ list: [wf], loaded: true });
    localStorage.setItem('devvy:workflows:last', wf.id);
    useStore.setState({ activeTabId: 't1' });
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    await act(async () => button('Run')!.click());
    await until(() => !!document.querySelector('[role="dialog"]'));
    const runButtons = [...document.querySelectorAll('[role="dialog"] button')].filter((b) => b.textContent?.trim() === 'Run') as HTMLButtonElement[];
    await act(async () => runButtons[0].click());
    await until(() => !!document.querySelector('[data-testid="node-message-expired"]'));
    const msg = document.querySelector('[data-testid="node-message-expired"]')!;
    expect(msg.getAttribute('role')).toBe('alert');
    expect(msg.textContent).toMatch(/Failed: .*The token expired at 1970-01-01T00:16:40.000Z/);
    expect(document.querySelector('[data-testid="node-message-claims"]')).toBeNull();
    const log = document.querySelector('[data-testid="run-log"]')!;
    expect(log.querySelector('[role="status"]')!.textContent).toMatch(/^Stopped at Expired after \d of 6 steps$/);
    expect(log.textContent).toMatch(/result: /);
  });

  it('keeps full screen when Esc only clears the canvas selection', async () => {
    const wf = fromTemplate(TEMPLATES.find((t) => t.id === 'emails-unique')!);
    useWorkflows.setState({ list: [wf], loaded: true });
    localStorage.setItem('devvy:workflows:last', wf.id);
    useStore.setState({ activeTabId: 't1' });
    // jsdom lays nothing out, so offsetParent (how the screen knows it is visible) is always null there.
    const had = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
    onTestFinished(() => { Object.defineProperty(HTMLElement.prototype, 'offsetParent', had); });
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: true }));
    const esc = () => { const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e; };
    // Nothing selected: Esc is the app's, to leave full screen.
    expect(esc().defaultPrevented).toBe(false);
    await act(async () => (document.querySelector('[data-testid="node-sort"]') as HTMLElement).click());
    await until(() => /Remove duplicates|Sort/.test(document.querySelector('[data-testid="workflow-editor"]')!.textContent ?? '') && !!document.querySelector('.react-flow__node.selected'));
    let e!: KeyboardEvent;
    await act(async () => { e = esc(); });
    expect(e.defaultPrevented).toBe(true);
    await until(() => !document.querySelector('.react-flow__node.selected'));
  });

  it('shows the start page with templates and creates a workflow from one', async () => {
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    expect(document.body.textContent).toMatch(/A workflow is a chain of steps/);
    const card = button(/Extract, de-duplicate and sort email addresses/)!;
    expect(card).toBeTruthy();
    await act(async () => card.click());
    await until(() => !!document.querySelector('[data-testid="workflow-editor"]'));
    expect(useWorkflows.getState().list).toHaveLength(1);
    expect(document.querySelector('[data-testid="node-extract"]')?.textContent).toMatch(/Extract emails/);
    expect(document.querySelectorAll('.react-flow__node').length).toBe(5);
  });

  it('runs a workflow from the canvas through the inputs form and shows the outputs', async () => {
    const wf = fromTemplate(TEMPLATES.find((t) => t.id === 'emails-unique')!);
    useWorkflows.setState({ list: [wf], loaded: true });
    localStorage.setItem('devvy:workflows:last', wf.id);
    useStore.setState({ activeTabId: 't1' });
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    expect((document.querySelector('[aria-label="Workflow name"]') as HTMLInputElement).value).toBe(wf.name);
    await act(async () => button('Run')!.click());
    await until(() => !!document.querySelector('[role="dialog"]'));
    expect(document.querySelector('[role="dialog"]')!.textContent).toMatch(/Run with these inputs/);
    const runButtons = [...document.querySelectorAll('[role="dialog"] button')].filter((b) => b.textContent?.trim() === 'Run') as HTMLButtonElement[];
    await act(async () => runButtons[0].click());
    await until(() => /Outputs \(1\)/.test(document.body.textContent ?? ''));
    await until(() => [...document.querySelectorAll('[data-testid="editor"]')].some((e) => (e as HTMLTextAreaElement).value === 'ada@example.com\nbob@example.org\ncarol@example.net'));
    expect(document.querySelector('[data-testid="node-sort"] [aria-label="done"]')).toBeTruthy();
    // the run is in the history
    await act(async () => button('History')!.click());
    await until(() => /Run again/.test(document.body.textContent ?? ''));
  });

  it('blocks running an imported workflow until it is reviewed', async () => {
    const wf = { ...fromTemplate(TEMPLATES[0]), needsReview: true };
    useWorkflows.setState({ list: [wf], loaded: true });
    localStorage.setItem('devvy:workflows:last', wf.id);
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    expect(document.body.textContent).toMatch(/This workflow was imported/);
    expect(button('Run')!.disabled).toBe(true);
    await act(async () => button('I have reviewed it')!.click());
    expect(button('Run')!.disabled).toBe(false);
    expect(useWorkflows.getState().list[0].needsReview).toBe(false);
  });

  it('lists workflows in the sidebar pane and opens one', async () => {
    const wf = fromTemplate(TEMPLATES[1]);
    useWorkflows.setState({ list: [wf], loaded: true });
    await mount(createElement(WorkflowsPane));
    await act(async () => button(new RegExp(wf.name))!.click());
    expect(useWorkflows.getState().openRequest?.id).toBe(wf.id);
    expect(useStore.getState().tabs.some((t) => t.toolId === 'workflows')).toBe(true);
  });

  it('puts a code setting in a named group, not a <label>, so the code editor receives typing', async () => {
    const step = makeStep({ steps: [], edges: [] }, 'js', { x: 0, y: 0 });
    await mount(createElement(Inspector, { graph: { steps: [step], edges: [] }, step, cat: appCatalog, fields: () => [], issues: [], workflows: [], busy: false,
      onChange: () => undefined, onRename: () => undefined, onRunFrom: () => undefined, onRunOnly: () => undefined, onDelete: () => undefined, onDisconnect: () => undefined }));
    await until(() => !!document.querySelector('[data-testid="editor"]'));
    const editor = document.querySelector('[data-testid="editor"]')!;
    // In a label, the browser passes clicks in the editor to the label's first control (Monaco's hidden
    // textarea) and the editor never gets the typed text.
    expect(editor.closest('label')).toBeNull();
    expect(editor.closest('[role="group"]')?.getAttribute('aria-label')).toBe('Code');
  });

  it('has help that explains templates, expressions, limits and sharing', () => {
    const h = tool.help!;
    const all = [h.summary, ...(h.steps ?? []), ...(h.notes ?? [])].join('\n');
    for (const word of ['{{steps.fetch.output.body.items[0].id}}', 'For each', 'Run from this step', 'never contains secret values', 'I have reviewed it', 'Interactive screens']) expect(all).toContain(word);
  });
});
