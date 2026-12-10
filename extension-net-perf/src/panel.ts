/** The Net Perf panel: one webview, the tests run here in the extension host. */
import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { checkUrl, type CurlRun } from '../../studio/src/tools/network/_curlTiming';
import { CLOUDFLARE, compact, measureSpeed, type SpeedResult, type SpeedServer } from '../../studio/src/tools/network/_speed';
import { curlVersion, timeWithCurl, timeWithNode, type TimingOptions } from './httpTiming';
import { nodeTransport } from './speedNode';
import type { FromWebview, ToWebview, View } from './protocol';

const HISTORY = 'netPerf.history';
const cfg = () => vscode.workspace.getConfiguration('netPerf');

export function speedServer(): SpeedServer {
  const c = cfg();
  if (c.get<string>('speed.server') !== 'custom') return CLOUDFLARE;
  const down = String(c.get('speed.downloadUrl') ?? '').trim(), up = String(c.get('speed.uploadUrl') ?? '').trim();
  if (!down || !up) throw new Error('Set Net Perf › Speed: Download Url and Upload Url for your own server, or choose the Cloudflare server.');
  let label = down;
  try { label = new URL(down.replace('{bytes}', '0')).host; } catch { /* checked when the test starts */ }
  return { label, down, up };
}

export class NetPerfPanel {
  static current: NetPerfPanel | undefined;
  private speedAbort: AbortController | null = null;
  private timingAbort: AbortController | null = null;
  private ready = false;
  private pending: ToWebview[] = [];

  static show(ctx: vscode.ExtensionContext, onResult: (r: SpeedResult) => void, view: View, opts: { urls?: string[]; autoRun?: View } = {}) {
    if (NetPerfPanel.current) {
      NetPerfPanel.current.panel.reveal();
      NetPerfPanel.current.send({ type: 'show', view, ...opts });
      return NetPerfPanel.current;
    }
    const panel = vscode.window.createWebviewPanel('netPerf', 'Net Perf', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'dist')],
    });
    panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'media', 'icon.png');
    NetPerfPanel.current = new NetPerfPanel(ctx, panel, onResult, view, opts);
    return NetPerfPanel.current;
  }

  private constructor(private ctx: vscode.ExtensionContext, private panel: vscode.WebviewPanel, private onResult: (r: SpeedResult) => void, view: View, opts: { urls?: string[]; autoRun?: View }) {
    panel.webview.html = this.html();
    let server = '';
    try { server = speedServer().label; } catch (e) { server = (e as Error).message; }
    this.pending.push({ type: 'init', view, server, history: this.history(), repeats: Number(cfg().get('httpTiming.repeats')) || 10, ...opts });
    panel.webview.onDidReceiveMessage((m: FromWebview) => this.receive(m));
    panel.onDidDispose(() => { this.speedAbort?.abort(); this.timingAbort?.abort(); NetPerfPanel.current = undefined; });
  }

  private send(m: ToWebview) { if (this.ready) void this.panel.webview.postMessage(m); else this.pending.push(m); }
  history(): SpeedResult[] { return this.ctx.globalState.get<SpeedResult[]>(HISTORY, []); }

  private async receive(m: FromWebview) {
    switch (m.type) {
      case 'ready': this.ready = true; for (const p of this.pending.splice(0)) void this.panel.webview.postMessage(p); break;
      case 'speed:start': await this.runSpeed(); break;
      case 'speed:stop': this.speedAbort?.abort(); break;
      case 'timing:run': await this.runTiming(m.urls, m.repeats); break;
      case 'timing:stop': this.timingAbort?.abort(); break;
      case 'copy': await vscode.env.clipboard.writeText(m.text); void vscode.window.setStatusBarMessage('Copied', 2000); break;
      case 'savePng': await this.save(m.name, Buffer.from(m.dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'), { Images: ['png'] }); break;
      case 'saveText': await this.save(m.name, Buffer.from(m.text, 'utf8'), { CSV: ['csv'] }); break;
      case 'clearHistory': {
        const yes = await vscode.window.showWarningMessage('Clear the speed test history?', { modal: true }, 'Clear');
        if (yes === 'Clear') { await this.ctx.globalState.update(HISTORY, []); this.send({ type: 'history', history: [] }); }
        break;
      }
      case 'settings': void vscode.commands.executeCommand('workbench.action.openSettings', 'netPerf'); break;
    }
  }

  private async save(name: string, data: Buffer, filters: Record<string, string[]>) {
    const base = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir());
    const uri = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(base, name), filters });
    if (uri) await vscode.workspace.fs.writeFile(uri, data);
  }

  private async runSpeed() {
    if (this.speedAbort) return;
    const ac = new AbortController();
    this.speedAbort = ac;
    let server: SpeedServer;
    try { server = speedServer(); } catch (e) { this.send({ type: 'speed:error', message: (e as Error).message }); this.speedAbort = null; return; }
    const t = nodeTransport(server);
    let last = 0;
    try {
      const c = cfg();
      const r = await measureSpeed(t, {
        streams: Math.max(1, Math.min(32, Number(c.get('speed.streams')) || 6)),
        durationMs: Math.max(3, Math.min(60, Number(c.get('speed.durationSeconds')) || 10)) * 1000,
        skipUpload: c.get('speed.upload') === false,
      }, (p) => {
        const now = Date.now();
        // About ten updates a second are plenty for the gauge.
        if (now - last > 90 || p.phase === 'done') { last = now; this.send({ type: 'speed:progress', p }); }
      }, ac.signal, server.label);
      const history = [compact(r), ...this.history()].slice(0, 100);
      await this.ctx.globalState.update(HISTORY, history);
      this.send({ type: 'speed:done', result: r, history });
      this.onResult(r);
    } catch (e) {
      this.send({ type: 'speed:error', message: ac.signal.aborted ? '' : (e as Error).message });
    } finally { t.close(); this.speedAbort = null; }
  }

  private async runTiming(urlsIn: string[], repeatsIn: number) {
    if (this.timingAbort) return;
    const ac = new AbortController();
    this.timingAbort = ac;
    try {
      const urls = urlsIn.slice(0, 10).map(checkUrl);
      const repeats = Math.max(1, Math.min(100, Math.round(repeatsIn) || 10));
      const c = cfg();
      const o: TimingOptions = { follow: c.get('httpTiming.followRedirects') !== false, timeoutSeconds: Math.max(1, Math.min(300, Number(c.get('httpTiming.timeoutSeconds')) || 30)) };
      const want = c.get<string>('httpTiming.engine') ?? 'auto';
      const version = want === 'node' ? null : await curlVersion();
      if (want === 'curl' && !version) throw new Error('curl was not found on this computer. Install it, or set Net Perf › Http Timing: Engine to "auto" or "node".');
      const useCurl = !!version;
      const runs: CurlRun[] = [];
      const total = urls.length * repeats;
      // URLs take turns, so each sees the same conditions.
      for (let i = 0; i < repeats && !ac.signal.aborted; i++) {
        for (const url of urls) {
          if (ac.signal.aborted) break;
          runs.push(useCurl ? await timeWithCurl(url, o, ac.signal) : await timeWithNode(url, o, ac.signal));
          this.send({ type: 'timing:progress', done: runs.length, total });
        }
      }
      this.send({ type: 'timing:done', runs, engine: useCurl ? `curl ${version}` : `Node.js ${process.versions.node} (HTTP/1.1)` });
    } catch (e) {
      this.send({ type: 'timing:error', message: (e as Error).message });
    } finally { this.timingAbort = null; }
  }

  private html(): string {
    const nonce = randomBytes(16).toString('base64');
    const js = this.panel.webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', 'webview.js'));
    // No network from the page: every request is made by the extension host. Inline styles only (the SVG charts carry style attributes).
    const csp = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' ${this.panel.webview.cspSource}`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{font:13px var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:0 20px 24px}
nav{display:flex;gap:4px;border-bottom:1px solid var(--vscode-panel-border);margin-bottom:16px;position:sticky;top:0;background:var(--vscode-editor-background);padding-top:10px}
nav button{background:none;border:0;border-bottom:2px solid transparent;color:var(--vscode-foreground);padding:6px 10px;cursor:pointer;opacity:.75;font:inherit}
nav button[aria-selected=true]{border-bottom-color:var(--vscode-focusBorder);opacity:1}
button.btn{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:0;border-radius:2px;padding:5px 12px;cursor:pointer;font:inherit}
button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
.row{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}.gauge{width:280px}
.stats{display:grid;grid-template-columns:repeat(2,minmax(150px,1fr));gap:8px;flex:1;min-width:300px;max-width:520px}
.stat{border:1px solid var(--vscode-panel-border);border-radius:4px;padding:6px 10px}.stat.wide{margin-bottom:8px}
.label{font-size:11px;opacity:.7;overflow-wrap:anywhere}.value{font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}
.muted{opacity:.7}.error{color:var(--vscode-errorForeground);border:1px solid var(--vscode-inputValidation-errorBorder);padding:6px 10px;border-radius:4px}
.bar{height:3px;background:var(--vscode-panel-border);margin:12px 0}.bar div{height:100%;background:var(--vscode-progressBar-background);transition:width .2s}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;margin:8px 0}th,td{text-align:left;padding:3px 8px;border-bottom:1px solid var(--vscode-panel-border);white-space:nowrap}
td:nth-child(2){white-space:normal;overflow-wrap:anywhere}tr.bad td{color:var(--vscode-errorForeground)}th{font-weight:normal;opacity:.7}
textarea,input{background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,transparent);font:12px var(--vscode-editor-font-family);padding:4px 6px}
textarea{width:100%;max-width:720px;height:70px;box-sizing:border-box}h3{font-size:12px;margin:18px 0 6px}.actions{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}
a{color:var(--vscode-textLink-foreground);cursor:pointer}
</style></head><body>
<nav role="tablist"><button id="tab-speed" role="tab">Speed test</button><button id="tab-timing" role="tab">HTTP timing</button></nav>
<section id="view-speed">
  <div class="actions"><button id="start" class="btn primary">Start</button><span class="muted">Server: <b id="server"></b>. Data goes directly between this computer and that server. <a id="settings">Settings</a></span></div>
  <div id="speed-error" class="error" hidden></div>
  <div class="row"><div id="gauge" class="gauge"></div><div id="stats" class="stats"></div></div>
  <div id="bar" class="bar" hidden><div id="bar-fill"></div></div>
  <div id="chart"></div>
  <div id="result-actions" class="actions" hidden><button id="copy" class="btn">Copy summary</button><button id="png" class="btn">Save as picture</button></div>
  <h3>History (<span id="history-count">0</span>) <span class="muted">kept in VS Code on this computer</span></h3>
  <div class="actions"><button id="csv" class="btn">Export CSV</button><button id="clear" class="btn">Clear</button></div>
  <div id="history"></div>
</section>
<section id="view-timing" hidden>
  <label class="label" for="urls">URLs, one per line (several to compare)</label><br><textarea id="urls" spellcheck="false">https://example.com</textarea>
  <div class="actions"><label>Runs per URL <input id="repeats" type="number" min="1" max="100" value="10" style="width:60px"></label><button id="run" class="btn primary">Run</button><span id="timing-status" class="muted"></span></div>
  <div id="timing-error" class="error" hidden></div>
  <div id="timing-summary"></div>
  <h3>Waterfall (median run)</h3><div id="waterfall"></div>
  <h3>Statistics</h3><div id="timing-stats"></div>
  <h3>Runs</h3><div id="timing-runs"></div>
  <div id="timing-actions" class="actions" hidden><button id="timing-csv" class="btn">Export CSV</button></div>
</section>
<script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}
