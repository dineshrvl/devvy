/**
 * Home's "Browse by team" and "Browse by industry": chips, and for the picked one its jobs to be
 * done with the tools that do them (core/audiences.ts). Planned jobs say "Coming soon" and offer
 * Request a tool. Browsing only: it never hides a tool, and "All tools" stays on Home.
 */
import { useMemo } from 'react';
import { findEntry, isListed, type Entry } from '~/core/registry';
import { CATEGORIES, type Tool } from '~/core/types';
import { INDUSTRIES, TEAMS, audienceDef, engineeringGroupsOf, groupName, inAudience, type Audience, type Job } from '~/core/audiences';
import { useStore } from '~/state/store';
import { Icon } from '~/components/ui';
import { cn } from '~/lib/util';
import { useRequestTool } from './RequestTool';
import { shows } from '~/platform/edition';

const catOf = (t: Tool) => CATEGORIES.find((c) => c.id === t.category);

/** Open a workflow template as a new workflow, in the Workflows screen. Loaded on demand: Home does not need the workflow code. */
async function openTemplate(id: string, openEntry: (slug: string) => void) {
  const [{ TEMPLATES, fromTemplate }, { useWorkflows }] = await Promise.all([import('~/workflows/templates'), import('~/workflows/store')]);
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return;
  const w = fromTemplate(t);
  const wf = useWorkflows.getState();
  await wf.load();
  wf.upsert(w, { version: true, now: true });
  openEntry('workflows');
  wf.requestOpen(w.id);
}

export function AudienceChips({ tools, picked, onPick }: { tools: Tool[]; picked: string | null; onPick(id: string | null): void }) {
  const count = (a: Audience) => tools.filter((t) => inAudience(t, a.id)).length;
  const row = (title: string, list: Audience[]) => (
    <div className="mt-4">
      <h2 className="eyebrow mb-2">{title}</h2>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={title}>
        {list.map((a) => {
          const on = picked === a.id;
          return (
            <button key={a.id} type="button" aria-pressed={on} title={a.pain} onClick={() => onPick(on ? null : a.id)}
              className={cn('flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
                on ? 'border-accent/60 bg-accent/15 text-fg' : 'border-line text-fg-muted hover:border-line-strong hover:bg-raised hover:text-fg')}>
              <Icon name={a.icon} size={12} className={on ? 'text-accent' : 'text-fg-subtle'} />
              {a.name}
              <span className={cn('font-mono text-[10px]', on ? 'text-accent' : 'text-fg-subtle')}>{count(a)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
  return (<>{row('Browse by team', TEAMS)}{row('Browse by industry', INDUSTRIES)}</>);
}

function ToolButton({ e, onOpen, label }: { e: Entry; onOpen(slug: string): void; label?: string }) {
  const c = catOf(e.tool);
  return (
    <button type="button" onClick={() => onOpen(e.slug)} title={e.mode?.description ?? e.tool.description}
      className="flex h-7 max-w-full items-center gap-1.5 rounded-md border border-line bg-panel px-2 text-xs text-fg-muted transition-colors hover:border-accent/50 hover:text-fg">
      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded" style={{ color: `hsl(${c?.hue ?? 190} 75% 58%)` }}>
        <Icon name={e.tool.icon ?? c?.icon} size={12} strokeWidth={1.9} />
      </span>
      <span className="truncate">{label ?? e.name}</span>
    </button>
  );
}

function JobCard({ job, onOpen, onTemplate }: { job: Job; onOpen(slug: string): void; onTemplate(id: string): void }) {
  const entries = job.tools.map((id) => findEntry(id)).filter((e): e is Entry => !!e && isListed(e.tool));
  if (job.planned) {
    return (
      <li className="min-w-0 rounded-lg border border-dashed border-line px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-fg-muted">{job.outcome}</span>
          <span className="rounded-full bg-raised px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-fg-subtle">Coming soon</span>
        </div>
        {job.note && <p className="mt-1 text-2xs text-fg-subtle">{job.note}</p>}
        {shows('requestTool') && <button type="button" onClick={() => useRequestTool.getState().show(job.outcome)} className="mt-1.5 text-2xs font-medium text-accent hover:underline">Request this tool</button>}
      </li>
    );
  }
  if (!entries.length) return null;   // every tool of it is turned off for this role
  return (
    <li className="min-w-0 rounded-lg border border-line bg-raised/40 px-3 py-2.5">
      <div className="text-[13px] font-medium text-fg">{job.outcome}</div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {entries.map((e) => <ToolButton key={e.slug} e={e} onOpen={onOpen}
          // Two modes with one name ("Remove metadata" for photos and for PDFs) are told apart by their screen.
          label={e.mode && entries.filter((x) => x.name === e.name).length > 1 ? `${e.tool.name}: ${e.name}` : undefined} />)}
        {job.workflow && (
          <button type="button" onClick={() => onTemplate(job.workflow!)} title="Start a workflow from this template"
            className="flex h-7 items-center gap-1.5 rounded-md border border-accent/30 bg-accent/10 px-2 text-xs text-accent hover:border-accent/60">
            <Icon name="Workflow" size={12} />Workflow template
          </button>
        )}
      </div>
    </li>
  );
}

/** The picked team or industry: its jobs, then its other tools (Engineering's by sub-group). */
export function AudienceView({ id, tools, onClose }: { id: string; tools: Tool[]; onClose(): void }) {
  const a = audienceDef(id);
  const openEntry = useStore((s) => s.openEntry);
  const inJobs = useMemo(() => new Set(a?.jobs.flatMap((j) => j.tools.map((x) => findEntry(x)?.tool.id)) ?? []), [a]);
  const members = useMemo(() => tools.filter((t) => a && inAudience(t, a.id)), [tools, a]);
  if (!a) return null;
  const rest = members.filter((t) => !inJobs.has(t.id)).sort((x, y) => x.name.localeCompare(y.name));
  const groups = a.groups?.map((g) => ({ g, list: rest.filter((t) => engineeringGroupsOf(t).includes(g)) })).filter((x) => x.list.length);
  const tray = (list: Tool[]) => (
    <ul className="grid gap-1 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
      {list.map((t) => {
        const c = catOf(t);
        return (
          <li key={t.id}>
            <button type="button" onClick={() => openEntry(t.id)} title={t.description}
              className="flex h-8 w-full items-center gap-2 rounded-lg border border-transparent px-1.5 text-left text-xs text-fg-muted transition-colors hover:border-line hover:bg-raised hover:text-fg">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: `hsl(${c?.hue ?? 190} 70% 50% / 0.14)`, color: `hsl(${c?.hue ?? 190} 75% 58%)` }}>
                <Icon name={t.icon ?? c?.icon} size={13} strokeWidth={1.9} />
              </span>
              <span className="truncate">{t.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
  return (
    <section className="mt-5 rounded-xl border border-line bg-raised/20 p-4" aria-labelledby="audience-title">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><Icon name={a.icon} size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="audience-title" className="text-[15px] font-semibold text-fg">{a.name}</h2>
          <p className="mt-0.5 text-xs leading-5 text-fg-muted">{a.pain}</p>
        </div>
        <button type="button" onClick={onClose} className="text-2xs text-fg-subtle hover:text-accent">Show all tools</button>
      </div>
      <h3 className="eyebrow mb-2 mt-4">Jobs to be done</h3>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {a.jobs.map((j) => <JobCard key={j.outcome} job={j} onOpen={openEntry} onTemplate={(t) => void openTemplate(t, openEntry)} />)}
      </ul>
      {rest.length > 0 && (<>
        <h3 className="eyebrow mb-2 mt-5">More tools for {a.audience} <span className="font-mono normal-case text-fg-subtle">{rest.length}</span></h3>
        {groups ? groups.map(({ g, list }) => (
          <div key={g} className="mt-2">
            <div className="mb-1 text-2xs font-medium text-fg-muted">{groupName(g)}</div>
            {tray(list)}
          </div>
        )) : tray(rest)}
      </>)}
      <p className="mt-4 flex items-center gap-1.5 text-2xs text-fg-subtle"><Icon name="Lock" size={12} className="text-accent" />
        {a.sensitive ? 'Made for confidential files: tools run on this device; in the desktop app and VS Code nothing is uploaded at all.' : 'Tools run on this device; nothing you open here is uploaded unless a tool needs the backend.'}
      </p>
    </section>
  );
}
