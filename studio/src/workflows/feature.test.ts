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

describe('Enterprise workflow steps', () => {
  it('marks the AI step as the workflow-ai feature, which is Enterprise (or a legacy Pro licence)', () => {
    expect(getKind('ai')?.feature).toBe('workflow-ai');
    expect(can(null, 'workflow-ai')).toBe(false);
    expect(can({ pro: true, plan: 'pro' } as never, 'workflow-ai')).toBe(true);
  });
  it('refuses the AI step without Enterprise, and allows it with a licence or with no licence check', () => {
    expect(can({ plan: 'enterprise', pro: true, enterprise: true } as never, 'workflow-ai')).toBe(true);
    const locked = validate(graph, appCatalog, { can: () => false }).filter((i) => i.level === 'error');
    expect(locked.map((i) => i.message).join()).toContain('Enterprise feature');
    expect(locked.map((i) => i.message).join()).not.toContain('Pro');
    expect(validate(graph, appCatalog, { can: () => true }).some((i) => i.message.includes('Enterprise'))).toBe(false);
    expect(validate(graph, appCatalog).some((i) => i.message.includes('Enterprise'))).toBe(false);
  });
});
