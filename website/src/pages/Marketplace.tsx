/**
 * The marketplace on the website: /marketplace/ (every plugin), a page per plugin, and
 * /marketplace/publish/ (how to publish one). Static pages built from src/data/marketplace.json,
 * which scripts/marketplace.mjs writes from the registry in ../marketplace. Plugins are installed
 * in the app (its Marketplace screen), never from these pages.
 */
import type { ReactNode } from 'react';
import { ArrowRight, Check, Globe, Package, TriangleAlert, icons } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS } from '../data/tools';
import DATA from '../data/marketplace.json';
import { SECTORS, sectorPath, type Sector } from '../data/sectors';
import { Breadcrumbs, Layout } from './Layout';

export interface Plugin {
  id: string; name: string; summary: string; description: string; version: string; released: string;
  publisher: { name: string; github: string; url?: string }; license: string; categories: string[]; sectors: string[]; keywords: string[]; icon: string;
  pricing: { model: string; product?: string };
  links: { homepage?: string; repository?: string; issues?: string };
  tools: { id: string; name: string; kind: string; description: string }[];
  skills: { id: string; name: string; description: string }[];
  package: { sha256: string; size: number }; versions: string[]; firstParty: boolean;
  can: { level: string; text: string; detail: string }[];
}
export const PLUGINS = (DATA as unknown as { plugins: Plugin[] }).plugins;
/** Packs in ../private that the site does not mention yet. Remove an id to announce its pack. */
const UNANNOUNCED = new Set(['devvy/healthcare-pack']);
/** Sector packs: Devvy's own plugins for one sector, not on sale yet (none in the open-source build of the site). */
export const PACKS = ((DATA as unknown as { packs?: Plugin[] }).packs ?? []).filter((p) => !UNANNOUNCED.has(p.id));
export const sectorRequest = (s: Pick<Sector, 'name'>) => `/request/?tool=${encodeURIComponent(`${s.name}: `)}`;
export const packOf = (s: Pick<Sector, 'id'>) => PACKS.filter((p) => p.sectors.includes(s.id));
export const pluginsOf = (s: Pick<Sector, 'id'>) => PLUGINS.filter((p) => p.sectors.includes(s.id));
export const pluginPath = (p: Pick<Plugin, 'id'>) => `/marketplace/${p.id}/`;
export const MARKETPLACE_APP_LINK = `${SITE.appUrl}/?tool=marketplace`;
export const PUBLISH_GUIDE = `${SITE.github}/blob/main/docs/guide/publish-a-plugin.md`;
const SECURITY_DOC = `${SITE.github}/blob/main/docs/design/marketplace-security.md`;
const catName = (id: string) => TOOLS.categories.find((c) => c.id === id)?.name ?? id;
const KIND: Record<string, string> = { script: 'Script', http: 'HTTP service', webapp: 'Web app' };

export function PluginIcon({ p, size = 40 }: { p: Plugin; size?: number }) {
  const I = (icons as Record<string, typeof Package>)[p.icon] ?? Package;
  return <span className="flex shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-fg-muted" style={{ width: size, height: size }}><I size={Math.round(size * 0.5)} strokeWidth={1.7} /></span>;
}
export const H2 = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="mt-12 text-xl font-semibold tracking-tight text-fg">{children}</h2>;
const Code = ({ children }: { children: string }) => <pre className="mt-3 overflow-auto rounded-lg border border-line bg-panel p-4 font-mono text-xs leading-5 text-fg scroll-thin">{children}</pre>;

function Can({ p }: { p: Plugin }) {
  return (
    <ul className="mt-5 space-y-3">
      {p.can.map((c) => (
        <li key={c.text} className="flex gap-3 text-sm leading-6">
          <span className="mt-1 shrink-0">{c.level === 'ok' ? <Check size={16} className="text-accent" aria-hidden /> : c.level === 'warn' ? <TriangleAlert size={16} className="text-amber-500" aria-hidden /> : <Globe size={16} className="text-fg-muted" aria-hidden />}</span>
          <span><strong className="font-medium text-fg">{c.text}.</strong> <span className="text-fg-muted">{c.detail}</span></span>
        </li>
      ))}
    </ul>
  );
}

const lucide = (name: string) => (icons as Record<string, typeof Package>)[name] ?? Package;

/** A plugin's card, as listed on /marketplace/ and on a sector page. */
export function PluginCard({ p }: { p: Plugin }) {
  return (
    <a href={pluginPath(p)} className="flex h-full flex-col gap-3 rounded-xl border border-line bg-panel p-4 hover:border-line-strong">
      <span className="flex items-center gap-3">
        <PluginIcon p={p} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-fg">{p.name}</span>
          <span className="block truncate text-xs text-fg-subtle">by {p.publisher.name}</span>
        </span>
      </span>
      <span className="text-sm leading-6 text-fg-muted">{p.summary}</span>
      <span className="mt-auto text-xs text-fg-subtle">{p.tools.length} {p.tools.length === 1 ? 'tool' : 'tools'} · {p.categories.map(catName).join(', ')} · Free</span>
    </a>
  );
}

/** The sectors as chips. On /marketplace/ they filter the list in place (SECTOR_FILTER); elsewhere they are links. */
export function SectorChips({ current, filter = false }: { current?: string; filter?: boolean }) {
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs hover:border-line-strong ${on ? 'border-accent/50 bg-accent/10 text-fg' : 'border-line bg-panel text-fg-muted'}`;
  return (
    <ul className="flex flex-wrap gap-2" data-sector-chips={filter ? '' : undefined}>
      {filter && <li><a href="/marketplace/" data-sector="" className={chip(!current)}>All sectors</a></li>}
      {SECTORS.map((s) => {
        const I = lucide(s.icon);
        const n = pluginsOf(s).length + packOf(s).length;
        return (
          <li key={s.id}>
            <a href={sectorPath(s)} data-sector={filter ? s.id : undefined} aria-current={s.id === current ? 'page' : undefined} className={chip(s.id === current)}>
              <I size={13} className="text-accent" aria-hidden />{s.name}{n > 0 && <span className="font-mono text-[10px] text-fg-subtle">{n}</span>}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * /marketplace/ only (inline, under 1 kB): a sector chip shows that sector's plugins and its line
 * (pack, landing page, request) without leaving the page. Without scripts a chip is a plain link
 * to the sector's page. The choice is kept in the address (#sector=logistics).
 */
export const SECTOR_FILTER = `<script>(function(){
var chips=document.querySelectorAll('[data-sector-chips] a[data-sector]');if(!chips.length)return;
function show(id){
document.querySelectorAll('[data-sectors]').forEach(function(li){li.hidden=!!id&&(' '+li.getAttribute('data-sectors')+' ').indexOf(' '+id+' ')<0});
document.querySelectorAll('[data-sector-line]').forEach(function(el){el.hidden=el.getAttribute('data-sector-line')!==id});
chips.forEach(function(a){var on=a.getAttribute('data-sector')===id;a.classList.toggle('border-accent/50',on);a.classList.toggle('bg-accent/10',on);a.classList.toggle('text-fg',on);a.classList.toggle('border-line',!on);a.classList.toggle('bg-panel',!on);a.classList.toggle('text-fg-muted',!on)});
}
chips.forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var id=a.getAttribute('data-sector');history.replaceState(null,'',id?'#sector='+id:location.pathname+location.search);show(id)})});
var m=/^#sector=([a-z0-9-]+)$/.exec(location.hash);if(m)show(m[1]);
})();</script>`;

export function MarketplaceIndex() {
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Marketplace', undefined]]} />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Marketplace</h1>
      <p className="mt-3 max-w-2xl text-base leading-7 text-fg-muted">
        Plugins add tools to Devvy Studio. Anyone can publish one from their own GitHub repository, and every community plugin is free.
        Install them inside the app; an installed plugin’s tools work like the built-in ones.
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <a href={MARKETPLACE_APP_LINK} className="btn-primary px-5 py-3 text-base">Open the Marketplace in the app<ArrowRight size={16} aria-hidden /></a>
        <a href="/marketplace/publish/" className="btn-ghost px-5 py-3 text-base">Publish a plugin</a>
      </div>

      <h2 className="mt-10 text-sm font-semibold text-fg">By sector</h2>
      <div className="mt-3"><SectorChips filter /></div>
      {SECTORS.map((s) => {
        const packs = packOf(s);
        return (
          <p key={s.id} data-sector-line={s.id} hidden className="mt-4 rounded-xl border border-line bg-panel px-4 py-3 text-sm leading-6 text-fg-muted">
            <strong className="font-medium text-fg">{s.name}.</strong> {s.description}{' '}
            {packs.map((p) => <span key={p.id}>Sector pack, coming soon: <a href={`${sectorPath(s)}#pack`} className="font-medium text-accent hover:underline">{p.name}</a>. </span>)}
            <a href={sectorPath(s)} className="font-medium text-accent hover:underline">Everything for {s.name}</a>
            {' · '}<a href={sectorRequest(s)} className="font-medium text-accent hover:underline">Request a tool for this sector</a>
          </p>
        );
      })}

      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PLUGINS.map((p) => <li key={p.id} data-sectors={p.sectors.join(' ')}><PluginCard p={p} /></li>)}
      </ul>

      <H2 id="packs">Sector packs</H2>
      <p className="mt-4 max-w-3xl text-sm leading-6 text-fg-muted">
        A sector pack is a set of deeper tools for one sector, made by Devvy. Packs are coming soon and are not on sale yet. What is free in Devvy today stays free.{' '}
        {PACKS.length > 0 && <>First: {PACKS.map((p, i) => <span key={p.id}>{i > 0 && ', '}<a href={`${sectorPath({ id: p.sectors[0] })}#pack`} className="font-medium text-accent hover:underline">{p.name}</a></span>)}. </>}
        <a href="/sectors/" className="font-medium text-accent hover:underline">All sectors</a>
      </p>

      <H2 id="safety">What is checked before a plugin is installed</H2>
      <ul className="mt-5 list-disc space-y-2 pl-5 text-sm leading-6 text-fg-muted marker:text-fg-subtle">
        <li>Every plugin is added by a public pull request, and its whole package is in the repository for anyone to read.</li>
        <li>The list of plugins is signed by Devvy. The app checks the signature, then checks each plugin file against the size and SHA-256 the signed list records.</li>
        <li>A plugin says what it can do (which hosts it sends data to, whether it can use secret variables or talk to a program on your computer), and the app shows that in plain words before you install. Scripts run in a sandbox and can reach only the hosts the plugin declared.</li>
        <li>Updates are never installed by themselves, and a plugin taken out of the marketplace is turned off in the app at its next check.</li>
      </ul>
      <p className="mt-4 text-sm"><a href={SECURITY_DOC} className="font-medium text-accent hover:underline">The full security notes, including what is not covered</a></p>
    </Layout>
  );
}

export function PluginPage({ p }: { p: Plugin }) {
  const links = ([['repository', 'Source code'], ['homepage', 'Home page'], ['issues', 'Report a problem']] as const).filter(([k]) => p.links[k]);
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Marketplace', '/marketplace/'], [p.name, undefined]]} />
      <article className="mx-auto max-w-3xl">
        <div className="mt-6 flex items-start gap-4">
          <PluginIcon p={p} size={52} />
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight text-fg">{p.name}</h1>
            <p className="mt-1 text-sm text-fg-subtle">Plugin for Devvy Studio by {p.publisher.name} · version {p.version} · Free</p>
          </div>
        </div>
        <p className="mt-5 text-lg leading-8 text-fg-muted">{p.summary}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <a href={MARKETPLACE_APP_LINK} className="btn-primary px-5 py-3 text-base">Install in the app<ArrowRight size={16} aria-hidden /></a>
          {p.links.repository && <a href={p.links.repository} className="btn-ghost px-5 py-3 text-base">Source code</a>}
        </div>
        <p className="mt-3 text-xs text-fg-subtle">Open the Marketplace in Devvy Studio (web, desktop or VS Code), find “{p.name}” and choose Install.</p>

        {p.description && (
          <section>
            <H2 id="about">About</H2>
            <div className="mt-5 space-y-4 text-sm leading-7 text-fg-muted">{p.description.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}</div>
          </section>
        )}

        <section>
          <H2 id="tools">{p.tools.length === 1 ? 'The tool it adds' : `The ${p.tools.length} tools it adds`}</H2>
          <ul className="mt-5 divide-y divide-line rounded-xl border border-line">
            {p.tools.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-4 px-4 py-3">
                <span><span className="block text-sm font-medium text-fg">{t.name}</span>{t.description && <span className="block text-sm leading-6 text-fg-muted">{t.description}</span>}</span>
                <span className="shrink-0 rounded border border-line px-1.5 py-0.5 text-2xs uppercase tracking-wide text-fg-subtle">{KIND[t.kind] ?? t.kind}</span>
              </li>
            ))}
          </ul>
          {p.skills.length > 0 && <p className="mt-3 text-sm text-fg-muted">Also lists {p.skills.length} {p.skills.length === 1 ? 'skill' : 'skills'} for AI assistants ({p.skills.map((s) => s.name).join(', ')}). Skills are coming soon: the app does not install them yet.</p>}
        </section>

        <section>
          <H2 id="can-do">What it can do on your device</H2>
          <Can p={p} />
        </section>

        <section>
          <H2 id="details">Details</H2>
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-fg-subtle">Id</dt><dd className="font-mono text-fg-muted">{p.id}</dd>
            <dt className="text-fg-subtle">Version</dt><dd className="text-fg-muted">{p.version}, released {p.released}</dd>
            <dt className="text-fg-subtle">Publisher</dt><dd className="text-fg-muted">{p.publisher.name} (<a href={`https://github.com/${p.publisher.github}`} className="text-accent hover:underline">github.com/{p.publisher.github}</a>){p.firstParty ? ', kept in the Devvy repository' : ''}</dd>
            <dt className="text-fg-subtle">Licence</dt><dd className="text-fg-muted">{p.license}</dd>
            <dt className="text-fg-subtle">Categories</dt><dd className="text-fg-muted">{p.categories.map(catName).join(', ')}</dd>
            <dt className="text-fg-subtle">Price</dt><dd className="text-fg-muted">Free</dd>
            <dt className="text-fg-subtle">SHA-256</dt><dd className="break-all font-mono text-xs text-fg-muted">{p.package.sha256}</dd>
          </dl>
          {links.length > 0 && <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">{links.map(([k, label]) => <a key={k} href={p.links[k]} className="font-medium text-accent hover:underline">{label}</a>)}</p>}
        </section>

        <div className="mt-16 flex flex-col items-start justify-between gap-3 rounded-xl border border-line bg-panel px-5 py-4 text-sm text-fg-muted sm:flex-row sm:items-center">
          <span>Plugins are made by their publishers, not by Devvy. <strong className="text-fg">Made a tool of your own?</strong></span>
          <span className="flex shrink-0 gap-4 whitespace-nowrap">
            <a href="/marketplace/" className="font-medium text-accent hover:underline">All plugins</a>
            <a href="/marketplace/publish/" className="font-medium text-accent hover:underline">Publish a plugin</a>
          </span>
        </div>
      </article>
    </Layout>
  );
}

export function PublishPage() {
  const steps: [string, ReactNode][] = [
    ['Make a tool', <>Build it in the app’s Tool Builder (a script, a front for your HTTP service, or your web app) and export it, or write the <a href={`${SITE.github}/blob/main/docs/guide/custom-tools.md`} className="text-accent hover:underline">devvy-tool file</a> by hand.</>],
    ['Add devvy-plugin.json', <>In your own GitHub repository: who you are, what the plugin does, the tools it holds and what they may do (the hosts they call, secret variables, a web app). Start from the <a href={`${SITE.github}/tree/main/marketplace/template`} className="text-accent hover:underline">template</a>.</>],
    ['Check it and tag a release', <>Run the validator. It prints exactly what people will be told the plugin can do, and packs it into one file. Attach that file to a GitHub release.</>],
    ['Open a pull request', <>Add your entry to the registry in the Devvy repository. Checks run by themselves; a maintainer reads the plugin and merges. It is in the Marketplace at the next deploy.</>],
  ];
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Marketplace', '/marketplace/'], ['Publish a plugin', undefined]]} />
      <article className="mx-auto max-w-3xl">
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Publish a plugin</h1>
        <p className="mt-3 text-base leading-7 text-fg-muted">Bring your own tool to everyone who uses Devvy Studio. No account and no fee: a plugin lives in your GitHub repository and is listed by a pull request. Community plugins are free.</p>
        <ol className="mt-8 space-y-5">
          {steps.map(([title, body], i) => (
            <li key={title} className="flex gap-4">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-xs font-semibold text-accent" aria-hidden>{i + 1}</span>
              <span><span className="block text-sm font-semibold text-fg">{title}</span><span className="block text-sm leading-6 text-fg-muted">{body}</span></span>
            </li>
          ))}
        </ol>
        <H2 id="commands">The commands</H2>
        <Code>{`git clone ${SITE.github}.git && cd devvy
node marketplace/validate.mjs ../my-plugin            # check it
node marketplace/validate.mjs ../my-plugin --pack     # make my-plugin-1.0.0.devvyplugin for your release
node marketplace/validate.mjs ../my-plugin --register --repo you/my-plugin --tag v1.0.0   # write the registry entry`}</Code>
        <p className="mt-3 text-sm leading-6 text-fg-muted">The validator needs only Node.js 18 or newer: nothing to install.</p>
        <H2 id="rules">The rules, briefly</H2>
        <ul className="mt-5 list-disc space-y-2 pl-5 text-sm leading-6 text-fg-muted marker:text-fg-subtle">
          <li>The plugin id is <code className="font-mono text-xs">your-github-name/plugin-name</code>, and its release must be in a repository you own.</li>
          <li>Declare every host a tool calls. Scripts run in a sandbox and can reach only those hosts; an HTTP tool’s address has its host written out.</li>
          <li>A published version never changes: to change anything, publish a new version.</li>
          <li>An open-source licence, since the package is copied to and served from the marketplace.</li>
        </ul>
        <p className="mt-8 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <a href={PUBLISH_GUIDE} className="font-medium text-accent hover:underline">The full guide</a>
          <a href={SECURITY_DOC} className="font-medium text-accent hover:underline">Security notes</a>
          <a href="/marketplace/" className="font-medium text-accent hover:underline">All plugins</a>
        </p>
      </article>
    </Layout>
  );
}
