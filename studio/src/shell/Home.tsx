import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { FORMS_HERE } from '~/platform/forms';
import { allEntries, findEntry, isListed, listedTools, screenAliases, type Entry } from '~/core/registry';
import { CATEGORIES, type Tool } from '~/core/types';
import { FUNCTIONS, focusLabel, functionsOf, inFocus, type FunctionId } from '~/core/functions';
import { useStore } from '~/state/store';
import { Button, Icon, Kbd } from '~/components/ui';
import { cn } from '~/lib/util';
import { Logo } from './Shell';
import { AudienceChips, AudienceView } from './Audiences';
import { FirstRunTeam } from './MyTeam';
import { openBulk } from '~/state/bulkTab';

// "Get Devvy for your team": the waitlist form, loaded when the button is pressed.
const TeamsWaitlist = lazy(() => import('./TeamsWaitlist'));

const toolCount = (t: Tool) => Math.max(1, (t.modes?.length ?? 0) + screenAliases(t).length);
const catOf = (t: Tool) => CATEGORIES.find((c) => c.id === t.category);

export function Home() {
  const s = useStore();
  const focus = s.focus;
  const tools = useMemo(() => listedTools(), [s.userTools, s.access]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => tools.filter((t) => inFocus(t, focus)), [tools, focus]);
  const perFn = useMemo(() => new Map(FUNCTIONS.map((f) => [f.id, tools.filter((t) => functionsOf(t).includes(f.id)).length])), [tools]);
  const cats = useMemo(() => CATEGORIES.map((c) => {
    const list = shown.filter((t) => t.category === c.id);
    return { c, screens: list.length, n: list.reduce((k, t) => k + toolCount(t), 0), top: list.slice(0, 3) };
  }).filter((x) => x.screens), [shown]);
  const tray = useMemo(() => [...shown].sort((a, b) => CATEGORIES.findIndex((c) => c.id === a.category) - CATEGORIES.findIndex((c) => c.id === b.category) || a.name.localeCompare(b.name)), [shown]);
  const quick = [...new Set([...s.favorites, ...s.recents])].map((x) => findEntry(x)).filter((e): e is Entry => !!e && isListed(e.tool)).slice(0, 8);
  const toggle = (f: FunctionId) => s.set({ focus: focus.includes(f) ? focus.filter((x) => x !== f) : [...focus, f], focusAsked: true });
  // A fresh profile is asked its team (MyTeam.tsx); a profile that never answered the older focus card still gets that one.
  const teamFirstRun = !s.teamAsked;
  const firstRun = !teamFirstRun && !s.focusAsked && !focus.length && !s.myTeam;
  // Browse by team or industry: a view on top of Home, not a filter (search and "All tools" are unchanged).
  // My team is preselected, and follows it when it changes.
  const [audience, setAudience] = useState<string | null>(s.myTeam ?? s.myIndustry);
  useEffect(() => { setAudience(s.myTeam ?? s.myIndustry); }, [s.myTeam, s.myIndustry]);
  const [waitlist, setWaitlist] = useState(false);

  return (
    <div className="h-full overflow-auto bg-panel scroll-thin">
      <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-8 sm:py-9">
        <div className="flex items-center gap-3">
          <Logo size={32} />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold tracking-tight">Devvy Studio</h1>
            <p className="text-xs text-fg-muted">{allEntries().filter((e) => isListed(e.tool)).length.toLocaleString()} tools in {tools.length} screens. Private by default, backend-powered when you need more.</p>
          </div>
        </div>
        <button type="button" onClick={() => s.set({ paletteOpen: true })}
          className="mt-5 flex h-11 w-full items-center gap-3 rounded-xl border border-line-strong bg-raised px-4 text-sm text-fg-subtle transition-colors hover:border-accent/50 hover:text-fg-muted">
          <Icon name="Search" size={16} className="shrink-0" /><span className="min-w-0 flex-1 truncate text-left">What do you need to do? Search every tool</span><span className="hidden shrink-0 gap-1 sm:flex"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
        </button>

        {teamFirstRun ? <FirstRunTeam /> : firstRun ? <PickFocus perFn={perFn} /> : (
          <div className="mt-5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Focus">
            <Chip on={!focus.length} onClick={() => s.set({ focus: [], focusAsked: true })} icon="LayoutGrid" label="All tools" count={tools.length} />
            <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
            {FUNCTIONS.map((f) => <Chip key={f.id} on={focus.includes(f.id)} onClick={() => toggle(f.id)} label={f.name} count={perFn.get(f.id) ?? 0} title={f.blurb} />)}
          </div>
        )}

        {quick.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center gap-1.5">
            <span className="eyebrow mr-1">Jump back in</span>
            {quick.map((e) => (
              <button key={e.slug} type="button" onClick={() => s.openEntry(e.slug)}
                className="flex h-7 items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 text-xs text-fg-muted hover:border-line-strong hover:text-fg">
                {s.favorites.includes(e.slug) && <Icon name="Star" size={11} className="fill-current text-warn" />}{e.name}
              </button>
            ))}
          </div>
        )}

        <AudienceChips tools={tools} picked={audience} onPick={setAudience} />
        {FORMS_HERE && (
          <button type="button" onClick={() => setWaitlist(true)} className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline">
            <Icon name="Users" size={13} />Get Devvy for your team
          </button>
        )}
        {waitlist && <Suspense fallback={null}><TeamsWaitlist open={waitlist} onOpenChange={setWaitlist} /></Suspense>}
        {audience && <AudienceView id={audience} tools={tools} onClose={() => setAudience(null)} />}

        {focus.length > 0 && (<>
          <div className="mb-2 mt-7 flex items-baseline gap-2">
            <h2 className="eyebrow">{focusLabel(focus)}</h2>
            <span className="text-2xs text-fg-subtle">{shown.length} of {tools.length} screens</span>
            <button type="button" onClick={() => s.set({ focus: [] })} className="ml-auto text-2xs text-fg-subtle hover:text-accent">Show all tools</button>
          </div>
          <ul className="grid gap-1 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
            {tray.map((t) => {
              const c = catOf(t);
              return (
                <li key={t.id}>
                  <button type="button" onClick={() => s.openEntry(t.id)} title={t.description}
                    className="flex h-9 w-full items-center gap-2 rounded-lg border border-transparent px-1.5 text-left text-xs text-fg-muted transition-colors hover:border-line hover:bg-raised hover:text-fg">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: `hsl(${c?.hue ?? 190} 70% 50% / 0.14)`, color: `hsl(${c?.hue ?? 190} 75% 58%)` }}>
                      <Icon name={t.icon ?? c?.icon} size={13} strokeWidth={1.9} />
                    </span>
                    <span className="truncate">{t.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>)}

        <BulkExamples />

        <h2 className="eyebrow mb-2 mt-7">{focus.length ? 'Its categories' : 'Categories'}</h2>
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {cats.map(({ c, n, top }) => (
            <button key={c.id} type="button"
              onClick={() => s.set({ pane: 'tools', sidebarOpen: true, expanded: [...new Set([...s.expanded, c.id])] })}
              className="group rounded-xl border border-line bg-raised/50 px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-raised">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: `hsl(${c.hue} 70% 50% / 0.14)`, color: `hsl(${c.hue} 75% 58%)` }}>
                  <Icon name={c.icon} size={13} strokeWidth={1.9} />
                </span>
                <span className="min-w-0 truncate text-[13px] font-medium text-fg">{c.name}</span>
                <span className="ml-auto font-mono text-2xs text-fg-subtle">{n}</span>
              </div>
              <div className="mt-1.5 truncate text-2xs text-fg-subtle">{top.map((t) => t.name).join(' · ')}</div>
            </button>
          ))}
        </div>

        <div className="mt-7 flex flex-wrap gap-x-6 gap-y-1.5 border-t border-line pt-4 text-2xs text-fg-subtle">
          {[['Lock', 'Private: tools run on this device unless they need the backend.'],
            ['Variable', 'Write {{name}} in any input; values come from the active environment.'],
            ['Maximize2', '⌘⇧F puts any tool fullscreen.']].map(([i, d]) => (
            <span key={i} className="flex items-center gap-1.5"><Icon name={i} size={12} className="shrink-0 text-accent" />{d}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** What Bulk (core/bulk.ts) does, as things people do: each opens its tool straight in Bulk. */
export const BULK_EXAMPLES: { slug: string; label: string; icon: string }[] = [
  { slug: 'qr-generator', label: 'Generate QR codes from a spreadsheet', icon: 'QrCode' },
  { slug: 'gstin-validator', label: 'Validate 10,000 GSTINs', icon: 'BadgeCheck' },
  { slug: 'pdf-compress', label: 'Compress 200 PDFs', icon: 'FileArchive' },
  { slug: 'image-resize', label: 'Resize a folder of photos', icon: 'Images' },
  { slug: 'emi-calculator', label: 'Work out the EMI of every loan in a sheet', icon: 'Calculator' },
  { slug: 'word-to-pdf-office', label: 'Turn a folder of Word files into PDFs', icon: 'FileText' },
];

function BulkExamples() {
  useStore((s) => s.access);
  const list = BULK_EXAMPLES.filter((x) => { const e = findEntry(x.slug); return !!e && isListed(e.tool); });
  if (!list.length) return null;
  return (
    <section className="mt-7" aria-labelledby="home-bulk">
      <div className="mb-2 flex items-baseline gap-2">
        <h2 id="home-bulk" className="eyebrow">Do it in bulk</h2>
        <span className="text-2xs text-fg-subtle">A sheet of rows or a folder of files, run on this device. Tools marked Bulk can; search “bulk” for all of them.</span>
      </div>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((x) => (
          <button key={x.slug} type="button" onClick={() => openBulk(x.slug, { newTab: true })}
            className="flex h-9 items-center gap-2 rounded-lg border border-line bg-raised/50 px-2.5 text-left text-xs text-fg-muted transition-colors hover:border-line-strong hover:bg-raised hover:text-fg">
            <Icon name={x.icon} size={14} className="shrink-0 text-accent" /><span className="truncate">{x.label}</span>
            <Icon name="Layers" size={12} className="ml-auto shrink-0 text-fg-subtle" />
          </button>
        ))}
      </div>
    </section>
  );
}

function Chip({ on, onClick, icon, label, count, title }: { on: boolean; onClick: () => void; icon?: string; label: string; count: number; title?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} title={title}
      className={cn('flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
        on ? 'border-accent/60 bg-accent/15 text-fg' : 'border-line text-fg-muted hover:border-line-strong hover:bg-raised hover:text-fg')}>
      {icon && <Icon name={icon} size={12} className={on ? 'text-accent' : 'text-fg-subtle'} />}
      {label}
      <span className={cn('font-mono text-[10px]', on ? 'text-accent' : 'text-fg-subtle')}>{count}</span>
    </button>
  );
}

/** First run: "What do you work on?" Pick one or more (their union), or skip. Nothing here blocks the app. */
function PickFocus({ perFn }: { perFn: Map<FunctionId, number> }) {
  const set = useStore((s) => s.set);
  const [pick, setPick] = useState<FunctionId[]>([]);
  return (
    <section className="mt-5 rounded-xl border border-line bg-raised/40 p-4" aria-labelledby="pick-focus">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="pick-focus" className="text-[13px] font-semibold text-fg">What do you work on?</h2>
        <p className="text-2xs text-fg-subtle">Pick one or more for a focused list first. Every tool stays one click away, and search always covers them all.</p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-1.5 md:grid-cols-3 lg:grid-cols-4">
        {FUNCTIONS.map((f) => {
          const on = pick.includes(f.id);
          return (
            <button key={f.id} type="button" aria-pressed={on} onClick={() => setPick(on ? pick.filter((x) => x !== f.id) : [...pick, f.id])}
              className={cn('flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                on ? 'border-accent/60 bg-accent/10' : 'border-line bg-panel hover:border-line-strong')}>
              <Icon name={on ? 'CircleCheck' : f.icon} size={14} className={cn('mt-0.5 shrink-0', on ? 'text-accent' : 'text-fg-subtle')} />
              <span className="min-w-0">
                <span className="flex items-baseline gap-1.5 text-xs font-medium text-fg">{f.name}<span className="font-mono text-[10px] font-normal text-fg-subtle">{perFn.get(f.id)}</span></span>
                <span className="block truncate text-2xs text-fg-subtle">{f.blurb}</span>
              </span>
            </button>
          );
        })}
        <div className="flex items-center justify-end gap-1.5">
          <Button variant="ghost" onClick={() => set({ focusAsked: true, focus: [] })}>Skip</Button>
          <Button variant="primary" disabled={!pick.length} className="disabled:opacity-40" onClick={() => set({ focusAsked: true, focus: pick })}>
            Show my tools{pick.length > 1 ? ` (${pick.length})` : ''}
          </Button>
        </div>
      </div>
    </section>
  );
}
