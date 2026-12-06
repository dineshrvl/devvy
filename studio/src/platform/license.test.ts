import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURES, can, planOf, type LicenceStatus } from './license';

const policy = JSON.parse(readFileSync(resolve(__dirname, '../../../backend/licensing/policy.json'), 'utf8'));
const status = (over: Partial<LicenceStatus>): LicenceStatus => ({
  plan: 'community', pro: false, activated: false, reason: '', device: { id: '', name: '' }, build: { version: '', released: '' },
  policy: { version: 2, categories: [], tools: [], modes: [], all_backend_modes: true }, ...over,
});

describe('plans', () => {
  it('the built-in feature list matches the backend policy', () => {
    const fromPolicy = Object.fromEntries(Object.entries(policy.features as Record<string, { plan: string; name: string; detail: string }>).map(([k, f]) => [k, { plan: f.plan, name: f.name, detail: f.detail }]));
    expect(DEFAULT_FEATURES).toEqual(fromPolicy);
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
