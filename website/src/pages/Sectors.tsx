/**
 * /sectors/ and /sectors/<id>/: one page per sector (studio/src/core/sectors.ts, src/data/sectors.ts). It is the
 * only page for its sector: the team or industry page of the same id redirects here, and what it said (the pain,
 * the jobs, the privacy line, every tool) is on this page, with the community plugins that name the sector and its
 * sector pack if one is announced. Static pages (scripts/prerender.mjs), server-only like the rest of src/pages.
 */
import { ArrowRight, Download, Package, icons } from 'lucide-react';
import { SITE } from '../config';
import { TeamsWaitlist } from '../components/TeamsWaitlist';
import { SECTORS, type Sector } from '../data/sectors';
import { TEAMS, TOOLS_COUNT, audiencePath } from '../data/tools';
import { AudienceCard, AudienceLinks, Cta, JobCard, PrivacyBox, SECTOR_LIST } from './Audience';
import { Breadcrumbs, Layout } from './Layout';
import { Tray } from './Listing';
import { H2, PluginCard, PluginIcon, packOf, pluginsOf, sectorRequest, type Plugin } from './Marketplace';
import { AUDIENCES, audienceById, inAudience } from './model';

/** Neighbours a visitor may have meant: another page, for other people, with a name close to the sector's. */
const NEAR: Record<string, { kind: 'team' | 'industry'; id: string; text: string }> = {
  finance: { kind: 'industry', id: 'banking-finance', text: 'A bank, lender or financial firm?' },
  'legal-services': { kind: 'team', id: 'legal', text: 'An in-house legal or compliance team?' },
  logistics: { kind: 'team', id: 'operations', text: 'An operations or supply chain team?' },
};

/** A sector pack that is announced and not on sale: what it will hold. No price and no way to buy. */
function Pack({ p }: { p: Plugin }) {
  return (
    <div className="mt-5 rounded-xl border border-dashed border-line-strong bg-panel p-5">
      <div className="flex items-start gap-4">
        <PluginIcon p={p} size={48} />
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight text-fg">{p.name}<span className="rounded-full bg-hover px-2 py-0.5 text-2xs font-semibold text-fg-subtle">Coming soon</span></h3>
          <p className="mt-0.5 text-xs text-fg-subtle">Sector pack by Devvy · not on sale yet</p>
        </div>
      </div>
      <p className="mt-4 text-sm leading-6 text-fg-muted">{p.summary}</p>
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-panel">
        {p.tools.map((t) => (
          <li key={t.id} className="px-4 py-3">
            <span className="block text-sm font-medium text-fg">{t.name}</span>
            {t.description && <span className="block text-sm leading-6 text-fg-muted">{t.description}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs leading-5 text-fg-subtle">A pack is new work: nothing that is free in Devvy moves into it. Its tools run on your own device and need no network.</p>
      <a href={`/request/?tool=${encodeURIComponent(`${p.name}: I am interested`)}`} className="btn-ghost mt-4 px-5">Tell us you’re interested<ArrowRight size={16} aria-hidden /></a>
    </div>
  );
}

export function SectorPage({ s }: { s: Sector }) {
  const I = (icons as Record<string, typeof Package>)[s.icon] ?? Package;
  const a = audienceById(s.kind, s.id);
  if (!a) throw new Error(`sectors: ${s.id} has no ${s.kind} of the same id in audiences.json`);
  const jobs = a.jobs.filter((j) => !j.planned);
  const planned = a.jobs.filter((j) => j.planned);
  const packs = packOf(s);
  const plugins = pluginsOf(s);
  const near = NEAR[s.id];
  const nearTo = near && audienceById(near.kind, near.id);
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Sectors', '/sectors/'], [s.name, undefined]]} />
      <div className="mt-6 flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><I size={24} /></span>
        <div>
          <div className="eyebrow font-mono">{'// '}built for your sector</div>
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Devvy for {s.name}</h1>
        </div>
      </div>
      <p className="mt-5 max-w-3xl text-lg leading-8 text-fg">{s.description} {a.pain}</p>
      <p className="mt-2 max-w-3xl text-base leading-7 text-fg-muted">
        {jobs.length} jobs you can do today with free built-in tools{plugins.length > 0 && `, ${plugins.length} free community ${plugins.length === 1 ? 'plugin' : 'plugins'}`}{packs.length > 0 && `, and the ${packs.map((p) => p.name).join(' and ')} coming soon`}.
        {near && nearTo && <> {near.text} <a href={audiencePath(nearTo)} className="font-medium text-accent hover:underline">See {nearTo.name}</a>.</>}
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <a href="/download/" className="btn-primary px-5 py-3 text-base"><Download size={16} aria-hidden />Download the desktop app</a>
        <a href={SITE.appUrl} className="btn-ghost px-5 py-3 text-base">Open in the browser<ArrowRight size={16} aria-hidden /></a>
      </div>
      <PrivacyBox a={a} />

      <section>
        <H2 id="built-in">Built in and free</H2>
        <ul className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[...jobs, ...planned].map((j) => <JobCard key={j.outcome} job={j} />)}
        </ul>
        <p className="mt-4 text-sm leading-6 text-fg-muted">Missing a tool for {s.name}? <a href={sectorRequest(s)} className="font-medium text-accent hover:underline">Ask, and it goes into the public queue</a>.</p>
      </section>

      <section>
        <H2 id="plugins">Community plugins</H2>
        {plugins.length > 0
          ? <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{plugins.map((p) => <li key={p.id}><PluginCard p={p} /></li>)}</ul>
          : <p className="mt-4 max-w-3xl text-sm leading-6 text-fg-muted">No community plugin names this sector yet.</p>}
        <p className="mt-4 text-sm leading-6 text-fg-muted">
          Free, published by their authors from GitHub and installed inside the app. <a href="/marketplace/" className="font-medium text-accent hover:underline">See the whole marketplace</a>, or, if you made a tool for {s.name}, <a href="/marketplace/publish/" className="font-medium text-accent hover:underline">publish it as a plugin</a>.
        </p>
      </section>

      <section>
        <H2 id="pack">Sector pack</H2>
        {packs.map((p) => <Pack key={p.id} p={p} />)}
        {!packs.length && (
          <p className="mt-4 max-w-3xl text-sm leading-6 text-fg-muted">
            There is no pack for {s.name} yet. A pack is a set of deeper tools for one sector, made by Devvy; packs are coming soon and none is on sale. The built-in tools and community plugins above are free and stay free.{' '}
            <a href={sectorRequest(s)} className="font-medium text-accent hover:underline">Tell us what a {s.name} pack should hold</a>.
          </p>
        )}
      </section>

      <Cta a={a} />
      <TeamsWaitlist where={`${a.kind}:${a.id}`} team={a.kind === 'team' ? a.id : ''} industry={a.kind === 'industry' ? a.id : ''} className="mt-6" />

      <h2 id="tools" className="mt-14 text-xl font-semibold tracking-tight text-fg">Every built-in tool for {a.audience}</h2>
      <Tray keep={(tool) => inAudience(tool, a)} />

      <AudienceLinks title="Other sectors" href="/sectors/" list={SECTOR_LIST} current={s.id} />
      <AudienceLinks title="By team" href="/teams/" list={TEAMS} />
    </Layout>
  );
}

/** /sectors/: the sectors, then the industries that have a page but no sector of their own. */
export function SectorsHub() {
  const others = AUDIENCES.filter((a) => a.kind === 'industry' && !SECTORS.some((s) => s.kind === a.kind && s.id === a.id));
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Sectors', undefined]]} />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Built for your sector</h1>
      <p className="mt-5 max-w-3xl text-base leading-7 text-fg-muted">
        One desktop app, {TOOLS_COUNT} built-in tools, and a page for each sector: the jobs it does every week, the free tools that do them on your own computer, and the community plugins made for it. Deeper sector packs are coming soon.
      </p>
      <TeamsWaitlist where="industry-hub" className="mt-5" />
      <ul className="mt-10 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {SECTORS.map((s) => {
          const a = audienceById(s.kind, s.id)!;
          const pack = packOf(s)[0], n = pluginsOf(s).length;
          const has = [`${a.jobs.filter((j) => !j.planned).length} jobs`, n && `${n} community ${n === 1 ? 'plugin' : 'plugins'}`, pack && 'a pack coming soon'].filter(Boolean).join(', ');
          return <li key={s.id}><AudienceCard a={a} name={s.name} icon={s.icon} line={s.description} note={has} /></li>;
        })}
      </ul>
      <h2 className="mt-14 text-xl font-semibold tracking-tight text-fg">Also at work in</h2>
      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {others.map((a) => <li key={a.id}><AudienceCard a={a} /></li>)}
      </ul>
      <AudienceLinks title="By team" href="/teams/" list={TEAMS} />
    </Layout>
  );
}
