import type { ReactNode } from 'react';
import { ArrowRight, BadgeCheck, CloudOff, Download, FileArchive, FileDown, FolderGit2, Globe, HardDrive, KeyRound, Layers, Monitor, Package, Plug, Puzzle, QrCode, Send, ShieldCheck, Terminal, UserX } from 'lucide-react';
import { EXTENSION_LICENSE, OPEN_SOURCE_EXTENSIONS, SITE } from '../config';
import { TOOLS, TOOLS_COUNT, categoryTools } from '../data/tools';
import { Hero } from './Hero';
import { SectorGrid } from './Solutions';
import { AiHomeSection } from './AiEditor';
import { FeatureRow, featureById } from './Features';
import { FaqList, HOME_FAQ } from './Faq';
import { Band, SectionHead, Window } from './ui';

/** The home page's small card: an icon, a title, a line and where to read more. */
function Card({ icon: I, title, body, href, link, soon }: { icon: typeof Globe; title: string; body: ReactNode; href?: string; link?: string; soon?: boolean }) {
  return (
    <li className="card flex flex-col p-5">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
      <h3 className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">{title}{soon && <span className="rounded-full bg-hover px-2 py-0.5 text-2xs font-semibold text-fg-subtle">Coming soon</span>}</h3>
      <p className="mt-1 flex-1 text-[13px] leading-5 text-fg-muted">{body}</p>
      {href && <a href={href} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">{link}<ArrowRight size={13} /></a>}
    </li>
  );
}

const GUIDE = `${SITE.github}/blob/main/docs/guide`;

/** A request file as the app writes it (docs/guide/git-collections.md). */
const REQUEST_YAML = `name: Create user
method: POST
url: '{{baseUrl}}/users'
auth:
  type: bearer
  token: '{{token}}'
body:
  type: json
  content: |
    { "name": "{{name}}" }
tests:
  - type: status
    expected: '201'`;

/** 1. For people leaving Postman, Insomnia or Bruno: what they need to know before they switch. */
function ApiClient() {
  return (
    <Band id="api" inner="py-14 sm:py-16">
      <FeatureRow f={featureById('api')} compact extra={<a href="/compare/" className="mt-2 flex items-center gap-1 text-sm font-medium text-accent hover:underline">Compare with Postman, Insomnia and Bruno<ArrowRight size={14} /></a>} />
      <div className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-[7fr_5fr]">
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card icon={FileDown} title="Bring your collections" body="Import Postman collections and environments, Insomnia exports, OpenAPI, HAR or curl. From Bruno, export to Postman or OpenAPI first. Export back when you like." />
          <Card icon={FolderGit2} title="Collections in Git, in plain YAML" body="Link a folder and each request is one readable file. Review changes in a pull request; secret values are never written." href={`${GUIDE}/git-collections.md`} link="How the folder works" />
          <Card icon={Terminal} title="A command line for CI" body="The devvy command runs the same folder with its checks and scripts, and writes JUnit, JSON or HTML reports. For now you build it from the repository." href={`${GUIDE}/cli.md`} link="The devvy command" />
          <Card icon={HardDrive} title="Local-first, no account" body="Requests, history and variables stay in the app on your computer. There is nothing to sign up for." href="#privacy" link="What stays where" />
        </ul>
        <Window title="devvy/users/create-user.yaml">
          <pre className="overflow-x-auto p-4 font-mono text-[12px] leading-[22px] text-fg-muted">{REQUEST_YAML}</pre>
        </Window>
      </div>
    </Band>
  );
}

/** Bulk (studio/src/core/bulk.ts): each example opens its tool in the app, straight in Bulk. */
const BULK = [
  { icon: QrCode, slug: 'qr-generator', title: 'Generate QR codes from a spreadsheet', body: 'One code per row, as PNG or SVG, each file named from your columns ({name}-{id}.png), in one ZIP.' },
  { icon: BadgeCheck, slug: 'gstin-validator', title: 'Validate 10,000 GSTINs', body: 'Or IBANs, PANs, emails and phone numbers: the result and the reason come back as new columns of the same sheet.' },
  { icon: FileArchive, slug: 'pdf-compress', title: 'Compress 200 PDFs', body: 'Add a folder of PDFs, photos or Word files and run the tool on each one, with a summary of what happened to every file.' },
];

/** 2. The tool layer: every category, and the same tools run on a whole sheet or folder. */
function ToolLayer() {
  return (
    <Band id="tools" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="The tools around it" title={`${TOOLS_COUNT} tools for everything around the request`} center className="max-w-3xl">
        Decode the token, clean the CSV, fill the PDF, check the certificate. The same search, tabs and variables as the API client, and all of it free.
      </SectionHead>
      <ul className="mx-auto mt-8 flex max-w-5xl flex-wrap justify-center gap-1.5">
        {TOOLS.categories.filter((c) => c.count > 1).map((c) => (
          <li key={c.id}><a href={`/tools/category/${c.id}/`} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-panel px-3 text-xs text-fg-muted hover:border-accent/50 hover:text-fg">{categoryTools(c.id)}<span className="font-mono text-[10px] text-fg-subtle">{c.count}</span></a></li>
        ))}
      </ul>
      <h3 className="mt-10 text-center text-base font-semibold text-fg">One row or ten thousand: the same tool</h3>
      <p className="mx-auto mt-1 max-w-2xl text-center text-sm leading-6 text-fg-muted">Tools marked Bulk take a spreadsheet, a pasted list or a folder of files, and give you back the sheet with new columns or a ZIP.</p>
      <ul className="mx-auto mt-6 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
        {BULK.map(({ icon: I, slug, title, body }) => (
          <li key={slug}>
            <a href={`${SITE.appUrl}/?tool=${slug}&bulk=1`} className="card group flex h-full flex-col p-5 hover:border-accent/50">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
              <div className="mt-3 text-sm font-semibold text-fg group-hover:text-accent">{title}</div>
              <p className="mt-1 flex-1 text-[13px] leading-5 text-fg-muted">{body}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent"><Layers size={13} />Open in bulk<ArrowRight size={13} /></span>
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
        <a href="/tools/" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Every tool<ArrowRight size={14} /></a>
        <a href="/tools/?q=bulk" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Tools that run in bulk<ArrowRight size={14} /></a>
        <a href="/features/#sheetvue" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">The big ones: spreadsheets, PDF Studio, Office<ArrowRight size={14} /></a>
      </p>
    </Band>
  );
}

/** 3. The sectors, each a way to its page (data/sectors.ts). */
function Sectors() {
  return (
    <Band id="sectors" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="By sector" title="Built for your sector" center className="max-w-3xl">
        The same app, seen from your work: the jobs your sector does every week, the free tools that do them, and the plugins made for it.
      </SectionHead>
      <SectorGrid />
    </Band>
  );
}

/** 4. The marketplace: community plugins today, sector packs later (not on sale: no price, no way to buy). */
function MarketplaceBand() {
  return (
    <Band id="marketplace" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Marketplace" title="Add the tools your work needs" center className="max-w-3xl">
        A plugin adds tools to Devvy, and they work like the built-in ones. Before you install one, the app tells you in plain words what it can do.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
        <Card icon={Plug} title="Community plugins, free" body="Published by their authors from their own GitHub repositories, reviewed by pull request, in a signed list the app checks." href="/marketplace/" link="Browse the marketplace" />
        <Card icon={Package} title="Sector packs" soon body="Deeper tools for one sector, made by Devvy. Not on sale yet. What is free today stays free." href="/marketplace/#packs" link="About sector packs" />
        <Card icon={Send} title="Publish your own" body="Add a small manifest to your repository and open a pull request. No account and no fee." href="/marketplace/publish/" link="How to publish" />
      </ul>
    </Band>
  );
}

/** 5. What you build yourself: your own tools and workflows. The AI section follows. */
function Yours() {
  return (
    <Band id="yours" inner="py-14 sm:py-16">
      <div className="space-y-16">
        {['own-tools', 'workflows'].map((id, i) => <article key={id}><FeatureRow f={featureById(id)} flip={i % 2 === 1} compact /></article>)}
      </div>
    </Band>
  );
}

/** 6. Privacy is a reason to pick Devvy, so it is said plainly, with the one exception spelled out. */
const PRIVACY = [
  { icon: ShieldCheck, title: 'Processed on your computer', body: 'The desktop app and the editor extension do all their work on your own machine: files, requests, conversions and workflows.' },
  { icon: CloudOff, title: 'Nothing kept on our servers', body: 'No cloud copy of your files, collections, variables or workflows. Your saved work lives in a local database on your computer.' },
  { icon: KeyRound, title: 'Secrets stay put', body: 'API keys and passwords are used where you are and never sent to Devvy. In the desktop app and the editor, cloud sign-ins and secret variables are stored encrypted on your computer.' },
  { icon: UserX, title: 'No account, no tracking of your work', body: 'No signup. We count page visits without cookies; we never see what you paste, open or run.' },
];

function Privacy() {
  return (
    <Band id="privacy" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Private by design" title="Built so your data has nowhere to go" center className="max-w-3xl">
        Your teams’ tools see contracts, payslips, patient forms, customer files and API keys. With Devvy, none of it has to leave your computer.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PRIVACY.map(({ icon: I, title, body }) => (
          <li key={title} className="card p-5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
            <div className="mt-3 text-sm font-semibold text-fg">{title}</div>
            <p className="mt-1 text-[13px] leading-5 text-fg-muted">{body}</p>
          </li>
        ))}
      </ul>
      <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-fg-subtle">
        In the web app, most tools run inside your browser tab. The heavy ones (PDF, Office, media, OCR) send the file to our server
        to be processed and do not keep it. To keep every file on your computer, use the <a href="/download/" className="text-accent hover:underline">desktop app or the extension</a>.
      </p>
    </Band>
  );
}

/** 7. Where to get it, and that it is free. */
const PLATFORMS: { icon: typeof Globe; title: string; body: string; detail: string; cta: ReactNode }[] = [
  {
    icon: Monitor, title: 'Desktop app', body: 'The full product: the API client with no CORS limits, collection folders for Git, every tool, workflows and schedules, and the MCP server. Works offline, heavy tools included.',
    detail: 'Windows and Linux; macOS coming soon',
    cta: <a href="/download/" className="btn-primary h-9 py-0 text-sm"><Download size={14} />Download</a>,
  },
  {
    icon: Globe, title: 'Web app', body: 'Open it in any browser. Nothing to install, no account, and browser tools never upload your files.',
    detail: 'Chrome, Edge, Firefox and Safari',
    cta: <a href={SITE.appUrl} className="btn-ghost h-9 py-0 text-sm">Open the app<ArrowRight size={14} /></a>,
  },
  {
    icon: Puzzle, title: 'VS Code extensions', body: 'Devvy Studio runs the tools on your selection and opens spreadsheets, PDFs and Office files; Dmeter load-tests your APIs on k6.',
    detail: `${EXTENSION_LICENSE} · VS Code, Cursor, Windsurf, VSCodium`,
    cta: (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        {OPEN_SOURCE_EXTENSIONS.map((e) => (
          <a key={e.id} href={e.marketplace} data-track="download" data-platform={`vscode-marketplace:${e.id}`} className="font-medium text-accent hover:underline">{e.short}</a>
        ))}
        <a href="/download/#extensions" className="text-fg-muted hover:text-fg hover:underline">Open VSX and source</a>
      </span>
    ),
  },
];

function Everywhere() {
  return (
    <Band id="download" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Download" title="Free on your desktop, in your browser and in your editor" center className="max-w-3xl">
        Every built-in tool, automation, the Tool Builder and the MCP server are free, with no sign-up. Need a tool we don’t have? <a href="/request/" className="text-accent hover:underline">Ask, and we build it free</a>.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
        {PLATFORMS.map((p) => (
          <li key={p.title} className="card flex flex-col p-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><p.icon size={19} /></span>
            <h3 className="mt-4 text-lg font-semibold text-fg">{p.title}</h3>
            <div className="mt-0.5 font-mono text-2xs text-fg-subtle">{p.detail}</div>
            <p className="mt-3 flex-1 text-sm leading-6 text-fg-muted">{p.body}</p>
            <div className="mt-5">{p.cta}</div>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center text-sm text-fg-muted">Rolling it out to a company? <a href="/enterprise/" className="font-medium text-accent hover:underline">Enterprise is in early access</a>, on request.</p>
    </Band>
  );
}

function HomeFaq() {
  return (
    <Band inner="py-14 sm:py-16">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
        <div>
          <SectionHead as="h2" eyebrow="FAQ" title="Questions">
            The ones we hear most. More about Enterprise and the extension on the FAQ page.
          </SectionHead>
          <a href="/faq/" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">All questions<ArrowRight size={14} /></a>
        </div>
        <FaqList items={HOME_FAQ} idPrefix="home-faq" />
      </div>
    </Band>
  );
}

/**
 * The home page, as one story: an API client you can move to, the tools around it, your sector, the marketplace, what
 * you add yourself (tools, workflows, AI), privacy, the common questions and the download.
 */
export function Home() {
  return (
    <>
      <Hero />
      <ApiClient />
      <ToolLayer />
      <Sectors />
      <MarketplaceBand />
      <Yours />
      <AiHomeSection />
      <Privacy />
      <HomeFaq />
      <Everywhere />
    </>
  );
}
