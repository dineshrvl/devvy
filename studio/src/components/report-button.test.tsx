import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { ToolError, type Tool } from '~/core/types';
import { registerTools } from '~/core/registry';
import { useStore } from '~/state/store';
import { ToolHost } from '~/shell/ToolHost';
import { BackendOffline, Note } from '@/kit';
import { ReportButton } from './ReportButton';

vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove();
  delete window.__DEVVY_HOST__; delete window.acquireVsCodeApi;
  vi.restoreAllMocks();
});

const failing: Tool = {
  id: 'report-test', name: 'Report Test', description: 'Fails on request', category: 'developer',
  modes: [{
    id: 'report-test', name: 'Report Test',
    options: [{ id: 'fail', label: 'Fail', kind: 'toggle', default: false }],
    run: ({ opt }) => {
      if (opt.fail) throw new ToolError('Could not read /home/alice/private/input.csv for alice@example.com');
      return { kind: 'code', value: 'fine' };
    },
  }],
};
let throwInView = true;
const crashing: Tool = {
  id: 'report-crash', name: 'Crash View', description: 'Throws while rendering', category: 'developer',
  view: async () => ({ default: () => { if (throwInView) throw new Error('Cannot read properties of undefined (reading \'rows\')'); return <div>view ok</div>; } }),
};

const settle = (ms = 300) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function mount(node: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>); });
  await settle();
}
const reportButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Report this');
async function openTool(tool: Tool, fail = false) {
  registerTools([failing, crashing]);
  const tab = { id: `t-${tool.id}`, toolId: tool.id, values: fail ? { [tool.id]: { input: {}, opt: { fail: true } } } : {} };
  useStore.setState({ tabs: [tab as any], activeTabId: tab.id });
  await mount(<ToolHost tab={tab as any} active />);
}

describe('Report this', () => {
  it('is not offered when the tool works', async () => {
    await openTool(failing);
    expect(host.textContent).toMatch(/\d+ ms/);  // it ran
    expect(host.textContent).not.toContain('Could not produce a result');
    expect(reportButton()).toBeUndefined();
  });

  it('is offered on a tool\'s error and opens a filled-in issue without private details', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await openTool(failing, true);
    expect(host.textContent).toContain('Could not produce a result');
    const btn = reportButton()!;
    expect(btn).toBeDefined();
    act(() => { btn.click(); });
    expect(open).toHaveBeenCalledTimes(1);
    const url = new URL(open.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe('https://github.com/dineshrvl/devvy/issues/new');
    const body = url.searchParams.get('body')!;
    expect(url.searchParams.get('title')).toBe('Report Test: Could not read [path] for [email]');
    expect(body).toContain('Report Test (`report-test`)');
    expect(body).toMatch(/- \[x\] Web app/);
    expect(decodeURIComponent(url.href)).not.toMatch(/alice|\/home|input\.csv/);
  });

  it('is offered when a tool\'s screen crashes, and not once it renders', async () => {
    throwInView = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await openTool(crashing);
    expect(host.textContent).toContain('This tool hit a problem');
    expect(reportButton()).toBeDefined();
    throwInView = false;
    const again = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!;
    await act(async () => { again.click(); });
    await settle();
    expect(host.textContent).toContain('view ok');
    expect(reportButton()).toBeUndefined();
  });

  it('is offered on the legacy tools\' "backend is not running" screen, and not on a plain note', async () => {
    await mount(<><Note>Just a note</Note></>);
    expect(reportButton()).toBeUndefined();
    act(() => root?.unmount()); host.remove();
    await mount(<BackendOffline feature="Docker UI" />);
    expect(reportButton()).toBeDefined();
  });

  it('in VS Code, asks the editor to open the link and names the editor', async () => {
    const posted: any[] = [];
    window.__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', tool: 'report-test', editor: { name: 'Cursor', version: '1.2.3' } };
    window.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => { posted.push(m); } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await mount(<ReportButton error="boom" tool={{ id: 'x', name: 'X' }} />);
    act(() => { reportButton()!.click(); });
    await settle(10);
    expect(open).not.toHaveBeenCalled();
    const req = posted.find((m) => m.type === 'request' && m.method === 'openExternal');
    expect(req).toBeDefined();
    const body = new URL(req.params.url).searchParams.get('body')!;
    expect(body).toMatch(/- \[x\] VS Code \/ Cursor extension: Cursor 1\.2\.3/);
  });
});
