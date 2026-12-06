/**
 * REST API Tester, GraphQL: the component mounted in jsdom with Monaco stubbed. The stub calls
 * onMount with a small fake of the Monaco API, so the completion and hover providers and the
 * validation markers are the real ones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import { buildSchema, introspectionFromSchema } from 'graphql';
import { clearCachedSchema, getCachedSchema } from '@/api/rest-graphql';

const fake = vi.hoisted(() => {
  const state = { providers: [] as { kind: string; language: string; provider: any; disposed: boolean }[], markers: [] as any[], registered: [] as string[], edits: [] as any[], model: null as any };
  const provider = (kind: string) => (language: string, p: any) => { const entry = { kind, language, provider: p, disposed: false }; state.providers.push(entry); return { dispose: () => { entry.disposed = true; } }; };
  const monaco = {
    languages: {
      getLanguages: () => state.registered.map((id) => ({ id })),
      register: (l: { id: string }) => { state.registered.push(l.id); },
      registerCompletionItemProvider: provider('completion'), registerHoverProvider: provider('hover'),
      CompletionItemKind: { Field: 'Field', Property: 'Property', Class: 'Class', EnumMember: 'EnumMember', Function: 'Function', Variable: 'Variable', Keyword: 'Keyword', Reference: 'Reference', Text: 'Text' },
      CompletionItemTag: { Deprecated: 1 },
    },
    editor: { setModelMarkers: (_model: unknown, owner: string, markers: any[]) => { state.markers = markers.map((m) => ({ ...m, owner })); } },
    MarkerSeverity: { Error: 8, Warning: 4 }, MarkerTag: { Deprecated: 2 },
  };
  return { state, monaco };
});

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', async () => {
  const React = await import('react');
  const Stub = (p: { value?: string; language?: string; onMount?: (editor: unknown, monaco: unknown) => void }) => {
    const value = React.useRef(p.value ?? '');
    value.current = p.value ?? '';
    React.useEffect(() => {
      if (p.language !== 'graphql' || !p.onMount) return;
      const model = { getValue: () => value.current, getLineContent: (n: number) => value.current.split('\n')[n - 1] ?? '', isDisposed: () => false };
      fake.state.model = model;
      p.onMount({ getModel: () => model, getSelection: () => ({ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }), executeEdits: (_o: string, edits: unknown[]) => { fake.state.edits.push(...edits); }, focus: () => {} }, fake.monaco);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return React.createElement('textarea', { 'data-testid': `editor-${p.language}`, readOnly: true, value: p.value ?? '' });
  };
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

import RestGraphql from '@/api/RestGraphql';

const schema = buildSchema(`
  type User { id: ID! name: String! email: String @deprecated(reason: "Use contact.") }
  type Query { "One user by id." user(id: ID!): User }
  type Mutation { rename(id: ID!, name: String!): User }
  type Subscription { userCreated: User! }
`);
const ENDPOINT = 'https://api.test/graphql';

let root: Root | null = null;
let host: HTMLElement | null = null;
const wait = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const text = () => host!.textContent ?? '';
const status = () => host!.querySelector('[data-testid="graphql-schema-status"]')!.textContent;
const button = (label: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;
const click = (b: HTMLElement) => act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const provider = (kind: string) => fake.state.providers.find((p) => p.kind === kind && !p.disposed)!.provider;

async function mount(props: Record<string, unknown>) {
  const all = { query: '', variables: '{}', operationName: '', onChange: () => {}, endpoint: ENDPOINT, fetchSchema: async () => ({ data: introspectionFromSchema(schema) }), subscriptionParams: () => ({}), theme: 'devvy-dark', ...props };
  await act(async () => { root!.render(createElement(TooltipP.Provider, null, createElement(RestGraphql as any, all))); });
}

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  localStorage.clear();
  Object.assign(fake.state, { providers: [], markers: [], registered: [], edits: [], model: null });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove(); root = null; host = null;
  clearCachedSchema();
});

describe('RestGraphql', () => {
  it('fetches the schema only on the button, then completes, hovers and validates with it', async () => {
    const fetchSchema = vi.fn(async () => ({ data: introspectionFromSchema(schema) }));
    const query = '{\n  user(id: 1) {\n    email\n    \n  }\n}';
    await mount({ query, fetchSchema });
    expect(status()).toBe('No schema');
    expect(fetchSchema).not.toHaveBeenCalled();
    expect(fake.state.registered).toEqual(['graphql']);
    expect(fake.state.providers.map((p) => `${p.kind}:${p.language}`)).toEqual(['completion:graphql', 'hover:graphql']);
    expect(host!.querySelector<HTMLTextAreaElement>('[data-testid="editor-graphql"]')!.value).toBe(query);
    expect(host!.querySelector<HTMLTextAreaElement>('[data-testid="editor-json"]')!.value).toBe('{}');

    // Without a schema: no markers for a document that parses, keywords only.
    await wait(320);
    expect(fake.state.markers).toEqual([]);
    const position = { lineNumber: 4, column: 5 };
    expect(provider('completion').provideCompletionItems(fake.state.model, position, {}).suggestions.map((s: any) => s.label)).toEqual(['__typename']);

    await click(button('Fetch schema'));
    await wait();
    expect(fetchSchema).toHaveBeenCalledTimes(1);
    expect(status()).toMatch(/^Schema loaded \d\d:\d\d, \d+ types$/);
    expect(getCachedSchema(ENDPOINT)).not.toBeNull();
    expect(button('Refresh schema')).toBeTruthy();

    const suggestions = provider('completion').provideCompletionItems(fake.state.model, position, {}).suggestions;
    expect(suggestions.map((s: any) => s.label)).toEqual(['id', 'name', 'email', '__typename']);
    expect(suggestions[2]).toMatchObject({ kind: 'Field', detail: 'String', tags: [1], range: { startLineNumber: 4, startColumn: 5, endColumn: 5 } });
    expect(provider('completion').provideCompletionItems({}, position, {}).suggestions).toEqual([]);
    expect(provider('completion').provideCompletionItems(fake.state.model, { lineNumber: 3, column: 10 }, { triggerCharacter: ' ' }).suggestions).toEqual([]);
    const hover = provider('hover').provideHover(fake.state.model, { lineNumber: 2, column: 4 });
    expect(hover.contents[0].value).toContain('Query.user(id: ID!): User');
    expect(hover.contents[1].value).toBe('One user by id.');
    expect(hover.range).toMatchObject({ startColumn: 3, endColumn: 7 });

    await wait(320);
    expect(fake.state.markers).toHaveLength(1);
    expect(fake.state.markers[0]).toMatchObject({ owner: 'rest-graphql', severity: 4, startLineNumber: 3, startColumn: 5, endColumn: 10, tags: [2] });

    const providers = [...fake.state.providers];
    await act(async () => { root!.unmount(); });
    root = createRoot(host!);
    expect(providers.every((p) => p.disposed)).toBe(true);
  });

  it('shows a plain message when introspection fails and keeps working', async () => {
    await mount({ query: '{ user(id: 1) { id } }', fetchSchema: async () => { throw new Error('The request timed out.'); } });
    await click(button('Fetch schema'));
    await wait();
    expect(text()).toContain('Schema not loaded. The request timed out.');
    expect(status()).toBe('No schema');
    await mount({ query: '{ user(id: 1) { id } }', fetchSchema: async () => ({ errors: [{ message: 'Introspection is disabled' }] }) });
    await click(button('Fetch schema'));
    await wait();
    expect(text()).toMatch(/refused the introspection query: Introspection is disabled/);
    await mount({ query: '', endpoint: '' });
    expect(button('Fetch schema').disabled).toBe(true);
  });

  it('browses the schema in the explorer and inserts a field at the cursor', async () => {
    await mount({ query: '{ user(id: 1) { id } }' });
    expect(host!.querySelector('[data-testid="graphql-explorer"]')).toBeNull();
    await click(button('Show schema explorer'));
    const explorer = () => host!.querySelector('[data-testid="graphql-explorer"]') as HTMLElement;
    const inExplorer = (label: string) => [...explorer().querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
    expect(explorer().textContent).toContain('No schema yet');
    await click(inExplorer('Fetch schema'));
    await wait();
    expect(explorer().textContent).toContain('Root types');
    expect(explorer().textContent).toContain('Subscription');
    await click(inExplorer('Query'));
    expect(explorer().textContent).toContain('One user by id.');
    expect(explorer().textContent).toContain('id: ID!');
    await click(inExplorer('User'));
    expect(explorer().textContent).toContain('Fields (3)');
    expect(explorer().textContent).toContain('Deprecated');
    expect(explorer().textContent).toContain('Use contact.');
    await click(inExplorer('email'));
    expect(fake.state.edits).toEqual([expect.objectContaining({ text: 'email' })]);
    await click(button('Back'));
    expect(explorer().textContent).toContain('Fields (1)');

    const search = explorer().querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'renam');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(explorer().textContent).toContain('Mutation.rename');
    expect(localStorage.getItem('devvy:rest-graphql:explorer')).toBe('1');
  });

  it('asks for an operation when there are several, and forgets one that is gone', async () => {
    const onChange = vi.fn();
    const two = 'query A { user(id: 1) { id } }\nquery B { user(id: 2) { id } }';
    await mount({ query: two, onChange });
    expect(text()).toContain('This document has 2 operations.');
    expect(text()).toContain('Choose an operation to send');
    expect(button('Subscribe')).toBeUndefined();
    await mount({ query: two, onChange, operationName: 'B' });
    expect(text()).not.toContain('This document has 2 operations.');
    expect(text()).toContain('B (query)');
    expect(onChange).not.toHaveBeenCalled();
    await mount({ query: 'query A { user(id: 1) { id } }\nquery C { user(id: 2) { id } }', onChange, operationName: 'B' });
    expect(onChange).toHaveBeenCalledWith({ graphqlOperation: '' });
    await mount({ query: 'query A { user(id: 1) { id } }', onChange, operationName: '' });
    expect(text()).not.toContain('Operation');
  });

  it('prettifies through onChange', async () => {
    const onChange = vi.fn();
    await mount({ query: 'query A{user(id:1){id}}', onChange });
    await click(button('Prettify (comments are removed)'));
    expect(onChange).toHaveBeenCalledWith({ graphqlQuery: 'query A {\n  user(id: 1) {\n    id\n  }\n}' });
  });

  it('runs a subscription over a WebSocket with the auth as connection parameters', async () => {
    const sent: any[] = [];
    const sockets: any[] = [];
    class FakeSocket {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
      readyState = 0; onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null;
      constructor(public url: string, public protocol: string) { sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 0); }
      reply(m: unknown) { setTimeout(() => this.readyState === 1 && this.onmessage?.({ data: JSON.stringify(m) }), 0); }
      send(data: string) {
        const m = JSON.parse(data); sent.push(m);
        if (m.type === 'connection_init') this.reply({ type: 'connection_ack' });
        if (m.type === 'subscribe') this.reply({ id: m.id, type: 'next', payload: { data: { userCreated: { id: '7' } } } });
      }
      close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose?.({ code, reason, wasClean: true }), 0); }
    }
    const before = (globalThis as any).WebSocket;
    (globalThis as any).WebSocket = FakeSocket;
    try {
      await mount({ query: 'query Q { user(id: 1) { id } }' });
      expect(button('Subscribe')).toBeUndefined();
      expect(host!.querySelector('[data-testid="graphql-events"]')).toBeNull();

      await mount({ query: 'subscription OnUser { userCreated { id } }', variables: '{ "a": 1 }', subscriptionParams: () => ({ Authorization: 'Bearer abc' }) });
      const log = () => host!.querySelector('[data-testid="graphql-events"]')!.textContent ?? '';
      expect(log()).toContain('A browser WebSocket cannot send headers');
      expect(log()).toContain('No events yet');
      await click(button('Subscribe'));
      await wait(80);
      expect(sockets[0].url).toBe('wss://api.test/graphql');
      expect(sent[0]).toEqual({ type: 'connection_init', payload: { Authorization: 'Bearer abc' } });
      expect(sent[1].payload).toEqual({ query: 'subscription OnUser { userCreated { id } }', variables: { a: 1 } });
      expect(log()).toContain('Listening, 1 received');
      expect(log()).toContain('"userCreated"');
      expect(log()).toMatch(/\d\d:\d\d:\d\d\.\d\d\d/);
      await click(button('Stop'));
      await wait(80);
      expect(sent.at(-1)).toMatchObject({ type: 'complete' });
      expect(log()).toContain('Not connected, 1 received');
      expect(log()).toContain('closed');
      expect(button('Subscribe')).toBeTruthy();
      await click(button('Clear events'));
      expect(log()).toContain('No events yet');

      await mount({ query: 'subscription OnUser { userCreated { id } }', variables: '{ nope' });
      await click(button('Subscribe'));
      expect(log()).toContain('GraphQL variables are not valid JSON');
      expect(sockets).toHaveLength(1);
    } finally { (globalThis as any).WebSocket = before; }
  });
});
