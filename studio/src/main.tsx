import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { syncUserTools } from './usertools/register';

syncUserTools();

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

// Development-only handle for driving the app from the console and automated checks.
if (import.meta.env.DEV || import.meta.env.VITE_SMOKE) {
  Promise.all([import('./state/store'), import('./core/registry'), import('./core/runner'), import('./platform/api')]).then(([store, registry, runner, platform]) => {
    (window as unknown as Record<string, unknown>).__devvy = { useStore: store.useStore, registry, runMode: runner.runMode, api: platform.api };
  });
}
