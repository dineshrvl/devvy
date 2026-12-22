import { useEffect, useRef, useState } from 'react';
import { Menu, Moon, Search, Sun, X } from 'lucide-react';
import { TOOLS } from '../data/tools';
import { SITE } from '../config';
import { Container, GithubMark, cn } from './ui';
import { SolutionsMenu } from './Solutions';

/** The site's pages, in the bar and the mobile menu. `menu`: in the mobile menu only (the footer has them too). `wide`: in the bar from 1280 px. */
export const NAV_LINKS: { href: string; label: string; menu?: boolean; wide?: boolean }[] = [
  { href: '/sectors/', label: 'Sectors', menu: true },
  { href: '/teams/', label: 'Teams', menu: true },
  { href: '/marketplace/', label: 'Marketplace' },
  { href: '/tools/', label: 'Tools' },
  { href: '/features/', label: 'Features' },
  { href: '/ai/', label: 'AI', menu: true },
  { href: '/compare/', label: 'Compare', wide: true },
  { href: '/download/', label: 'Download' },
  { href: '/enterprise/', label: 'Enterprise', wide: true },
  { href: '/faq/', label: 'FAQ', menu: true },
  { href: '/contribute/', label: 'Contribute', menu: true },
  { href: '/request/', label: 'Request a tool', menu: true },
  { href: '/contact/', label: 'Contact', menu: true },
];

export function toggleTheme() {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('devvy-site-theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
}

export function ThemeButton() {
  return (
    <button type="button" onClick={toggleTheme} data-theme-toggle aria-label="Switch between light and dark"
      className="flex h-7 w-7 items-center justify-center rounded-md text-fg-muted hover:bg-hover hover:text-fg">
      <Sun size={15} className="hidden dark:block" />
      <Moon size={15} className="dark:hidden" />
    </button>
  );
}

/** `compact`: the mark alone on small screens, where the static pages' bar has links beside it. */
export function Logo({ compact }: { compact?: boolean }) {
  return (
    <a href="/" aria-label="Devvy Studio home" className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-fg">
      <svg width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect width="24" height="24" rx="6" fill="#0F1B1F" />
        <circle cx="8.7" cy="13.5" r="3.35" stroke="#fff" strokeWidth="2.3" />
        <path d="M12.05 5.7v11.6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
        <path d="M15.5 17.6l3.1-11.2" stroke="#22D3EE" strokeWidth="2.3" strokeLinecap="round" />
      </svg>
      <span className={cn('whitespace-nowrap font-mono text-[14px] font-bold tracking-tight', compact && 'hidden sm:inline')}>devvy<span className="text-fg-subtle">/</span>studio</span>
    </a>
  );
}

/** Search box: a plain form to the tools index, which filters by ?q= (works without JavaScript). ⌘K focuses it. */
export function SearchBox() {
  const input = useRef<HTMLInputElement>(null);
  // ⌘K / Ctrl+K anywhere on the page, except inside the app replica, which has its own palette.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <form action="/tools/" method="get" role="search"
      className="mx-auto hidden h-7 w-full max-w-[300px] items-center gap-2 rounded-md border border-line bg-panel px-2.5 text-xs text-fg-subtle transition-colors focus-within:border-accent/60 hover:border-line-strong xl:flex">
      <Search size={13} className="shrink-0" />
      <input ref={input} type="search" name="q" aria-label="Search tools" placeholder="Search tools"
        className="h-full min-w-0 flex-1 bg-transparent text-fg placeholder:text-fg-subtle focus:outline-none [&::-webkit-search-cancel-button]:hidden" />
      <kbd className="rounded border border-line-strong bg-raised px-1 font-mono text-[10px] text-fg-muted">⌘K</kbd>
    </form>
  );
}

/** `current`: the path of the page being shown, highlighted in the bar. */
export function Nav({ current }: { current?: string }) {
  const [open, setOpen] = useState(false);
  const on = (href: string) => current === href;
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-canvas/90 backdrop-blur-md">
      <Container className="flex h-11 items-center gap-4">
        <Logo />
        <nav className="hidden items-center lg:flex" aria-label="Main">
          <SolutionsMenu current={current} />
          {NAV_LINKS.filter((l) => !l.menu).map((l) => (
            <a key={l.href} href={l.href} aria-current={on(l.href) ? 'page' : undefined}
              className={cn('whitespace-nowrap rounded px-2.5 py-1 text-xs', l.wide && 'hidden xl:inline', on(l.href) ? 'bg-raised font-medium text-accent' : 'text-fg-muted hover:bg-raised hover:text-fg')}>{l.label}</a>
          ))}
        </nav>
        <SearchBox />
        <div className="ml-auto flex items-center gap-1 xl:ml-0">
          <a href={SITE.github} aria-label="Source code on GitHub" className="hidden h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg sm:flex"><GithubMark size={17} /></a>
          <ThemeButton />
          <a href={SITE.appUrl} className="btn-primary ml-2 hidden h-7 whitespace-nowrap px-3 py-0 text-xs sm:inline-flex">Open the app</a>
          <button type="button" className="flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-hover lg:hidden" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </Container>
      <div className={cn('border-t border-line bg-canvas lg:hidden', !open && 'hidden')}>
        <Container className="flex flex-col py-3">
          {NAV_LINKS.map((l) => <a key={l.href} href={l.href} aria-current={on(l.href) ? 'page' : undefined} className={cn('py-2.5 text-sm', on(l.href) ? 'font-medium text-accent' : 'text-fg-muted')}>{l.label}</a>)}
          <a href={SITE.appUrl} className="btn-primary mt-2">Open the app, no signup</a>
        </Container>
      </div>
    </header>
  );
}
