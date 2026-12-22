/**
 * /teams/ and a page per team and industry (studio/src/core/audiences.ts) that is not a sector: the pain, the jobs
 * to be done with links to the tools that do them, the privacy line, how to install and Enterprise.
 * The sectors have one page each, /sectors/<id>/ (Sectors.tsx), made of the same parts; /industries/ is /sectors/.
 * Static pages (scripts/prerender.mjs), server-only like the rest of src/pages.
 */
import { ArrowRight, Clock, Download, Lock, ShieldCheck, Workflow } from 'lucide-react';
import { SITE } from '../config';
import { OTHER_INDUSTRIES, TEAMS, TOOLS, audiencePath, type AudienceSummary } from '../data/tools';
import { SECTORS } from '../data/sectors';
import { audienceIcon } from '../components/Solutions';
import { TeamsWaitlist } from '../components/TeamsWaitlist';
import { Breadcrumbs, Layout } from './Layout';
import { Tray } from './Listing';
import { functionsOf, hubPath, inAudience, page, toolPath, tryAttrs, type Audience, type AudienceJob } from './model';

const KIND = { team: { plural: 'Teams', other: 'industry' as const }, industry: { plural: 'Sectors', other: 'team' as const } };

/** The privacy line: plain for most, stronger where the files are patient, client or account records. */
export function privacyLine(a: Audience): { title: string; body: string } {
  if (!a.sensitive) {
    return {
      title: 'Runs on your computer; nothing is uploaded.',
      body: 'In the desktop app and the editor extension every tool works on your own machine, offline if you like. No account, and nothing you open is kept by us.',
    };
  }
  const what = a.id === 'healthcare' ? 'Patient records' : a.id === 'banking-finance' ? 'Client and account data' : 'Privileged and client documents';
  return {
    title: `${what} never leave your computer.`,
    body: 'In the desktop app and the editor extension every tool, OCR and redaction included, runs on your own machine and works offline: nothing is uploaded, nothing is kept by us, there is no account and no telemetry of your content. Self-hosting and SSO come with Enterprise.',
  };
}

export function JobCard({ job }: { job: AudienceJob }) {
  if (job.planned) {
    return (
      <li className="flex flex-col rounded-xl border border-dashed border-line p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-fg-muted">{job.outcome}</h3>
          <span className="inline-flex items-center gap-1 rounded-full bg-raised px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-fg-subtle"><Clock size={10} />Coming soon</span>
        </div>
        {job.note && <p className="mt-1.5 text-xs leading-5 text-fg-subtle">{job.note}</p>}
        <a href={`/request/?tool=${encodeURIComponent(job.outcome)}`} className="mt-auto pt-3 text-xs font-medium text-accent hover:underline">Request this tool →</a>
      </li>
    );
  }
  const pages = job.tools.map((s) => page(s)).filter((p) => !!p);
  return (
    <li className="flex flex-col rounded-xl border border-line bg-panel p-4">
      <h3 className="text-sm font-semibold text-fg">{job.outcome}</h3>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {pages.map((p) => (
          <li key={p.slug}>
            <a href={toolPath(p.indexable ? p.slug : p.canonical)} {...tryAttrs(p)} title={p.t.description}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-canvas px-2 py-1 text-xs text-fg-muted hover:border-accent/50 hover:text-accent">
              {p.seoName}{p.t.needsBackend && <span className="font-mono text-[9.5px] text-fg-subtle" title="Runs on your own machine: desktop app or VS Code">desktop</span>}
            </a>
          </li>
        ))}
      </ul>
      {job.workflow && (
        <a href="/features/#workflows" className="mt-3 inline-flex items-center gap-1.5 text-xs text-fg-subtle hover:text-accent">
          <Workflow size={12} className="text-accent" />Workflow template: {job.workflowName ?? job.workflow}
        </a>
      )}
    </li>
  );
}

/** The sectors, then the industries that are not one of them. */
export const SECTOR_LIST: Link[] = [...SECTORS, ...OTHER_INDUSTRIES];
type Link = Pick<AudienceSummary, 'kind' | 'id' | 'name' | 'icon'>;

export function AudienceLinks({ list, current, title, href }: { list: Link[]; current?: string; title: string; href: string }) {
  return (
    <section className="mt-14">
      <h2 className="text-xl font-semibold tracking-tight text-fg"><a href={href} className="hover:text-accent">{title}</a></h2>
      <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {list.map((a) => {
          const I = audienceIcon(a.icon);
          return (
            <li key={`${a.kind}:${a.id}`}>
              <a href={audiencePath(a)} aria-current={a.id === current ? 'page' : undefined}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm hover:border-line-strong ${a.id === current ? 'border-accent/50 bg-accent/10 text-fg' : 'border-line bg-panel text-fg-muted'}`}>
                <I size={15} className="shrink-0 text-accent" /><span className="flex-1 truncate">{a.name}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Install and Enterprise: the end of every team, industry and sector page. */
export function Cta({ a }: { a: Audience }) {
  return (
    <section className="mt-14 grid gap-4 md:grid-cols-2">
      <div className="rounded-xl border border-line bg-panel p-5">
        <h2 className="text-lg font-semibold tracking-tight text-fg">Install Devvy for your {a.kind === 'team' ? 'team' : 'organisation'}</h2>
        <p className="mt-1.5 text-sm leading-6 text-fg-muted">Free to use, no sign-up. The desktop app and the VS Code extension keep every file on your computer; the web app needs nothing installed.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href="/download/" className="btn-primary h-9 px-4 py-0 text-sm"><Download size={15} />Download</a>
          <a href={SITE.appUrl} className="btn-ghost h-9 px-4 py-0 text-sm">Open the web app<ArrowRight size={14} /></a>
        </div>
      </div>
      <div className="rounded-xl border border-line bg-panel p-5">
        <h2 className="text-lg font-semibold tracking-tight text-fg">Rolling it out to a whole company?</h2>
        <p className="mt-1.5 text-sm leading-6 text-fg-muted">Enterprise is in early access: the tools your {a.audience} are missing, built for you and shipped privately, plus SSO, self-hosting and a tool library with review.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href="/contact/?topic=enterprise" className="btn-primary h-9 px-4 py-0 text-sm">Talk to us<ArrowRight size={14} /></a>
          <a href="/enterprise/" className="btn-ghost h-9 px-4 py-0 text-sm">About Enterprise</a>
        </div>
      </div>
    </section>
  );
}

/** The privacy box: what stays on the computer, and what the web app sends for the heavy tools. */
export function PrivacyBox({ a }: { a: Audience }) {
  const privacy = privacyLine(a);
  return (
    <div className={`mt-6 flex max-w-3xl items-start gap-3 rounded-xl border p-4 ${a.sensitive ? 'border-accent/40 bg-accent/5' : 'border-line bg-panel'}`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">{a.sensitive ? <ShieldCheck size={16} /> : <Lock size={16} />}</span>
      <div>
        <div className="text-sm font-semibold text-fg">{privacy.title}</div>
        <p className="mt-0.5 text-xs leading-5 text-fg-muted">{privacy.body} In the web app most tools run in your browser tab; the heavy ones (OCR, Office to PDF, media) use our server and do not keep the file.</p>
      </div>
    </div>
  );
}

/** /teams/<id>/ and /industries/<id>/. */
export function AudiencePage({ a }: { a: Audience }) {
  const I = audienceIcon(a.icon);
  const kind = KIND[a.kind];
  const real = a.jobs.filter((j) => !j.planned);
  const planned = a.jobs.filter((j) => j.planned);
  const summary = TOOLS.audiences.find((x) => x.kind === a.kind && x.id === a.id);
  const keep = (tool: string) => inAudience(tool, a);
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], [kind.plural, hubPath(a.kind)], [a.name, undefined]]} />
      <div className="mt-6 flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><I size={24} /></span>
        <div>
          <div className="eyebrow font-mono">{'// '}devvy for {a.kind === 'team' ? 'teams' : 'your sector'}</div>
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Devvy for {a.name}</h1>
        </div>
      </div>
      <p className="mt-5 max-w-3xl text-lg leading-8 text-fg">{a.pain}</p>
      <p className="mt-2 max-w-3xl text-base leading-7 text-fg-muted">
        Devvy gives {a.audience} private tools for the jobs below{summary ? `, and ${summary.screens} screens in all` : ''}: in your browser, as a desktop app and in VS Code. No signup.
      </p>

      <PrivacyBox a={a} />

      <h2 className="mt-12 text-xl font-semibold tracking-tight text-fg">Jobs to be done</h2>
      <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {real.map((j) => <JobCard key={j.outcome} job={j} />)}
        {planned.map((j) => <JobCard key={j.outcome} job={j} />)}
      </ul>

      <Cta a={a} />
      <TeamsWaitlist where={`${a.kind}:${a.id}`} team={a.kind === 'team' ? a.id : ''} industry={a.kind === 'industry' ? a.id : ''} className="mt-6" />

      {a.groups?.length ? (
        <>
          <h2 className="mt-14 text-xl font-semibold tracking-tight text-fg">Every tool for {a.audience}, by specialty</h2>
          {a.groups.map((g) => (
            <section key={g.id} id={g.id} className="scroll-mt-16">
              <h3 className="mt-10 text-lg font-semibold tracking-tight text-fg">{g.name}</h3>
              <Tray keep={(tool) => functionsOf(tool).includes(g.id)} />
            </section>
          ))}
        </>
      ) : (
        <>
          <h2 className="mt-14 text-xl font-semibold tracking-tight text-fg">Every tool for {a.audience}</h2>
          <Tray keep={keep} />
        </>
      )}

      <AudienceLinks title={`Other ${kind.plural.toLowerCase()}`} href={hubPath(a.kind)} list={a.kind === 'team' ? TEAMS : SECTOR_LIST} current={a.id} />
      <AudienceLinks title={kind.other === 'team' ? 'By team' : 'By sector'} href={hubPath(kind.other)} list={kind.other === 'team' ? TEAMS : SECTOR_LIST} />
    </Layout>
  );
}

/** A card per team or industry: its pain, first jobs and the way to its page. */
export function AudienceCard({ a, name = a.name, icon = a.icon, line = a.pain, note }: { a: Audience; name?: string; icon?: string; line?: string; note?: string }) {
  const I = audienceIcon(icon);
  const real = a.jobs.filter((j) => !j.planned);
  return (
    <a href={audiencePath(a)} className="group flex h-full flex-col rounded-xl border border-line bg-panel p-5 transition-colors hover:border-accent/50">
      <span className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={18} /></span>
        <span className="text-base font-semibold tracking-tight text-fg group-hover:text-accent">{name}</span>
      </span>
      <span className="mt-3 text-sm leading-6 text-fg-muted">{line}</span>
      <ul className="mt-3 space-y-1 text-xs text-fg-subtle">
        {real.slice(0, 3).map((j) => <li key={j.outcome} className="flex gap-1.5"><span className="text-accent">✓</span>{j.outcome}</li>)}
      </ul>
      <span className="mt-auto pt-4 text-xs font-medium text-accent">{note ?? `${real.length} jobs, every tool for ${a.audience}`} →</span>
    </a>
  );
}

/** /teams/: a card per team with its pain and first jobs. */
export function TeamsHub({ list }: { list: Audience[] }) {
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Teams', undefined]]} />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">The tool platform for every team</h1>
      <p className="mt-5 max-w-3xl text-base leading-7 text-fg-muted">
        Engineering, marketing, HR, finance, legal and the rest of the company: the jobs each team does every week, and the Devvy tools that do them on your own computer.
        {' '}Every built-in tool is free, and <a href="/tools/" className="text-accent hover:underline">all {TOOLS.total} of them</a> are one search away.
      </p>
      <TeamsWaitlist where="team-hub" className="mt-5" />
      <ul className="mt-10 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.map((a) => <li key={a.id}><AudienceCard a={a} /></li>)}
      </ul>
      <AudienceLinks title="By sector" href={hubPath('industry')} list={SECTOR_LIST} />
    </Layout>
  );
}
