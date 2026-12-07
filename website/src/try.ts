/**
 * "Try it here": a click on any link to the web app opens the real app in a window over the page
 * instead of leaving the site. One implementation for every page: the React pages call
 * installTry() (main.tsx) and the static tool pages get the same function as an inline script
 * (TRY_SCRIPT, written by prerender). Plain DOM, no React, no dependencies.
 *
 * Not on small screens (the app needs the room) and not for Ctrl/Cmd/Shift/middle clicks: those
 * open the app normally. The app allows being framed only by the website (Caddyfile, frame-ancestors).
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
  const open = (href: string, label: string) => {
    lastFocus = document.activeElement;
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
    panel.append(bar, frame);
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
