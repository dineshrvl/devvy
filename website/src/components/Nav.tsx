import { useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { SITE } from '../config';
import { Container, GithubMark, cn } from './ui';

const LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#tools', label: 'Tools' },
  { href: '#pricing', label: 'Pricing' },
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
    <button type="button" onClick={toggleTheme} aria-label="Switch between light and dark"
      className="flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg">
      <Sun size={17} className="hidden dark:block" />
      <Moon size={17} className="dark:hidden" />
    </button>
  );
}

export function Logo() {
  return (
    <a href="#top" className="flex items-center gap-2.5 font-semibold tracking-tight text-fg">
      <img src="/logo.png" alt="" width={28} height={28} className="rounded-md" />
      <span>Devvy Studio</span>
    </a>
  );
}

export function Nav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-50 border-b border-line/70 bg-canvas/80 backdrop-blur-md">
      <Container className="flex h-16 items-center gap-6">
        <Logo />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {LINKS.map((l) => <a key={l.href} href={l.href} className="rounded-md px-3 py-2 text-sm text-fg-muted hover:text-fg">{l.label}</a>)}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <a href={SITE.github} aria-label="Source code on GitHub" className="hidden h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg sm:flex"><GithubMark size={17} /></a>
          <ThemeButton />
          <a href={SITE.appUrl} className="btn-primary ml-2 hidden py-2 sm:inline-flex">Open the app</a>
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
