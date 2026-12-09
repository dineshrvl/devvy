import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { PageSection, SectionHead, cn } from './ui';

export const FAQ: { q: string; a: string }[] = [
  { q: 'Is it really free?', a: 'Yes. Free is unlimited and free for life: every tool, including the heavy ones (video and audio, OCR, Office to PDF, background removal, PDF compression), with no account, no time limit and no usage cap. It is built and offered with love, and it stays that way.' },
  { q: 'Who is Pro for?', a: 'Power users: early access to new tools, prioritised support, tool requests (custom tools included) that go to the front of the queue, plus batch runs over whole folders, watch folders and schedules, AI tool authoring with your own AI key, sync through your own Drive, OneDrive or Dropbox, split view and saved tab sets, prioritised requests and early builds. It is also how power users back the project. Most of these features are on the way; Pro buyers get them as they ship.' },
  { q: 'One-time or monthly: what is the difference?', a: 'Monthly is $5 a month and always includes the latest version. The Founder licence is a single payment, $99 as an early-bird offer for a limited time (normally $299), that includes a year of updates; the version you have when that year ends keeps working forever.' },
  { q: 'Does anything need your servers?', a: 'No. Every tool runs on your machine, in every plan: the heavy tools install into the app’s or extension’s own folder and start when you need them. Pro’s sync goes through your own cloud storage. Nothing you work on is kept on our servers. (In the web app, the heavy tools send a file to our server to process it, and do not keep it, unless you connect the web app to Devvy on your computer: then they run there.)' },
  { q: 'Are my files uploaded?', a: 'Not by the browser tools: they read and write files on your device, and you can check in your browser’s network panel. In the desktop app and VS Code the heavy tools run on your own computer too. In the web app, heavy tools and a few others send the file to Devvy’s server, which processes it and does not keep it; each tool says so where you drop the file. Cloud tools only talk to the service you connect, such as Google Drive.' },
  { q: 'How do new tools arrive?', a: 'As signed tool packs, delivered in the app without reinstalling. Pro gets each new tool first, as early access; a few weeks later it is free for everyone. The desktop app tells you when an app update is available.' },
  { q: 'Can I get a tool built for me?', a: 'Request it on the “Request a tool” page. Free requests go to the public roadmap, where everyone can vote; each sponsorship moves one request to the front of the queue, and Pro requests are always prioritised; Enterprise can have custom tools built and shipped privately, to your company only.' },
  { q: 'Why sponsor?', a: 'To say thanks when Free covers everything you need. It is one-time, any amount, and unlocks nothing, because nothing in Free is locked: each sponsorship moves one of your tool requests or bug reports to the front of the queue with a priority reply, and you get a Supporter badge (on the Supporters wall, in the app’s About page and on GitHub) and a mention in the release notes.' },
  { q: 'Is it open source?', a: 'Yes. Devvy is under the GNU AGPL v3 on GitHub. Pro and Enterprise features are under a separate commercial licence.' },
  { q: 'What about VS Code and Cursor?', a: 'The extension is free and includes every browser tool, run on your selection, plus Devvy’s editors for spreadsheets, PDFs and Office files. The heavy tools are free too: set up the engine in one click, and it starts and stops with VS Code. Enterprise adds your company workspace and org tools.' },
  { q: 'What is Enterprise, and is it available?', a: 'Enterprise makes Devvy your company’s tool platform: shared workspaces, an org tool library with review and governance, a shared MCP server with policies for your company’s AI assistants (the AI in each person’s editor can already use Devvy for free), SSO, SCIM and audit log, self-hosted or hosted. There are no per-seat licences: you get one yearly quote based on your company size band, so adding people costs nothing extra. It is on our roadmap and not available yet; talk to us to join early access.' },
  { q: 'What is the difference between the web app, the desktop app and the extension?', a: 'They are the same tools and the same workbench. The web app needs nothing installed. The desktop app works fully offline and runs the heavy tools on your computer. The extension puts the tools inside your editor and can run them on the text you have selected. With the desktop app or the extension running, the web app can use them too: choose “Use Devvy on this computer” in its status bar and allow it once in Devvy (Chrome, Edge and Firefox; not Safari).' },
  { q: 'Do you host my files when I share?', a: 'No. Sharing is built so we never hold anything we can read. A share link (available now: Share in any tool) carries the tool and your input inside the link itself, so nothing is stored on our servers. For files too big for a link, an encrypted link (coming soon) encrypts them on your device first: the key stays in the link, we store only scrambled data we cannot read, and it is deleted when the link expires (up to 7 days on Free, up to 30 days on Pro), or sooner if you delete it. Anyone you give the full link to can open it. With Pro you can also publish to hosting you own (GitHub, Netlify, Vercel, Cloudflare, S3 or your own server), straight from your computer. Devvy Cloud, for teams that want always-on hosting, will be a separate, opt-in service with its own terms.' },
  { q: 'Will there be iPhone and Android apps?', a: 'Yes, they are coming soon, as part of Pro. Most tools will run on the phone itself and work offline; the heavy ones (video and audio, OCR, Office) will run through Devvy on your own computer. Until then, you can open the free web app in your phone’s browser.' },
  { q: 'Does it work offline?', a: 'Yes. In the desktop app and the extension, tools run on your computer and work offline, with no connection at all. Your files and data never leave it. The only optional network use is anonymous daily usage counts, off unless you turn them on; the apps also check for updates (new versions, tool packs and, in VS Code, the engine), and skip the check when you are offline. In the web app, a tab that is already open keeps working for browser tools without a connection, but opening or reloading the page needs one.' },
  { q: 'Does Devvy send anything from my computer?', a: 'Not your files or data. In the desktop app and the extension the only optional network use is anonymous daily usage counts, off unless you turn them on: once a day, which built-in tools you used and how many times, with the date, the app, its version and your operating system family. Never file names, contents, paths, what you typed, results, or any ID, and never while VS Code telemetry is off. You can see the exact message in Settings, or in VS Code with “Devvy: Show What Usage Counts Send”. The apps also check for updates (new versions, tool packs and, in VS Code, the engine), a Pro licence is checked once a day, and forms such as “Request a tool” send what you type only when you press Send. The privacy policy lists it all.' },
];

/** The questions shown on the home page and on /pricing/ (the full list is on /faq/). */
const HOME_QS = ['Is it really free?', 'Are my files uploaded?', 'What is the difference between the web app, the desktop app and the extension?', 'Does it work offline?', 'Is it open source?'];
const PRICING_QS = ['Is it really free?', 'Who is Pro for?', 'One-time or monthly: what is the difference?', 'Does anything need your servers?', 'Do you host my files when I share?', 'Will there be iPhone and Android apps?', 'Why sponsor?', 'What is Enterprise, and is it available?'];
const pick = (qs: string[]) => qs.map((q) => FAQ.find((f) => f.q === q)!).filter(Boolean);
export const HOME_FAQ = pick(HOME_QS);
export const PRICING_FAQ = pick(PRICING_QS);

/**
 * Questions as an accordion, one answer open at a time. Answers stay in the HTML (hidden), for search
 * engines and find-in-page. `idPrefix` keeps ids unique when a page has more than one list.
 */
export function FaqList({ items, idPrefix = 'faq', as: H = 'h3' }: { items: { q: string; a: string }[]; idPrefix?: string; as?: 'h2' | 'h3' }) {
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
            About the free plan, Pro, privacy, offline use and the extension.
          </SectionHead>
          <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-sm lg:flex-col">
            <a href="/pricing/" className="text-accent hover:underline">Compare the plans</a>
            <a href="/contact/" className="text-accent hover:underline">Ask us something else</a>
          </div>
        </div>
        <FaqList items={FAQ} as="h2" />
      </div>
    </PageSection>
  );
}
