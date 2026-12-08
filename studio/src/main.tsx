// First: the local engine's key goes on every request to it (desktop app and VS Code only).
import { installEngineKey } from './platform/engine';
import { inHost } from './platform/host';
import { isDesktop } from './platform/files';
// Saved data on this computer (the engine's database) is loaded before anything reads it.
import { startPersistence } from './platform/persist';
import { registerWorkflowPersistence } from './workflows/storage';
// Secret variable values, from the system keychain (the engine's, or VS Code's secret storage).
import { startSecrets } from './state/secrets';
import { HOSTED } from './platform/hosted';

installEngineKey();
registerWorkflowPersistence();
// The desktop app starts its engine with the window, so give it a moment; VS Code starts it on demand.
// Secret values are read before the app starts (a few seconds at most), so tools have them at once.
void startPersistence({ waitMs: isDesktop() ? 4000 : inHost() ? 1500 : 1200 })
  .then(() => Promise.race([startSecrets({ hosted: HOSTED, inHost: inHost() }), new Promise((r) => setTimeout(r, 3000))]))
  .catch(() => undefined)
  .then(() => import('./app-main'));
