/**
 * "Try it here": a click on any link to the web app opens the real app in a window over the page
 * instead of leaving the site. One implementation for every page: the React pages call
 * installTry() (main.tsx) and the static tool pages get the same function as an inline script
 * (TRY_SCRIPT, written by prerender). Plain DOM, no React, no dependencies.
 *
 * A tool link in the listings (data-try-app) opens the same window with the tool's details beside
 * the app: they are read from the tool's own page, so there is one source for them.
 *
 * Not on small screens (the app needs the room) and not for Ctrl/Cmd/Shift/middle clicks: those
 * open the app (or the tool's page) normally. The app allows being framed only by the website (Caddyfile, frame-ancestors).
 */
export function installTry(appOrigin: string): void {
  if ((window as unknown as { __devvyTry?: boolean }).__devvyTry) return;
  (window as unknown as { __devvyTry?: boolean }).__devvyTry = true;
  let box: HTMLDivElement | null = null;
  let lastFocus: Element | null = null;
  const close = () => {
    if (!box) return;
    box.remove(); box = null;
    document.documentElement.style.overflow = '';
    if (lastFocus instanceof HTMLElement) lastFocus.focus();
  };
  const open = (href: string, label: string, details?: string) => {
    if (box) { box.remove(); box = null; } else lastFocus = document.activeElement;
    box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Devvy Studio');
    box.style.cssText = 'position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(3,10,12,.72);backdrop-filter:blur(3px);padding:2.5vh 2vw';
    const panel = document.createElement('div');
    panel.style.cssText = 'display:flex;flex-direction:column;width:min(1500px,96vw);height:95vh;border-radius:12px;overflow:hidden;border:1px solid rgba(34,211,238,.35);background:#0b1215;box-shadow:0 30px 80px rgba(0,0,0,.55)';
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;gap:12px;height:38px;padding:0 10px 0 14px;font:12px/1 ui-sans-serif,system-ui,sans-serif;color:#9fb3b8;border-bottom:1px solid rgba(255,255,255,.08);flex-shrink:0';
    const title = document.createElement('span');
    title.textContent = label;
    title.style.cssText = 'flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
    const full = document.createElement('a');
    full.href = href; full.target = '_blank'; full.rel = 'noopener';
    full.textContent = 'Open in a full window ↗';
    full.style.cssText = 'color:#22d3ee;text-decoration:none';
    const x = document.createElement('button');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.textContent = '✕';
    x.style.cssText = 'width:28px;height:28px;border:0;border-radius:6px;background:transparent;color:#cfe0e4;font-size:14px;cursor:pointer';
    x.onclick = close;
    bar.append(title, full, x);
    const frame = document.createElement('iframe');
    frame.src = href;
    frame.title = 'Devvy Studio';
    frame.allow = 'clipboard-read; clipboard-write; fullscreen';
    frame.style.cssText = 'flex:1;width:100%;border:0;background:#0b1215';
    if (details) {
      // The tool's details on the left, read from its page (its article, without the links around it).
      const body = document.createElement('div');
      body.style.cssText = 'flex:1;display:flex;min-height:0';
      const side = document.createElement('aside');
      side.style.cssText = 'width:min(280px,26%);flex-shrink:0;overflow:auto;padding:14px 16px;border-right:1px solid rgba(255,255,255,.08);background:#0e171b';
      side.className = 'scroll-thin devvy-try-side';
      if (!document.getElementById('devvy-try-css')) {
        const css = document.createElement('style');
        css.id = 'devvy-try-css';
        css.textContent = '@media (max-width:1199px){.devvy-try-side{display:none}}'
          + '.devvy-try-side h1{font-size:17px;line-height:1.25;font-weight:600;color:#e6f1f3}.devvy-try-side h2{font-size:13px;font-weight:600;margin-top:16px;color:#cfe0e4}'
          + '.devvy-try-side p,.devvy-try-side li{font-size:12.5px;line-height:1.55;margin-top:8px;color:#9fb3b8}.devvy-try-side ol{margin-top:6px}.devvy-try-side li{margin-top:6px}.devvy-try-side pre{max-height:180px;font-size:11.5px}'
          + '.devvy-try-side .mt-6{margin-top:14px}.devvy-try-side img,.devvy-try-side [class*="h-[48px]"]{max-width:36px}';
        document.head.append(css);
      }
      side.textContent = 'Loading…';
      fetch(details).then((r) => r.text()).then((html) => {
        const art = new DOMParser().parseFromString(html, 'text/html').querySelector('article');
        if (!art) { side.remove(); return; }
        art.querySelectorAll('[data-try-skip], script').forEach((n) => n.remove());
        // Short: the name, one line on what it does, and the first steps. The full page has the rest.
        const pick: Node[] = [];
        const h1 = art.querySelector('h1');
        if (h1) pick.push(h1);
        const lead = Array.from(art.querySelectorAll('p')).find((q) => (q.textContent || '').trim().length > 60);
        if (lead) {
          const t = (lead.textContent || '').trim();
          const cut = t.length > 180 ? t.slice(0, t.lastIndexOf(' ', 180)) + '…' : t;
          const q = document.createElement('p'); q.textContent = cut; pick.push(q);
        }
        const steps = art.querySelector('#how-to')?.parentElement?.querySelector('ol');
        if (steps) {
          const h = document.createElement('h2'); h.textContent = 'How to use'; pick.push(h);
          Array.from(steps.children).slice(4).forEach((li) => li.remove());
          pick.push(steps);
        }
        side.textContent = '';
        side.append(...pick.map((n) => document.importNode(n, true)));
        const more = document.createElement('a');
        more.href = details; more.textContent = 'Full page for this tool →'; more.setAttribute('data-no-try', '');
        more.style.cssText = 'display:inline-block;margin-top:18px;color:#22d3ee;font-size:13px;text-decoration:none';
        side.append(more);
      }).catch(() => side.remove());
      body.append(side, frame);
      panel.append(bar, body);
    } else panel.append(bar, frame);
    box.append(panel);
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    document.body.append(box);
    document.documentElement.style.overflow = 'hidden';
    x.focus();
    try { (window as unknown as { devvyTrack?: (e: string, p?: Record<string, string>) => void }).devvyTrack?.('try-app', { path: location.pathname }); } catch { /* stats are optional */ }
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (window.innerWidth < 900) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.target === '_blank' || a.hasAttribute('data-no-try')) return;
    const app = a.getAttribute('data-try-app');
    if (app) { e.preventDefault(); open(app, a.getAttribute('data-try-label') || 'Devvy Studio', a.href); return; }
    let u: URL;
    try { u = new URL(a.href, location.href); } catch { return; }
    if (u.origin !== appOrigin) return;
    e.preventDefault();
    const tool = u.searchParams.get('tool');
    open(u.href, a.getAttribute('data-try-label') || (tool ? `Devvy Studio · ${tool.replace(/-/g, ' ')}` : 'Devvy Studio'));
  });
}

/** The same, as an inline script for the static pages. */
export const tryScript = (appOrigin: string) => `<script>(${installTry.toString()})(${JSON.stringify(appOrigin)});</script>`;
