import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ToolViewProps } from '~/core/types';
import { llmStatus } from '@/components/AIChat';
import { CONNECTION_KEYS, writeConnections } from '@/lib/connections';
import others from './others';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
const post = vi.fn();
vi.mock('axios', () => {
  const ax: any = vi.fn();
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'request']) ax[m] = (...a: unknown[]) => { post(m, ...a); return Promise.resolve({ data: {} }); };
  ax.interceptors = { request: { use: vi.fn() }, response: { use: vi.fn() } };
  ax.create = () => ax;
  return { default: ax };
});

let root: Root | null = null; let host: HTMLElement;
async function mount() {
  const View = (await others.find((s) => s.id === 'ai-assistant')!.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId: 'ai', fullscreen: false })); });
}
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; globalThis.fetch = vi.fn(async () => { throw new TypeError('offline'); }) as any; });
afterEach(async () => { if (!root) return; await act(async () => { root!.unmount(); }); host.remove(); root = null; });

describe('AI Assistant', () => {
  it('its catalogue text says what it does and where a model can be used today', () => {
    const t = others.find((s) => s.id === 'ai-assistant')!;
    const text = [t.description, t.help!.summary, ...t.help!.notes!].join(' ');
    expect(text).toContain('not available yet');
    expect(text).toContain('AI prompt step in Workflows');
    expect(text).not.toMatch(/sample text|this build/i);
  });

  it('reads the provider connection without exposing the key', () => {
    expect(llmStatus(undefined)).toMatchObject({ configured: false, keyKind: 'none' });
    expect(llmStatus({ provider: 'openai', apiUrl: 'https://api.openai.com/v1', apiKey: '' }).configured).toBe(false);
    expect(llmStatus({ provider: 'openai', apiKey: '{{openai_key}}', model: 'gpt-4o' })).toMatchObject({ configured: true, keyKind: 'variable', providerName: 'OpenAI', model: 'gpt-4o' });
    expect(llmStatus({ provider: 'ollama', apiUrl: 'http://localhost:11434/api' }).configured).toBe(true);
  });

  it('says no provider key is configured, links to Connections and cannot send', async () => {
    writeConnections(CONNECTION_KEYS.llm, {});
    await mount();
    expect(host.textContent).toContain('No AI provider key is configured');
    expect(host.textContent).toContain('Open Connections (LLM / AI)');
    expect(host.textContent).toContain('not available yet');
    expect(host.textContent).toContain('AI prompt step in Workflows');
    expect(host.textContent).not.toMatch(/sample text|backend's assistant route/);
    expect((host.querySelector('input[aria-label=Message]') as HTMLInputElement).disabled).toBe(true);
    expect([...host.querySelectorAll('button')].find((b) => b.textContent === 'Send')!.disabled).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it('with a key set, still does not present canned replies', async () => {
    writeConnections(CONNECTION_KEYS.llm, { provider: 'anthropic', apiKey: 'sk-secret-value', model: 'claude' });
    await mount();
    expect(host.textContent).toContain('this screen cannot chat yet');
    expect(host.textContent).toContain('Anthropic');
    expect(host.textContent).not.toContain('sk-secret-value');
    expect(post).not.toHaveBeenCalled();
    writeConnections(CONNECTION_KEYS.llm, {});
  });
});
