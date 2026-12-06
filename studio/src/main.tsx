// First: in hosted builds this sets the backend address before anything else reads it.
import { startHosted } from './platform/hosted';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { syncUserTools } from './usertools/register';
import { useStore } from './state/store';
import { openToolFromUrl } from './platform/deeplink';
import { HostedChrome } from './shell/HostedGate';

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
