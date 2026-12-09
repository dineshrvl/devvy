import {
  ArrowRight, Boxes, Briefcase, Building, ChartColumn, ChevronDown, Clapperboard, Cloud, CodeXml, Factory, Gavel, GraduationCap, Handshake,
  Headset, HeartPulse, House, Landmark, Megaphone, PenTool, Receipt, Scale, Server, ShoppingCart, Sparkles, Truck, Users, type LucideIcon,
} from 'lucide-react';
import { INDUSTRIES, TEAMS, audiencePath, type AudienceSummary } from '../data/tools';
import { cn } from './ui';

/**
 * Teams and industries (studio/src/core/audiences.ts) on the site: the "Solutions" menu in both navs and
 * the home page's "for every team" section. Icons are imported one by one: the whole lucide set would
 * end up in the home page bundle.
 */
const ICONS: Record<string, LucideIcon> = {
  CodeXml, PenTool, Megaphone, Handshake, Headset, Users, Receipt, Boxes, Scale, Server, ChartColumn, Sparkles,
  Cloud, HeartPulse, Factory, ShoppingCart, Truck, Landmark, GraduationCap, Clapperboard, House, Gavel, Building,
};
export const audienceIcon = (name: string): LucideIcon => ICONS[name] ?? Briefcase;

function MenuColumn({ title, href, list }: { title: string; href: string; list: AudienceSummary[] }) {
  return (
    <div>
      <a href={href} className="eyebrow block px-2 pb-1 font-mono hover:text-accent">{title}</a>
      <ul className="grid grid-cols-1 gap-px">
        {list.map((a) => {
          const I = audienceIcon(a.icon);
          return (
            <li key={a.id}>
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
 * "Solutions" in the top bar: a <details> menu, so it opens without JavaScript on the static pages too.
 * `current`: the page's path, to mark the menu when on a team or industry page.
 */
export function SolutionsMenu({ current, className }: { current?: string; className?: string }) {
  const on = !!current && /^\/(teams|industries)\//.test(current);
  return (
    <details className={cn('group relative', className)} data-solutions>
      <summary className={cn('flex cursor-pointer list-none items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 text-xs [&::-webkit-details-marker]:hidden',
        on ? 'bg-raised font-medium text-accent' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
        Solutions<ChevronDown size={12} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="fixed inset-x-3 top-12 z-50 grid grid-cols-2 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-[520px] gap-4 rounded-xl border border-line bg-canvas p-3 shadow-xl">
        <MenuColumn title="Teams" href="/teams/" list={TEAMS} />
        <MenuColumn title="Industries" href="/industries/" list={INDUSTRIES} />
      </div>
    </details>
  );
}

/** Home page: one card per team, then the industries as chips. Outcomes, not tool counts. */
export function ForEveryTeam() {
  return (
    <>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {TEAMS.map((a) => {
          const I = audienceIcon(a.icon);
          return (
            <li key={a.id}>
              <a href={audiencePath(a)} className="group flex h-full flex-col rounded-xl border border-line bg-panel/60 p-4 transition-colors hover:border-accent/50">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={16} /></span>
                  <span className="text-sm font-semibold text-fg group-hover:text-accent">{a.name}</span>
                </span>
                <span className="mt-2 line-clamp-3 text-xs leading-5 text-fg-muted">{a.pain}</span>
              </a>
            </li>
          );
        })}
      </ul>
      <div className="mx-auto mt-8 max-w-6xl text-center">
        <div className="eyebrow font-mono">{'// '}by industry</div>
        <ul className="mt-3 flex flex-wrap justify-center gap-1.5">
          {INDUSTRIES.map((a) => {
            const I = audienceIcon(a.icon);
            return (
              <li key={a.id}>
                <a href={audiencePath(a)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-panel px-3 text-xs text-fg-muted hover:border-accent/50 hover:text-fg">
                  <I size={13} className="text-accent" />{a.name}
                </a>
              </li>
            );
          })}
        </ul>
        <div className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
          <a href="/teams/" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Every team<ArrowRight size={14} /></a>
          <a href="/industries/" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Every industry<ArrowRight size={14} /></a>
        </div>
      </div>
    </>
  );
}
