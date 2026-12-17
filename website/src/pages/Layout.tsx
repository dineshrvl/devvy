import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS } from '../data/tools';
import { Footer } from '../components/Footer';
import { Logo, ThemeButton } from '../components/Nav';
import { Container, GithubMark } from '../components/ui';
import { SolutionsMenu } from '../components/Solutions';

/** Header for the static pages: plain links only, so it works without JavaScript. */
function StaticNav() {
  const links: [string, string, string?][] = [['/features/', 'Features', 'hidden md:inline'], ['/tools/', 'All tools'], ['/marketplace/', 'Marketplace', 'hidden md:inline'], ['/contribute/', 'Contribute', 'hidden sm:inline'], ['/download/', 'Download', 'hidden md:inline'], ['/enterprise/', 'Enterprise', 'hidden lg:inline'], ['/faq/', 'FAQ', 'hidden lg:inline']];
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-canvas/90 backdrop-blur-md">
      <Container className="flex h-11 items-center gap-4">
        <Logo />
        <nav className="flex items-center" aria-label="Main">
          <SolutionsMenu />
          {links.map(([href, label, cls]) => <a key={href} href={href} className={`whitespace-nowrap rounded px-2 py-1 text-xs text-fg-muted hover:bg-raised hover:text-fg ${cls ?? ''}`}>{label}</a>)}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <a href={SITE.github} aria-label="Source code on GitHub" className="hidden h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg sm:flex"><GithubMark size={17} /></a>
          <ThemeButton />
          <a href={SITE.appUrl} className="btn-primary ml-2 h-7 whitespace-nowrap px-3 py-0 text-xs">Open the app</a>
        </div>
      </Container>
    </header>
  );
}

export function Breadcrumbs({ items }: { items: [string, string | undefined][] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-xs text-fg-subtle">
      <ol className="flex flex-wrap items-center gap-1">
        {items.map(([name, href], i) => (
          <li key={i} className="flex items-center gap-1">
            {i > 0 && <ChevronRight size={12} aria-hidden />}
            {href ? <a href={href} className="hover:text-fg">{name}</a> : <span aria-current="page" className="text-fg-muted">{name}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** "Free and open source" strip at the end of every tool page. */
export function MoreStrip({ request }: { request?: string }) {
  return (
    <div className="mt-16 flex flex-col items-start justify-between gap-3 rounded-xl border border-line bg-panel px-5 py-4 text-sm text-fg-muted sm:flex-row sm:items-center">
      <span>Always free and open source. Need a tool we don’t have? <strong className="text-fg">Ask, and we build it free.</strong></span>
      <span className="flex shrink-0 gap-4 whitespace-nowrap">
        <a href="/tools/" className="font-medium text-accent hover:underline">Browse all tools</a>
        <a href={`/request/${request ? `?tool=${encodeURIComponent(request)}` : ''}`} data-track="request-tool-page" className="font-medium text-accent hover:underline">Request a tool</a>
        <a href="/contribute/" data-track="contribute-tool-page" className="font-medium text-accent hover:underline">Contribute</a>
      </span>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <StaticNav />
      <main id="top">
        <Container className="py-10 sm:py-14">{children}</Container>
      </main>
      <Footer />
    </>
  );
}

/**
 * The only script on static pages (inline, ~1.4 kB): the theme button, and the ?q= text filter and the
 * team chips (?for=) on /tools/ (the chips are links to /teams/<id>/ without JavaScript).
 * Everything else is plain HTML and works with JavaScript off.
 */
export const STATIC_SCRIPT = `<script>(function(){
document.querySelectorAll('[data-theme-toggle]').forEach(function(b){b.addEventListener('click',function(){var d=!document.documentElement.classList.contains('dark');document.documentElement.classList.toggle('dark',d);try{localStorage.setItem('devvy-site-theme',d?'dark':'light')}catch(e){}})});
var f=document.getElementById('tool-filter');if(!f)return;
var fn='',chips=document.querySelectorAll('[data-fn-live] a[data-fn]');
var run=function(){var w=f.value.toLowerCase().trim().split(/\\s+/).filter(Boolean),n=0;
document.querySelectorAll('[data-k]').forEach(function(a){var ok=w.every(function(x){return a.getAttribute('data-k').indexOf(x)>=0})&&(!fn||(' '+a.getAttribute('data-f')+' ').indexOf(' '+fn+' ')>=0);a.hidden=!ok;if(ok)n++});
document.querySelectorAll('[data-group]').forEach(function(g){var m=0,e=g.querySelector('[data-count]');g.querySelectorAll('[data-k]:not([hidden])').forEach(function(a){m+=+a.getAttribute('data-n')||1});g.hidden=!m;if(e){if(!e.hasAttribute('data-all'))e.setAttribute('data-all',e.textContent);e.textContent=w.length||fn?m:e.getAttribute('data-all')}});
var c=document.getElementById('filter-count');if(c)c.textContent=w.length||fn?n+' matching':''};
var pick=function(id){fn=id;chips.forEach(function(x){if(x.getAttribute('data-fn')===id)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current')})};
chips.forEach(function(x){x.addEventListener('click',function(e){if(e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();pick(x.getAttribute('data-fn'));var u=new URLSearchParams(location.search);fn?u.set('for',fn):u.delete('for');history.replaceState(null,'',location.pathname+(u.toString()?'?'+u:''));run()})});
var p=new URLSearchParams(location.search),q=p.get('q'),g=p.get('for');if(g&&document.querySelector('[data-fn-live] a[data-fn="'+g.replace(/[^a-z-]/g,'')+'"]'))pick(g);if(q)f.value=q;if(q||fn)run();
f.addEventListener('input',run);f.form&&f.form.addEventListener('submit',function(e){e.preventDefault();run()});
})();</script>`;
