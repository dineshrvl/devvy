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
import { Breadcrumbs, Layout } from './Layout';

export interface Plugin {
  id: string; name: string; summary: string; description: string; version: string; released: string;
  publisher: { name: string; github: string; url?: string }; license: string; categories: string[]; keywords: string[]; icon: string;
  links: { homepage?: string; repository?: string; issues?: string };
  tools: { id: string; name: string; kind: string; description: string }[];
  skills: { id: string; name: string; description: string }[];
  package: { sha256: string; size: number }; versions: string[]; firstParty: boolean;
  can: { level: string; text: string; detail: string }[];
}
export const PLUGINS = (DATA as unknown as { plugins: Plugin[] }).plugins;
export const pluginPath = (p: Pick<Plugin, 'id'>) => `/marketplace/${p.id}/`;
export const MARKETPLACE_APP_LINK = `${SITE.appUrl}/?tool=marketplace`;
export const PUBLISH_GUIDE = `${SITE.github}/blob/main/docs/guide/publish-a-plugin.md`;
const SECURITY_DOC = `${SITE.github}/blob/main/docs/design/marketplace-security.md`;
const catName = (id: string) => TOOLS.categories.find((c) => c.id === id)?.name ?? id;
const KIND: Record<string, string> = { script: 'Script', http: 'HTTP service', webapp: 'Web app' };

function PluginIcon({ p, size = 40 }: { p: Plugin; size?: number }) {
  const I = (icons as Record<string, typeof Package>)[p.icon] ?? Package;
  return <span className="flex shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-fg-muted" style={{ width: size, height: size }}><I size={Math.round(size * 0.5)} strokeWidth={1.7} /></span>;
}
const H2 = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="mt-12 text-xl font-semibold tracking-tight text-fg">{children}</h2>;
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

export function MarketplaceIndex() {
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Marketplace', undefined]]} />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Marketplace</h1>
      <p className="mt-3 max-w-2xl text-base leading-7 text-fg-muted">
        Plugins add tools to Devvy Studio. Anyone can publish one from their own GitHub repository, and every plugin here is free.
        Install them inside the app; an installed plugin’s tools work like the built-in ones.
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <a href={MARKETPLACE_APP_LINK} className="btn-primary px-5 py-3 text-base">Open the Marketplace in the app<ArrowRight size={16} aria-hidden /></a>
        <a href="/marketplace/publish/" className="btn-ghost px-5 py-3 text-base">Publish a plugin</a>
      </div>

      <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PLUGINS.map((p) => (
          <li key={p.id}>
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
          </li>
        ))}
      </ul>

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
        <p className="mt-3 text-base leading-7 text-fg-muted">Bring your own tool to everyone who uses Devvy Studio. No account and no fee: a plugin lives in your GitHub repository and is listed by a pull request. Plugins are free for now; paid plugins come later.</p>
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
