/**
 * The surface the app runs on: the full desktop/web app, or the mobile edition (docs/guide/mobile.md).
 *
 * Like a company edition (platform/edition.ts) this is chosen when the app is built: VITE_SURFACE=mobile
 * builds the installable phone app (the PWA in dist-mobile/, and the Tauri Android and iOS apps). The
 * ordinary web app can also be tried as the mobile edition with `?surface=mobile` (and back with
 * `?surface=desktop`); the choice is remembered in this browser.
 *
 * The mobile edition has its own shell (src/mobile), shows only the tools that make sense on a phone
 * (core/mobile.ts says which, and why), and never looks for the local engine: everything runs in the
 * browser or WebView, so files never leave the device.
 *
 * No imports: anything can read it, including platform/files.ts, early in start-up.
 */
export type Surface = 'desktop' | 'mobile';

const KEY = 'devvy:surface';

function detect(): Surface {
  // Build-time choice: the mobile build is always mobile.
  try { if (import.meta.env?.VITE_SURFACE === 'mobile') return 'mobile'; } catch { /* not built by Vite */ }
  if (typeof window === 'undefined') return 'desktop';
  try {
    const q = new URLSearchParams(window.location.search).get('surface');
    if (q === 'mobile' || q === 'desktop') {
      if (q === 'mobile') localStorage.setItem(KEY, q); else localStorage.removeItem(KEY);
      return q;
    }
    return localStorage.getItem(KEY) === 'mobile' ? 'mobile' : 'desktop';
  } catch { return 'desktop'; }
}

let current: Surface = detect();

export const surface = (): Surface => current;
/** True in the mobile edition. */
export const isMobile = (): boolean => current === 'mobile';
/** The mobile build itself (PWA, Android, iOS), not the web app tried with ?surface=mobile. */
export const isMobileBuild = (): boolean => { try { return import.meta.env?.VITE_SURFACE === 'mobile'; } catch { return false; } };
/** Tests only. */
export function setSurfaceForTests(s: Surface) { current = s; }
/** Leave the mobile edition in the web app (More › Use the full app). */
export function switchToFullApp() {
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  const u = new URL(window.location.href);
  u.searchParams.set('surface', 'desktop');
  window.location.href = u.toString();
}
