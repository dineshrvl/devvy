/**
 * The Tabler icon set (MIT, tabler.io/icons) for a company edition with "icons": "tabler".
 *
 * The app names its icons by their lucide names (tools, categories, the shell). makeLookup maps each
 * name to the Tabler icon of the same name, or to the one in tabler-aliases.json where Tabler calls it
 * something else; a name with no Tabler match gives undefined, and the app falls back to lucide.
 * The build (scripts/edition.mjs, virtual:edition-icons) hands it only the Tabler icons some lucide
 * name maps to, and only for an edition that asks for this set.
 */
import * as React from 'react';
import type { LucideProps } from 'lucide-react';
import aliases from './tabler-aliases.json';

/** lucide name → Tabler name (without the "Icon" prefix), where they differ. */
export const ALIAS: Record<string, string> = aliases;

type Comp = React.ComponentType<LucideProps>;
type TablerIcon = React.ComponentType<Record<string, unknown>>;

/** The lookup for a set of Tabler icons keyed "Icon<Name>": an app (lucide) icon name → a component taking lucide's props. */
export function makeLookup(set: Record<string, unknown>): (name: string) => Comp | undefined {
  const cache = new Map<string, Comp | undefined>();
  return (name) => {
    if (cache.has(name)) return cache.get(name);
    // lucide's numbered variants (FileLock2) fall back to the plain icon, as in resolveIcon.
    const plain = name.replace(/\d$/, '');
    const C = (set[`Icon${ALIAS[name] ?? name}`] ?? set[`Icon${ALIAS[plain] ?? plain}`]) as TablerIcon | undefined;
    const out = C
      ? Object.assign(
          React.forwardRef<SVGSVGElement, LucideProps>(({ strokeWidth, absoluteStrokeWidth: _a, ...p }, ref) =>
            <C ref={ref} stroke={strokeWidth ?? 1.75} {...(p as Record<string, unknown>)} data-icon-set="tabler" />),
          { displayName: `Tabler(${name})` }) as unknown as Comp
      : undefined;
    cache.set(name, out);
    return out;
  };
}
