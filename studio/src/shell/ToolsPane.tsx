/**
 * The side panel's Tools list: a filter box that searches every tool, a "Group by" switch (category,
 * the default; team; industry: core/audiences.ts, as the VS Code Tools view does with
 * devvy.tools.groupBy), and, when "My team" is set, a pinned "For <team>" section on top with its
 * starter set. Grouped by category it lists exactly what it always did.
 *
 * A company edition with business functions (edition.json `functions`) shows a function switcher
 * instead of "Group by": All functions (Function ▸ Category ▸ Tool) or one function (its pinned
 * tools, then Category ▸ Tool). The choice is remembered; search covers every tool.
 */
import { useMemo, useState } from 'react';
import { findEntry, isListed, listedTools, screenAliases, searchEntries, type Entry } from '~/core/registry';
import type { Tool } from '~/core/types';
import {
  INDUSTRIES, TEAMS, audienceDef, engineeringGroupsOf, groupName, inAudience, industriesOf, pinnedOf, teamsOf,
  type Audience, type GroupBy,
} from '~/core/audiences';
import { tabStudio, useStore } from '~/state/store';
import { groupIntoStudios, placeOf, studiosByCategory, type StudioView } from '~/core/nav';
import { currentSection, sectionTarget } from './StudioBar';
import { Empty, Icon, Select, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { focusLabel, inFocus } from '~/core/functions';
import { MyTeamMenu, myTeamTitle, setMyTeam } from './MyTeam';
import { categoryInfo, categoryLabel, categoryList, shows } from '~/platform/edition';
import { useRequestTool } from './RequestTool';
import { functionsOf, hasFunctions, resolveFunctions, viaFor, type FunctionView } from '~/platform/editionFunctions';
import { canBulk, toolCanBulk } from '~/core/bulk';

/** Runs in bulk (core/bulk.ts): the mode itself, or for a screen any of its modes. */
export const entryCanBulk = (slug: string, tool: Tool): boolean => { const e = findEntry(slug); return e?.mode ? canBulk(e.mode) : toolCanBulk(tool); };

/** The small "Bulk" mark on tools that can run on a whole sheet or folder. */
export function BulkBadge({ className }: { className?: string }) {
  return <span title="Can run in bulk: once per row of a sheet, or once per file" className={cn('shrink-0 rounded border border-line px-1 text-[9px] font-medium uppercase leading-[14px] tracking-wide text-fg-subtle', className)}>Bulk</span>;
}

export function EntryRow({ slug, name, tool, sub, count, indent, hint, via, onOpen }: { slug: string; name: string; tool: Tool; sub?: string; count?: number; indent?: boolean; hint?: string;
  /** The edition business function it is listed under (its page's breadcrumb). */ via?: string;
  /** Called after it opened (a search hit: show where it lives in the list). */ onOpen?: () => void }) {
  const openEntry = useStore((s) => s.openEntry);
  const toolClick = useStore((s) => s.toolClick);
  const active = useStore((s) => { const t = s.tabs.find((x) => x.id === s.activeTabId); return !!t && (t.entry === slug || (t.toolId === slug)); });
  const fav = useStore((s) => s.favorites.includes(slug));
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const bulk = entryCanBulk(slug, tool);
  return (
    <div className={cn('group flex h-7 items-center rounded-md pr-1 text-xs transition-colors', indent ? 'pl-7' : 'pl-2',
      active ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left"
        title={`${tool.description}\n${toolClick === 'new' ? 'Opens a new tab. Ctrl/Cmd-click: go to its open tab.' : 'Goes to its open tab. Ctrl/Cmd-click: new tab.'}`}
        onClick={(e) => { openEntry(slug, { newTab: (toolClick !== 'reuse') !== (e.metaKey || e.ctrlKey), via }); onOpen?.(); }}>
        {!indent && <Icon name={tool.icon ?? categoryInfo(tool.category)?.icon} size={13} className="shrink-0 text-fg-subtle" />}
        <span className="truncate">{name}</span>
        {sub && <span className="truncate text-2xs text-fg-subtle">{sub}</span>}
      </button>
      {hint && <span data-hint className={cn('ml-1 max-w-[42%] shrink-0 truncate text-[10px] text-fg-subtle', !fav && 'group-hover:hidden')}>{hint}</span>}
      {bulk && <BulkBadge className={cn('mr-1', !fav && 'group-hover:hidden')} />}
      {count && count > 1 ? <span className="mr-1 font-mono text-[10px] text-fg-subtle group-hover:hidden">{count}</span> : null}
      <button type="button" aria-label={fav ? 'Remove from favourites' : 'Add to favourites'} onClick={() => toggleFavorite(slug)}
        className={cn('rounded p-0.5', fav ? 'text-warn' : 'hidden text-fg-subtle hover:text-fg group-hover:block focus:block')}>
        <Icon name="Star" size={12} className={fav ? 'fill-current' : ''} />
      </button>
    </div>
  );
}

const GROUP_BY: { value: GroupBy; label: string; title: string }[] = [
  { value: 'category', label: 'Category', title: 'What a tool works on: Data, PDF, Images…' },
  { value: 'team', label: 'Team', title: 'Who it helps: Engineering, Marketing, HR…' },
  { value: 'industry', label: 'Industry', title: 'Where it helps: Healthcare, Retail, Logistics…' },
];

/** Category, Team or Industry: small enough for a 240 px panel. */
function GroupBySwitch() {
  const groupBy = useStore((s) => s.groupBy);
  const set = useStore((s) => s.set);
  return (
    <div role="radiogroup" aria-label="Group tools by" className="mt-1.5 flex h-6 items-center gap-0.5 rounded-md bg-canvas p-0.5 text-2xs">
      {GROUP_BY.map((g) => {
        const on = groupBy === g.value;
        return (
          <button key={g.value} type="button" role="radio" aria-checked={on} title={`Group by ${g.label.toLowerCase()}. ${g.title}`}
            onClick={() => set({ groupBy: g.value })}
            className={cn('h-5 min-w-0 flex-1 truncate rounded px-1 transition-colors', on ? 'bg-raised font-medium text-fg shadow-sm' : 'text-fg-subtle hover:text-fg')}>
            {g.label}
          </button>
        );
      })}
    </div>
  );
}

const entries = (t: Tool) => Math.max(1, (t.modes?.length ?? 0) + screenAliases(t).length);

/**
 * A folder of the list: its header and, when open, its rows. A category folder (`hue`) is drawn exactly
 * as the list always drew it; team, industry and sub-group folders get a plain badge and truncate.
 */
function Folder({ k, name, icon, hue, n, depth = 0, children }: { k: string; name: string; icon?: string; hue?: number; n: number; depth?: number; children: React.ReactNode }) {
  const open = useStore((s) => s.expanded.includes(k));
  const toggle = useStore((s) => s.toggleExpanded);
  const cat = hue !== undefined;
  return (
    <div className="mb-0.5">
      <button type="button" onClick={() => toggle(k)} aria-expanded={open}
        className={cat ? 'flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-xs font-medium text-fg hover:bg-raised'
          : cn('flex w-full items-center gap-2 rounded-md px-1.5 text-xs hover:bg-raised', depth ? 'h-7 font-normal text-fg-muted' : 'h-8 font-medium text-fg')}>
        {cat
          ? <span className="flex h-5 w-5 items-center justify-center rounded-md" style={{ background: `hsl(${hue} 70% 50% / 0.14)`, color: `hsl(${hue} 75% 62%)` }}><Icon name={icon} size={12} strokeWidth={2} /></span>
          : icon && <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-raised text-fg-muted"><Icon name={icon} size={12} strokeWidth={2} /></span>}
        <span className={cat ? 'flex-1 text-left' : 'min-w-0 flex-1 truncate text-left'}>{name}</span>
        <span className="font-mono text-[10px] font-normal text-fg-subtle">{n}</span>
        <Icon name="ChevronRight" size={13} className={cn('text-fg-subtle transition-transform', open && 'rotate-90')} />
      </button>
      {open && <div className="mb-1.5 ml-[13px] border-l border-line pl-1">{children}</div>}
    </div>
  );
}

const rows = (list: Tool[], via?: string) => list.map((t) => <EntryRow key={t.id} slug={t.id} name={t.name} tool={t} count={(t.modes?.length ?? 0) + screenAliases(t).length} via={via} />);

/** "Studio › Section" for a slug: where it lives in the list (core/nav.ts). */
export function crumbText(slug: string): string | undefined {
  const p = placeOf(slug);
  return p ? (p.studio.sections.length > 1 && p.section.name !== p.studio.name ? `${p.studio.name} › ${p.section.name}` : p.studio.name) : undefined;
}

/** Show where a slug lives in the list: open its category (or function and category) and its studio. */
export function revealInPane(slug: string, via?: string) {
  const p = placeOf(slug);
  if (!p) return;
  const { expanded, set, groupBy } = useStore.getState();
  const keys = [`studio:${p.studio.id}`];
  if (hasFunctions()) {
    const tool = findEntry(slug)?.tool;
    const fn = via ?? (tool ? viaFor(tool.id) : undefined);
    if (fn) keys.push(`fn:${fn}`, ...(tool ? [`fn:${fn}/${tool.category}`] : []));
  } else if (groupBy === 'category') keys.push(p.studio.category);
  set({ expanded: [...expanded, ...keys.filter((k) => !expanded.includes(k))] });
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => document.querySelector(`[data-studio-row="${p.studio.id}"]`)?.scrollIntoView?.({ block: 'nearest' }));
}

/**
 * Open a studio (no section: go to its open tab, or open it at its first section) or one of its
 * sections. In the studio's own tab a section switches the screen in place; elsewhere it follows the
 * click setting (a new tab, or the studio's open tab).
 */
export function openStudio(sv: StudioView, sectionId: string | undefined, newTab: boolean, via?: string) {
  const st = useStore.getState();
  const id = sv.studio.id;
  const active = st.tabs.find((t) => t.id === st.activeTabId);
  const inIt = !!active && tabStudio(active) === id;
  if (!sectionId) {
    const existing = inIt ? active : st.tabs.find((t) => tabStudio(t) === id);
    if (existing && !newTab) {
      // The same tab, now opened from this function (an edition's breadcrumb follows it).
      if (via && existing.via !== via) useStore.setState({ tabs: st.tabs.map((t) => (t.id === existing.id ? { ...t, via } : t)) });
      if (!inIt) st.activate(existing.id);
      return;
    }
    const sec = sv.sections[0];
    st.openEntry(sec.items[0].slug, { studio: id, section: sec.id, newTab: true, via });
    return;
  }
  const sec = sv.sections.find((x) => x.id === sectionId) ?? sv.sections[0];
  st.openEntry(inIt ? sectionTarget(active!, sec) : sec.items[0].slug, { studio: id, section: sec.id, newTab: newTab && !inIt, via });
}

/** A studio in the list: its name opens it, the chevron shows its sections. A studio of one screen shows as that screen. */
export function StudioRow({ sv, via }: { sv: StudioView; via?: string }) {
  const k = `studio:${sv.studio.id}`;
  const open = useStore((s) => s.expanded.includes(k));
  const toggle = useStore((s) => s.toggleExpanded);
  const toolClick = useStore((s) => s.toolClick);
  const activeTab = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
  if (sv.single) return <EntryRow slug={sv.single.slug} name={sv.single.slug === sv.single.tool.id ? sv.single.tool.name : sv.single.name} tool={sv.single.tool} via={via} />;
  const here = !!activeTab && tabStudio(activeTab) === sv.studio.id;
  const onSec = here ? currentSection(activeTab!, sv).id : undefined;
  const newTab = (e: React.MouseEvent) => (toolClick !== 'reuse') !== (e.metaKey || e.ctrlKey);
  return (
    <div data-studio-row={sv.studio.id}>
      <div className={cn('group flex h-7 items-center rounded-md pl-2 pr-1 text-xs transition-colors', here ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" title={`${sv.studio.description}\nCtrl/Cmd-click: another tab.`}
          onClick={(e) => openStudio(sv, undefined, e.metaKey || e.ctrlKey, via)}>
          <Icon name={sv.studio.icon} size={13} className="shrink-0 text-fg-subtle" />
          <span className="truncate">{sv.studio.name}</span>
        </button>
        <button type="button" onClick={() => toggle(k)} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the sections of ${sv.studio.name}`}
          className="flex h-5 shrink-0 items-center gap-1 rounded px-0.5 text-fg-subtle hover:bg-hover hover:text-fg">
          <span className="font-mono text-[10px]">{sv.sections.length}</span>
          <Icon name="ChevronRight" size={12} className={cn('transition-transform', open && 'rotate-90')} />
        </button>
      </div>
      {open && (
        <div className="mb-0.5 ml-[15px] border-l border-line pl-1" role="group" aria-label={`${sv.studio.name} sections`}>
          {sv.sections.map((x) => (
            <button key={x.id} type="button" data-section-row={x.id} onClick={(e) => openStudio(sv, x.id, newTab(e), via)}
              className={cn('flex h-6 w-full items-center rounded-md px-2 text-left text-2xs transition-colors', onSec === x.id ? 'bg-accent/10 font-medium text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
              <span className="truncate">{x.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A list of screens as studio rows (each screen's own studio), then the screens no studio owns. */
function studioRows(list: Tool[], via?: string) {
  const g = groupIntoStudios(list);
  return <>{g.studios.map((v) => <StudioRow key={v.studio.id} sv={v} via={via} />)}{rows(g.loose, via)}</>;
}
const studioCount = (list: Tool[]) => { const g = groupIntoStudios(list); return g.studios.length + g.loose.length; };

/** Pick the function the list shows ('' = all). Opens its first category the first time. */
export function pickFunction(id: string, fns: FunctionView[]) {
  const { expanded, set } = useStore.getState();
  const f = fns.find((x) => x.id === id);
  const keys = f?.categories.map((c) => `fn:${f.id}/${c.id}`) ?? [];
  set({ editionFunction: f ? f.id : '', ...(keys.length && !keys.some((k) => expanded.includes(k)) ? { expanded: [...expanded, keys[0]] } : {}) });
}

/** The function switcher: All functions, or one of them. Takes the place of "Group by" in such an edition. */
function FunctionSwitch({ fns, value }: { fns: FunctionView[]; value: string }) {
  return (
    <div className="mt-1.5" data-testid="function-switch">
      <Select aria-label="Business function" value={value} onChange={(v) => pickFunction(v, fns)}
        choices={[{ value: '', label: 'All functions' }, ...fns.map((f) => ({ value: f.id, label: f.name }))]} />
    </div>
  );
}

/** A function's count: each tool once, however many of its categories list it. */
const fnEntries = (f: FunctionView) => studioCount([...new Set(f.categories.flatMap((c) => c.tools))]);

/** One function's categories (Category ▸ Tool), its pinned tools first. */
function FunctionBody({ f, depth = 0 }: { f: FunctionView; depth?: number }) {
  return (<>
    {f.pinned.length > 0 && (
      <div className="mb-1" data-testid={`fn-pinned-${f.id}`}>
        {f.pinned.map((slug) => { const e = findEntry(slug)!; return <EntryRow key={slug} slug={slug} name={e.name} tool={e.tool} via={f.id} sub={e.slug !== e.tool.id && e.name !== e.tool.name ? e.tool.name : undefined} />; })}
      </div>
    )}
    {f.categories.map((c) => (
      <Folder key={c.id} k={`fn:${f.id}/${c.id}`} name={c.name} icon={c.icon} hue={c.hue} depth={depth} n={studioCount(c.tools)}>{studioRows(c.tools, f.id)}</Folder>
    ))}
  </>);
}

/** Function ▸ Category ▸ Tool: every function, as folders. */
function FunctionTree({ fns }: { fns: FunctionView[] }) {
  return <>{fns.map((f) => (
    <Folder key={f.id} k={`fn:${f.id}`} name={f.name} icon={f.icon} n={fnEntries(f)}><FunctionBody f={f} depth={1} /></Folder>
  ))}</>;
}

/** A search hit's function badges: the one the list shows first, then "+n". */
export function functionHint(toolId: string, current: string): string | undefined {
  const fns = functionsOf(toolId);
  if (!fns.length) return undefined;
  const first = fns.find((f) => f.id === current) ?? fns[0];
  return fns.length > 1 ? `${first.name} +${fns.length - 1}` : first.name;
}

/** A team's or industry's folder; Engineering lists its sub-groups (backend, frontend…) first, as in VS Code. */
function AudienceFolder({ a, list }: { a: Audience; list: Tool[] }) {
  const key = `${a.kind}:${a.id}`;
  const subs = a.groups?.map((g) => ({ g, list: list.filter((t) => engineeringGroupsOf(t).includes(g)) })).filter((x) => x.list.length) ?? [];
  const inSubs = new Set(subs.flatMap((x) => x.list));
  return (
    <Folder k={key} name={a.name} icon={a.icon} n={studioCount(list)}>
      {subs.map(({ g, list: sl }) => (
        <Folder key={g} k={`${key}/${g}`} name={groupName(g)} n={studioCount(sl)} depth={1}>{studioRows(sl)}</Folder>
      ))}
      {studioRows(list.filter((t) => !inSubs.has(t)))}
    </Folder>
  );
}

/** "For <team>": My team's starter set, pinned on top. Change it or clear it from its header. */
function PinnedSection() {
  const team = useStore((s) => s.myTeam);
  const industry = useStore((s) => s.myIndustry);
  const closed = useStore((s) => s.expanded.includes('~mine'));
  const toggle = useStore((s) => s.toggleExpanded);
  useStore((s) => s.access);
  const list = useMemo(() => pinnedOf(team, industry, (id) => { const e = findEntry(id); return !!e && isListed(e.tool); }).map((id) => findEntry(id)!),
    [team, industry, useStore.getState().access]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!team && !industry) return null;
  const { title, sub } = myTeamTitle(team, industry);
  const a = audienceDef(team ?? industry ?? '');
  return (
    <section className="mb-1.5 border-b border-line pb-1.5" aria-label={title} data-testid="my-team">
      <div className="group flex min-h-8 items-center gap-0.5 rounded-md pl-1.5 pr-0.5 hover:bg-raised">
        <button type="button" onClick={() => toggle('~mine')} aria-expanded={!closed} title={sub ? `${title} · ${sub}` : title}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-2 py-0.5 text-left text-xs font-medium text-fg">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent"><Icon name={a?.icon ?? 'Pin'} size={12} strokeWidth={2} /></span>
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 truncate">{title}</span>
              <Icon name="ChevronRight" size={12} className={cn('shrink-0 text-fg-subtle transition-transform', !closed && 'rotate-90')} />
            </span>
            {sub && <span className="block truncate text-[10px] font-normal leading-3 text-fg-subtle">{sub}</span>}
          </span>
        </button>
        <MyTeamMenu />
        <button type="button" aria-label="Clear my team" title="Clear my team and industry" onClick={() => setMyTeam(null, null)}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-fg-subtle hover:bg-hover hover:text-fg"><Icon name="X" size={12} /></button>
      </div>
      {!closed && (list.length
        ? <div className="ml-[13px] border-l border-accent/40 pl-1">{list.map((e) => <EntryRow key={e.slug} slug={e.slug} name={e.name} tool={e.tool} sub={e.slug !== e.tool.id && e.name !== e.tool.name ? e.tool.name : undefined} />)}</div>
        : <p className="px-2 py-1 text-2xs text-fg-subtle">None of its tools are available to your role.</p>)}
    </section>
  );
}

/** The search hit's hint: its team or industry when grouped that way (My team first), else its category. */
function hintOf(t: Tool, by: GroupBy, team: string | null, industry: string | null): string | undefined {
  if (by === 'team') { const ids = teamsOf(t); const id = team && ids.includes(team as never) ? team : ids[0]; if (id) return audienceDef(id)?.name; }
  if (by === 'industry') { const ids = industriesOf(t); const id = industry && ids.includes(industry as never) ? industry : ids[0]; if (id) return audienceDef(id)?.name; }
  return categoryLabel(t.category) ?? categoryInfo(t.category)?.name;
}

export function ToolsPane() {
  const s = useStore();
  const [q, setQ] = useState('');
  const follow = s.treeFocus && s.focus.length > 0;
  const shown = useMemo(() => listedTools().filter((t) => !follow || inFocus(t, s.focus)), [s.userTools, follow, s.focus, s.access]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => { const by = studiosByCategory(shown); return categoryList().map((c) => ({ c, g: by.get(c.id) })).filter((x) => x.g && (x.g.studios.length || x.g.loose.length)).map((x) => ({ c: x.c, g: x.g! })); }, [shown]);
  const audiences = useMemo(() => s.groupBy === 'category' ? [] : (s.groupBy === 'team' ? TEAMS : INDUSTRIES)
    .map((a) => ({ a, list: shown.filter((t) => inAudience(t, a.id)).sort((x, y) => x.name.localeCompare(y.name)) })).filter((x) => x.list.length), [shown, s.groupBy]);
  const hits = useMemo(() => searchEntries(q, 80), [q, s.access]); // eslint-disable-line react-hooks/exhaustive-deps
  const byFunction = hasFunctions();
  const fns = useMemo(() => (byFunction ? resolveFunctions(shown) : []), [byFunction, shown]);
  // A remembered function that is gone (renamed, or none of its tools allowed) shows them all.
  const fn = fns.find((f) => f.id === s.editionFunction);
  return (
    <>
      <div className="p-2">
        <div className="relative">
          <Icon name="Search" size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tools" className="pl-7" aria-label="Filter tools" />
          {q && <button type="button" aria-label="Clear filter" onClick={() => setQ('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-subtle hover:text-fg"><Icon name="X" size={12} /></button>}
        </div>
        {!q && (byFunction ? <FunctionSwitch fns={fns} value={fn?.id ?? ''} /> : <GroupBySwitch />)}
        {s.focus.length > 0 && !q && (
          <div className="mt-1.5 flex h-6 items-center gap-1 px-1 text-2xs text-fg-subtle">
            <Icon name="Crosshair" size={11} className={follow ? 'text-accent' : ''} />
            {follow
              ? <><span className="min-w-0 truncate">Focus: <span className="text-fg-muted">{focusLabel(s.focus)}</span></span><span aria-hidden>·</span>
                  <button type="button" onClick={() => s.set({ treeFocus: false })} className="shrink-0 text-accent hover:underline">Show all</button></>
              : <><span className="shrink-0">All tools</span><span aria-hidden>·</span>
                  <button type="button" onClick={() => s.set({ treeFocus: true })} title="Show only the tools in your Home focus" className="min-w-0 truncate text-accent hover:underline">Focus: {focusLabel(s.focus)}</button></>}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3 scroll-thin" data-testid="tools-list">
        {q ? (hits.length ? hits.map((e: Entry) => <EntryRow key={e.slug} slug={e.slug} name={e.name} tool={e.tool} sub={crumbText(e.slug) ?? (e.mode || e.slug !== e.tool.id ? e.tool.name : undefined)}
          onOpen={() => { setQ(''); revealInPane(e.slug, byFunction ? viaFor(e.tool.id, s.editionFunction) : undefined); }}
          hint={byFunction ? functionHint(e.tool.id, s.editionFunction) ?? categoryInfo(e.tool.category)?.name : hintOf(e.tool, s.groupBy, s.myTeam, s.myIndustry)}
          via={byFunction ? viaFor(e.tool.id, s.editionFunction) : undefined} />)
          : <Empty icon="SearchX" title="No tool for that yet" hint="Try a shorter or different word, or ask for it.">
              {shows('requestTool') && <button type="button" onClick={() => useRequestTool.getState().show(q.trim())} className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"><Icon name="Lightbulb" size={13} />Request “{q.trim()}”: we build it free</button>}
            </Empty>)
          : <>
            <PinnedSection />
            {byFunction ? (fn ? <FunctionBody f={fn} /> : <FunctionTree fns={fns} />)
              : s.groupBy === 'category'
              ? groups.map(({ c, g }, i) => (
                <div key={c.id}>
                  {/* A company edition's menu group, above its first category. */}
                  {c.group && c.group.id !== groups[i - 1]?.c.group?.id && <div className="eyebrow flex items-center gap-1.5 px-1.5 pb-1 pt-2.5"><Icon name={c.group.icon ?? 'Folder'} size={11} />{c.group.name}</div>}
                  <Folder k={c.id} name={c.name} icon={c.icon} hue={c.hue} n={g.studios.length + g.loose.length}>
                    {g.studios.map((v) => <StudioRow key={v.studio.id} sv={v} />)}{rows(g.loose)}
                  </Folder>
                </div>
              ))
              : audiences.map(({ a, list }) => <AudienceFolder key={a.id} a={a} list={list} />)}
          </>}
      </div>
    </>
  );
}
