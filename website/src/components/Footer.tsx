import { DOWNLOADS, LICENSING, SITE } from '../config';
import { TOOLS } from '../data/tools';
import { Logo, ThemeButton } from './Nav';
import { Container } from './ui';
import { UpdatesForm } from './UpdatesForm';

/** One row: what is not in the top menu, plus the few legal links. */
const LINKS: [string, string][] = [
  ['Sectors', '/sectors/'], ['Teams', '/teams/'], ['Marketplace', '/marketplace/'], ['Compare', '/compare/'], ['FAQ', '/faq/'], ['AI', '/ai/'], ['Enterprise', '/enterprise/'], ['Request a tool', '/request/'], ['Contact', '/contact/'], ['Report a bug', `${SITE.github}/issues`], ['Discord', SITE.discord], ['Contribute', '/contribute/'], ['Sponsor ❤️', '/contribute/#sponsor'],
  ['Open-source core on GitHub', SITE.github], ['Licensing', LICENSING.overview], ['Privacy', '/privacy.html'], ['Terms', '/terms.html'],
];

/** Compact footer, shared by the React pages and the static tool pages. */
export function Footer() {
  return (
    <footer className="border-t border-line bg-panel/60">
      <Container className="flex flex-col gap-3 border-b border-line py-5 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="text-sm font-semibold text-fg">Subscribe to new tools</div>
          <p className="mt-0.5 text-xs leading-5 text-fg-muted">New tools arrive every few weeks. Hear about them first.</p>
        </div>
        <UpdatesForm where="footer" className="md:w-[28rem]" />
      </Container>
      <Container className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <Logo />
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5">
          {LINKS.map(([label, href]) => <li key={label}><a href={href} className="text-fg-muted hover:text-fg">{label}</a></li>)}
        </ul>
      </Container>
      {/* the app's status bar */}
      <div className="flex h-7 items-center gap-4 border-t border-line bg-canvas px-4 font-mono text-[10px] text-fg-subtle">
        <span>© {new Date().getFullYear()} Devvy Studio · built on an open-source core</span>
        <span className="ml-auto">{DOWNLOADS.version}</span>
        <ThemeButton />
      </div>
    </footer>
  );
}
