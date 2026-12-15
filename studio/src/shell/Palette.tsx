import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { findEntry, isListed, searchEntries, type Entry } from '~/core/registry';
import { useStore } from '~/state/store';
import { Icon, IconButton, Kbd } from '~/components/ui';
import { useRequestTool } from './RequestTool';
import { categoryInfo, categoryLabel, shows } from '~/platform/edition';
import { BulkBadge, entryCanBulk, openStudio, revealInPane } from './ToolsPane';
import { placeOf, searchStudios, type StudioView } from '~/core/nav';
import { functionsOf, hasFunctions, viaFor } from '~/platform/editionFunctions';
import { setPendingInput, takePaletteQuery, takePendingPick } from '~/platform/pendingPick';
import { openSaveDialog, SAVE_TAB_KEYS, tabSaveName } from '~/collections/save';

/** A company edition's business functions a result is in, as small badges (the list's own first, at most two and "+n"). */
export function FunctionBadges({ toolId, current }: { toolId: string; current: string }) {
  const fns = functionsOf(toolId);
  if (!fns.length) return null;
  const ordered = [...fns.filter((f) => f.id === current), ...fns.filter((f) => f.id !== current)];
  return (
    <span className="flex shrink-0 items-center gap-1" data-testid="function-badges">
      {ordered.slice(0, 2).map((f) => <span key={f.id} className="rounded border border-line px-1 text-[10px] leading-4 text-fg-subtle">{f.name}</span>)}
      {ordered.length > 2 && <span className="text-[10px] text-fg-subtle">+{ordered.length - 2}</span>}
    </span>
  );
}

export function Palette() {
  const open = useStore((s) => s.paletteOpen);
  const set = useStore((s) => s.set);
  const openEntry = useStore((s) => s.openEntry);
  const recents = useStore((s) => s.recents);
  const favorites = useStore((s) => s.favorites);
  const [q, setQ] = useState('');
  useEffect(() => { if (open) setQ(takePaletteQuery()); else setPendingInput(null); }, [open]);
  const access = useStore((s) => s.access);
  const hits = useMemo(() => searchEntries(q, 60), [q, access]); // eslint-disable-line react-hooks/exhaustive-deps
  // Studios come after every screen and mode (a studio named like one of its screens is that screen).
  const studios = useMemo(() => searchStudios(q).filter((v) => !v.single && !hits.some((e) => !e.mode && e.name === v.studio.name)).slice(0, 5), [q, hits]); // eslint-disable-line react-hooks/exhaustive-deps
  const starters = useMemo(() => [...new Set([...favorites, ...recents])].map((s) => findEntry(s)).filter((e): e is Entry => !!e && isListed(e.tool)).slice(0, 12), [favorites, recents, open, access]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = useStore((s) => s.editionFunction);
  const byFunction = hasFunctions();
  const pick = (slug: string, newTab = false) => {
    // The IDE's "Run Tool on Selection…": the picked tool opens with the editor's text (platform/pendingPick.ts).
    if (takePendingPick(slug)) { set({ paletteOpen: false }); return; }
    const e = findEntry(slug);
    const via = byFunction && e ? viaFor(e.tool.id, current) : undefined;
    openEntry(slug, { newTab, via });
    revealInPane(slug, via);
    set({ paletteOpen: false });
  };
  const request = () => { set({ paletteOpen: false }); useRequestTool.getState().show(q); };
  const RequestRow = () => !shows('requestTool') ? null : (
    <Command.Item value="__request" onSelect={request} className="flex h-10 cursor-default items-center gap-3 rounded-lg px-2.5 text-[13px] data-[selected=true]:bg-hover">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent/12 text-accent"><Icon name="Lightbulb" size={13} strokeWidth={2} /></span>
      <span className="truncate text-fg">{q ? <>Request “{q}”</> : 'Request a tool'}</span>
      <span className="ml-auto shrink-0 text-2xs text-fg-subtle">Can't find it?</span>
    </Command.Item>
  );

  // "Save to collection…" for the tab in front: on the empty palette, and for a search that asks for it.
  const activeTab = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
  const offerSave = shows('collections') && !!activeTab && (!q || /^(save|coll|book|keep)/i.test(q.trim()) || /\b(save|collection|bookmark)/i.test(q));
  const SaveRow = () => !offerSave ? null : (
    <Command.Item value="__save-to-collection" onSelect={() => { set({ paletteOpen: false }); openSaveDialog(activeTab!.id); }}
      className="flex h-10 cursor-default items-center gap-3 rounded-lg px-2.5 text-[13px] data-[selected=true]:bg-hover">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent/12 text-accent"><Icon name="BookmarkPlus" size={13} strokeWidth={2} /></span>
      <span className="truncate text-fg">Save to collection…</span>
      <span className="truncate text-xs text-fg-subtle">{tabSaveName(activeTab!)}</span>
      <span className="ml-auto shrink-0"><Kbd>{SAVE_TAB_KEYS}</Kbd></span>
    </Command.Item>
  );

  const StudioHit = ({ v }: { v: StudioView }) => {
    const cat = categoryInfo(v.studio.category);
    return (
      <Command.Item value={`studio:${v.studio.id}`} onSelect={() => { openStudio(v, undefined, false); set({ paletteOpen: false }); }}
        className="flex h-10 cursor-default items-center gap-3 rounded-lg px-2.5 text-[13px] data-[selected=true]:bg-hover">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: `hsl(${cat?.hue ?? 160} 70% 50% / 0.14)`, color: `hsl(${cat?.hue ?? 160} 75% 62%)` }}>
          <Icon name={v.studio.icon} size={13} strokeWidth={2} />
        </span>
        <span className="truncate text-fg">{v.studio.name}</span>
        <span className="shrink-0 rounded border border-line px-1 text-[10px] leading-4 text-fg-subtle">Studio</span>
        <span className="ml-auto shrink-0 text-2xs text-fg-subtle">{categoryLabel(v.studio.category) ?? cat?.name}</span>
      </Command.Item>
    );
  };

  const Row = ({ e }: { e: Entry }) => {
    const p = placeOf(e.slug);
    const cat = categoryInfo(p?.studio.category ?? e.tool.category);
    const inside = e.slug !== e.tool.id;
    // Where it lives: Category › Studio › Section (the studio and section it opens in).
    const where = p ? [p.studio.name, ...(p.studio.sections.length > 1 && p.section.name !== p.studio.name ? [p.section.name] : [])] : inside ? [e.tool.name] : [];
    return (
      <Command.Item value={e.slug} onSelect={() => pick(e.slug)}
        className="flex h-10 cursor-default items-center gap-3 rounded-lg px-2.5 text-[13px] data-[selected=true]:bg-hover">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: `hsl(${cat?.hue ?? 160} 70% 50% / 0.14)`, color: `hsl(${cat?.hue ?? 160} 75% 62%)` }}>
          <Icon name={e.tool.icon ?? cat?.icon} size={13} strokeWidth={2} />
        </span>
        <span className="truncate text-fg">{e.name}</span>
        {where.length > 0 && <span data-testid="result-crumb" className="flex min-w-0 shrink items-center gap-1 truncate text-xs text-fg-subtle"><Icon name="CornerDownRight" size={11} className="shrink-0" /><span className="truncate">{where.join(' › ')}</span></span>}
        {entryCanBulk(e.slug, e.tool) && <BulkBadge className="ml-auto" />}
        {byFunction && functionsOf(e.tool.id).length
          ? <span className={entryCanBulk(e.slug, e.tool) ? 'shrink-0' : 'ml-auto shrink-0'}><FunctionBadges toolId={e.tool.id} current={current} /></span>
          : <span className={entryCanBulk(e.slug, e.tool) ? 'shrink-0 text-2xs text-fg-subtle' : 'ml-auto shrink-0 text-2xs text-fg-subtle'}>{categoryLabel(p?.studio.category ?? e.tool.category) ?? cat?.name}</span>}
      </Command.Item>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={(v) => set({ paletteOpen: v })}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined}
          className="fixed left-1/2 top-[max(1rem,env(safe-area-inset-top))] z-[71] w-[min(640px,92vw)] -translate-x-1/2 overflow-hidden rounded-2xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95 sm:top-[14vh]">
          <Dialog.Title className="sr-only">Search tools</Dialog.Title>
          <Command shouldFilter={false} loop>
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Icon name="Search" size={16} className="text-fg-subtle" />
              <Command.Input autoFocus value={q} onValueChange={setQ} placeholder='Search tools: try "camel case", "merge pdf", "emi"' data-ui="palette-input"
                className="h-12 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none" />
              <span className="hidden sm:block"><Kbd>Esc</Kbd></span>
              <Dialog.Close asChild><IconButton label="Close search" icon="X" className="sm:hidden" /></Dialog.Close>
            </div>
            <Command.List className="max-h-[52dvh] overflow-auto p-1.5 scroll-thin">
              {q ? (<>
                {!hits.length && !studios.length && !offerSave && <div className="px-3 pb-1 pt-4 text-center text-xs text-fg-subtle">No tool for that yet: request it, and we build it free.</div>}
                {hits.map((e) => <Row key={e.slug} e={e} />)}
                <SaveRow />
                {studios.map((v) => <StudioHit key={v.studio.id} v={v} />)}
                <RequestRow />
              </>) : starters.length ? (
                <Command.Group heading="Favourites and recent" className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5">
                  {starters.map((e) => <Row key={e.slug} e={e} />)}
                </Command.Group>
              ) : <div className="p-8 text-center text-xs text-fg-subtle">Type to search every tool. Each result opens on the right screen with the right mode selected.</div>}
              {!q && <RequestRow />}
              {!q && <SaveRow />}
            </Command.List>
            <div className="flex items-center gap-4 border-t border-line bg-canvas px-4 py-2 text-2xs text-fg-subtle">
              <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
              <span className="flex items-center gap-1"><Kbd>↵</Kbd> open</span>
              <span className="ml-auto">{q ? `${hits.length} result${hits.length === 1 ? '' : 's'}` : ''}</span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
