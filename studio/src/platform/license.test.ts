import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURES, LEGACY_PRO_FEATURES, POLICY_VERSION, can, isEnterpriseFeature, planOf, type LicenceStatus } from './license';
import * as licence from './license';

const policy = JSON.parse(readFileSync(resolve(__dirname, '../../../backend/licensing/policy.json'), 'utf8'));
const status = (over: Partial<LicenceStatus>): LicenceStatus => ({
  plan: 'community', pro: false, activated: false, reason: '', device: { id: '', name: '' }, build: { version: '', released: '' },
  policy: { version: POLICY_VERSION, categories: [], tools: [], modes: [], all_backend_modes: false }, ...over,
});

const FREE = ['batch', 'tool-builder', 'split-view', 'pinned-tabs', 'device-sync', 'tool-access', 'mcp', 'new-tools', 'tool-requests', 'early-builds'];
const AI = ['ai-authoring', 'workflow-ai'];
const COMPANY = ['workspaces', 'org-tools', 'custom-tools', 'white-label', 'governance', 'sso', 'audit', 'priority-support'];

/** The policy an engine of policy version 7 sends: much of Free was Pro, MCP Enterprise. */
const V7 = {
  version: 7, categories: [], tools: [], modes: [], all_backend_modes: false,
  features: Object.fromEntries([
    ...['workflow-ai', 'batch', 'ai-authoring', 'tool-builder', 'new-tools', 'priority-support', 'tool-requests', 'device-sync', 'split-view', 'pinned-tabs', 'early-builds', 'tool-access'].map((k) => [k, { plan: 'pro', name: k, detail: '' }]),
    ...['mcp', 'workspaces', 'org-tools', 'custom-tools', 'white-label', 'governance', 'sso', 'audit'].map((k) => [k, { plan: 'enterprise', name: k, detail: '' }]),
  ]),
} as LicenceStatus['policy'];

describe('plans', () => {
  it('the built-in feature list matches the backend policy', () => {
    const fromPolicy = Object.fromEntries(Object.entries(policy.features as Record<string, { plan: string; name: string; detail: string }>).map(([k, f]) => [k, { plan: f.plan, name: f.name, detail: f.detail }]));
    expect(DEFAULT_FEATURES).toEqual(fromPolicy);
    expect([...LEGACY_PRO_FEATURES].sort()).toEqual([...policy.legacy_pro.features].sort());
    expect(POLICY_VERSION).toBe(policy.version);
  });
  it('no feature is sold as Pro, and no tool is locked', () => {
    for (const f of Object.values(DEFAULT_FEATURES)) expect(['community', 'enterprise']).toContain(f.plan);
    expect(policy.pro.tools).toEqual([]);
    expect(policy.pro.categories).toEqual([]);
    expect(policy.pro.modes).toEqual([]);
    expect(policy.pro.all_backend_modes).toBe(false);
    expect(policy.pro.routes).toEqual(['/studio/ai']);
    expect('needsPro' in licence).toBe(false);
    expect('unlocked' in licence).toBe(false);
  });
  it('no free feature is locked with an empty licence', () => {
    for (const s of [null, status({}), status({ features: [] })]) {
      expect(planOf(s)).toBe('community');
      for (const f of FREE) expect(can(s, f)).toBe(true);
      expect(can(s, 'some-feature-added-later')).toBe(true);
      for (const f of [...AI, ...COMPANY]) expect(can(s, f)).toBe(false);
    }
    for (const f of FREE) expect(isEnterpriseFeature(f)).toBe(false);
    for (const f of [...AI, ...COMPANY]) expect(isEnterpriseFeature(f)).toBe(true);
  });
  it('a legacy Pro licence keeps the AI features, not the company ones', () => {
    const s = status({ plan: 'pro', pro: true });
    expect(planOf(s)).toBe('pro');
    for (const f of [...AI, ...FREE]) expect(can(s, f)).toBe(true);
    for (const f of COMPANY) expect(can(s, f)).toBe(false);
  });
  it('Enterprise has everything', () => {
    const s = status({ plan: 'enterprise', pro: true, enterprise: true });
    expect(planOf(s)).toBe('enterprise');
    for (const f of [...AI, ...COMPANY, ...FREE]) expect(can(s, f)).toBe(true);
  });
});

describe('a policy from an older engine', () => {
  it('cannot lock anything that is free in this app (policy version 7)', () => {
    const s = status({ policy: V7, features: [] });
    for (const f of FREE) expect(can(s, f)).toBe(true);
    for (const f of [...AI, ...COMPANY]) expect(can(s, f)).toBe(false);
  });
  it('keeps a legacy Pro licence on its AI features', () => {
    const s = status({ plan: 'pro', pro: true, policy: V7, features: ['workflow-ai', 'ai-authoring', 'batch'] });
    for (const f of [...AI, ...FREE]) expect(can(s, f)).toBe(true);
    // An old policy can only make a feature cheaper, never dearer: its Enterprise features stay Enterprise.
    for (const f of COMPANY.filter((x) => x !== 'priority-support')) expect(can(s, f)).toBe(false);
  });
  it('does not lock tools, whatever an old policy lists (versions 5 and 7)', () => {
    // No tool lock exists any more: the app has no needsPro/unlocked, and tools open whatever the policy says.
    const old = status({ policy: { version: 5, categories: ['api'], tools: ['grpc-tester'], modes: [], all_backend_modes: true } });
    expect(can(old, 'batch')).toBe(true);
  });
});
