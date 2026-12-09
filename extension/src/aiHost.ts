/**
 * The editor's side of Devvy's AI tools that change or show things in VS Code (backend/ai_host.py,
 * backend/ai_author.py): open a tool in a tab with its inputs filled in, open a saved item, show a
 * result, and change the user's collections, saved requests, variables, workflows and My tools through
 * the same owners the views use (aiRecords.ts), so every open Devvy view updates at once.
 *
 * How the engine reaches the extension: the extension long-polls the engine (POST /api/ai/host/poll
 * with the engine key, held open up to 20 s) and posts each answer back (/api/ai/host/reply). That is
 * the simplest robust channel: no port or listener in the extension, nothing for other programs to
 * find, the same key and guard as every engine route, and it works the same whichever editor's AI
 * called the tool (Copilot in VS Code, or Cursor and Claude Code through the launcher while VS Code is
 * open). The tools stay MCP tools only: no `languageModelTools` as well, so VS Code lists each once.
 *
 * Only the actions below are answered, each with its arguments checked again here; anything else is
 * refused. A tool that is not in Devvy, a path outside Devvy's output folder or an unknown saved item
 * is an error the AI reads.
 */
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import type { EngineManager } from './engine';
import { dataDir } from './engineUtil';
import { ToolPanel, targetFor } from './toolPanel';
import { pageSlug } from './browse';
import { get, list, put, type Owners } from './aiRecords';

const POLL_TIMEOUT_MS = 35_000;
const SLUG = /^@?[\w.-]{1,120}$/;
const ID = /^[\w-]{1,100}$/;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

export class AiHost implements vscode.Disposable {
  readonly client = `vscode-${crypto.randomBytes(8).toString('hex')}`;
  private stopped = false;
  private abort: AbortController | undefined;
  private wake: (() => void) | undefined;
  /** Jobs answered, newest last (for tests and the output log). */
  readonly done: { action: string; ok: boolean; at: number }[] = [];
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly engine: EngineManager,
    private readonly owners: Owners,
    private readonly enabled: () => boolean,
  ) {
    this.disposables.push(engine.onDidChange(() => this.kick()));
  }

  start() { void this.loop(); }

  /** Poll again now (the engine moved, or the setting changed). */
  kick() { this.abort?.abort(); this.wake?.(); }

  dispose() {
    this.stopped = true;
    this.kick();
    for (const d of this.disposables.splice(0)) d.dispose();
  }

  private async pause(ms: number) {
    await new Promise<void>((r) => { const t = setTimeout(r, ms); this.wake = () => { clearTimeout(t); r(); }; });
    this.wake = undefined;
  }

  private async loop() {
    while (!this.stopped) {
      const conn = this.engine.current;
      if (!conn?.key || !this.enabled()) { await this.pause(5000); continue; }
      const ctrl = this.abort = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), POLL_TIMEOUT_MS);
      try {
        const r = await fetch(`${conn.url.replace(/\/+$/, '')}/api/ai/host/poll`, {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', 'X-Devvy-Key': conn.key },
          body: JSON.stringify({ client: this.client, focused: vscode.window.state.focused, editor: vscode.env.appName }),
        });
        if (r.status === 404 || r.status === 405) { await this.pause(60_000); continue; } // an engine without it
        if (!r.ok) { await this.pause(3000); continue; }
        const { jobs } = await r.json() as { jobs?: { id: string; action: string; params: unknown }[] };
        for (const job of jobs ?? []) void this.answer(conn, job);
      } catch {
        if (!this.stopped && !ctrl.signal.aborted) await this.pause(3000);
      } finally { clearTimeout(timer); }
    }
  }

  private async answer(conn: { url: string; key?: string }, job: { id: string; action: string; params: unknown }) {
    let body: Record<string, unknown>;
    try {
      body = { ok: true, result: await this.run(job.action, isObj(job.params) ? job.params : {}) ?? null };
    } catch (e) {
      body = { ok: false, error: (e as Error)?.message || String(e) };
    }
    this.done.push({ action: job.action, ok: body.ok === true, at: Date.now() });
    if (this.done.length > 50) this.done.shift();
    if (!body.ok) this.engine.output.appendLine(`[${new Date().toISOString()}] AI tool request ${job.action} refused: ${body.error}`);
    try {
      await fetch(`${conn.url.replace(/\/+$/, '')}/api/ai/host/reply`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Devvy-Key': conn.key ?? '' },
        body: JSON.stringify({ client: this.client, id: job.id, ...body }),
      });
    } catch { /* the engine went away: the tool call times out there */ }
  }

  /** One request from the engine. Exposed for tests. */
  async run(action: string, p: Record<string, any>): Promise<unknown> {
    switch (action) {
      case 'records.list': return list(this.owners, String(p.area));
      case 'records.get': return get(this.owners, String(p.area), String(p.kind), String(p.id));
      case 'records.put': return put(this.owners, String(p.area), p.ops);
      case 'ui.openTool': return this.openTool(p);
      case 'ui.openSaved': return this.openSaved(p);
      case 'ui.show': return this.show(p);
      case 'status': return {
        vscode: vscode.version, extension: this.context.extension?.packageJSON?.version,
        devvyTabs: ToolPanel.all().length, focused: vscode.window.state.focused,
      };
      default: throw new Error(`Unknown request ${action}`);
    }
  }

  private async openTool(p: Record<string, any>) {
    const slug = typeof p.tool === 'string' ? pageSlug(p.tool) : '';
    if (!SLUG.test(slug) || !targetFor(slug)) throw new Error(`Devvy has no tool called "${p.tool}". devvy_list_tools lists them.`);
    const tab = ToolPanel.open(this.context, slug);
    if (!tab) throw new Error(`Could not open ${slug}.`);
    const inputs = isObj(p.inputs) ? Object.fromEntries(Object.entries(p.inputs).filter(([, v]) => typeof v === 'string')) as Record<string, string> : undefined;
    const opt = isObj(p.options) ? p.options : undefined;
    const input = typeof p.input === 'string' ? p.input : undefined;
    if (input !== undefined || inputs || opt) {
      // A new tab takes the values once its page is up (else they would be lost as it starts).
      await Promise.race([tab.host.whenReady(), sleep(15_000)]);
      tab.host.open({ slug, input, inputs, opt });
    }
    return { tab: tab.key, title: tab.title };
  }

  private async openSaved(p: Record<string, any>) {
    const id = String(p.id ?? '');
    if (!ID.test(id)) throw new Error('Not a saved item id.');
    if (p.kind === 'item') {
      if (!this.owners.collections.records().some((r) => r.kind === 'item' && r.id === id)) throw new Error('No such saved item in Collections.');
      const key = await vscode.commands.executeCommand<string | undefined>('devvy.openAppCollectionItem', id);
      if (!key) throw new Error('This saved item\'s tool is not in this version of Devvy.');
      return { tab: key };
    }
    if (p.kind === 'request') {
      if (!(this.owners.requests.collection.requests as { id: string }[]).some((r) => r.id === id)) throw new Error('No such saved request.');
      return { tab: await vscode.commands.executeCommand<string | undefined>('devvy.openCollectionItem', id) };
    }
    if (p.kind === 'workflow') {
      if (!list(this.owners, 'workflows').some((r) => r.id === id)) throw new Error('No such workflow.');
      const tab = ToolPanel.open(this.context, 'workflows');
      if (!tab) throw new Error('Could not open Workflows.');
      tab.host.open({ slug: 'workflows', workflow: id });
      return { tab: tab.key };
    }
    throw new Error('kind must be item, request or workflow.');
  }

  private async show(p: Record<string, any>) {
    const title = typeof p.title === 'string' ? p.title.slice(0, 120) : undefined;
    if (typeof p.path === 'string') {
      // Only what Devvy's tools made (backend/mcp_server.py output_dir).
      const root = path.resolve(dataDir(), 'ai-output');
      const file = path.resolve(p.path);
      if (!file.startsWith(root + path.sep)) throw new Error('Only files in Devvy\'s output folder can be shown.');
      await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file), { preview: false });
      return { shown: path.basename(file) };
    }
    if (typeof p.text !== 'string') throw new Error('Give text or path.');
    if (typeof p.tool === 'string') return this.openTool({ tool: p.tool, input: p.text });
    const known = await vscode.languages.getLanguages();
    const language = typeof p.language === 'string' && known.includes(p.language) ? p.language : 'plaintext';
    const doc = await vscode.workspace.openTextDocument({ content: p.text, language });
    await vscode.window.showTextDocument(doc, { preview: false });
    return { shown: title ?? 'Untitled', language: doc.languageId };
  }
}
