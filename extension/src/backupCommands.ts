/**
 * Devvy: Export My Data… and Devvy: Import My Data… (backup.ts): one JSON file with everything Devvy
 * keeps for the user, to move to another computer or profile, or keep as a backup.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import { buildExport, describeExport, engineSecrets, EXPORTED_SETTINGS, mergeIds, mergeSecrets, parseExport, stamped } from './backup';
import { engineFetch } from './engineUtil';
import type { EngineConn } from './engine';
import { FAVORITES_KEY, RECENT_OPENED_KEY } from './browse';
import { ACCESS_KEY } from './access';
import { COLLECTION_STATE_KEY, cleanCollection, mergeCollections, type SyncHub } from './sync';
import { handleSecrets } from './secretVars';
import { userStore } from './userStore';
import { AppHost } from './appHost';
import { extensionVersion } from './report';
import type { AppCollections } from './appCollections';

/** VS Code global state that goes in an export. */
export const EXPORTED_STATE = [FAVORITES_KEY, RECENT_OPENED_KEY, 'devvy.recentTools', 'devvy.lastTool', COLLECTION_STATE_KEY, ACCESS_KEY];

interface Deps {
  hub: SyncHub; app: AppCollections; refresh: () => void;
  /** The running engine, whose keychain holds the secret values once it has run (engine.ts). */
  engine?: () => EngineConn | undefined;
}

/** Options the tests pass instead of answering dialogs. */
interface ExportOpts { secrets?: boolean }
interface ImportOpts { confirmed?: boolean }

const asUri = (v: unknown): vscode.Uri | undefined => (v instanceof vscode.Uri ? v : typeof v === 'string' && v ? vscode.Uri.file(v) : undefined);

export function registerBackupCommands(context: vscode.ExtensionContext, deps: Deps) {
  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  const fail = (what: string) => (e: unknown) => { void vscode.window.showErrorMessage(`${what}: ${e instanceof Error ? e.message : String(e)}`); return undefined; };

  cmd('devvy.exportData', async (target?: unknown, opts?: ExportOpts) => {
    let uri = asUri(target);
    let withSecrets = opts?.secrets === true;
    if (!uri) {
      const pick = await vscode.window.showQuickPick([
        { label: 'Without secret values', description: 'Recommended', detail: 'Secret variables are exported by name; enter their values again after importing.', secrets: false },
        { label: 'With secret values', detail: 'The file then holds your secret variable values (API keys, tokens), from VS Code and the engine\'s keychain, in plain text. Keep it somewhere safe.', secrets: true },
      ], { title: 'Export my Devvy data', placeHolder: 'Collections, favourites, recent tools, variables, settings, My Tools and each tool\'s state' });
      if (!pick) return undefined;
      withSecrets = pick.secrets;
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
      const name = `devvy-export-${new Date().toISOString().slice(0, 10)}.json`;
      uri = await vscode.window.showSaveDialog({ defaultUri: folder ? vscode.Uri.joinPath(folder, name) : undefined, filters: { 'Devvy export': ['json'] }, saveLabel: 'Export' });
      if (!uri) return undefined;
    }
    try {
      const config = vscode.workspace.getConfiguration('devvy');
      const settings: Record<string, unknown> = {};
      for (const k of EXPORTED_SETTINGS) { const v = config.inspect(k)?.globalValue; if (v !== undefined) settings[k] = v; }
      const state: Record<string, unknown> = {};
      for (const k of EXPORTED_STATE) { const v = context.globalState.get(k); if (v !== undefined) state[k] = v; }
      // Secret values only when the person chose them: VS Code's own, and the engine's keychain (#37).
      let secrets: Record<string, string> | undefined;
      let engineMissed = false;
      if (withSecrets) {
        const own = ((await handleSecrets(context.secrets, { op: 'list' })) as { values: Record<string, string> }).values;
        const conn = deps.engine?.();
        const fromEngine = await engineSecrets(conn, engineFetch);
        engineMissed = !!conn && fromEngine === undefined;
        secrets = mergeSecrets(own, fromEngine);
      }
      const data = buildExport({
        from: { extension: extensionVersion(), editor: `${vscode.env.appName} ${vscode.version}` },
        store: userStore().list(), collections: deps.app.entries(), state, settings, secrets,
      });
      await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(data, null, 1)));
      if (!opts) {
        const note = engineMissed ? ' The engine did not give its secret values, so only those VS Code keeps are in the file.' : '';
        void vscode.window.showInformationMessage(`Exported your Devvy data to ${path.basename(uri.path)}: ${describeExport(data)}.${note}`, 'Show file')
          .then((a) => { if (a) void vscode.commands.executeCommand('revealFileInOS', uri); });
      }
      return uri.fsPath;
    } catch (e) { return fail('Could not export your Devvy data')(e); }
  });

  cmd('devvy.importData', async (source?: unknown, opts?: ImportOpts) => {
    let uri = asUri(source);
    if (!uri) {
      const picked = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'Devvy export': ['json'] }, openLabel: 'Import', title: 'Import Devvy data' });
      uri = picked?.[0];
      if (!uri) return undefined;
    }
    try {
      const data = parseExport(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'));
      if (opts?.confirmed !== true) {
        const ok = await vscode.window.showWarningMessage(`Import ${path.basename(uri.path)}?`, {
          modal: true,
          detail: `It holds ${describeExport(data)}${data.exported ? `, exported ${data.exported.slice(0, 10)}` : ''}. What it holds replaces the same items here; nothing else is deleted. Open Devvy tabs reload to show it.`,
        }, 'Import');
        if (ok !== 'Import') return undefined;
      }
      const now = Date.now();
      await userStore().put(stamped(data.store, now));
      await deps.app.importEntries(stamped(data.collections, now));
      const st = data.state;
      const g = context.globalState;
      await deps.hub.setFavorites(mergeIds(st[FAVORITES_KEY], g.get(FAVORITES_KEY)));
      await g.update(RECENT_OPENED_KEY, mergeIds(st[RECENT_OPENED_KEY], g.get(RECENT_OPENED_KEY)).slice(0, 10));
      await g.update('devvy.recentTools', mergeIds(st['devvy.recentTools'], g.get('devvy.recentTools')).slice(0, 8));
      if (typeof st['devvy.lastTool'] === 'string' && !g.get('devvy.lastTool')) {
        await g.update('devvy.lastTool', st['devvy.lastTool']);
        void vscode.commands.executeCommand('setContext', 'devvy.hasLastTool', true);
      }
      if (st[COLLECTION_STATE_KEY] !== undefined) {
        const merged = mergeCollections(cleanCollection(st[COLLECTION_STATE_KEY]), cleanCollection(g.get(COLLECTION_STATE_KEY)));
        await deps.hub.collectionFromApp({ collection: merged });
      }
      if (st[ACCESS_KEY] !== undefined && g.get(ACCESS_KEY) === undefined) await g.update(ACCESS_KEY, st[ACCESS_KEY]);
      const config = vscode.workspace.getConfiguration('devvy');
      for (const [k, v] of Object.entries(data.settings)) await config.update(k, v, vscode.ConfigurationTarget.Global);
      if (data.secrets) await handleSecrets(context.secrets, { op: 'write', put: data.secrets });
      deps.refresh();
      const reloaded = AppHost.reloadAll();
      if (opts?.confirmed !== true) void vscode.window.showInformationMessage(`Imported your Devvy data${reloaded ? '; the open Devvy tabs were reloaded' : ''}.`);
      return { store: data.store.length, collections: data.collections.length, reloaded };
    } catch (e) { return fail('Could not import that file')(e); }
  });
}
