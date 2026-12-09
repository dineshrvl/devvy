/**
 * Devvy's tools for AI assistants (issue #23, backend/mcp_server.py, docs/guide/ai-assistants.md):
 *
 * - VS Code: an MCP server definition provider ("Devvy" in the MCP server list), so Copilot's agent
 *   mode can call Devvy's tools with no setup. It gives VS Code the running engine's address and
 *   key (kept in memory, never written anywhere), and starts or sets up the engine when VS Code
 *   starts the server. The API exists from VS Code 1.101; older versions skip it.
 * - Other editors (Cursor, Windsurf, Antigravity, Claude Desktop, Claude Code): the command
 *   "Devvy: Connect AI assistants..." shows the exact entry and file for each, writes it only after
 *   the user confirms, and can undo it (aiConfig.ts).
 * - The settings devvy.ai.enabled and devvy.ai.allowedTools are written to <data dir>/ai-tools.json,
 *   which the engine reads on every call.
 *
 * No language model tools (contributes.languageModelTools) as well: in VS Code the MCP server already
 * offers every tool to the agent, and VS Code's own guidance is to use MCP when there is a server;
 * registering both would list each tool twice in the tool picker.
 */
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import {
  NotPlainJson, OPT_IN_TOOLS, apply, entryFor, launcherPath, plan, preview, targets, undo, writeAiSettings, writeLauncher,
  type Plan, type Target, type UndoRecord,
} from './aiConfig';
import type { EngineConn, EngineManager } from './engine';
import { dataDir } from './engineUtil';

export const PROVIDER_ID = 'devvy.tools';
const UNDO_KEY = 'devvy.ai.undo';

export interface AiPrefs { enabled: boolean; allowedTools: string[] }

export function aiPrefs(): AiPrefs {
  const c = vscode.workspace.getConfiguration('devvy.ai');
  const allowed = c.get<unknown>('allowedTools');
  return { enabled: c.get('enabled') !== false, allowedTools: Array.isArray(allowed) ? allowed.filter((x): x is string => typeof x === 'string') : [] };
}

/** True when this VS Code can take an MCP server definition provider. */
export function canRegisterMcp(): boolean {
  const lm = (vscode as any).lm;
  return typeof lm?.registerMcpServerDefinitionProvider === 'function' && typeof (vscode as any).McpHttpServerDefinition === 'function';
}

/** The definition VS Code starts: the engine's /mcp over Streamable HTTP, with its key as a header. */
export function definitionFor(conn: EngineConn | undefined): unknown {
  const Http = (vscode as any).McpHttpServerDefinition;
  const url = conn ? `${conn.url.replace(/\/+$/, '')}/mcp` : 'http://127.0.0.1:9/mcp';
  const headers: Record<string, string> = conn?.key ? { 'X-Devvy-Key': conn.key } : {};
  return new Http('Devvy', vscode.Uri.parse(url), headers, conn?.version ?? undefined);
}

export class AiTools implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly changed = new vscode.EventEmitter<void>();
  /** Set once the provider is registered (VS Code 1.101 and later). */
  registered = false;

  constructor(private readonly context: vscode.ExtensionContext, private readonly engine: EngineManager) {
    this.syncSettings();
    this.refreshLauncher();
    this.disposables.push(this.changed);
    this.disposables.push(vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('devvy.ai')) return;
      this.syncSettings();
      this.changed.fire();
    }));
    this.disposables.push(engine.onDidChange(() => { this.refreshLauncher(); this.changed.fire(); }));
    this.registerProvider();
    this.disposables.push(vscode.commands.registerCommand('devvy.ai.connect', () => this.connect()));
    this.disposables.push(vscode.commands.registerCommand('devvy.ai.undoConnect', () => this.undoLast()));
    this.disposables.push(vscode.commands.registerCommand('devvy.ai.allowTools', () => this.chooseAllowed()));
  }

  dispose() { for (const d of this.disposables.splice(0)) d.dispose(); }

  /** devvy.ai.* to <data dir>/ai-tools.json. */
  private syncSettings() {
    const p = aiPrefs();
    try { writeAiSettings(dataDir(), { enabled: p.enabled, allow: p.allowedTools }); }
    catch (e) { this.engine.output.appendLine(`Could not save the AI tool settings: ${(e as Error).message}`); }
  }

  /** The launcher the other editors start, pointed at the engine in use. Returns its path, or undefined without an engine. */
  refreshLauncher(): string | undefined {
    const bin = this.engine.installedBin()?.bin;
    if (!bin || !fs.existsSync(bin)) return undefined;
    try {
      writeLauncher(dataDir(), bin);
      return launcherPath(dataDir());
    } catch (e) {
      this.engine.output.appendLine(`Could not write the MCP launcher: ${(e as Error).message}`);
      return undefined;
    }
  }

  /** What the provider gives VS Code now (for tests). */
  definitions(): unknown[] { return canRegisterMcp() && aiPrefs().enabled ? [definitionFor(this.engine.current)] : []; }

  private registerProvider() {
    if (!canRegisterMcp()) return;
    const lm = (vscode as any).lm;
    const provider = {
      onDidChangeMcpServerDefinitions: this.changed.event,
      provideMcpServerDefinitions: () => this.definitions(),
      // VS Code is about to start the server: make sure there is an engine (offers to set it up).
      resolveMcpServerDefinition: async (_def: unknown) => {
        const conn = this.engine.current ?? await this.engine.ensure({ interactive: true });
        if (!conn) return undefined;
        return definitionFor(conn);
      },
    };
    try {
      this.disposables.push(lm.registerMcpServerDefinitionProvider(PROVIDER_ID, provider));
      this.registered = true;
    } catch (e) {
      this.engine.output.appendLine(`Could not offer Devvy's tools to VS Code's AI: ${(e as Error).message}`);
    }
  }

  // ---------------------------------------------------------------- other editors

  private async connect() {
    let launcher = this.refreshLauncher();
    if (!launcher) {
      const pick = await vscode.window.showInformationMessage(
        'AI assistants in other editors use Devvy through its engine, which is not set up yet in VS Code.', { modal: true }, 'Set up the engine');
      if (pick !== 'Set up the engine') return;
      await this.engine.setup();
      launcher = this.refreshLauncher();
      if (!launcher) return;
    }
    const all = targets();
    const items = all.map((t) => ({
      label: t.label, description: t.found ? 'found on this computer' : 'not found', detail: t.file, picked: t.found, target: t,
    }));
    const vsNote = canRegisterMcp() ? 'VS Code (Copilot agent mode) gets Devvy automatically. ' : '';
    const chosen = await vscode.window.showQuickPick(items, {
      canPickMany: true, title: 'Connect AI assistants to Devvy', placeHolder: `${vsNote}Choose the editors to connect`, ignoreFocusOut: true,
    });
    if (!chosen?.length) return;

    const plans: { t: Target; p: Plan; entry: Record<string, unknown> }[] = [];
    const problems: string[] = [];
    for (const { target: t } of chosen) {
      const entry = entryFor(t, launcher);
      let text: string | undefined;
      try { text = fs.readFileSync(t.file, 'utf8'); } catch { text = undefined; }
      try { plans.push({ t, p: plan(t.file, text, t.key, entry), entry }); }
      catch (e) { problems.push(`${t.label}: ${(e as Error).message}`); }
    }
    const todo = plans.filter((x) => x.p.action !== 'none');
    const already = plans.filter((x) => x.p.action === 'none').map((x) => x.t.label);
    if (!todo.length) {
      void vscode.window.showInformationMessage([
        already.length ? `Already connected: ${already.join(', ')}.` : 'Nothing to change.', ...problems].join(' '));
      return;
    }
    const detail = [
      ...todo.map((x) => `${x.t.label}: ${x.p.action === 'replace' ? 'replace the "devvy" entry in' : 'add to'} ${x.p.existed ? '' : 'a new file '}${x.p.file}\n${preview(x.t.key, x.entry)}`),
      ...(already.length ? [`Already connected: ${already.join(', ')}.`] : []),
      ...problems,
      'Only the "devvy" entry is written; everything else in each file stays as it is. The entry starts Devvy\'s engine as an MCP server. It holds no key: the engine key is read when it runs. Network and workflow tools stay off until you allow them (Devvy: Choose which AI tools may reach the network or run code).',
    ].join('\n\n');
    const ok = await vscode.window.showWarningMessage(`Connect ${todo.map((x) => x.t.label).join(', ')} to Devvy?`, { modal: true, detail }, 'Connect');
    if (ok !== 'Connect') return;

    const records: UndoRecord[] = [];
    const failed: string[] = [];
    for (const x of todo) {
      try { const r = apply(x.p, x.t.key, x.entry); if (r) records.push(r); }
      catch (e) { failed.push(`${x.t.label}: ${(e as Error).message}`); }
    }
    if (records.length) await this.context.globalState.update(UNDO_KEY, records);
    const done = todo.filter((x) => records.some((r) => r.file === x.p.file)).map((x) => x.t.label);
    const msg = [done.length ? `Connected ${done.join(', ')} to Devvy. Restart ${done.length > 1 ? 'them' : 'it'} or reload its MCP servers to see the tools.` : '', ...failed].filter(Boolean).join(' ');
    const pick = await vscode.window.showInformationMessage(msg || 'Nothing was changed.', ...(records.length ? ['Undo'] : []), 'Read the guide');
    if (pick === 'Undo') await this.undoLast();
    else if (pick === 'Read the guide') void vscode.env.openExternal(vscode.Uri.parse('https://github.com/dineshrvl/devvy/blob/main/docs/guide/ai-assistants.md'));
  }

  private async undoLast() {
    const records = this.context.globalState.get<UndoRecord[]>(UNDO_KEY) ?? [];
    if (!records.length) {
      void vscode.window.showInformationMessage('There is no connection to undo.');
      return;
    }
    const lines = records.map((r) => { try { return undo(r); } catch (e) { return e instanceof NotPlainJson ? e.message : `${r.file}: ${(e as Error).message}`; } });
    await this.context.globalState.update(UNDO_KEY, undefined);
    void vscode.window.showInformationMessage(`Undone. ${lines.join(' ')}`);
  }

  private async chooseAllowed() {
    const now = new Set(aiPrefs().allowedTools);
    const info: Record<string, string> = {
      devvy_http_request: 'Send HTTP requests to any address (reaches the network)',
      devvy_run_workflow: 'Run your saved workflows (their steps may run code or shell commands and reach the network)',
    };
    const picks = await vscode.window.showQuickPick(OPT_IN_TOOLS.map((id) => ({ label: id, detail: info[id], picked: now.has(id) })), {
      canPickMany: true, title: 'AI tools that reach the network or run code', placeHolder: 'Allowed tools still ask you before each use in most editors', ignoreFocusOut: true,
    });
    if (!picks) return;
    await vscode.workspace.getConfiguration('devvy.ai').update('allowedTools', picks.map((p) => p.label), vscode.ConfigurationTarget.Global);
  }
}

