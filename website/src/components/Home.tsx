import type { ReactNode } from 'react';
import { ArrowRight, BadgeCheck, CloudOff, Download, FileArchive, FileCode2, Globe, KeyRound, Layers, Library, Monitor, Package, Plug, Puzzle, QrCode, ScrollText, Send, ShieldCheck, SlidersHorizontal, UserX, Users } from 'lucide-react';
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

/** 1. What Devvy replaces. The whole comparison, with the sources, is on /compare/. */
function Problem() {
  return (
    <Band id="why" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="The problem" title="Your business already runs on tools nobody controls" center className="max-w-3xl">
        A converter found in a search, a formatter in a browser tab, a script on someone’s laptop. Each solves one job, and together they are a risk.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
        <Card icon={Globe} title="Online tools" body="The data you paste goes to a server you know nothing about. In 2025 researchers downloaded more than 80,000 saved entries from two popular formatting sites, and found thousands of secrets in them." href="/compare/#evidence" link="What was found" />
        <Card icon={FileCode2} title="In-house scripts and apps" body="Scattered across laptops, shared drives and old servers. No common screen, no list of what exists, passwords inside the code, and nobody to ask once the author leaves." href="/compare/#table" link="Compare them" />
        <Card icon={Users} title="Software charged per user" body="Another subscription for each job, and a bill that grows with every person who joins, whether or not they open it." href="/enterprise/#licence" link="How Devvy is licensed" />
      </ul>
    </Band>
  );
}

/** Bulk (studio/src/core/bulk.ts): each example opens its tool in the app, straight in Bulk. */
const BULK = [
  { icon: QrCode, slug: 'qr-generator', title: 'Generate QR codes from a spreadsheet', body: 'One code per row, as PNG or SVG, each file named from your columns ({name}-{id}.png), in one ZIP.' },
  { icon: BadgeCheck, slug: 'gstin-validator', title: 'Validate 10,000 GSTINs', body: 'Or IBANs, PANs, emails and phone numbers: the result and the reason come back as new columns of the same sheet.' },
  { icon: FileArchive, slug: 'pdf-compress', title: 'Compress 200 PDFs', body: 'Add a folder of PDFs, photos or Word files and run the tool on each one, with a summary of what happened to every file.' },
];

/** 2. The ready-made tools: every category, and the same tools run on a whole sheet or folder. */
function ToolLayer() {
  return (
    <Band id="tools" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Ready-made tools" title={`${TOOLS_COUNT} tools, instead of ${TOOLS_COUNT} websites`} center className="max-w-3xl">
        Clean the spreadsheet, fill the PDF, convert the document, test the API, check the certificate. One app, one search, and the same result for everyone.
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

/** 3. What a business builds for itself: micro apps and workflows. */
function Yours() {
  return (
    <Band id="yours" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Micro apps" title="Build the small apps your business needs" center className="max-w-3xl">
        The rate calculator, the stock check, the monthly report. Bring the logic you already have; Devvy gives it the screen, the search and the limits, so each one is not a project of its own.
      </SectionHead>
      <div className="mt-12 space-y-16">
        {['own-tools', 'workflows'].map((id, i) => <article key={id}><FeatureRow f={featureById(id)} flip={i % 2 === 1} compact /></article>)}
      </div>
    </Band>
  );
}

/** 4. Standard, central and controlled. Keep what is Enterprise marked as such (docs/plans.md). */
const CONTROL: { icon: typeof Globe; title: string; body: string; ent?: boolean }[] = [
  { icon: Library, title: 'One catalogue', body: 'Your tools are published from their own repositories to a signed catalogue on your server. Everyone subscribed gets each tool and its updates.', ent: true },
  { icon: BadgeCheck, title: 'One way to build', body: 'Every tool, in any language, is described by the same file: what goes in, what comes out, what it may access, and its tests.' },
  { icon: SlidersHorizontal, title: 'Tools by role', body: 'Turn tools off for a role on a device, with an admin lock. Enterprise signs that policy with your company’s key.' },
  { icon: ScrollText, title: 'Sign-in and a record of use', body: 'People sign in with your identity provider, and the log shows who ran which tool and when, without storing what they put in.', ent: true },
];

function Control() {
  return (
    <Band id="control" inner="py-14 sm:py-16">
      <SectionHead as="h2" eyebrow="Control" title="Standard, central and accountable" center className="max-w-3xl">
        A tool made by one team works like every other tool, reaches everyone the same way, and does not disappear with its author.
      </SectionHead>
      <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CONTROL.map(({ icon: I, title, body, ent }) => (
          <li key={title} className="card p-5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
            <h3 className="mt-3 text-sm font-semibold text-fg">{title}</h3>
            <p className="mt-1 text-[13px] leading-5 text-fg-muted">{body}</p>
            {ent && <span className="mt-3 inline-block rounded-full bg-accent/10 px-2 py-0.5 text-2xs font-semibold text-accent">Enterprise</span>}
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center text-sm text-fg-muted">Enterprise is in early access. <a href="/enterprise/" className="font-medium text-accent hover:underline">See what it includes</a></p>
    </Band>
  );
}

/** 6. The sectors, each a way to its page (data/sectors.ts). */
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

/** 7. The marketplace: community plugins today, sector packs later (not on sale: no price, no way to buy). */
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

/** 8. Privacy is a reason to pick Devvy, so it is said plainly, with the one exception spelled out. */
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

/** 9. Where to get it. */
const PLATFORMS: { icon: typeof Globe; title: string; body: string; detail: string; cta: ReactNode }[] = [
  {
    icon: Monitor, title: 'Desktop app', body: 'The full product: every tool, your own micro apps, workflows and schedules, and the MCP server for AI. Works offline, heavy tools included.',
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
      <SectionHead as="h2" eyebrow="Try it" title="Start on one desktop today" center className="max-w-3xl">
        The app is free to use, with no sign-up, so your team can judge it on real work before you talk to us. Need a tool we don’t have? <a href="/request/" className="text-accent hover:underline">Ask, and we build it free</a>.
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
      <p className="mt-6 text-center text-sm text-fg-muted">Ready to roll it out? <a href="/enterprise/#licence" className="font-medium text-accent hover:underline">One perpetual licence covers the company</a>, not each user.</p>
    </Band>
  );
}

function HomeFaq() {
  return (
    <Band inner="py-14 sm:py-16">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
        <div>
          <SectionHead as="h2" eyebrow="FAQ" title="Questions">
            The ones companies ask first.
          </SectionHead>
          <a href="/faq/" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">All questions<ArrowRight size={14} /></a>
        </div>
        <FaqList items={HOME_FAQ} idPrefix="home-faq" />
      </div>
    </Band>
  );
}

/**
 * The home page, as one story: what a business runs on today and why it is a risk, then what replaces it: ready-made
 * tools, its own micro apps, control, AI, its sector, plugins, privacy, the common questions and how to start.
 */
export function Home() {
  return (
    <>
      <Hero />
      <Problem />
      <ToolLayer />
      <Yours />
      <Control />
      <AiHomeSection />
      <Sectors />
      <MarketplaceBand />
      <Privacy />
      <HomeFaq />
      <Everywhere />
    </>
  );
}
