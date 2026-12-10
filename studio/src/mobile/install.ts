/**
 * Start-up of the mobile edition (platform/surface.ts), before the first render:
 * - the catalogue keeps only the tools and modes that are on for phones (core/mobile.ts);
 * - every download a tool starts (lib/util.ts `download`, and `<a download>` clicks from libraries such
 *   as jsPDF) goes to the share sheet (mobile/exportSheet.tsx) instead;
 * - no local engine: the app never looks for one, and tools that need it are not listed.
 */
import { allTools, setSurfaceFilter } from '~/core/registry';
import { modeOnMobile, onMobile } from '~/core/mobile';
import { useStore } from '~/state/store';
import { setDownloadHandler } from '~/lib/util';
import { isPassingThrough, offerFile } from './exportSheet';

let installed = false;
let full = 0;
/** Screens in the whole app, before the phone's filter (More: What is on the phone). */
export const fullToolCount = () => full;

export function installMobile() {
  if (installed) return;
  installed = true;
  full = allTools().length;
  setSurfaceFilter({ tool: onMobile, mode: modeOnMobile });
  useStore.getState().set({ backendUp: false });
  document.documentElement.dataset.surface = 'mobile';
  // On a phone the theme follows the system until the person picks one (More > Appearance).
  try {
    if (!localStorage.getItem('devvy:mobile-theme-set')) {
      localStorage.setItem('devvy:mobile-theme-set', '1');
      useStore.getState().pickTheme('system');
    }
  } catch { /* private mode: keep the default */ }
  setDownloadHandler((blob, name) => offerFile(blob, name));
  interceptAnchorDownloads();
}

/** Libraries save with `<a download href=blob:…>`: catch those too (as platform/host.ts does in an editor). */
function interceptAnchorDownloads() {
  const handle = (a: HTMLAnchorElement): boolean => {
    if (isPassingThrough() || !a.hasAttribute('download') || !a.href) return false;
    if (!/^(blob:|data:)/.test(a.href)) return false;
    const name = a.getAttribute('download') || 'download';
    fetch(a.href).then((r) => r.blob()).then((b) => offerFile(b, name)).catch((e) => console.error('[devvy] could not take the file', e));
    return true;
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patched(this: HTMLAnchorElement) {
    if (!handle(this)) click.call(this);
  };
  const dispatch = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function patched(this: HTMLAnchorElement, ev: Event) {
    if (ev.type === 'click' && handle(this)) return false;
    return dispatch.call(this, ev);
  };
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (a && handle(a)) e.preventDefault();
  }, true);
}
