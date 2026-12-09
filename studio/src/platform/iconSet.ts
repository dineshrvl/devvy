/**
 * The icon set of a company edition (edition.json "icons", docs/guide/company-edition.md).
 *
 * The app names icons by their lucide names and draws them with resolveIcon (components/ui.tsx). An
 * edition with another set registers a lookup here at start (platform/editionStart.ts); a name the
 * set has no icon for falls back to lucide. Without an edition nothing is registered and every icon
 * is lucide's, as in the public app.
 */
import type { ComponentType } from 'react';
import type { LucideProps } from 'lucide-react';

export type IconLookup = (name: string) => ComponentType<LucideProps> | undefined;
let lookup: IconLookup | null = null;

/** Use another icon set (null: lucide only). */
export function setIconSet(l: IconLookup | null) { lookup = l; }

/** The edition's icon for an app icon name, or undefined to use lucide. */
export function editionIcon(name: string): ComponentType<LucideProps> | undefined {
  return lookup ? lookup(name) : undefined;
}
