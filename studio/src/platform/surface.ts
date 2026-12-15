/**
 * The surface the app runs on: the full desktop/web layout, or the phone layout (docs/guide/mobile.md).
 *
 * Like a company edition (platform/edition.ts) this is chosen when the app is built: VITE_SURFACE=mobile
 * builds the installable phone app (the PWA in dist-mobile/, and the Tauri Android and iOS apps). The
 * public web app also uses the phone layout automatically in a small or touch viewport. The web keeps
 * its full catalogue unless `?surface=mobile` explicitly asks for the mobile edition. `?surface=desktop`
 * keeps the full layout, and `?surface=auto` restores automatic selection.
 *
 * The mobile edition shows only the tools that make sense on a phone (core/mobile.ts) and never looks
 * for the local engine. The phone layout of the public website keeps the hosted web's tools and gates.
 *
 * No imports: anything can read it, including platform/files.ts, early in start-up.
 */
export type Surface = 'desktop' | 'mobile';

const KEY = 'devvy:surface';
const listeners = new Set<() => void>();
const mobileBuild = (): boolean => { try { return import.meta.env?.VITE_SURFACE === 'mobile'; } catch { return false; } };
const incomingLink = (): boolean => {
  if (typeof window === 'undefined') return false;
  const p = new URLSearchParams(window.location.search);
  return !!(p.get('tool') || p.get('studio') || (/(^|\/)open\/?$/.test(window.location.pathname) && window.location.hash.startsWith('#d=')));
};
const linkedWeb = !mobileBuild() && incomingLink();

function preference(): Surface | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search).get('surface');
  if (q === 'auto') {
    try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
    return null;
  }
  if (q === 'mobile' || q === 'desktop') {
    try { localStorage.setItem(KEY, q); } catch { /* storage blocked */ }
    return q;
  }
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'mobile' || saved === 'desktop' ? saved : null;
  } catch { return null; }
}

/** A narrow browser, or a touch device in landscape. Editors and desktop windows keep their shell. */
export function phoneViewport(): boolean {
  if (typeof window === 'undefined' || window.__DEVVY_HOST__ || '__TAURI_INTERNALS__' in window) return false;
  const width = window.innerWidth;
  if (width < 760) return true;
  if (width > 1024) return false;
  return !!(window.matchMedia?.('(pointer: coarse)')?.matches || navigator.maxTouchPoints > 1 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
}

let chosen = preference();
function detect(): Surface {
  if (mobileBuild()) return 'mobile';
  if (chosen) return chosen;
  // The public site adapts; a company edition keeps its own home and navigation.
  if (import.meta.env?.VITE_EDITION) return 'desktop';
  return phoneViewport() ? 'mobile' : 'desktop';
}

let current = detect();
export const surface = (): Surface => current;
/** The phone layout, whether automatic in the browser or explicitly selected. */
export const isMobile = (): boolean => current === 'mobile';
/** The native/PWA edition or an explicit preview: curated catalogue, no engine. Incoming web links keep every tool. */
export const isMobileEdition = (): boolean => mobileBuild() || (current === 'mobile' && chosen === 'mobile' && !linkedWeb);
/** The mobile build itself (PWA, Android, iOS), not the web app tried with ?surface=mobile. */
export const isMobileBuild = mobileBuild;

function check() {
  const next = detect();
  if (next === current) return;
  current = next;
  listeners.forEach((f) => f());
}

/** Automatic layout changes when a window is resized; explicit choices stay put. */
export function subscribeSurface(f: () => void): () => void {
  if (!listeners.size && typeof window !== 'undefined') window.addEventListener('resize', check);
  listeners.add(f);
  check();
  return () => {
    listeners.delete(f);
    if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('resize', check);
  };
}

/** Tests only. */
export function setSurfaceForTests(s: Surface | 'auto') { chosen = s === 'auto' ? null : s; current = detect(); listeners.forEach((f) => f()); }

function switchSurface(value: Surface | 'auto') {
  try { if (value === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, value); } catch { /* storage blocked */ }
  const u = new URL(window.location.href);
  if (value === 'auto') u.searchParams.delete('surface'); else u.searchParams.set('surface', value);
  window.location.href = u.toString();
}

/** Leave the phone layout in the web app (More › Use the full app). */
export function switchToFullApp() { switchSurface('desktop'); }
/** Go back to the automatic phone layout on a narrow public web window. */
export function switchToPhoneApp() { switchSurface(phoneViewport() ? 'auto' : 'mobile'); }
