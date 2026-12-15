/**
 * Start-up of the mobile edition (platform/surface.ts), before the first render:
 * - the native/PWA edition (or an explicit preview) keeps only the phone catalogue (core/mobile.ts);
 *   the public website's automatic phone layout keeps every web tool;
 * - every download a tool starts (lib/util.ts `download`, and `<a download>` clicks from libraries such
 *   as jsPDF) goes to the share sheet (mobile/exportSheet.tsx) instead;
 * - no local engine: the app never looks for one, and tools that need it are not listed.
 */
import { allTools, setSurfaceFilter } from '~/core/registry';
import { modeOnMobile, onMobile } from '~/core/mobile';
import { useStore } from '~/state/store';
import { setDownloadHandler } from '~/lib/util';
import { isMobile, isMobileEdition } from '~/platform/surface';
import { isPassingThrough, offerFile } from './exportSheet';

let installed = false;
let filtered = false;
let full = 0;
/** Screens in the whole app, before the phone's filter (More: What is on the phone). */
export const fullToolCount = () => full || allTools().length;

export function installMobile() {
  if (!installed) {
    installed = true;
    full = allTools().length;
    interceptAnchorDownloads();
  }
  if (isMobileEdition() && !filtered) {
    filtered = true;
    setSurfaceFilter({ tool: onMobile, mode: modeOnMobile });
    useStore.getState().set({ backendUp: false });
    // On the phone edition the theme follows the system until the person picks one (More > Appearance).
    try {
      if (!localStorage.getItem('devvy:mobile-theme-set')) {
        localStorage.setItem('devvy:mobile-theme-set', '1');
        useStore.getState().pickTheme('system');
      }
    } catch { /* private mode: keep the default */ }
  }
  document.documentElement.dataset.surface = 'mobile';
  setDownloadHandler((blob, name) => offerFile(blob, name));
}

/** Resizing back to the full web layout must not leave the phone download handler in place. */
export function deactivateMobile() {
  if (document.documentElement.dataset.surface !== 'mobile') return;
  delete document.documentElement.dataset.surface;
  setDownloadHandler(null);
  if (filtered) { setSurfaceFilter(null); filtered = false; }
}

/** Libraries save with `<a download href=blob:…>`: catch those too (as platform/host.ts does in an editor). */
function interceptAnchorDownloads() {
  const handle = (a: HTMLAnchorElement): boolean => {
    if (!isMobile() || isPassingThrough() || !a.hasAttribute('download') || !a.href) return false;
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
