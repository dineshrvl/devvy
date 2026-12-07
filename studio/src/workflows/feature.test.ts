import { describe, expect, it } from 'vitest';
import { validate } from './engine';
import { getKind } from './steps';
import { appCatalog } from './host';
import { can } from '~/platform/license';
import type { Graph } from './model';

const graph: Graph = {
  steps: [{ id: 'ask', kind: 'ai', name: 'Ask', settings: { provider: 'ollama', prompt: 'hi', maxTokens: 10 }, inputs: {}, position: { x: 0, y: 0 } }],
  edges: [],
} as unknown as Graph;

describe('Pro workflow steps', () => {
  it('marks the AI step as the workflow-ai feature, which is Pro', () => {
    expect(getKind('ai')?.feature).toBe('workflow-ai');
    expect(can(null, 'workflow-ai')).toBe(false);
    expect(can({ pro: true, plan: 'pro' } as never, 'workflow-ai')).toBe(true);
  });
  it('refuses the AI step without Pro, and allows it with Pro or with no licence check', () => {
    const locked = validate(graph, appCatalog, { can: () => false }).filter((i) => i.level === 'error');
    expect(locked.map((i) => i.message).join()).toContain('need Devvy Studio Pro');
    expect(validate(graph, appCatalog, { can: () => true }).some((i) => i.message.includes('Pro'))).toBe(false);
    expect(validate(graph, appCatalog).some((i) => i.message.includes('Pro'))).toBe(false);
  });
});
