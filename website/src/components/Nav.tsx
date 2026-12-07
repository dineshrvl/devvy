import { useEffect, useState } from 'react';
import { Menu, Moon, Search, Sun, X } from 'lucide-react';
import { TOOLS } from '../data/tools';
import { SITE } from '../config';
import { Container, GithubMark, cn } from './ui';

/** `wide`: only in the desktop bar from lg up (the mobile menu always lists it). */
const LINKS: { href: string; label: string; wide?: boolean }[] = [
  { href: '#features', label: 'Features' },
  { href: '#tools', label: 'Tools' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#sponsor', label: 'Sponsor ❤️' },
  { href: '#enterprise', label: 'Enterprise' },
  { href: '#request', label: 'Request a tool', wide: true },
  { href: '#download', label: 'Download' },
  { href: '#faq', label: 'FAQ' },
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

export function Logo({ base = '' }: { base?: string }) {
  return (
    <a href={base || '#top'} className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-fg">
      <svg width={22} height={22} viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect width="24" height="24" rx="6" fill="#0F1B1F" />
        <circle cx="8.7" cy="13.5" r="3.35" stroke="#fff" strokeWidth="2.3" />
        <path d="M12.05 5.7v11.6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
        <path d="M15.5 17.6l3.1-11.2" stroke="#22D3EE" strokeWidth="2.3" strokeLinecap="round" />
      </svg>
      <span className="whitespace-nowrap font-mono text-[14px] font-bold tracking-tight">devvy<span className="text-fg-subtle">/</span>studio</span>
    </a>
  );
}

/** Jump to the tools explorer and put the cursor in its filter, like ⌘K in the app. */
function openSearch() {
  document.getElementById('tools')?.scrollIntoView({ behavior: 'smooth' });
  setTimeout(() => (document.querySelector('#tools input[aria-label="Search tools"]') as HTMLInputElement | null)?.focus({ preventScroll: true }), 450);
}

export function SearchButton() {
  // ⌘K / Ctrl+K anywhere on the page, except inside the app replica, which has its own palette.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <button type="button" onClick={openSearch}
      className="mx-auto hidden h-7 w-full max-w-[340px] items-center gap-2 rounded-md border border-line bg-panel px-2.5 text-xs text-fg-subtle transition-colors hover:border-line-strong hover:text-fg-muted lg:flex">
      <Search size={13} /><span className="flex-1 text-left">Search {TOOLS.total} tools</span>
      <kbd className="rounded border border-line-strong bg-raised px-1 font-mono text-[10px] text-fg-muted">⌘K</kbd>
    </button>
  );
}

export function Nav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-canvas/90 backdrop-blur-md">
      <Container className="flex h-11 items-center gap-4">
        <Logo />
        <nav className="hidden items-center md:flex" aria-label="Main">
          {LINKS.map((l) => <a key={l.href} href={l.href} className={cn('whitespace-nowrap rounded px-2 py-1 text-xs text-fg-muted hover:bg-raised hover:text-fg', l.wide && 'hidden lg:inline')}>{l.label}</a>)}
        </nav>
        <SearchButton />
        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <a href={SITE.github} aria-label="Source code on GitHub" className="hidden h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg sm:flex"><GithubMark size={17} /></a>
          <ThemeButton />
          <a href={SITE.appUrl} className="btn-primary ml-2 hidden h-7 whitespace-nowrap px-3 py-0 text-xs sm:inline-flex">Open the app</a>
          <button type="button" className="flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-hover md:hidden" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </Container>
      <div className={cn('border-t border-line bg-canvas md:hidden', !open && 'hidden')}>
        <Container className="flex flex-col py-3">
          {LINKS.map((l) => <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="py-2.5 text-sm text-fg-muted">{l.label}</a>)}
          <a href={SITE.appUrl} className="btn-primary mt-2">Open the app, no signup</a>
        </Container>
      </div>
    </header>
  );
}
