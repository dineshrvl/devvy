import { act } from 'react';
import { createRoot } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

vi.mock('@monaco-editor/react', () => ({ default: () => null }));
vi.mock('~/workbench/monaco', () => ({}));

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); localStorage.clear(); });

it('lets the Markdown editor actions wrap onto a new line in a narrow window, so Export PDF stays reachable', async () => {
  const { default: MarkdownView } = await import('./_MarkdownView');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><MarkdownView tabId="t" fullscreen={false} /></Tooltip.Provider>); });
  const exportPdf = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Export PDF');
  expect(exportPdf).toBeTruthy();
  expect(exportPdf!.parentElement!.className.split(/\s+/)).toContain('flex-wrap');
}, 30000);
