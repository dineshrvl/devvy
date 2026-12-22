import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { PageSection, SectionHead, cn } from './ui';

export interface FaqItem { q: string; a: string }

export const FAQ: FaqItem[] = [
  { q: 'What is free, and what does a company pay for?', a: 'The app is free to use, with no sign-up: every built-in tool, automation, the tool builder and the MCP server, with no time limit and no usage cap, at work too. A company pays for Enterprise, which is in early access: its own catalogue, custom tools built for it, central sign-in, AI authoring and support.' },
  { q: 'What are sector packs?', a: 'Sets of deeper tools for one sector, such as logistics, made by Devvy and installed from the Marketplace in the app. They are coming soon and not on sale yet. They are new work: nothing that is free in Devvy today moves into a pack. Community plugins are free.' },
  { q: 'Is Devvy an API client like Postman?', a: 'It has one, for REST, GraphQL, gRPC and WebSocket, and it imports Postman and Insomnia collections. But that is one screen among many. Devvy is meant to replace the online tools people paste company data into and the in-house scripts nobody maintains, with one place to build, share and control them. The Why Devvy page explains the difference.' },
  { q: 'How does licensing work? Is it per user?', a: 'No, it is not per user. The Enterprise licence is perpetual and covers your company: you keep using the version you have for as long as you like. The price goes by company size, and your quote says how long updates and support are included. Renewing them is your choice, and the software does not stop if you do not.' },
  { q: 'Does anything need your servers?', a: 'No. Every tool runs on your machine: the heavy tools install into the app’s or extension’s own folder and start when you need them. Sync goes through your own cloud storage. Nothing you work on is kept on our servers. (In the web app, the heavy tools send a file to our server to process it, and do not keep it, unless you connect the web app to Devvy on your computer: then they run there.)' },
  { q: 'Are my files uploaded?', a: 'Not by the browser tools: they read and write files on your device, and you can check in your browser’s network panel. In the desktop app and VS Code the heavy tools run on your own computer too. In the web app, heavy tools and a few others send the file to Devvy’s server, which processes it and does not keep it; each tool says so where you drop the file. Cloud tools only talk to the service you connect, such as Google Drive.' },
  { q: 'How do new tools arrive?', a: 'As signed tool packs, delivered in the app without reinstalling, to everyone as soon as they ship. The desktop app tells you when an app update is available.' },
  { q: 'Can I get a tool built for me?', a: 'Yes: need a tool we don’t have? Ask, and we build it free. Request it on the “Request a tool” page, or from the app, VS Code or JetBrains. Every request goes into one queue and the public roadmap, where everyone can vote. Enterprise can also have custom tools built and shipped privately, to your company only.' },
  { q: 'Is there an open-source edition?', a: 'Yes. The VS Code extensions and the core they are built on are published under the GNU AGPL v3, on their own site, linked at the bottom of every page. Enterprise features and sector packs are under a commercial licence.' },
  { q: 'What about VS Code and Cursor?', a: 'The extension is free and includes every browser tool, run on your selection, plus Devvy’s editors for spreadsheets, PDFs and Office files. The heavy tools are free too: set up the engine in one click, and it starts and stops with VS Code. Enterprise adds AI features, your company workspace and org tools.' },
  { q: 'What is Enterprise, and is it available?', a: 'It is in early access: we are building it with the first companies. Enterprise makes Devvy your company’s tool platform: AI tool authoring and AI steps in workflows, custom tools built for your company and shipped privately, a company tool catalogue, sign-in with your identity provider, an audit log, white-labelling and priority support, on your own server. Review and approval, shared workspaces and staged rollout are still being built. The MCP server is free for everyone. The licence is perpetual and not per user. There is no public price: talk to us.' },
  { q: 'What is the difference between the web app, the desktop app and the extension?', a: 'They are the same tools and the same workbench. The web app needs nothing installed. The desktop app works fully offline and runs the heavy tools on your computer. The extension puts the tools inside your editor and can run them on the text you have selected. With the desktop app or the extension running, the web app can use them too: choose “Use Devvy on this computer” in its status bar and allow it once in Devvy (Chrome, Edge and Firefox; not Safari).' },
  { q: 'Do you host my files when I share?', a: 'No. Sharing is built so we never hold anything we can read. A share link (available now: Share in any tool) carries the tool and your input inside the link itself, so nothing is stored on our servers. For files too big for a link, an encrypted link (coming soon) encrypts them on your device first: the key stays in the link, we store only scrambled data we cannot read, and it is deleted when the link expires (up to 30 days), or sooner if you delete it. Anyone you give the full link to can open it. You can also publish to hosting you own (GitHub, Netlify, Vercel, Cloudflare, S3 or your own server), straight from your computer. Devvy Cloud, for teams that want always-on hosting, will be a separate, opt-in service with its own terms.' },
  { q: 'Will there be iPhone and Android apps?', a: 'Yes, they are coming soon, free like everything else. Most tools will run on the phone itself and work offline; the heavy ones (video and audio, OCR, Office) will run through Devvy on your own computer. Until then, you can open the free web app in your phone’s browser.' },
  { q: 'Does it work offline?', a: 'Yes. In the desktop app and the extension, tools run on your computer and work offline, with no connection at all. Your files and data never leave it. The only optional network use is anonymous daily usage counts, off unless you turn them on; the apps also check for updates (new versions, tool packs and, in VS Code, the engine), and skip the check when you are offline. In the web app, a tab that is already open keeps working for browser tools without a connection, but opening or reloading the page needs one.' },
  { q: 'Does Devvy send anything from my computer?', a: 'Not your files or data. In the desktop app and the extension the only optional network use is anonymous daily usage counts, off unless you turn them on: once a day, which built-in tools you used and how many times, with the date, the app, its version and your operating system family. Never file names, contents, paths, what you typed, results, or any ID, and never while VS Code telemetry is off. You can see the exact message in Settings, or in VS Code with “Devvy: Show What Usage Counts Send”. The apps also check for updates (new versions, tool packs and, in VS Code, the engine), an Enterprise licence, if you have one, is checked once a day, and forms such as “Request a tool” send what you type only when you press Send. The privacy policy lists it all.' },
];

/** The questions shown on the home page (the full list is on /faq/). */
const HOME_QS = ['How does licensing work? Is it per user?', 'What is free, and what does a company pay for?', 'Are my files uploaded?', 'Does it work offline?', 'Is Devvy an API client like Postman?'];
const pick = (qs: string[]) => qs.map((q) => FAQ.find((f) => f.q === q)!).filter(Boolean);
export const HOME_FAQ = pick(HOME_QS);

/**
 * Questions as an accordion, one answer open at a time. Answers stay in the HTML (hidden), for search
 * engines and find-in-page. `idPrefix` keeps ids unique when a page has more than one list.
 */
export function FaqList({ items, idPrefix = 'faq', as: H = 'h3' }: { items: FaqItem[]; idPrefix?: string; as?: 'h2' | 'h3' }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="divide-y divide-line rounded-xl border border-line bg-panel">
      {items.map(({ q, a }, i) => {
        const on = open === i;
        return (
          <div key={q} className="px-4 sm:px-5">
            <H>
              <button type="button" id={`${idPrefix}-q-${i}`} aria-expanded={on} aria-controls={`${idPrefix}-a-${i}`} onClick={() => setOpen(on ? null : i)}
                className="flex w-full items-center justify-between gap-4 py-3 text-left text-sm font-medium text-fg hover:text-accent">
                {q}<ChevronDown size={15} className={cn('shrink-0 text-fg-subtle transition-transform', on && 'rotate-180 text-accent')} />
              </button>
            </H>
            <div id={`${idPrefix}-a-${i}`} role="region" aria-labelledby={`${idPrefix}-q-${i}`} hidden={!on}>
              <p className="-mt-0.5 pb-3.5 text-sm leading-6 text-fg-muted">{a}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The /faq/ page. */
export function Faq() {
  return (
    <PageSection>
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-12">
        <div className="lg:sticky lg:top-20">
          <SectionHead eyebrow="FAQ" title="Questions">
            About licensing, privacy, offline use and AI.
          </SectionHead>
          <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-sm lg:flex-col">
            <a href="/compare/" className="text-accent hover:underline">Why Devvy</a>
            <a href="/contact/" className="text-accent hover:underline">Ask us something else</a>
          </div>
        </div>
        <FaqList items={FAQ} as="h2" />
      </div>
    </PageSection>
  );
}
