// First: the local engine's key goes on every request to it (desktop app and VS Code only).
import { installEngineKey, whenEngineDown } from './platform/engine';
import { inHost, request } from './platform/host';
// Then: in hosted builds this sets the backend address before anything else reads it.
import { startHosted } from './platform/hosted';
// Desktop app: follow the engine it started (after hosted, as this reads the backend address).
import { followEngine } from './platform/desktopEngine';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { syncUserTools } from './usertools/register';
import { useStore } from './state/store';
import { openToolFromUrl } from './platform/deeplink';
import { HostedChrome } from './shell/HostedGate';
import { HOSTED } from './platform/hosted';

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

installEngineKey();
// In VS Code, a tool that needs the engine sets it up or starts it (the panel reloads once it is up).
if (inHost()) whenEngineDown(() => { void request('ensureEngine').catch(() => undefined); });
followEngine();
syncUserTools();
// Hosted mode only (VITE_HOSTED=1): accounts, and counting newly opened tools for the weekly nudge.
startHosted({ subscribeToolOpens: (cb) => useStore.subscribe((s, prev) => { if (s.tabs.length > prev.tabs.length) cb(); }) });
openToolFromUrl();

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /><HostedChrome /></React.StrictMode>);

// Development-only handle for driving the app from the console and automated checks.
if (import.meta.env.DEV || import.meta.env.VITE_SMOKE) {
  Promise.all([import('./state/store'), import('./core/registry'), import('./core/runner'), import('./platform/api')]).then(([store, registry, runner, platform]) => {
    (window as unknown as Record<string, unknown>).__devvy = { useStore: store.useStore, registry, runMode: runner.runMode, api: platform.api };
  });
}
