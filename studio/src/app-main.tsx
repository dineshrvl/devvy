/** The app itself, started by main.tsx once saved data on this computer is loaded. */
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { syncUserTools } from './usertools/register';
import { installAccess } from './access/runtime';
import { useStore } from './state/store';
import { openToolFromUrl } from './platform/deeplink';
import { HostedChrome } from './shell/HostedGate';
import { HOSTED, startHosted } from './platform/hosted';
import { inHost, request } from './platform/host';
import { whenEngineDown } from './platform/engine';
import { followEngine } from './platform/desktopEngine';
import { startDesktopPrompter } from './platform/pairPrompt';
import { isDesktop } from './platform/files';
import { startPersistenceNotices } from './platform/persistNotices';
import { initToolView } from './platform/hostApp';
import { connectSecretsToStore } from './state/secrets';
import { watchConnectionSecrets } from './legacy/lib/connections';
import { startEdition } from './platform/editionStart';
import { startCompany } from './platform/companyServer';
import { isMobile } from './platform/surface';

// Visit counting (no cookies, no IPs stored) on the hosted web app only, never in the desktop app or VS Code.
if (HOSTED) { const s = document.createElement('script'); s.defer = true; s.src = '/s.js'; s.dataset.site = 'app'; document.head.appendChild(s); }

// A tab left open across a deploy asks for code files the new deploy no longer has. Reload once to
// pick up the new version, instead of showing a tool that cannot load. At most once a minute, so a
// file that is really missing does not reload in a loop.
window.addEventListener('vite:preloadError', (e) => {
  try {
    const last = Number(sessionStorage.getItem('devvy:reloadedForDeploy') || 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem('devvy:reloadedForDeploy', String(Date.now()));
  } catch { return; }
  e.preventDefault();
  window.location.reload();
});

// In VS Code, a tool that needs the engine sets it up or starts it (the panel reloads once it is up).
if (inHost()) whenEngineDown(() => { void request('ensureEngine').catch(() => undefined); });
followEngine();
// A website asking to use Devvy on this computer (backend/pairing.py): the desktop app asks the user.
if (isDesktop()) startDesktopPrompter();
startPersistenceNotices();
// Secret variable values: filled in from the keychain, plain ones from older versions moved there, changes saved.
connectSecretsToStore(useStore);
watchConnectionSecrets();
// A company edition (VITE_EDITION): its tools, hidden tools, look and title. Nothing in the public app.
startEdition();
syncUserTools();
// Tool access by role, before the first render so no list shows a turned-off tool.
installAccess();
// Hosted mode only (VITE_HOSTED=1): accounts, and counting newly opened tools for the weekly nudge.
startHosted({ subscribeToolOpens: (cb) => useStore.subscribe((s, prev) => { if (s.tabs.length > prev.tabs.length) cb(); }) });
openToolFromUrl();
// The company server (Settings › Where tools run): is this device signed in to it? Never blocks the app.
void startCompany();
// A result shared as a link (/open#d=…): decoded and checked on this device, loaded only then (platform/shareReceive.ts).
if (!inHost() && /(^|\/)open\/?$/.test(window.location.pathname) && window.location.hash.startsWith('#d=')) {
  void import('./platform/shareReceive').then((m) => { m.receiveSharedLink(); }).catch((e) => console.warn('[devvy] could not open the share link', e));
}
// One tool in its own VS Code editor tab: that tool's tab, restored or new (nothing elsewhere).
initToolView();

const render = (root: React.ReactNode) => ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{root}</React.StrictMode>);
// The mobile edition (platform/surface.ts): its own shell and the phone's catalogue, loaded only there.
if (isMobile()) {
  void import('./mobile/boot').then(({ installMobile, MobileApp }) => { installMobile(); render(<MobileApp />); });
} else {
  render(<><App /><HostedChrome /></>);
}

// Handle for driving the app from the console and automated checks: the dev server, or a test build
// made with `vite build --mode smoke`. Never in a production build (whatever its environment says).
if (import.meta.env.DEV || import.meta.env.MODE === 'smoke') {
  Promise.all([import('./state/store'), import('./core/registry'), import('./core/runner'), import('./platform/api')]).then(([store, registry, runner, platform]) => {
    (window as unknown as Record<string, unknown>).__devvy = { useStore: store.useStore, registry, runMode: runner.runMode, api: platform.api };
  });
}
