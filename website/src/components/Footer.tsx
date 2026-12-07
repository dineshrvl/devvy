import { DOWNLOADS, LICENSING, SITE, SPONSOR } from '../config';
import { TOOLS } from '../data/tools';
import { Logo, ThemeButton } from './Nav';
import { Container } from './ui';

const COLS = [
  { title: 'Product', links: [['Open the app', SITE.appUrl], ['Features', '/features/'], ['All tools', '/tools/'], ['Tools by category', '/tools/#categories'], ['Pricing', '/pricing/'], ['Download', '/download/'], ['VS Code extension', DOWNLOADS.extension.marketplace], ['Enterprise', '/enterprise/'], ['Request a tool', '/request/']] },
  { title: 'Open source', links: [['Source on GitHub', SITE.github], ['Licensing', LICENSING.overview], ['AGPL v3', LICENSING.agpl], ['Commercial licence', LICENSING.commercial], ['Third-party notices', LICENSING.notices]] },
  { title: 'Support', links: [['Contact', '/contact/'], ['FAQ', '/faq/'], ['Report a bug', `${SITE.github}/issues`], ['Sponsor ❤️', '/pricing/#sponsor'], ['Supporters wall', '/pricing/#supporters'], ['GitHub Sponsors', SPONSOR.githubSponsors], ['Privacy', '/privacy.html'], ['Terms', '/terms.html']] },
];

/** Compact footer, shared by the React pages and the static tool pages. */
export function Footer() {
  return (
    <footer className="border-t border-line bg-panel/60">
      <Container className="flex flex-col gap-4 py-4 md:flex-row md:gap-10">
        <div className="md:w-[270px] md:shrink-0">
          <Logo />
          <p className="mt-2 text-xs leading-5 text-fg-muted">
            {TOOLS.total} developer and document tools on the web, on your desktop and in your editor.
          </p>
        </div>
        <div className="min-w-0 flex-1 space-y-2 md:space-y-1">
          {COLS.map((c) => (
            <div key={c.title} className="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <div className="w-24 shrink-0 font-mono leading-5 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">{c.title}</div>
              <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs leading-5">
                {c.links.map(([label, href]) => <li key={label}><a href={href} className="text-fg-muted hover:text-fg">{label}</a></li>)}
              </ul>
            </div>
          ))}
        </div>
      </Container>
      {/* the app's status bar */}
      <div className="flex h-7 items-center gap-4 border-t border-line bg-canvas px-4 font-mono text-[10px] text-fg-subtle">
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-ok" />All systems normal</span>
        <span className="hidden md:inline">© {new Date().getFullYear()} Devvy Studio · Community Edition under the GNU AGPL v3</span>
        <span className="ml-auto hidden sm:inline">{TOOLS.browser} of {TOOLS.total} tools run on your device</span>
        <span>{DOWNLOADS.version}</span>
        <ThemeButton />
      </div>
    </footer>
  );
}
