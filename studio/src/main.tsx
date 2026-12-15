// First: the local engine's key goes on every request to it (desktop app and VS Code only).
import { installEngineKey } from './platform/engine';
import { hostConfig, inHost } from './platform/host';
import { isDesktop } from './platform/files';
// Saved data on this computer (the engine's database) is loaded before anything reads it.
import { startPersistence } from './platform/persist';
import { registerWorkflowPersistence } from './workflows/storage';
// Secret variable values, from the system keychain (the engine's, or VS Code's secret storage).
import { startSecrets } from './state/secrets';
import { HOSTED } from './platform/hosted';
// The web app paired with Devvy on this computer: decided before any tool reads the backend address.
import { localEngineActive, prepareLocalEngine, watchLocalEngine } from './platform/localEngine';
// The mobile edition (platform/surface.ts) has no engine: nothing to wait for.
import { isMobileEdition } from './platform/surface';

installEngineKey();
registerWorkflowPersistence();
// The desktop app starts its engine with the window, so give it a moment. VS Code starts it on demand
// and gives the page its key when one is running: with no key there is no engine to wait for (one
// quick try; a later exchange picks it up, or the editor reloads the page once the engine starts).
// The web app first finds Devvy on this computer if it is paired; then saved data, then secret
// values (a few seconds at most), so tools have them at once. A paired web page keeps its secrets
// in the computer's keychain like the desktop app; an unpaired one keeps them in the browser.
void prepareLocalEngine()
  .then(() => { watchLocalEngine(); return startPersistence({ engine: !isMobileEdition(), waitMs: isMobileEdition() ? 0 : isDesktop() ? 4000 : inHost() ? (hostConfig()?.engineKey ? 1500 : 0) : 1200 }); })
  .then(() => Promise.race([startSecrets({ hosted: HOSTED && !localEngineActive(), inHost: inHost() }), new Promise((r) => setTimeout(r, 3000))]))
  .catch(() => undefined)
  .then(() => import('./app-main'));
