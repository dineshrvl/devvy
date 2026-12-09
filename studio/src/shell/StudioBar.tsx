/**
 * A studio's in-screen navigation (core/nav.ts): its sections as tabs above the screen and, when the
 * section lists several screens or modes, those as a second row of chips. Picking one switches the
 * screen in this tab (state/store.ts openEntry with the studio and section), so one tab serves the
 * whole studio. Not a second side panel: it sits on top of the tool, like the tool's own mode tabs.
 */
import { useEffect, useRef } from 'react';
import { itemMatches, type SectionView, type StudioView } from '~/core/nav';
import { useStore, type Tab } from '~/state/store';
import { Icon } from '~/components/ui';
import { cn } from '~/lib/util';
import { categoryInfo } from '~/platform/edition';

/** The section on show: the tab's, if the studio still has it and it lists the screen on show; else the first that does. */
export function currentSection(tab: Tab, sv: StudioView): SectionView {
  const on = (s: SectionView) => s.items.some((i) => itemMatches(i, tab.toolId, tab.modeId, tab.entry));
  const named = sv.sections.find((s) => s.id === tab.section);
  return (named && on(named) ? named : sv.sections.find(on)) ?? named ?? sv.sections[0];
}

/** Where picking a section goes: the screen last used in it (kept in the tab), else its first item. */
export function sectionTarget(tab: Tab, sec: SectionView): string {
  for (const [toolId, o] of Object.entries(tab.others ?? {})) {
    if (o.section !== sec.id) continue;
    const hit = sec.items.find((i) => itemMatches(i, toolId, o.modeId, o.entry));
    if (hit) return o.entry && hit.tool.id === toolId ? o.entry : hit.slug;
  }
  return sec.items[0].slug;
}

/** The items of a section on show: the exact ones (a mode, an alias) when any matches, else the whole screen. */
export function itemsOnShow(tab: Tab, sec: SectionView): Set<string> {
  const hits = sec.items.filter((i) => itemMatches(i, tab.toolId, tab.modeId, tab.entry));
  const exact = hits.filter((i) => i.slug !== i.tool.id);
  return new Set((exact.length ? exact : hits).map((i) => i.slug));
}

export function StudioBar({ tab, sv }: { tab: Tab; sv: StudioView }) {
  const openEntry = useStore((s) => s.openEntry);
  const sec = currentSection(tab, sv);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [sec.id]);
  const cat = categoryInfo(sv.studio.category);
  const shown = itemsOnShow(tab, sec);
  const go = (slug: string, section: string) => openEntry(slug, { studio: sv.studio.id, section });
  return (
    <div className="shrink-0 border-b border-line bg-canvas" data-testid="studio-bar" data-studio={sv.studio.id}>
      <div className="flex h-9 items-stretch gap-2 pl-3 pr-1">
        <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-fg" title={sv.studio.description}>
          <span className="flex h-5 w-5 items-center justify-center rounded-md" style={{ background: `hsl(${cat?.hue ?? 160} 70% 50% / 0.14)`, color: `hsl(${cat?.hue ?? 160} 75% 62%)` }}>
            <Icon name={sv.studio.icon} size={12} strokeWidth={2} />
          </span>
          <span className="hidden sm:inline">{sv.studio.name}</span>
        </div>
        <div ref={strip} role="tablist" aria-label={`${sv.studio.name} sections`}
          className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {sv.sections.map((s) => {
            const on = s.id === sec.id;
            return (
              <button key={s.id} type="button" role="tab" aria-selected={on} data-section={s.id}
                onClick={() => go(sectionTarget(tab, s), s.id)}
                className={cn('relative shrink-0 whitespace-nowrap px-2.5 text-xs transition-colors', on ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg')}>
                {s.name}
                {on && <span className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-t bg-accent" />}
              </button>
            );
          })}
        </div>
      </div>
      {sec.items.length > 1 && (
        <div role="tablist" aria-label={`${sec.name}`} data-testid="studio-items"
          className="flex h-8 items-center gap-1 overflow-x-auto border-t border-line px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {sec.items.map((i) => {
            const on = shown.has(i.slug);
            return (
              <button key={i.slug} type="button" role="tab" aria-selected={on} data-item={i.slug} title={i.mode?.description ?? i.tool.description}
                onClick={() => go(i.slug, sec.id)}
                className={cn('h-6 shrink-0 whitespace-nowrap rounded-md px-2 text-2xs transition-colors',
                  on ? 'bg-accent/15 font-medium text-accent' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
                {i.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
