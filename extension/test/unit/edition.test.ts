import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editionManifest } from '../../scripts/edition-manifest.mjs';
import { EDITION_UNLOCKED, engineEnv } from '../../src/engineUtil';

const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8'));
const example = JSON.parse(readFileSync(resolve(__dirname, '../../../editions/example/edition.json'), 'utf8'));

describe('company edition package.json (scripts/edition-vsix.mjs)', () => {
  const m = editionManifest(pkg, example);

  it('takes the edition\'s name, display name and publisher', () => {
    expect(m).toMatchObject({ name: 'toolbox', displayName: 'Toolbox', publisher: 'example-org' });
    expect(m.repository).toBeUndefined();
  });

  it('renames visible wording but keeps command ids and settings keys', () => {
    const text = JSON.stringify(m.contributes);
    expect(text.replace(/devvy\.[\w.]+/g, '')).not.toMatch(/Devvy/);
    expect(m.contributes.commands.find((c: any) => c.command === 'devvy.openStudio')).toMatchObject({ title: 'Open Toolbox', category: 'Toolbox' });
    // Every public setting, then the commercial line's own (the usage counter), which the open-source manifest does not carry.
    expect(Object.keys(m.contributes.configuration.properties)).toEqual([...Object.keys(pkg.contributes.configuration.properties), 'devvy.usageCounts']);
    for (const c of ['devvy.connectedWebsites', 'devvy.showUsageCounts', 'devvy.subscribeUpdates']) {
      expect(m.contributes.commands.some((x: any) => x.command === c), c).toBe(true);
      expect(pkg.contributes.commands.some((x: any) => x.command === c), c).toBe(false);
    }
    expect(pkg.contributes.configuration.properties['devvy.usageCounts']).toBeUndefined();
    expect(m.homepage).toBe('https://thedevvy.com');
    expect(m.contributes.commands.some((c: any) => c.command === 'devvy.enterprise')).toBe(false);
  });

  it('leaves the public package.json as it is', () => {
    expect(pkg.name).toBe('devvy');
    expect(JSON.stringify(pkg.contributes)).toMatch(/Devvy/);
  });
});

describe('engine environment for an edition without licensing', () => {
  it('passes the unlock switch only from an unlocked edition build', () => {
    expect(EDITION_UNLOCKED).toBe(false); // the public build
    expect(engineEnv({ PATH: '/bin' }, 'k', true)).toMatchObject({ PATH: '/bin', DEVVY_ENGINE_KEY: 'k', DEVVY_EDITION_UNLOCKED: '1' });
    const pub = engineEnv({ PATH: '/bin', DEVVY_EDITION_UNLOCKED: '1' }, 'k');
    expect(pub.DEVVY_EDITION_UNLOCKED).toBeUndefined();
    expect(pub.DEVVY_ENGINE_KEY).toBe('k');
  });
});
