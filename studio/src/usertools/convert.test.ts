import { describe, expect, it } from 'vitest';
import { exportTools, importTools, newUserTool, toTool } from './convert';

describe('user tools', () => {
  it('becomes a normal single-mode screen under My Tools', () => {
    const def = { ...newUserTool(), name: 'Trim', options: [{ id: 'n', label: 'N', kind: 'number' as const, default: '3' }, { id: 'on', label: 'On', kind: 'toggle' as const, default: 'true' }] };
    const tool = toTool(def);
    expect(tool.category).toBe('my-tools');
    expect(tool.modes).toHaveLength(1);
    expect(tool.modes![0].options).toEqual([{ id: 'n', label: 'N', kind: 'number', default: 3 }, { id: 'on', label: 'On', kind: 'toggle', default: true }]);
  });
  it('never exports granted permissions', () => {
    const out = exportTools([{ ...newUserTool(), allowSecrets: true, allowNetwork: true }]);
    expect(out).not.toContain('allowSecrets');
    expect(out).not.toContain('allowNetwork');
  });
  it('imports with fresh ids and no permissions', () => {
    const def = { ...newUserTool(), name: 'Shared', allowNetwork: true };
    const [got] = importTools(exportTools([def]), [def.id]);
    expect(got.id).not.toBe(def.id);
    expect(got.name).toBe('Shared');
    expect(got.allowNetwork).toBeUndefined();
    expect(got.allowSecrets).toBeUndefined();
    expect(got.code).toBe(def.code);
  });
  it('rejects files that are not tool exports, with a readable message', () => {
    expect(() => importTools('{nope')).toThrow('not valid JSON');
    expect(() => importTools('{"tools":[]}')).toThrow('not a Devvy Studio tools file');
    expect(() => importTools(JSON.stringify({ kind: 'devvy-studio-tools', version: 1, tools: [{ name: 'x' }] }))).toThrow('incomplete');
  });
  it('drops malformed options instead of failing', () => {
    const file = JSON.stringify({ kind: 'devvy-studio-tools', version: 1, tools: [{ name: 'x', code: 'return 1', options: [null, { id: 'bad id!' }, { id: 'ok', kind: 'weird' }] }] });
    expect(importTools(file)[0].options).toEqual([{ id: 'ok', label: 'ok', kind: 'text', default: undefined }]);
  });
});
