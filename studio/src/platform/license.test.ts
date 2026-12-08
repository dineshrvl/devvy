import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Mode, Tool } from '~/core/types';
import { DEFAULT_FEATURES, POLICY_VERSION, can, needsPro, planOf, unlocked, type LicenceStatus } from './license';

const policy = JSON.parse(readFileSync(resolve(__dirname, '../../../backend/licensing/policy.json'), 'utf8'));
const status = (over: Partial<LicenceStatus>): LicenceStatus => ({
  plan: 'community', pro: false, activated: false, reason: '', device: { id: '', name: '' }, build: { version: '', released: '' },
  policy: { version: 2, categories: [], tools: [], modes: [], all_backend_modes: false }, ...over,
});

describe('plans', () => {
  it('the built-in feature list matches the backend policy', () => {
    const fromPolicy = Object.fromEntries(Object.entries(policy.features as Record<string, { plan: string; name: string; detail: string }>).map(([k, f]) => [k, { plan: f.plan, name: f.name, detail: f.detail }]));
    expect(DEFAULT_FEATURES).toEqual(fromPolicy);
  });
  it('heavy tools are free: the bundled policy locks no tool or mode', () => {
    expect(policy.pro.all_backend_modes).toBe(false);
    expect(policy.pro.tools).toEqual([]);
    expect(policy.pro.modes).toEqual([]);
    expect(policy.pro.categories).toEqual([]);
    expect([...policy.pro.routes].sort()).toEqual(['/studio/ai', '/studio/batch']);
    for (const gone of ['backend-tools', 'office-link']) expect(DEFAULT_FEATURES[gone]).toBeUndefined();
    expect(DEFAULT_FEATURES['new-tools'].plan).toBe('pro'); // early access: free for everyone later
    const tool = { id: 'media-convert', category: 'media' } as Tool;
    const mode = { id: 'convert', runsOn: 'backend' } as Mode;
    const s = status({ policy: { version: policy.version, categories: [], tools: [], modes: [], all_backend_modes: false } });
    expect(needsPro(s.policy, tool, mode)).toBe(false);
    expect(unlocked(s, tool, mode)).toBe(true);
    expect(can(s, 'office-link')).toBe(true);
    expect(can(s, 'new-tools')).toBe(false);
  });
  it('Free has every screen and no paid feature', () => {
    const s = status({});
    expect(planOf(s)).toBe('community');
    expect(can(s, 'batch')).toBe(false);
    expect(can(s, 'mcp')).toBe(false);
    expect(can(s, 'some-free-thing')).toBe(true);
    expect(can(null, 'batch')).toBe(false);
  });
  it('Pro unlocks Pro features but not Enterprise ones', () => {
    const s = status({ plan: 'pro', pro: true });
    expect(planOf(s)).toBe('pro');
    expect(can(s, 'batch')).toBe(true);
    expect(can(s, 'workspaces')).toBe(false);
  });
  it('Enterprise includes everything in Pro', () => {
    const s = status({ plan: 'enterprise', pro: true, enterprise: true });
    expect(planOf(s)).toBe('enterprise');
    expect(can(s, 'batch')).toBe(true);
    expect(can(s, 'mcp')).toBe(true);
  });
});

describe('a policy from an older engine', () => {
  it('matches the version in policy.json', () => { expect(POLICY_VERSION).toBe(policy.version); });
  it('does not lock tools: every tool is free since version 6', () => {
    const tool = { id: 'grpc-tester', category: 'api' } as Tool;
    const old = { version: 5, categories: ['api'], tools: ['grpc-tester'], modes: [], all_backend_modes: true };
    expect(needsPro(old, tool)).toBe(false);
    expect(needsPro({ ...old, version: 7 }, tool)).toBe(true);
  });
});
