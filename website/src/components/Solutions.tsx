import {
  ArrowRight, Boxes, Briefcase, Building, ChartColumn, ChevronDown, Clapperboard, Cloud, CodeXml, Factory, Gavel, GraduationCap, Handshake,
  Headset, HeartPulse, House, Landmark, Megaphone, PenTool, Receipt, Scale, Server, ShoppingCart, Sparkles, Truck, Users, type LucideIcon,
} from 'lucide-react';
import { SECTORS, SECTORS_PATH, audiencePath, sectorPath } from '../data/sectors';
import { OTHER_INDUSTRIES, TEAMS, type AudienceSummary } from '../data/tools';
import { cn } from './ui';

/**
 * Sectors (data/sectors.ts), teams and the other industries (studio/src/core/audiences.ts) on the site: the
 * "Sectors" menu in both navs and the home page's "Built for your sector" grid. Icons are imported one by one: the whole lucide set would
 * end up in the home page bundle.
 */
const ICONS: Record<string, LucideIcon> = {
  CodeXml, PenTool, Megaphone, Handshake, Headset, Users, Receipt, Boxes, Scale, Server, ChartColumn, Sparkles,
  Cloud, HeartPulse, Factory, ShoppingCart, Truck, Landmark, GraduationCap, Clapperboard, House, Gavel, Building,
};
export const audienceIcon = (name: string): LucideIcon => ICONS[name] ?? Briefcase;

function MenuColumn({ title, href, list }: { title: string; href: string; list: Pick<AudienceSummary, 'kind' | 'id' | 'name' | 'icon'>[] }) {
  return (
    <div>
      <a href={href} className="eyebrow block px-2 pb-1 font-mono hover:text-accent">{title}</a>
      <ul className="grid grid-cols-1 gap-px">
        {list.map((a) => {
          const I = audienceIcon(a.icon);
          return (
            <li key={`${a.kind}:${a.id}`}>
              <a href={audiencePath(a)} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-fg-muted hover:bg-raised hover:text-fg">
                <I size={13} className="shrink-0 text-accent" />{a.name}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * "Sectors" in the top bar: a <details> menu, so it opens without JavaScript on the static pages too.
 * `current`: the page's path, to mark the menu when on a sector or team page.
 */
export function SolutionsMenu({ current, className }: { current?: string; className?: string }) {
  const on = !!current && /^\/(sectors|teams|industries)\//.test(current);
  return (
    <details className={cn('group relative', className)} data-solutions>
      <summary className={cn('flex cursor-pointer list-none items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 text-xs [&::-webkit-details-marker]:hidden',
        on ? 'bg-raised font-medium text-accent' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
        Sectors<ChevronDown size={12} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="fixed inset-x-3 top-12 z-50 grid grid-cols-2 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-[520px] gap-4 rounded-xl border border-line bg-canvas p-3 shadow-xl">
        <MenuColumn title="All sectors" href={SECTORS_PATH} list={[...SECTORS, ...OTHER_INDUSTRIES]} />
        <MenuColumn title="All teams" href="/teams/" list={TEAMS} />
      </div>
    </details>
  );
}

/** Home page: "Built for your sector", a card per sector page, then the ways to everyone else. */
export function SectorGrid() {
  return (
    <>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SECTORS.map((s) => {
          const I = audienceIcon(s.icon);
          return (
            <li key={s.id}>
              <a href={sectorPath(s)} className="group flex h-full flex-col rounded-xl border border-line bg-panel/60 p-4 transition-colors hover:border-accent/50">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={16} /></span>
                  <span className="text-sm font-semibold text-fg group-hover:text-accent">{s.name}</span>
                </span>
                <span className="mt-2 text-xs leading-5 text-fg-muted">{s.description}</span>
              </a>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
        <a href={SECTORS_PATH} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">All sectors and industries<ArrowRight size={14} /></a>
        <a href="/teams/" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Or pick your team<ArrowRight size={14} /></a>
      </p>
    </>
  );
}
