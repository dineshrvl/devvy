/**
 * The local engine (docs/engine.md): the backend that runs on the user's computer for the tools a
 * web page cannot run. The extension finds it or sets it up itself; the user never runs a server.
 *
 * ensure() looks, in order, for:
 * 1. A backend the user set in `devvy.backendUrl` (anything but the default): used as it is, no key.
 * 2. A running engine named in <data dir>/engine.json that answers its health check. This is how
 *    VS Code shares the desktop app's engine.
 * 3. A backend already answering at the default address (someone running the backend by hand),
 *    only when its health check says it is a Devvy engine of this generation. An older backend
 *    there (the removed Devvy desktop app left one on 127.0.0.1:8001, with an old policy) is never
 *    used: the user is told once, and Devvy starts its own engine on a free port.
 * 4. An engine unpacked in the extension's global storage (or DEVVY_ENGINE_BIN): started for this
 *    window, with a fresh key, and stopped when VS Code closes (--parent-pid, and killed on deactivate).
 * 5. Interactive only: one prompt to download it (about 100 MB; the size comes from the release
 *    manifest when it can be read), checked against the release's sha256.
 *
 * Updates: each build is unpacked into its own folder (<version>+<sha12>, engineUtil.ts). Once a day,
 * after our engine starts, the release list is read in the background; a newer build is downloaded
 * and checked, kept as "pending", and used from the next start ("Restart engine to update"). It
 * becomes current, and older copies are deleted, only once it has started healthy; if it does not
 * start, the previous copy is started instead and that build is not tried again.
 */
import * as vscode from 'vscode';
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SERVERS } from './publicServers';
import { EDITION_RELEASES } from './editionUpdate';
import {
  DEFAULT_BACKEND_URL, MIN_ENGINE_API, Tail, binaryPath, dataDir, download, engineEnv, freePort, healthy, installedEngine, isCurrentEngine, makeKey,
  moveDir, networkReason, parseEngineLine, pickAsset, probe, proxyEnv, readEngineInfo, sizeLabel, unzipSafely, verifySha256, type EngineInfo,
  installDirName, pendingEngine, readRecord, readUpdateState, updateAction, updateCheckDue, writeRecord, writeUpdateState,
  type EngineAsset, type Installed,
} from './engineUtil';
import { settings } from './settings';
import { fetchEngineStats, memoryLine, statsLines } from './runtimeStats';
import { aiUsageLine, readAiUsage } from './aiConfig';
import { REPORT_ACTION, openReport } from './report';

// A company edition with its own update server lists its engine there (editionUpdate.ts). Otherwise the
// line's list (publicServers.ts): in the open-source line, engine.json of this repository's latest GitHub Release.
export const MANIFEST_URL = EDITION_RELEASES ? `${EDITION_RELEASES}/engine/engine.json` : SERVERS.engineManifest;
/** Where a person can download the engine themselves (shown when setting it up fails). */
export const RELEASES_URL = 'https://github.com/dineshrvl/devvy/releases/latest';
/**
 * What the app pages get as their backend while no engine is in use and the default address is
 * taken by an old engine: a port nothing listens on, so the page sees "not running" and asks
 * VS Code to start the engine, instead of using the old one.
 */
export const NO_BACKEND_URL = 'http://127.0.0.1:9';

export type EngineSource = 'manual' | 'shared' | 'local' | 'ours';
export interface EngineConn {
  url: string;
  key?: string;
  source: EngineSource;
  version?: string;
  owner?: string;
  pid?: number;
}

// The first start after unpacking can be slow: antivirus software checks every new file.
const READY_TIMEOUT_MS = 120_000;
const RESTARTS = 3;
const RESTART_WINDOW_MS = 5 * 60_000;
const EXIT_ALREADY_RUNNING = 3;
/** The engine stopped because this window asked it to (POST /api/engine/stop): not a crash. */
const EXIT_STOPPED = 76;

/** The user set devvy.backendUrl to their own backend. */
export function manualBackendUrl(): string | undefined {
  const url = settings().backendUrl;
  return url && url !== DEFAULT_BACKEND_URL ? url : undefined;
}

export class EngineManager implements vscode.Disposable {
  readonly output = vscode.window.createOutputChannel('Devvy engine');
  private conn: EngineConn | undefined;
  private child: ChildProcess | undefined;
  private stopping = false;
  private crashes: number[] = [];
  private pending: Promise<EngineConn | undefined> | undefined;
  private readonly changed = new vscode.EventEmitter<EngineConn | undefined>();
  /** Fires when the engine in use changes (started, restarted on a new port, stopped). */
  readonly onDidChange = this.changed.event;

  /** A backend at the default address that is not a current Devvy engine (not used). */
  private foreign: { url: string; version?: string } | undefined;
  private foreignTold = false;

  constructor(private readonly storageDir: string) {}

  /**
   * The backend address for app pages and the headless runner: the engine in use; else the user's
   * own backend; else the default address, unless an old engine sits there.
   */
  pageBackendUrl(): string {
    return this.conn?.url ?? manualBackendUrl() ?? (this.foreign ? NO_BACKEND_URL : DEFAULT_BACKEND_URL);
  }

  /** The old engine at the default address, if one was found. */
  get oldEngine() { return this.foreign; }

  private firstLook: Promise<unknown> | undefined;
  /**
   * Resolves once the first look for a running engine (at activation) is done, or after 3 s:
   * views wait for it so they are built with the engine's address instead of reloading later.
   */
  whenDiscovered(): Promise<void> {
    this.firstLook ??= this.discover().catch(() => undefined);
    return Promise.race([this.firstLook, new Promise((r) => setTimeout(r, 3000))]).then(() => undefined);
  }

  /** The engine in use now, without checking it. */
  get current(): EngineConn | undefined { return this.conn; }

  private set(conn: EngineConn | undefined) {
    const before = this.conn;
    this.conn = conn;
    if (before?.url !== conn?.url || before?.key !== conn?.key) this.changed.fire(conn);
  }

  private log(line: string) { this.output.appendLine(`[${new Date().toISOString()}] ${line}`); }

  /**
   * An engine to talk to: {url, key}, or undefined when there is none (and, if interactive, the
   * user said not now or setting it up failed: they were told why).
   */
  ensure(opts: { interactive: boolean }): Promise<EngineConn | undefined> {
    // One at a time: a second caller waits for the same answer instead of starting a second engine.
    if (this.pending) return this.pending.then((c) => c ?? (opts.interactive ? this.ensure(opts) : undefined));
    this.pending = this.doEnsure(opts).finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async doEnsure({ interactive }: { interactive: boolean }): Promise<EngineConn | undefined> {
    const found = await this.discover();
    if (found) return found;
    const manual = manualBackendUrl();
    if (manual) {
      // The user's own backend: never start or download an engine in its place.
      if (interactive) {
        void vscode.window.showErrorMessage(`Devvy's backend at ${manual} (devvy.backendUrl) is not answering. Start it, or clear the setting to let Devvy run its own engine.`, 'Open settings')
          .then((p) => { if (p) void vscode.commands.executeCommand('workbench.action.openSettings', 'devvy.backendUrl'); });
      }
      return undefined;
    }
    if (this.installedBin()) {
      try { return await this.start(); } catch (e) {
        this.log(`start failed: ${(e as Error).message}`);
        if (interactive) this.showStartError(e as Error);
        return undefined;
      }
    }
    if (!interactive) return undefined;
    // Nothing is fetched before the user agrees (the release manifest is read by setup()), so the
    // size shown is the usual one.
    const pick = await vscode.window.showInformationMessage(
      `Devvy needs its engine for this tool (${sizeLabel(undefined)}, runs only on this computer). Set it up?`, 'Set up', 'Not now');
    if (pick !== 'Set up') return undefined;
    return this.setup();
  }

  /**
   * An engine that is already there (manual backend, a running engine, or ours), checked with its
   * health check. Starts nothing.
   */
  async discover(): Promise<EngineConn | undefined> {
    const manual = manualBackendUrl();
    if (manual) {
      this.stopChild();
      const c: EngineConn = { url: manual, source: 'manual' };
      const up = await healthy(manual, 2500);
      this.set(up ? c : undefined);
      return up ? c : undefined;
    }
    if (this.conn && this.conn.source !== 'manual' && await healthy(this.conn.url)) return this.conn;
    const info = readEngineInfo(dataDir());
    // Skip an engine we have just stopped: it may not have removed engine.json yet.
    if (info && !this.stopped.has(info.pid)) {
      const p = await probe(info.url);
      // engine.json is written only by engines that need a key (2.0 and later). One that says it is
      // older than this generation is not used.
      if (p.ok && (p.api === undefined || p.api >= MIN_ENGINE_API)) {
        const c = this.fromInfo(info);
        this.set(c);
        return c;
      }
      if (p.ok) this.log(`engine.json names an older engine (${info.url}, api ${p.api}); not using it`);
    }
    const local = await probe(DEFAULT_BACKEND_URL);
    if (isCurrentEngine(local)) {
      this.foreign = undefined;
      const c: EngineConn = { url: DEFAULT_BACKEND_URL, source: 'local', version: local.version };
      this.set(c);
      return c;
    }
    this.noteForeign(local.ok ? { url: DEFAULT_BACKEND_URL, version: local.version } : undefined);
    if (!this.child) this.set(undefined);
    return undefined;
  }

  private noteForeign(f: { url: string; version?: string } | undefined) {
    const was = this.foreign;
    this.foreign = f;
    if (!f || was) return;
    this.log(`an older Devvy backend answers at ${f.url}${f.version ? ` (version ${f.version})` : ' (no version: from before the 2.0 engine, probably the removed Devvy desktop app)'}; Devvy does not use it and runs its own engine on another port`);
    if (this.foreignTold) return;
    this.foreignTold = true;
    void vscode.window.showWarningMessage(
      `An older Devvy backend is running at ${f.url} (probably left by the removed Devvy desktop app). Devvy does not use it: it runs its own engine on another port. To get rid of it, quit or uninstall the old Devvy desktop app.`,
      'Set up the engine', 'Show log').then((pick) => {
      if (pick === 'Set up the engine') void this.ensure({ interactive: true });
      else if (pick === 'Show log') this.output.show();
    });
  }

  private fromInfo(info: EngineInfo): EngineConn {
    const ours = this.child?.pid !== undefined && this.child.pid === info.pid;
    return { url: info.url, key: info.key, source: ours ? 'ours' : 'shared', version: info.version, owner: info.owner, pid: info.pid };
  }

  /**
   * The engine binary to start: DEVVY_ENGINE_BIN (development), else the copy in use, else one the
   * Claude Desktop extension or Claude Code plugin installed in the data folder (the same layout,
   * integrations/claude-code/devvy/server/devvy-mcp.mjs), so a second download is not needed.
   */
  installedBin(): Installed | undefined {
    const dev = process.env.DEVVY_ENGINE_BIN;
    if (dev && fs.existsSync(dev)) return { bin: dev, version: 'dev', dir: '' };
    return installedEngine(this.storageDir) ?? installedEngine(dataDir());
  }

  /**
   * Start our own engine: a pending update first (made current once it is up), else the copy in
   * use. Resolves once it is ready; throws if it does not come up.
   */
  async start(): Promise<EngineConn> {
    const pending = process.env.DEVVY_ENGINE_BIN ? undefined : pendingEngine(this.storageDir);
    if (pending) {
      try {
        const conn = await this.startBin(pending);
        // Another app's engine answered instead (exit code 3): the update stays pending.
        if (conn.source === 'ours') this.promote(pending);
        return conn;
      } catch (e) {
        this.log(`the updated engine (${pending.dir}) did not start: ${(e as Error).message} Starting the copy before it.`);
        writeUpdateState(this.storageDir, { ...readUpdateState(this.storageDir), failedSha: pending.sha256 });
        writeRecord(this.storageDir, 'pending', undefined);
        if (pending.dir !== installedEngine(this.storageDir)?.dir) {
          try { fs.rmSync(path.join(this.storageDir, 'engine', pending.dir), { recursive: true, force: true }); } catch { /* next clean-up */ }
        }
        if (!this.installedBin()) throw e;
      }
    }
    const found = this.installedBin();
    if (!found) throw new Error('The Devvy engine is not set up.');
    const conn = await this.startBin(found);
    this.scheduleUpdateCheck();
    return conn;
  }

  /** The pending copy started healthy: it is the one in use now, older copies go. */
  private promote(p: Installed) {
    if (!p.sha256) return;
    writeRecord(this.storageDir, 'current', { dir: p.dir, version: p.version, sha256: p.sha256 });
    writeRecord(this.storageDir, 'pending', undefined);
    this.log(`engine ${p.version} (${p.dir}) is now the one in use`);
    this.removeOldVersions(p.dir);
  }

  private async startBin(found: Installed): Promise<EngineConn> {
    // Let the engine we stop exit first: while it is still shutting down a new one would see it as
    // "already running" and give up (Restart, Restart engine to update).
    await this.stopChildAndWait();
    const port = await freePort();
    const key = makeKey();
    const url = `http://127.0.0.1:${port}`;
    this.log(`starting ${found.bin} (version ${found.version}) on ${url}`);
    const http = vscode.workspace.getConfiguration('http');
    const proxy = proxyEnv(process.env, http.get<string>('proxy'), http.get<string[]>('noProxy') ?? []);
    if (proxy.HTTPS_PROXY) this.log(`passing VS Code's http.proxy to the engine`);
    const tail = new Tail();
    let child: ChildProcess;
    try {
      child = spawn(found.bin, ['--port', String(port), '--owner', 'vscode', '--parent-pid', String(process.pid)], {
        cwd: path.dirname(found.bin),
        env: engineEnv({ ...process.env, ...proxy }, key),
        windowsHide: true,
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      throw new Error(spawnProblem(e as NodeJS.ErrnoException, found.bin));
    }
    this.child = child;
    this.stopping = false;

    return new Promise<EngineConn>((resolve, reject) => {
      let settled = false;
      let buf = '';
      const done = (err: Error | undefined, conn?: EngineConn) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(poll);
        if (err) { reject(err); return; }
        this.set(conn);
        resolve(conn!);
      };
      const ready = (version?: string) => done(undefined, { url, key, source: 'ours', version: version ?? found.version, owner: 'vscode', pid: child.pid });
      const timer = setTimeout(() => {
        this.log(`the engine did not start within ${READY_TIMEOUT_MS / 1000} seconds`);
        this.stopChild();
        done(new Error(`The Devvy engine did not start within ${READY_TIMEOUT_MS / 1000} seconds.${tail.text() ? ` It said: ${tail.text()}` : ''}`));
      }, READY_TIMEOUT_MS);
      const poll = setInterval(() => { void healthy(url, 1000).then((ok) => { if (ok) ready(); }); }, 500);

      child.stdout!.setEncoding('utf8');
      child.stdout!.on('data', (d: string) => {
        buf += d;
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          this.output.appendLine(line);
          tail.push(line);
          const msg = parseEngineLine(line);
          if (msg?.ready) ready(msg.version);
        }
      });
      child.stderr!.setEncoding('utf8');
      child.stderr!.on('data', (d: string) => { this.output.append(d); tail.push(d); });
      child.on('error', (e) => { this.log(`could not start: ${e.message}`); if (this.child === child) this.child = undefined; done(new Error(spawnProblem(e, found.bin))); });
      child.on('exit', (code, signal) => {
        this.log(`engine exited (${signal ?? `code ${code}`})`);
        const wasOurs = this.child === child;
        if (wasOurs) this.child = undefined;
        if (code === EXIT_ALREADY_RUNNING) {
          // Another engine started first: use that one.
          const info = readEngineInfo(dataDir());
          if (info) { void healthy(info.url, 3000).then((ok) => ok ? done(undefined, this.fromInfo(info)) : done(new Error(`Another Devvy engine (${info.url}) is running but does not answer. Quit the other app that uses Devvy, then try again.`))); return; }
          done(new Error('Another Devvy engine is starting. Try again in a moment.'));
          return;
        }
        if (!settled) { done(new Error(`The Devvy engine stopped while starting (${signal ?? `code ${code}`}).${tail.text() ? ` It said: ${tail.text()}` : ''}`)); return; }
        if (code === EXIT_STOPPED && wasOurs) { this.set(undefined); return; }
        if (wasOurs && !this.stopping) this.crashed();
      });
    });
  }

  /** Our engine stopped on its own: restart up to 3 times in 5 minutes, then ask. */
  private crashed() {
    const now = Date.now();
    this.crashes = this.crashes.filter((t) => now - t < RESTART_WINDOW_MS);
    this.set(undefined);
    if (this.crashes.length < RESTARTS) {
      this.crashes.push(now);
      this.log(`restarting (${this.crashes.length} of ${RESTARTS} in 5 minutes)`);
      void this.start().catch((e: Error) => { this.log(`restart failed: ${e.message}`); this.stoppedMessage(); });
      return;
    }
    this.stoppedMessage();
  }

  private stoppedMessage() {
    void vscode.window.showErrorMessage('The Devvy engine stopped.', 'Restart', 'Show log').then((pick) => {
      if (pick === 'Restart') { this.crashes = []; void this.restart(); } else if (pick === 'Show log') this.output.show();
    });
  }

  private showStartError(e: Error) {
    void vscode.window.showErrorMessage(e.message, 'Try again', 'Set up again', 'Show log', REPORT_ACTION).then((pick) => {
      if (pick === 'Show log') this.output.show();
      else if (pick === REPORT_ACTION) openReport(e.message, { id: 'engine-start', name: 'Devvy engine (start)' });
      else if (pick === 'Try again') void this.restart();
      else if (pick === 'Set up again') void this.setup({ force: true });
    });
  }

  /** Restart our engine (or start one). A shared engine belongs to another app: it is left alone. */
  async restart(): Promise<EngineConn | undefined> {
    if (manualBackendUrl()) { void vscode.window.showInformationMessage(`Devvy uses your own backend (${manualBackendUrl()}), set in devvy.backendUrl.`); return this.discover(); }
    if (this.conn?.source === 'shared' && await healthy(this.conn.url)) {
      void vscode.window.showInformationMessage(`Devvy uses the engine the ${this.conn.owner === 'desktop' ? 'desktop app' : this.conn.owner ?? 'other app'} started; restart it from there.`);
      return this.conn;
    }
    if (!this.installedBin()) return this.ensure({ interactive: true });
    try { return await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Starting the Devvy engine…' }, () => this.start()); } catch (e) {
      this.showStartError(e as Error);
      return undefined;
    }
  }

  /**
   * Stop our engine (Settings → Engine, "Devvy: Stop the engine"). It starts again when a tool needs
   * it. A shared engine belongs to another app and is left alone: the answer says whose it is.
   */
  async stop(): Promise<{ stopped: boolean; message: string }> {
    const c = this.conn ?? await this.discover();
    if (!c) return { stopped: false, message: 'The Devvy engine is not running.' };
    if (c.source === 'manual') return { stopped: false, message: `Devvy uses your own backend (${c.url}), set in devvy.backendUrl. Stop it where it runs.` };
    if (c.source !== 'ours' || !this.child) {
      const who = c.owner === 'desktop' ? 'the Devvy desktop app' : c.owner === 'vscode' ? 'another VS Code window' : 'another app';
      return { stopped: false, message: `This engine was started by ${who}. It stops when ${who === 'another app' ? 'that app' : who} closes, or stop it from there.` };
    }
    this.log('stopping the engine (asked by the user)');
    await this.stopChildAndWait();
    this.set(undefined);
    return { stopped: true, message: 'The Devvy engine is stopped. It starts again when a tool needs it.' };
  }

  /**
   * Download, check and unpack the engine for this computer, then start it. `force` unpacks it
   * again even when that version is there (a broken or quarantined copy).
   */
  async setup(opts: { force?: boolean; manifest?: unknown } = {}): Promise<EngineConn | undefined> {
    try {
      const conn = await this.install(opts).catch(async (e: Error) => {
        // The release can change between reading the list and downloading (each build replaces
        // "latest"): read the list again once.
        if (!/checksum|incomplete/.test(e.message) || opts.manifest) throw e;
        this.log(`${e.message} Reading the release list again.`);
        return this.install({ ...opts, force: true });
      });
      if (conn) {
        this.log(`engine ready at ${conn.url} (${conn.source})`);
        void vscode.window.showInformationMessage(
          `The Devvy engine${conn.version ? ` ${conn.version}` : ''} is running (${conn.source === 'ours' ? 'started by this VS Code window' : conn.source === 'shared' ? `shared with ${conn.owner ?? 'another app'}` : conn.url}).`, 'Engine status')
          .then((p) => { if (p) void this.status(); });
      }
      return conn;
    } catch (e) {
      const err = e as Error;
      if (err.name === 'AbortError') { this.log('setup cancelled'); return undefined; }
      this.log(`setup failed: ${err.message}`);
      const noBuild = err.name === 'NoEngineBuild';
      const actions = noBuild ? ['Use my own backend', 'Show log'] : ['Try again', 'Show log', 'Open download page', REPORT_ACTION];
      const text = noBuild
        ? `${err.message} Tools that run in the editor still work; tools that need the engine say so instead of running. Check again later: setup will find it once it is released.`
        : `Devvy engine setup failed: ${err.message}`;
      void (noBuild ? vscode.window.showWarningMessage(text, ...actions) : vscode.window.showErrorMessage(text, ...actions)).then((pick) => {
        if (pick === 'Show log') this.output.show();
        else if (pick === 'Try again') void this.setup({ force: true });
        else if (pick === 'Open download page') void vscode.env.openExternal(vscode.Uri.parse(RELEASES_URL));
        else if (pick === REPORT_ACTION) openReport(err.message, { id: 'engine-setup', name: 'Devvy engine setup' });
        else if (pick === 'Use my own backend') void vscode.commands.executeCommand('workbench.action.openSettings', 'devvy.backendUrl');
      });
      return undefined;
    }
  }

  private install({ force, manifest }: { force?: boolean; manifest?: unknown }): Promise<EngineConn | undefined> {
    return Promise.resolve(vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Setting up the Devvy engine', cancellable: true },
        async (progress, token) => {
          const abort = new AbortController();
          token.onCancellationRequested(() => abort.abort());
          progress.report({ message: 'checking the latest release…' });
          this.log(`setting up the engine for ${os.platform()} ${os.arch()} (VS Code ${vscode.version})`);
          const { version, platform, asset } = pickAsset(manifest ?? await fetchManifest(20_000, abort.signal));
          this.log(`installing engine ${version} for ${platform} from ${asset.url}`);

          const dirName = installDirName(version, asset.sha256);
          const finalDir = path.join(this.storageDir, 'engine', dirName);
          if (force) {
            // Set up again: start from the new copy, whatever runs now.
            this.stopChild();
            if (fs.existsSync(finalDir)) {
              try { fs.rmSync(finalDir, { recursive: true, force: true }); } catch (e) { this.log(`could not remove the old copy: ${(e as Error).message}`); }
            }
          }
          if (!fs.existsSync(binaryPath(this.storageDir, dirName))) {
            await this.unpack(asset, dirName, abort.signal, progress);
          }
          if (readRecord(this.storageDir, 'current')?.dir !== dirName || !installedEngine(this.storageDir)) {
            writeRecord(this.storageDir, 'pending', { dir: dirName, version, sha256: asset.sha256 });
          }
          progress.report({ message: 'starting (the first start can take a minute)…' });
          const found = await this.discover();
          return found ?? await this.start();
        }));
  }

  /** Download, check and unpack one build into <storage>/engine/<dirName>. */
  private async unpack(asset: EngineAsset, dirName: string, signal: AbortSignal, progress?: vscode.Progress<{ message?: string; increment?: number }>): Promise<void> {
    const finalDir = path.join(this.storageDir, 'engine', dirName);
    fs.mkdirSync(path.join(this.storageDir, 'engine'), { recursive: true });
    // A short name: Windows paths over 260 characters fail, and the package nests deeply.
    const tmp = fs.mkdtempSync(path.join(this.storageDir, 'engine', '.dl-'));
    try {
      const zip = path.join(tmp, 'engine.zip');
      let last = 0;
      const sha = await download(asset.url, zip, (done, total) => {
        total ??= asset.size;
        const pct = total ? Math.floor((done / total) * 100) : 0;
        const inc = total ? pct - last : 0;
        last = Math.max(last, pct);
        progress?.report({ message: `downloading ${(done / 1e6).toFixed(0)}${total ? ` of ${(total / 1e6).toFixed(0)}` : ''} MB`, increment: inc > 0 ? inc : undefined });
      }, signal);
      if (asset.size && fs.statSync(zip).size !== asset.size) throw new Error('The engine download is incomplete. Nothing was installed.');
      progress?.report({ message: 'checking…' });
      await verifySha256(zip, asset.sha256);
      this.log(`sha256 ok (${sha})`);
      progress?.report({ message: 'unpacking…' });
      const unpacked = path.join(tmp, 'u');
      const tool = await unzipSafely(zip, unpacked);
      this.log(`unpacked with ${tool}`);
      const bin = path.join(unpacked, 'devvy-engine', path.basename(binaryPath(this.storageDir, dirName)));
      if (!fs.existsSync(bin)) {
        throw new Error(process.platform === 'win32'
          ? 'The engine program is missing after unpacking: Windows Security or another antivirus may have removed it. Allow devvy-engine.exe in its protection history, then try again.'
          : 'The engine package does not contain devvy-engine. Nothing was installed.');
      }
      if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
      fs.rmSync(finalDir, { recursive: true, force: true });
      await moveDir(unpacked, finalDir);
      this.log(`unpacked into ${finalDir}`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  private updateTimer: NodeJS.Timeout | undefined;
  private updating = false;
  /** Look for a newer build a little after our engine started (at most once a day), without waiting for it. */
  private scheduleUpdateCheck() {
    if (process.env.DEVVY_ENGINE_BIN || this.updateTimer) return;
    this.updateTimer = setTimeout(() => { this.updateTimer = undefined; void this.checkForUpdate(); }, 20_000);
    this.updateTimer.unref?.();
  }

  /**
   * Read the release list and, when it has a newer build than the one in use, download it in the
   * background and offer to restart the engine with it. Failures are only logged.
   */
  async checkForUpdate(opts: { now?: boolean } = {}): Promise<'none' | 'offer' | 'download' | 'failed'> {
    if (this.updating || process.env.DEVVY_ENGINE_BIN) return 'none';
    const state = readUpdateState(this.storageDir);
    if (!opts.now && !updateCheckDue(state.at, Date.now())) return 'none';
    this.updating = true;
    try {
      writeUpdateState(this.storageDir, { ...state, at: Date.now() });
      const { version, asset } = pickAsset(await fetchManifest(20_000));
      const installed = installedEngine(this.storageDir);
      const action = updateAction({ installed, pending: pendingEngine(this.storageDir), latest: { version, sha256: asset.sha256 }, failedSha: state.failedSha });
      if (action === 'none') return action;
      const dirName = installDirName(version, asset.sha256);
      if (action === 'download') {
        this.log(`engine update: ${version} (${dirName}) is newer than ${installed ? `${installed.version} (${installed.dir})` : 'none'}; downloading in the background`);
        await this.unpack(asset, dirName, new AbortController().signal);
        writeRecord(this.storageDir, 'pending', { dir: dirName, version, sha256: asset.sha256 });
        this.log(`engine update ${dirName} is ready; it is used from the next start`);
      }
      if (this.conn?.source === 'ours') {
        void vscode.window.showInformationMessage(`A Devvy engine update (${version}) is ready.`, 'Restart engine to update', 'Later').then((pick) => {
          if (pick === 'Restart engine to update') void this.restart();
        });
      }
      return action;
    } catch (e) {
      this.log(`engine update check failed: ${(e as Error).message}`);
      return 'failed';
    } finally {
      this.updating = false;
    }
  }

  /** Keep only the copy in use (and whatever our running engine uses, and a pending update). */
  private removeOldVersions(keep: string) {
    const root = path.join(this.storageDir, 'engine');
    const runningBin = this.child?.spawnfile;
    const pending = readRecord(this.storageDir, 'pending')?.dir;
    for (const v of fs.readdirSync(root)) {
      if (v === keep || v === pending || v.startsWith('.') || v.endsWith('.json')) continue;
      const dir = path.join(root, v);
      if (runningBin && runningBin.startsWith(dir + path.sep)) continue;
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* in use on Windows: next time */ }
    }
  }

  /** What `Devvy: Engine status` shows. */
  async status() {
    const c = await this.discover();
    const installed = this.installedBin();
    const lines = c
      ? [
        `Address: ${c.url}`,
        `Source: ${{ manual: 'your own backend (devvy.backendUrl)', shared: `shared engine started by ${c.owner ?? 'another app'}`, local: 'a backend running at the default address', ours: 'started by this VS Code window' }[c.source]}`,
        ...(c.version ? [`Version: ${c.version}`] : []),
        ...(c.pid ? [`Process: ${c.pid}`] : []),
        `Key: ${c.key ? 'yes' : 'none'}`,
      ]
      : ['Not running.'];
    const stats = c && c.source !== 'manual' ? await fetchEngineStats(c.url, c.key) : undefined;
    if (stats) lines.push(...statsLines(stats));
    lines.push(aiUsageLine(readAiUsage(dataDir())));
    lines.push(`Installed here: ${installed ? `${installed.version}${installed.dir ? ` (build ${installed.dir})` : ''}, ${installed.bin}` : 'no'}`, `Data folder: ${dataDir()}`, `Platform: ${os.platform()} ${os.arch()}`);
    const pend = pendingEngine(this.storageDir);
    if (pend) lines.push(`Update ready: ${pend.version} (${pend.dir}), used from the next start`);
    if (this.foreign) lines.push(`Not used: an older Devvy backend at ${this.foreign.url}${this.foreign.version ? ` (version ${this.foreign.version})` : ''}, probably from the removed desktop app`);
    this.output.appendLine(['', 'Devvy engine status', ...lines.map((l) => `  ${l}`)].join('\n'));
    const actions = c ? ['Show log', 'Restart'] : installed ? ['Start', 'Show log'] : ['Set up', 'Show log'];
    const pick = await vscode.window.showInformationMessage(`Devvy engine: ${c ? `running at ${c.url}${c.version ? ` (version ${c.version})` : ''}${stats ? `, using ${memoryLine(stats)}` : ''}, ${c.source === 'ours' ? 'started by VS Code' : c.source === 'shared' ? `shared with ${c.owner ?? 'another app'}` : c.source === 'manual' ? 'your own backend' : 'local backend'}` : 'not running'}.`, ...actions);
    if (pick === 'Show log') this.output.show();
    else if (pick === 'Restart' || pick === 'Start') await this.restart();
    else if (pick === 'Set up') await this.setup();
    return { conn: c, installed, oldEngine: this.foreign };
  }

  private readonly stopped = new Set<number>();
  private stopChild() {
    const c = this.child;
    if (!c) return;
    if (c.pid) this.stopped.add(c.pid);
    this.stopping = true;
    this.child = undefined;
    try { c.kill(); } catch { /* already gone */ }
  }

  /** Stop our engine and wait until it has exited (at most 8 s, then it is killed outright). */
  private async stopChildAndWait(): Promise<void> {
    const c = this.child;
    if (!c) return;
    const gone = c.exitCode !== null || c.signalCode !== null ? Promise.resolve() : new Promise<void>((r) => c.once('exit', () => r()));
    this.stopChild();
    const timeout = new Promise<'late'>((r) => setTimeout(() => r('late'), 8000));
    if (await Promise.race([gone, timeout]) === 'late') {
      this.log('the engine did not stop within 8 seconds; ending it');
      try { c.kill('SIGKILL'); } catch { /* already gone */ }
      await Promise.race([gone, new Promise((r) => setTimeout(r, 2000))]);
    }
  }

  private disposed = false;
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.updateTimer);
    this.stopChild();
    this.changed.dispose();
    this.output.dispose();
  }
}

/** The release manifest (releases/engine.json, or DEVVY_ENGINE_MANIFEST for development). */
async function fetchManifest(timeoutMs: number, cancel?: AbortSignal): Promise<unknown> {
  const url = process.env.DEVVY_ENGINE_MANIFEST || MANIFEST_URL;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  cancel?.addEventListener('abort', () => ctl.abort());
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`Could not get the engine release list (${r.status} ${r.statusText}).`);
    return await r.json();
  } catch (e) {
    if (cancel?.aborted) throw e;
    if ((e as Error).message.startsWith('Could not get')) throw e;
    throw new Error(`Could not reach ${new URL(url).host} for the engine release list: ${networkReason(e)}.`);
  } finally { clearTimeout(timer); }
}

let instance: EngineManager | undefined;
export function setEngineManager(m: EngineManager) { instance = m; }
/** The extension's engine manager (set at activation). */
export function engine(): EngineManager {
  if (!instance) throw new Error('Devvy is not activated.');
  return instance;
}

/** Why the engine program could not be started, in words a person can act on. */
function spawnProblem(e: NodeJS.ErrnoException, bin: string): string {
  if (e.code === 'ENOENT') return `The engine program is missing (${bin}). An antivirus may have removed it: choose "Set up again".`;
  if (e.code === 'EACCES' || e.code === 'EPERM') return `The engine program may not run (${e.code}): an antivirus, or a folder mounted without permission to run programs, may block it. Choose "Set up again", or allow ${path.basename(bin)}.`;
  if (e.code === 'UNKNOWN' && process.platform === 'win32') return 'Windows refused to start the engine program (an antivirus or Smart App Control may block it). Allow devvy-engine.exe, then try again.';
  return `The engine could not start: ${e.message}`;
}
