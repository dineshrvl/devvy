import { DOWNLOADS, LICENSING, SITE, SPONSOR } from '../config';
import { TOOLS } from '../data/tools';
import { Logo, ThemeButton } from './Nav';
import { Container } from './ui';

const COLS = [
  { title: 'Product', links: [['Open the app', SITE.appUrl], ['Download', '#download'], ['All tools', '/tools/'], ['Tools by category', '/tools/#categories'], ['Pricing', '#pricing'], ['Enterprise', '#enterprise'], ['Request a tool', '#request'], ['VS Code extension', DOWNLOADS.extension.marketplace]] },
  { title: 'Open source', links: [['Source on GitHub', SITE.github], ['Licensing', LICENSING.overview], ['AGPL v3', LICENSING.agpl], ['Commercial licence', LICENSING.commercial], ['Third-party notices', LICENSING.notices]] },
  { title: 'Support', links: [['Contact', `mailto:${SITE.email}`], ['Report a bug', `${SITE.github}/issues`], ['Buy me a coffee', SPONSOR.buyMeACoffee || '#coffee'], ['Supporters wall', '#supporters'], ['GitHub Sponsors', SPONSOR.githubSponsors], ['Privacy', '/privacy.html'], ['Terms', '/terms.html']] },
];

/** `base`: '' on the home page, '/' on other pages, so #section links become /#section. */
export function Footer({ base = '' }: { base?: string }) {
  return (
    <footer className="border-t border-line bg-panel/60">
      <Container className="py-16">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          <div>
            <Logo base={base} />
            <p className="mt-4 max-w-sm text-sm leading-6 text-fg-muted">{TOOLS.total} developer and document tools in your browser, on your desktop and in your editor.</p>
            <div id="privacy" className="mt-6 max-w-sm rounded-xl border border-line bg-panel p-4">
              <div className="text-xs font-semibold text-fg">Privacy</div>
              <p className="mt-1.5 text-xs leading-5 text-fg-muted">
                Tools run on your device. Files you open are not uploaded, stored or seen by us, and the heavy tools run on your own machine too.
                Cloud tools talk directly to the service you connect. No account needed, no ads, no selling data.
              </p>
            </div>
          </div>
          {COLS.map((c) => (
            <div key={c.title}>
              <div className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">{c.title}</div>
              <ul className="mt-4 space-y-2.5">
                {c.links.map(([label, href]) => <li key={label}><a href={href.startsWith('#') ? base + href : href} className="text-sm text-fg-muted hover:text-fg">{label}</a></li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-line pt-6 text-xs text-fg-subtle sm:flex-row sm:items-center">
          <span>© {new Date().getFullYear()} Devvy Studio. Community Edition licensed under the GNU AGPL v3.</span>
          <ThemeButton />
        </div>
      </Container>
      {/* the app's status bar */}
      <div className="flex h-6 items-center gap-4 border-t border-line bg-canvas px-4 font-mono text-[10px] text-fg-subtle">
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-ok" />All systems normal</span>
        <span className="hidden sm:inline">{TOOLS.browser} tools run on your device, nothing uploaded</span>
        <span className="ml-auto">{TOOLS.total} tools</span>
        <span>v2.0.0</span>
      </div>
    </footer>
  );
}
