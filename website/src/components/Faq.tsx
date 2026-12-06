import { ChevronDown } from 'lucide-react';
import { PRICING } from '../config';
import { TOOLS } from '../data/tools';
import { Container, SectionHead } from './ui';

const FAQ: { q: string; a: string }[] = [
  { q: 'Why no signup?', a: `Because ${TOOLS.browser} of the ${TOOLS.total} tools run entirely in your browser. There is nothing for us to store and nothing to bill, so there is nothing to sign up for. You only need an account for the few tools that have to run on a server, and the desktop app doesn’t need one at all.` },
  { q: 'Are my files uploaded?', a: 'Not by the in-browser tools: they read and write files on your device, and you can check in your browser’s network panel. Tools that run on a server say so on the tool itself, before you run them. In the desktop app, those run on your own computer too.' },
  { q: 'Which tools need an account?', a: `${TOOLS.backend} of them: OCR, some audio and video operations that need FFmpeg, certificate signing, password-protected Office files, and the cloud connectors (Google Drive and Sheets, OneDrive, Dropbox). The list above marks each with “Needs account”.` },
  { q: 'What does the free account include?', a: `Server tools with an allowance of ${PRICING.freeAccountMonthlyRuns} runs a month, saved workflows and cloud sync. If you need more, the desktop app runs those tools on your own machine with no allowance.` },
  { q: 'What is the difference between the web app, the desktop app and the extension?', a: 'They are the same tools and the same workbench. The web app needs nothing installed. The desktop app also runs the heavy tools locally and works fully offline. The extension puts the tools inside your editor and can run them on the text you have selected.' },
  { q: 'What does a one-time Pro licence mean?', a: 'You pay once and keep the version you bought for good. It includes a year of updates and support. After that you can renew for another year of updates if you want them; if you don’t, everything keeps working.' },
  { q: 'Is it open source?', a: 'Yes. The Community Edition is under the GNU AGPL v3 on GitHub. A commercial licence is available for organisations that can’t accept the AGPL’s terms.' },
  { q: 'Does it work offline?', a: 'The desktop app and the extension work with no connection at all. The web app keeps working for in-browser tools once it has loaded.' },
  { q: 'Which editors does the extension support?', a: 'VS Code, Cursor, Windsurf, VSCodium and other editors built on VS Code. Install from the VS Code Marketplace or Open VSX, or from a .vsix file.' },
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
