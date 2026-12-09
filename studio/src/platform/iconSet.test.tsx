/**
 * A company edition's icon set (edition.json "icons"): lucide stays the public app's set, and another
 * set (Tabler) draws the shell, sidebar, categories, home and tool icons, with lucide for the rest.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { icons as LUCIDE } from 'lucide-react';
import editionIcons from 'virtual:edition-icons';
import { Icon, resolveIcon } from '~/components/ui';
import { allTools } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import { editionIcon, setIconSet } from './iconSet';
import * as TABLER from '@tabler/icons-react';
import { ALIAS, makeLookup } from './icons/tabler';
import { iconSetModule, loadEdition } from '../../scripts/edition.mjs';

/** The Tabler lookup as an edition build makes it: only the icons virtual:edition-icons imports. */
const bundled = iconSetModule('tabler').match(/import \{ ([^}]+) \} from "@tabler/)![1].split(', ');
const tabler = makeLookup(Object.fromEntries(bundled.map((n) => [n, (TABLER as Record<string, unknown>)[n]])));

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => setIconSet(null));

function svgOf(node: React.ReactElement) {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(node));
  const svg = host.querySelector('svg')!;
  const out = { cls: svg.getAttribute('class') ?? '', set: svg.getAttribute('data-icon-set'), stroke: svg.getAttribute('stroke-width'), html: svg.outerHTML };
  act(() => root.unmount());
  return out;
}

/** Every icon name the shell, home and categories use, and every built-in tool's. */
function appIconNames(): string[] {
  const names = new Set<string>([...CATEGORIES.map((c) => c.icon), ...allTools().map((t) => t.icon).filter((x): x is string => !!x)]);
  const dir = path.resolve(__dirname, '../shell');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.tsx') && !x.includes('.test.'))) {
    for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/(?:name=|icon[:=] ?)["']([A-Z][A-Za-z0-9]+)["']/g)) names.add(m[1]);
  }
  const cfg = (loadEdition('example').payload as any).config;
  for (const g of [...(cfg.groups ?? []), ...(cfg.functions ?? [])]) if (g.icon) names.add(g.icon);
  return [...names].filter((n) => (LUCIDE as Record<string, unknown>)[n] || (LUCIDE as Record<string, unknown>)[n.replace(/2$/, '')]);
}

describe('icon sets', () => {
  it('stays lucide, unchanged, without an edition: nothing registered and no other set bundled', () => {
    expect(editionIcons).toBeNull();
    expect(editionIcon('Settings')).toBeUndefined();
    expect(resolveIcon('Settings')).toBe((LUCIDE as Record<string, unknown>).Settings);
    const s = svgOf(<Icon name="Settings" size={14} />);
    expect(s.cls).toContain('lucide');
    expect(s.set).toBeNull();
  });

  it('draws from the edition\'s set when it has one, with lucide\'s props', () => {
    setIconSet(tabler);
    const s = svgOf(<Icon name="Settings" size={14} strokeWidth={1.5} className="x" />);
    expect(s.cls).toContain('tabler-icon');
    expect(s.cls).toContain('x');
    expect(s.set).toBe('tabler');
    expect(s.stroke).toBe('1.5');
    expect(svgOf(<Icon />).set).toBe('tabler'); // the default (Box)
  });

  it('maps lucide names Tabler spells differently, and falls back to lucide for the rest', () => {
    setIconSet(tabler);
    expect(svgOf(<Icon name="Image" />).cls).toContain('tabler-icon-photo');
    expect(svgOf(<Icon name="Code2" />).cls).toContain('tabler-icon-code');
    expect(tabler('Squirrel')).toBeUndefined();
    const s = svgOf(<Icon name="Squirrel" />);
    expect(s.cls).toContain('lucide');
    expect(s.set).toBeNull();
  });

  it('covers every icon of the shell, sidebar, categories, home and built-in tools', () => {
    expect(iconSetModule('lucide')).toBe('export default null;');
    expect(bundled.length).toBeLessThan(Object.keys(TABLER).length / 4); // not the whole set
    for (const [from, to] of Object.entries(ALIAS)) expect(tabler(from), `${from} -> ${to}`).toBeDefined();
    const names = appIconNames();
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter((n) => !tabler(n))).toEqual([]);
  });
});
