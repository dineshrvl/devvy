// First: the local engine's key goes on every request to it (desktop app and VS Code only).
import { installEngineKey } from './platform/engine';
import { inHost } from './platform/host';
import { isDesktop } from './platform/files';
// Saved data on this computer (the engine's database) is loaded before anything reads it.
import { startPersistence } from './platform/persist';
import { registerWorkflowPersistence } from './workflows/storage';
// The web app paired with Devvy on this computer: decided before any tool reads the backend address.
import { prepareLocalEngine, watchLocalEngine } from './platform/localEngine';

installEngineKey();
registerWorkflowPersistence();
// The desktop app starts its engine with the window, so give it a moment; VS Code starts it on demand.
void prepareLocalEngine()
  .then(() => { watchLocalEngine(); return startPersistence({ waitMs: isDesktop() ? 4000 : inHost() ? 1500 : 1200 }); })
  .then(() => import('./app-main'));
