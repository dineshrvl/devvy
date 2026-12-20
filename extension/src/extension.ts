import * as vscode from 'vscode';
import { startEditionUpdates } from './editionUpdate';
import { checkWindowKnowsSettings, flushPendingSettings, initSafeSettings, readSetting, writeSetting } from './safeSettings';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { dataDir } from './engineUtil';
import { BackendStatus, ENTERPRISE_URL, SITE_URL, offerEnterprise } from './backend';
import { OSS, SERVERS, toolRequestIssueUrl } from './publicServers';
import { EngineManager, setEngineManager } from './engine';
import { loadCore, setCoreRoot } from './core';
import { editorFor, registerEditors, openEditors, EDITORS } from './editors';
import { StudioPanel } from './panel';
import { openSelectionInStudio, runLast, runOnSelection } from './selection';
import { ToolsTree, type Node } from './tree';
import { GROUP_BY, cleanGroupBy } from './toolGroups';
import { cleanMyTeam, resolveMyTeam, sameTeam, type MyTeam } from './myTeam';
import { ToolPanel } from './toolPanel';
import { favoriteEntry, pickRows, screenEntry } from './browse';
import { AppHost, openViews } from './appHost';
import { allowedOnly } from './access';
import { settings } from './settings';
import { applyBackendUrl } from './configChange';
import { listPaired, pairPortProblem, revokePaired, startPrompter } from './pairPrompt';
import { registerHelp } from './help';
import { registerShare } from './share';
import { keepExtensionState, userStore, UserStore } from './userStore';
import { openExternalUrl } from './report';
import { FORMS_HERE, looksLikeEmail, postForm, toolRequestBody, toolRequestMailto } from './forms';
import { UsageCounts } from './usage';
import { subscribeToUpdates } from './updatesBox';
import { MyTools, setMyTools } from './myTools';
import { AppCollections } from './appCollections';
import { registerAppCollectionCommands, savedToolTarget } from './appCollectionCommands';
import { treeIcon } from './toolPanel';
import { categoryName, FAVORITES_KEY, RECENT_OPENED_KEY } from './browse';
import { SyncHub } from './sync';
import { ApiCollectionsTree, AppCollectionsTree } from './collectionsTree';
import { registerTabCommands } from './tabCommands';
import { registerBackupCommands } from './backupCommands';
import { treeView } from './views';
import { Welcome } from './welcome';
import { AiTools } from './aiTools';
import { AppState } from './aiRecords';
import { fetchEngineStats, formatBytes, statsLines } from './runtimeStats';
import { aiUsageLine, readAiUsage } from './aiConfig';
import { IdleStopper } from './idleStop';
import { initRestFolders, offerWorkspaceCollection } from './restFolder';

export function activate(context: vscode.ExtensionContext) {
  // Before anything writes to it: an empty global state means a fresh install (welcome.ts).
  const welcome = new Welcome(context, context.globalState.keys());
  // A company edition's own VSIX updates from its hosted instance (nothing in the public extension).
  startEditionUpdates(context);
  setCoreRoot(context.extensionPath);
  // Favourites and recent tools outlive a reinstall: put back from the data folder if VS Code's state is empty.
  void keepExtensionState(context, [FAVORITES_KEY, RECENT_OPENED_KEY, 'devvy.recentTools', 'devvy.lastTool']).catch(() => undefined);
  const engine = new EngineManager(context.globalStorageUri.fsPath);
  setEngineManager(engine);
  registerHelp(context);
  // The API Client's collection folder: file access for the page, and the offer to open a workspace's collection.
  initRestFolders(context);
  context.subscriptions.push(vscode.commands.registerCommand('devvy.openApiCollection', () => offerWorkspaceCollection(true)));
  context.subscriptions.push(vscode.commands.registerCommand('devvy.openDataFolder', async () => {
    const file = vscode.Uri.file(userStore().file);
    try { await vscode.workspace.fs.stat(file); await vscode.commands.executeCommand('revealFileInOS', file); }
    catch { await vscode.env.openExternal(vscode.Uri.file(userStore().dir)); }
  }));
  activeEngine = engine;
  context.subscriptions.push(engine);
  void engine.whenDiscovered();
  const backend = new BackendStatus(engine);
  context.subscriptions.push(backend);
  // Our engine stops after a while with no Devvy view open and nothing running in it (idleStop.ts).
  const idle = new IdleStopper({
    minutes: () => settings().idleStopMinutes,
    ours: () => engine.current?.source === 'ours',
    views: openViews,
    stats: () => engine.current ? fetchEngineStats(engine.current.url, engine.current.key) : Promise.resolve(undefined),
    stop: async () => { await engine.stop(); void backend.check(); },
    log: (line) => engine.output.appendLine(`[${new Date().toISOString()}] ${line}`),
  });
  context.subscriptions.push(idle);
  // A website (the Devvy web app) asking to use Devvy on this computer: ask here when the desktop
  // app is not running to ask itself (pairPrompt.ts, backend/pairing.py).
  // Not in the open-source line: it has no web app, and its engine allows no website (engineUtil.ts engineEnv).
  if (SERVERS.webApp) context.subscriptions.push(startPrompter({
    conn: () => engine.current,
    ask: (message, req) => vscode.window.showWarningMessage(`${req.origin.replace(/^https?:\/\//, '')} wants to use Devvy on this computer`, { modal: true, detail: message }, 'Allow', 'Deny'),
    log: (line) => engine.output.appendLine(`[${new Date().toISOString()}] ${line}`),
  }));
  // The app in the panel reads its backend once, at load: when the engine comes up (or moves to
  // another port after a restart) reload the panel, whose state survives a reload. Document
  // editors are left alone, since reloading would drop unsaved edits; they use the engine from
  // the next time they are opened.
  context.subscriptions.push(engine.onDidChange((conn) => {
    // Say in the engine log when the web app cannot find this engine (no discovery port).
    const pairNote = conn?.key ? pairPortProblem(readEngineJson()) : undefined;
    if (pairNote) engine.output.appendLine(`[${new Date().toISOString()}] ${pairNote}`);
    // Ticks the walkthrough's engine step.
    void vscode.commands.executeCommand('setContext', 'devvy.engineReady', !!conn);
    for (const host of [StudioPanel.current?.host, ...ToolPanel.all().map((t) => t.host)]) if (conn && host?.stale(conn)) host.reload();
    void backend.check();
  }));

  // Devvy's tools for AI assistants: VS Code's MCP list, and the Connect AI Assistants command (aiTools.ts).
  const aiTools = new AiTools(context, engine);
  context.subscriptions.push(aiTools);

  registerEditors(context);
  context.subscriptions.push(vscode.window.registerWebviewPanelSerializer(StudioPanel.viewType, {
    async deserializeWebviewPanel(panel) { await engine.whenDiscovered(); StudioPanel.revive(panel, context); },
  }));
  context.subscriptions.push(vscode.window.registerWebviewPanelSerializer(ToolPanel.viewType, {
    async deserializeWebviewPanel(panel, state) { await engine.whenDiscovered(); ToolPanel.revive(panel, context, state); },
  }));
  const tree = new ToolsTree(context);
  initSafeSettings(context.globalState);
  void flushPendingSettings();
  checkWindowKnowsSettings(context.extension.packageJSON);
  tree.setGroupBy(readSetting('devvy', 'tools.groupBy'));
  // My team and My industry: the settings, the tree's pinned section, and the app in every Devvy tab (myTeam.ts).
  const readMyTeam = (): MyTeam => {
    return cleanMyTeam({ team: readSetting('devvy', 'myTeam'), industry: readSetting('devvy', 'myIndustry') }, tree.audienceList);
  };
  const writeMyTeam = async (v: MyTeam) => {
    if ((readSetting('devvy', 'myTeam') || null) !== v.team) await writeSetting('devvy', 'myTeam', v.team ?? '');
    if ((readSetting('devvy', 'myIndustry') || null) !== v.industry) await writeSetting('devvy', 'myIndustry', v.industry ?? '');
    tree.setMyTeam(v);
  };
  tree.setMyTeam(readMyTeam());
  AppHost.onMyTeam = async (params) => {
    const c = vscode.workspace.getConfiguration('devvy');
    const explicit = c.inspect('myTeam')?.globalValue !== undefined || c.inspect('myIndustry')?.globalValue !== undefined;
    const keep = resolveMyTeam(readMyTeam(), explicit, cleanMyTeam(params, tree.audienceList), params.initial === true);
    if (!sameTeam(keep, readMyTeam()) || (!explicit && (keep.team || keep.industry))) await writeMyTeam(keep);
    return keep;
  };
  // Tool access by role: the app sends the active role's rule; the tree, Open Tool and Run on Selection follow it (access.ts).
  AppHost.onToolAccess = (rule) => { void tree.setAccess(rule); };
  ToolPanel.onDidOpen = (key) => { void tree.opened(key); welcome.noteUse(); };
  // Opt-in anonymous usage counts: off by default, never with VS Code telemetry off (usage.ts).
  const usage = new UsageCounts(context);
  context.subscriptions.push(usage);
  AppHost.usage = usage;
  if (context.extensionMode !== vscode.ExtensionMode.Test) usage.start(); else usage.askEnabled = false;
  // Ticks the walkthrough's favourite step (a star in a tool's header counts too).
  const hasFavorites = () => void vscode.commands.executeCommand('setContext', 'devvy.hasFavorites', tree.favorites.length > 0);
  hasFavorites();
  context.subscriptions.push(tree.onDidChangeTreeData(hasFavorites));
  context.subscriptions.push(treeView('devvy.tools', { treeDataProvider: tree, showCollapseAll: true }));
  // Favourites and the API Client's collection, in step between the sidebar and every Devvy tab (sync.ts).
  const hub = new SyncHub(context.globalState, (msg, except) => AppHost.broadcast(msg, except));
  AppHost.sync = hub;
  context.subscriptions.push(tree.useHub(hub));
  // The app's Collections (saved tabs of any tool): kept by the extension in a file in the Devvy data
  // folder, shared by every Devvy view and window, with no engine needed (appCollections.ts).
  const collectionsDir = path.join(userStore().dir, 'vscode-collections');
  const app = new AppCollections(() => new UserStore(collectionsDir), (except) => AppHost.broadcast({ type: 'appCollections' }, except), new UserStore(collectionsDir).file);
  AppHost.appCollections = app;
  context.subscriptions.push(app.watch());
  // The user's own tools (My Tools), from the app's saved data: saved items of them open like any tool (myTools.ts).
  const mine = new MyTools(() => userStore());
  setMyTools(mine);
  // AI assistants change and open things through the same owners as the views (aiHost.ts, issue #32).
  const appState = new AppState(() => userStore(), (name, value) => {
    AppHost.broadcast({ type: 'shared', name, value });
    mine.noteShared(name, value);
  });
  AppHost.appState = appState;
  const aiHost = aiTools.startHost({
    collections: app, requests: hub, state: appState, store: () => userStore(),
    storeChanged: () => AppHost.broadcast({ type: 'storeChanged' }),
  });
  // Two views, as in the desktop app: Collections (the app's collections of saved tool tabs) and
  // API Collections (the API Client's saved requests and gRPC steps; its view id is the older one).
  const appTree = new AppCollectionsTree(app, (toolId) => {
    try {
      const t = savedToolTarget(toolId);
      return t ? { title: t.target.title, icon: treeIcon(context, t.target.icon, t.target.hue) } : undefined;
    } catch { return undefined; }
  });
  const apiTree = new ApiCollectionsTree(hub);
  context.subscriptions.push(treeView('devvy.appCollections', { treeDataProvider: appTree, showCollapseAll: true }));
  context.subscriptions.push(treeView('devvy.collections', { treeDataProvider: apiTree, showCollapseAll: true }));
  context.subscriptions.push(mine.onDidChange(() => appTree.refresh()));
  registerAppCollectionCommands(context, app, appTree);
  // Rename, duplicate, close other Devvy tabs, full screen, and opening saved requests (tabCommands.ts).
  registerTabCommands(context, hub);
  // Export My Data… and Import My Data… (backupCommands.ts).
  registerBackupCommands(context, { hub, app, engine: () => engine.current, refresh: () => { tree.refresh(); appTree.refresh(); apiTree.refresh(); } });

  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  cmd('devvy.openStudio', () => { StudioPanel.show(context); });

  // Every tool opens in an editor tab of its own (toolPanel.ts); a tree row passes its node.
  const openTool = async (arg: unknown, toSide = false) => {
    const slug = typeof arg === 'string' ? arg : treeSlug(arg);
    if (slug) return ToolPanel.open(context, slug, { toSide });
    const picked = await pickTool(tree);
    return picked ? ToolPanel.open(context, picked.slug, { toSide: toSide || picked.toSide }) : undefined;
  };
  // Share a tool, Devvy, or (in a tool tab) a result (share.ts).
  const toolInfo = (id: string | undefined) => {
    if (!id) return undefined;
    const e = loadCore().entries().find((x) => x.tool === id);
    return e ? { id, name: e.toolName } : undefined;
  };
  registerShare(context, {
    askActiveTab: () => {
      const host = ToolPanel.active()?.host ?? (StudioPanel.current?.panel.active ? StudioPanel.current.host : undefined);
      if (!host) return false;
      host.send({ type: 'share' });
      return true;
    },
    toolOf: (arg) => toolInfo(treeTool(arg)),
    pickTool: async () => { const p = await pickTool(tree); return toolInfo(p ? treeTool(p.slug) : undefined); },
    team: () => {
      const t = readMyTeam().team;
      const a = t ? tree.audienceList?.find((x) => x.kind === 'team' && x.id === t) : undefined;
      return t ? { id: t, name: a?.name ?? t } : undefined;
    },
    noteOpened: () => { void AppHost.usage?.handle({ op: 'use', tool: 'share' }).catch(() => undefined); },
  });
  cmd('devvy.openTool', (arg?: unknown) => openTool(arg));
  cmd('devvy.open', (arg?: unknown) => openTool(arg));
  cmd('devvy.searchTools', () => openTool(undefined));
  cmd('devvy.openToolToSide', (arg?: unknown) => openTool(arg, true));
  // Run a Tool in Bulk…: pick one of the tools that run once per row of a sheet or per file, and open it in Bulk.
  cmd('devvy.runToolInBulk', async (arg?: unknown) => {
    const slug = typeof arg === 'string' ? arg : treeSlug(arg);
    const picked = slug ? { slug, toSide: false } : await pickTool(tree, { bulk: true });
    return picked ? ToolPanel.open(context, picked.slug, { toSide: picked.toSide, bulk: true }) : undefined;
  });
  cmd('devvy.addFavorite', async (arg?: unknown) => {
    // No tool given (the walkthrough's button): pick one.
    if (arg === undefined) { const picked = await pickTool(tree); arg = picked?.slug; }
    const t = treeTool(arg);
    return t ? tree.setFavorite(t, true) : undefined;
  });
  cmd('devvy.removeFavorite', (arg?: unknown) => { const t = treeTool(arg); return t ? tree.setFavorite(t, false, treeSlug(arg)) : undefined; });
  cmd('devvy.clearRecent', () => tree.clearRecent());
  // The Tools view's title button: group by category, team or industry (the devvy.tools.groupBy setting).
  cmd('devvy.tools.groupBy', async (to?: unknown) => {
    let pick: string | undefined = typeof to === 'string' ? to : undefined;
    if (!pick) {
      const items = GROUP_BY.map((g) => ({ label: g.label, detail: g.detail, id: g.id, picked: g.id === tree.groupBy, description: g.id === tree.groupBy ? '(current)' : '' }));
      pick = (await vscode.window.showQuickPick(items, { title: 'Group the Devvy tools by' }))?.id;
    }
    if (!pick) return;
    await writeSetting('devvy', 'tools.groupBy', cleanGroupBy(pick));
    tree.setGroupBy(pick);
  });
  // Devvy: Choose My Team…: a team, then optionally an industry; or clear them.
  cmd('devvy.chooseMyTeam', async () => {
    const list = tree.audienceList ?? [];
    const cur = readMyTeam();
    type Pick = vscode.QuickPickItem & { id: string | null };
    const teams: Pick[] = [
      ...list.filter((a) => a.kind === 'team').map((a) => ({ label: a.name, id: a.id as string | null, description: a.id === cur.team ? '(current)' : '' })),
      { label: '', kind: vscode.QuickPickItemKind.Separator, id: null },
      { label: 'No team', id: null, detail: 'Clear My team and My industry: the Tools view lists every tool as before.' },
    ];
    const team = await vscode.window.showQuickPick(teams, { title: 'Choose My Team (1/2)', placeHolder: 'Its tools are pinned at the top of the Devvy Tools view' });
    if (!team) return;
    if (!team.id) { await writeMyTeam({ team: null, industry: null }); return; }
    const industries: Pick[] = [
      { label: 'Skip: no industry', id: null, description: cur.industry ? '' : '(current)' },
      ...list.filter((a) => a.kind === 'industry').map((a) => ({ label: a.name, id: a.id as string | null, description: a.id === cur.industry ? '(current)' : '' })),
    ];
    const industry = await vscode.window.showQuickPick(industries, { title: 'Choose My Industry (2/2, optional)', placeHolder: 'Adds its tools to the pinned section' });
    await writeMyTeam({ team: team.id, industry: industry ? industry.id : cur.industry });
  });
  cmd('devvy.openSettings', () => ToolPanel.open(context, '@settings'));
  cmd('devvy.openVariables', () => ToolPanel.open(context, '@settings/variables'));
  cmd('devvy.openConnections', () => ToolPanel.open(context, '@settings/connections'));
  cmd('devvy.openMyTools', () => ToolPanel.open(context, '@settings/tools'));
  cmd('devvy.openToolAccess', () => ToolPanel.open(context, '@settings/access'));

  cmd('devvy.runOnSelection', (arg?: unknown) => { welcome.noteUse(); return runOnSelection(context, typeof arg === 'string' ? arg : treeSlug(arg)); });
  cmd('devvy.getStarted', () => welcome.openWalkthrough());
  cmd('devvy.whatsNew', () => welcome.showAll());
  cmd('devvy.runLast', () => runLast(context));
  cmd('devvy.openSelectionInStudio', () => openSelectionInStudio(context));
  cmd('devvy.backendStatus', () => backend.explain());
  cmd('devvy.engine.setup', async () => {
    // Always answer: an engine already in use is shown, with a way to set it up again.
    const found = await engine.discover();
    if (!found) return engine.setup();
    const where = found.source === 'ours' ? 'started by this VS Code window' : found.source === 'shared' ? `shared with ${found.owner ?? 'another app'}` : found.source === 'manual' ? 'your own backend (devvy.backendUrl)' : 'a backend running at the default address';
    const pick = await vscode.window.showInformationMessage(`The Devvy engine is already running at ${found.url}${found.version ? ` (version ${found.version})` : ''}, ${where}.`, 'Engine status', ...(found.source === 'ours' ? ['Set up again'] : []));
    if (pick === 'Engine status') await engine.status();
    else if (pick === 'Set up again') return engine.setup({ force: true });
    return found;
  });
  cmd('devvy.engine.restart', () => engine.restart());
  cmd('devvy.engine.status', () => engine.status());
  cmd('devvy.engine.stop', async () => {
    const r = await engine.stop();
    void (r.stopped ? vscode.window.showInformationMessage(r.message) : vscode.window.showWarningMessage(r.message));
    void backend.check();
    return r;
  });
  cmd('devvy.connectedWebsites', async () => {
    const conn = engine.current ?? await engine.discover();
    if (!conn?.key) { void vscode.window.showInformationMessage('The Devvy engine is not running, so there are no connected websites to show.'); return; }
    try {
      const sites = await listPaired(conn);
      if (!sites.length) {
        const note = pairPortProblem(readEngineJson());
        void vscode.window.showInformationMessage(`No websites are connected to Devvy on this computer.${note ? ` ${note}` : ''}`);
        return;
      }
      const pick = await vscode.window.showQuickPick(sites.map((t) => ({
        label: t.origin.replace(/^https?:\/\//, ''), description: t.label,
        detail: `Allowed ${new Date(t.created * 1000).toLocaleDateString()}, last used ${new Date(t.last_used * 1000).toLocaleDateString()}. Choose to disconnect.`, id: t.id,
      })), { title: 'Connected websites', placeHolder: 'Websites you allowed to use Devvy on this computer. Choose one to disconnect it.' });
      if (!pick) return;
      await revokePaired(conn, pick.id);
      void vscode.window.showInformationMessage(`${pick.label} is disconnected from Devvy on this computer.`);
    } catch (e) { void vscode.window.showErrorMessage(`Connected websites: ${(e as Error).message}`); }
  });
  cmd('devvy.enterprise', () => (ENTERPRISE_URL ? vscode.env.openExternal(vscode.Uri.parse(ENTERPRISE_URL)) : offerEnterprise('Enterprise')));
  cmd('devvy.showUsageCounts', () => usage.show());
  cmd('devvy.subscribeUpdates', () => subscribeToUpdates());
  cmd('devvy.requestTool', async () => {
    // Sent to the licence server only when the user confirms the last step (backend/licensing/tool_requests.py).
    // The open-source line sends nothing: after two questions it opens a new GitHub issue, filled in, to submit there.
    const started = Date.now();
    const tool = await vscode.window.showInputBox({ title: `Request a tool (1/${FORMS_HERE ? 3 : 2})`, prompt: 'Which tool do you need?', placeHolder: 'For example: CSV to Parquet',
      validateInput: (v) => (v.trim() && v.trim().length < 2 ? 'A few more letters, please.' : undefined) });
    if (!tool?.trim() || tool.trim().length < 2) return;
    const detail = await vscode.window.showInputBox({ title: `Request a tool (2/${FORMS_HERE ? 3 : 2})`, prompt: FORMS_HERE ? 'What should it do? What goes in, what comes out. (Optional)' : 'What should it do? What goes in, what comes out. (Optional) Press Enter to open it as a GitHub issue; nothing is sent until you submit it there.', placeHolder: 'For example: convert a CSV file to Parquet, keeping column types' });
    if (detail === undefined) return;
    if (!FORMS_HERE) {
      void openExternalUrl(toolRequestIssueUrl(tool, detail, `Devvy extension ${String(context.extension.packageJSON.version ?? '')} · ${vscode.env.appName} ${vscode.version}`));
      return;
    }
    const email = await vscode.window.showInputBox({ title: 'Request a tool (3/3)', prompt: "Your email, if you'd like us to tell you when it's ready (optional). It is used only for this request. Press Enter to send.",
      placeHolder: 'you@example.com', validateInput: (v) => (v.trim() && !looksLikeEmail(v) ? 'That does not look like an email address. Leave it empty to send without one.' : undefined) });
    if (email === undefined) return;
    const body = toolRequestBody(tool, detail, email, backend.plan, Date.now() - started);
    const OPEN_ON_SITE = `Open on ${SERVERS.homeName}`;
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Sending your request…' }, () => postForm('requests', body));
      void vscode.window.showInformationMessage(`Thanks, we got it.${body.notify ? ` We will email ${body.email} when ${body.tool} is ready.` : ''}`);
    } catch (e) {
      const pick = await vscode.window.showWarningMessage(`Your request was not sent: ${(e as Error).message}`, 'Send by email instead', OPEN_ON_SITE);
      if (pick === 'Send by email instead') void openExternalUrl(toolRequestMailto(body));
      else if (pick === OPEN_ON_SITE) void openExternalUrl(`${SITE_URL}/?${new URLSearchParams({ tool: body.tool, plan: backend.plan }).toString()}#request`);
    }
  });

  cmd('devvy.diagnostics', async () => {
    // Any open Devvy tab will do; else the full app opens beside the editor.
    const host = ToolPanel.all()[0]?.host ?? StudioPanel.show(context, { background: true }).host;
    await host.whenReady();
    const r = await host.selfTest();
    const up = await backend.check();
    const lines = [...Object.entries(r).map(([k, v]) => `${k}: ${v}`), `backend (${engine.current?.url ?? settings().backendUrl}${engine.current ? `, ${engine.current.source}` : ''}): ${up ? 'running' : 'not running'}`];
    // Memory of the engine and of each process it started (GET /api/engine/status).
    const stats = up && engine.current && engine.current.source !== 'manual' ? await fetchEngineStats(engine.current.url, engine.current.key) : undefined;
    if (stats) lines.push(`engine ${stats.version}, owner ${stats.owner}`, ...statsLines(stats, true));
    lines.push(aiUsageLine(readAiUsage(dataDir())));
    lines.push(`extension host memory: ${formatBytes(process.memoryUsage().rss)}`, `VS Code ${vscode.version}`);
    const doc = await vscode.workspace.openTextDocument({ content: `Devvy diagnostics\n\n${lines.join('\n')}\n`, language: 'plaintext' });
    await vscode.window.showTextDocument(doc, { preview: true });
    return r;
  });

  cmd('devvy.openWithDevvy', async (uri?: vscode.Uri) => {
    uri ??= vscode.window.activeTextEditor?.document.uri;
    if (!uri) return;
    const kind = editorFor(uri.path);
    if (!kind) { void vscode.window.showInformationMessage(`Devvy has no viewer for ${path.extname(uri.path) || 'this file'}.`); return; }
    await vscode.commands.executeCommand('vscode.openWith', uri, kind.viewType);
  });

  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration('devvy.backendUrl')) void applyBackendUrl(engine, [StudioPanel.current?.host, ...ToolPanel.all().map((t) => t.host)]).then(() => backend.start());
    // The content policy is fixed when a view's page is built: rebuild open views so they allow a new host.
    if (e.affectsConfiguration('devvy.previewHosts')) AppHost.reloadAll();
    else if (e.affectsConfiguration('devvy.checkBackend')) backend.start();
    // Open views follow devvy.theme at once (studio/src/platform/host.ts).
    if (e.affectsConfiguration('devvy.theme')) AppHost.broadcast({ type: 'theme', setting: settings().theme });
    if (e.affectsConfiguration('devvy.tools.groupBy')) tree.setGroupBy(readSetting('devvy', 'tools.groupBy'));
    if (e.affectsConfiguration('devvy.myTeam') || e.affectsConfiguration('devvy.myIndustry')) {
      const v = readMyTeam();
      tree.setMyTeam(v);
      AppHost.broadcast({ type: 'myTeam', ...v });
    }
  }));

  void vscode.commands.executeCommand('setContext', 'devvy.hasLastTool', !!context.globalState.get('devvy.lastTool'));
  welcome.start();
  // The extension's API: used by its integration tests (test/vscode), not a public contract.
  return {
    /** Devvy's tools for AI assistants (aiTools.ts): whether VS Code took the MCP provider, and its definitions now. */
    ai: () => ({
      registered: aiTools.registered, definitions: () => aiTools.definitions(), host: aiHost,
      undo: (count = 1) => aiTools.undoAi(count, false),
    }),
    editors: EDITORS.map((e) => e.viewType),
    core: () => loadCore(),
    panel: () => StudioPanel.current?.host,
    /** What a page's My team request gets (myTeam.ts): the values to keep, saved as the settings. */
    myTeamFromApp: (params: Record<string, unknown>) => AppHost.onMyTeam?.(params),
    /** The tool tab for a slug, if open. */
    tool: (slug: string) => ToolPanel.find(slug)?.host,
    toolTabs: () => ToolPanel.all().map((t) => ({ key: t.key, title: t.panel.title })),
    /** The tool tab with this key (a second tab of a tool: 'json-tools~2'), if open. */
    toolTab: (key: string) => ToolPanel.all().find((t) => t.key === key)?.host,
    /** Restore a tool tab from its webview state, as VS Code does after Reload Window; returns its key. */
    reviveToolTab: (state: unknown) => {
      const panel = vscode.window.createWebviewPanel(ToolPanel.viewType, 'Devvy', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
      ToolPanel.revive(panel, context, state);
      return ToolPanel.all().find((t) => t.panel === panel)?.key;
    },
    /** Favourites and the collection as the sidebar has them. */
    sync: () => hub,
    /** The app's Collections as the sidebar has them. */
    appCollections: () => app,
    /** The Collections view (the app's collections) and the API Collections view (saved requests). */
    appCollectionsTree: () => appTree,
    apiCollectionsTree: () => apiTree,
    /** The user's own tools as the sidebar knows them. */
    myTools: () => mine,
    tree: () => tree,
    editor: (uri: vscode.Uri) => openEditors.get(uri.toString()),
    engine: () => engine,
    welcome: () => welcome,
    /** The app's saved data (userStore.ts) and a VS Code global state value. */
    userStore: () => userStore(),
    globalState: (key: string) => context.globalState.get(key),
  };
}

/** engine.json of the running engine (the desktop app's or ours), as text, or undefined. */
function readEngineJson(): string | undefined {
  try { return fs.readFileSync(path.join(dataDir(), 'engine.json'), 'utf8'); } catch { return undefined; }
}

/** A tree row passed as the argument of an inline action. */
function treeSlug(arg: unknown): string | undefined {
  const e = (arg as { entry?: { slug?: string } } | undefined)?.entry;
  return typeof e?.slug === 'string' ? e.slug : undefined;
}

/** The tool (screen id) of a tree row, or a slug given to the command. */
function treeTool(arg: unknown): string | undefined {
  if (typeof arg === 'string') return screenEntry(loadCore().entries(), arg)?.tool ?? arg;
  const e = (arg as Node | undefined);
  return e && e.kind === 'tool' ? e.entry.tool : undefined;
}

type ToolPick = vscode.QuickPickItem & { slug?: string };

/** Search every tool, mode and alias: favourites and recent first. Each row can open to the side. */
function pickTool(tree: ToolsTree, o: { bulk?: boolean } = {}): Promise<{ slug: string; toSide: boolean } | undefined> {
  // Only the tools the active role may use (access.ts); for Run a Tool in Bulk…, only those that run in bulk.
  const entries = allowedOnly(tree.access, loadCore().entries()).filter((e) => e.listed !== false && (!o.bulk || e.bulk));
  const side: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('split-horizontal'), tooltip: 'Open to the Side' };
  const cats = loadCore().categories?.();
  const item = (e: (typeof entries)[number]): ToolPick => ({
    label: e.name, description: e.name === e.toolName ? categoryName(e.category, cats) : `${e.toolName} · ${categoryName(e.category, cats)}`, detail: e.description, slug: e.slug, buttons: [side],
  });
  const pinned = (ids: string[]) => ids.map((id) => favoriteEntry(entries, id)).filter((e): e is (typeof entries)[number] => !!e).map(item);
  const favs = pinned(tree.favorites), recent = pinned(tree.recent.filter((r) => !tree.favorites.includes(r)));
  const all = entries.map(item);
  const itemsFor = (filter: string): ToolPick[] => pickRows(favs, recent, all, filter)
    .map((r) => ('separator' in r ? { label: r.separator, kind: vscode.QuickPickItemKind.Separator } : r.item));
  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick<ToolPick>();
    qp.items = itemsFor('');
    // Typing a filter drops the Favorites and Recent sections, so each tool is listed once (#39).
    let filtering = false;
    qp.onDidChangeValue((v) => {
      const now = !!v.trim();
      if (now !== filtering) { filtering = now; qp.items = itemsFor(v); }
    });
    qp.placeholder = o.bulk ? `Run in bulk, on a sheet of rows or a folder of files: search ${entries.length} Devvy tools` : `Search ${entries.length} Devvy tools`;
    qp.matchOnDescription = true;
    qp.matchOnDetail = true;
    let done = false;
    const finish = (v: { slug: string; toSide: boolean } | undefined) => { if (done) return; done = true; resolve(v); qp.hide(); };
    qp.onDidAccept(() => { const s = qp.selectedItems[0]?.slug; finish(s ? { slug: s, toSide: false } : undefined); });
    qp.onDidTriggerItemButton((e) => { if (e.item.slug) finish({ slug: e.item.slug, toSide: true }); });
    qp.onDidHide(() => { finish(undefined); qp.dispose(); });
    qp.show();
  });
}

let activeEngine: EngineManager | undefined;

/** Stop the engine this window started (a shared one is left running). Disposables do the rest. */
export function deactivate() { activeEngine?.dispose(); activeEngine = undefined; }

