import { describe, expect, it, vi } from 'vitest';
vi.mock('vscode', () => ({}));
import { compareVersions, EDITION_RELEASES, newerRelease } from '../../src/editionUpdate';

describe("a company edition's own VSIX updates", () => {
  const releases = 'https://tools.acme.example/releases';
  it('is off in the public extension', () => { expect(EDITION_RELEASES).toBe(''); });
  it('offers only a newer https VSIX from the same host, with a valid checksum', () => {
    expect(compareVersions('2.1.0', '2.0.9')).toBe(1);
    expect(newerRelease({ version: '2.1.0', url: 'acme-tools-2.1.0.vsix', sha256: 'a'.repeat(64) }, '2.0.0', releases))
      .toEqual({ version: '2.1.0', url: `${releases}/vscode/acme-tools-2.1.0.vsix`, sha256: 'a'.repeat(64), notes: undefined });
    expect(newerRelease({ version: '2.0.0', url: 'x.vsix' }, '2.0.0', releases)).toBeUndefined();
    expect(newerRelease({ version: '9.0.0', url: 'https://evil.example.com/x.vsix' }, '2.0.0', releases)).toBeUndefined();
    expect(newerRelease({ version: '9.0.0', url: 'http://tools.acme.example/x.vsix' }, '2.0.0', releases)).toBeUndefined();
    expect(newerRelease({ version: '9.0.0', url: 'x.vsix', sha256: 'nope' }, '2.0.0', releases)).toBeUndefined();
    expect(newerRelease(null, '2.0.0', releases)).toBeUndefined();
  });
});
