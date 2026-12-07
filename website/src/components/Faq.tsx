import { ChevronDown } from 'lucide-react';
import { TOOLS } from '../data/tools';
import { Container, SectionHead } from './ui';

const FAQ: { q: string; a: string }[] = [
  { q: 'Is it really free?', a: `Yes. Free is a complete toolkit for one person, with no account and no time limit: ${TOOLS.browser} browser tools, SheetVue, the API client, gRPC, DevOps, data compare, collections, variables, your own tools and Workflows. It stays free, because we only charge for what goes beyond one person’s everyday work.` },
  { q: 'What does Pro add?', a: 'Power for individuals: heavy tools on your own machine (media, OCR, Office to PDF, background removal, PDF compression) with one-click setup, batch runs over whole folders, watch folders and schedules, AI tool authoring with your own AI key, sync across your devices through your own Drive, OneDrive or Dropbox, Office and Google Sheets linked to local files, split view and pinned tabs, and early builds.' },
  { q: 'One-time or monthly: what is the difference?', a: 'Monthly is $5 a month and always includes the latest version. One-time is a single payment, $99 as an early-bird offer for a limited time (normally $299), that includes a year of updates; the version you have when that year ends keeps working forever.' },
  { q: 'Does Pro need your servers?', a: 'No. Everything in Pro runs on your machine: the heavy tools install into the app’s or extension’s own folder and start when you need them. Sync goes through your own cloud storage. Your files are never sent to us.' },
  { q: 'Are my files uploaded?', a: 'No. The browser tools read and write files on your device, and you can check in your browser’s network panel. Pro’s heavy tools run on your own computer too. Cloud tools only talk to the service you connect, such as Google Drive.' },
  { q: 'How do new tools arrive?', a: 'As signed tool packs, delivered in the app without reinstalling. Pro and Enterprise get new tools as soon as they ship; Free gets them with the next release. The desktop app tells you when an update is available.' },
  { q: 'Can I get a tool built for me?', a: 'Request it in the “Request a tool” form above. Free requests go to the public roadmap, where everyone can vote; Pro requests are prioritised; Enterprise can have custom tools built and shipped privately, to your company only.' },
  { q: 'Why buy a coffee when Pro is $5?', a: 'A coffee is a one-time thank-you for people Free already covers. It unlocks no tools, but each coffee moves one of your tool requests or bug reports to the front of the queue with a priority reply, and you get a Supporter badge (on the Supporters wall, in the app’s About page and on GitHub) and a mention in the release notes. Pro is for daily use: the power tools, plus priority on all your requests while you subscribe.' },
  { q: 'Is it open source?', a: 'Yes. Devvy is under the GNU AGPL v3 on GitHub. The Pro and Enterprise code lives in ee/ folders under a commercial licence.' },
  { q: 'What about VS Code and Cursor?', a: 'The extension is free and includes every browser tool, run on your selection, plus Devvy’s editors for spreadsheets, PDFs and Office files. Upgrading to Pro unlocks the heavy tools in one click; they start and stop with VS Code. Enterprise adds your company workspace and org tools.' },
  { q: 'What is Enterprise, and is it available?', a: 'Enterprise makes Devvy your company’s tool platform: shared workspaces, an org tool library with review and governance, an MCP server for Claude and other assistants, SSO, SCIM and audit log, self-hosted or hosted. There are no per-seat licences: you get one yearly quote based on your company size band, so adding people costs nothing extra. It is on our roadmap and not available yet; talk to us to join early access.' },
  { q: 'What is the difference between the web app, the desktop app and the extension?', a: 'They are the same tools and the same workbench. The web app needs nothing installed. The desktop app works fully offline and, with Pro, runs the heavy tools on your computer. The extension puts the tools inside your editor and can run them on the text you have selected.' },
  { q: 'Does it work offline?', a: 'The desktop app and the extension work with no connection at all. The web app keeps working for browser tools once it has loaded.' },
];

export function Faq() {
  return (
    <section id="faq" className="border-t border-line py-24">
      <Container className="max-w-3xl">
        <SectionHead eyebrow="FAQ" title="Questions" center />
        <div className="mt-12 divide-y divide-line rounded-2xl border border-line bg-panel">
          {FAQ.map(({ q, a }) => (
            <details key={q} className="group px-6 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left text-sm font-semibold text-fg">
                {q}<ChevronDown size={16} className="shrink-0 text-fg-subtle transition-transform group-open:rotate-180" />
              </summary>
              <p className="-mt-1 pb-5 text-sm leading-7 text-fg-muted">{a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
