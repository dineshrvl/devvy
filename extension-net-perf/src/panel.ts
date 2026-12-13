/** The network panel: one webview, the tests run here in the extension host. */
import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { checkUrl, type CurlRun } from '../../studio/src/tools/network/_curlTiming';
import { CLOUDFLARE, compact, measureSpeed, type SpeedResult, type SpeedServer } from '../../studio/src/tools/network/_speed';
import { curlVersion, timeWithCurl, timeWithNode, type TimingOptions } from './httpTiming';
import { nodeTransport } from './speedNode';
import type { FromWebview, NetTool, ToWebview, View } from './protocol';
import { runNetTool } from './netTools';
import { DEFAULT_DOH } from './measure/dns';

const HISTORY = 'netPerf.history';
const cfg = () => vscode.workspace.getConfiguration('netPerf');

export function speedServer(): SpeedServer {
  const c = cfg();
  if (c.get<string>('speed.server') !== 'custom') return CLOUDFLARE;
  const down = String(c.get('speed.downloadUrl') ?? '').trim(), up = String(c.get('speed.uploadUrl') ?? '').trim();
  if (!down || !up) throw new Error('Set Devvy Perf › Speed: Download Url and Upload Url for your own server, or choose the Cloudflare server.');
  let label = down;
  try { label = new URL(down.replace('{bytes}', '0')).host; } catch { /* checked when the test starts */ }
  return { label, down, up };
}

export class NetPerfPanel {
  static current: NetPerfPanel | undefined;
  /** Finds k6 for the gRPC check (set by the extension). */
  static k6: () => Promise<{ bin: string; version: string } | null> = async () => null;
  private netAbort = new Map<NetTool, AbortController>();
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
    const panel = vscode.window.createWebviewPanel('netPerf', 'Devvy Perf: Network', vscode.ViewColumn.Active, {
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
    const doh = cfg().get<string[]>('dns.dohResolvers');
    this.pending.push({ type: 'net:defaults', dohResolvers: Array.isArray(doh) && doh.length ? doh : DEFAULT_DOH });
    panel.webview.onDidReceiveMessage((m: FromWebview) => this.receive(m));
    panel.onDidDispose(() => { this.speedAbort?.abort(); this.timingAbort?.abort(); for (const a of this.netAbort.values()) a.abort(); NetPerfPanel.current = undefined; });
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
      case 'net:run': await this.runNet(m.tool, m.params); break;
      case 'net:stop': this.netAbort.get(m.tool)?.abort(); break;
      case 'loadTest': void vscode.commands.executeCommand('netPerf.loadTestUrl', m.url); break;
    }
  }

  private async runNet(tool: NetTool, params: Record<string, unknown>) {
    if (this.netAbort.has(tool)) return;
    const ac = new AbortController();
    this.netAbort.set(tool, ac);
    try {
      const result = await runNetTool(tool, params, { k6: NetPerfPanel.k6 }, ac.signal, (done, total, text) => this.send({ type: 'net:progress', tool, done, total, text }));
      this.send({ type: 'net:done', tool, result });
    } catch (e) {
      this.send({ type: 'net:error', tool, message: ac.signal.aborted ? '' : (e as Error).message });
    } finally { this.netAbort.delete(tool); }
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
      if (want === 'curl' && !version) throw new Error('curl was not found on this computer. Install it, or set Devvy Perf › Http Timing: Engine to "auto" or "node".');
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
.form{display:flex;flex-wrap:wrap;gap:12px;margin:8px 0;align-items:center}select{background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);border:1px solid var(--vscode-dropdown-border);padding:3px}code{font-size:12px}.ok{color:var(--vscode-testing-iconPassed)}.bad{color:var(--vscode-errorForeground)}
</style></head><body>
<nav role="tablist"><button id="tab-speed" role="tab">Speed test</button><button id="tab-timing" role="tab">HTTP timing</button><button id="tab-dns" role="tab">DNS</button><button id="tab-tcp" role="tab">TCP</button><button id="tab-tls" role="tab">TLS</button><button id="tab-ws" role="tab">WebSocket</button><button id="tab-grpc" role="tab">gRPC</button><button id="tab-throughput" role="tab">Throughput</button></nav>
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
  <div id="timing-actions" class="actions" hidden><button id="timing-csv" class="btn">Export CSV</button><button id="timing-load" class="btn">Load test this URL…</button></div>
  <div id="timing-compare"></div>
</section>
<section id="view-dns" hidden>
  <div class="form"><label>Host name <input id="dns-name" value="example.com" size="30"></label><label>Repeats <input id="dns-repeats" type="number" min="1" max="200" value="10" style="width:60px"></label><label>Record <select id="dns-family"><option value="4">A (IPv4)</option><option value="6">AAAA (IPv6)</option></select></label></div>
  <label class="label" for="dns-resolvers">Resolvers, one per line: <code>system</code> (getaddrinfo), <code>system-direct</code> (your DNS servers, no cache), <code>udp:9.9.9.9</code>, or a DNS-over-HTTPS URL</label><br><textarea id="dns-resolvers" spellcheck="false"></textarea>
  <div class="actions"><button id="dns-run" class="btn primary" data-run="dns">Run</button><span id="dns-status" class="muted"></span></div><div id="dns-error" class="error" hidden></div><div id="dns-out"></div>
</section>
<section id="view-tcp" hidden>
  <label class="label" for="tcp-targets">host:port, one per line (several to compare)</label><br><textarea id="tcp-targets" spellcheck="false">example.com:443</textarea>
  <div class="form"><label>Repeats <input id="tcp-repeats" type="number" min="1" max="200" value="20" style="width:60px"></label><label>Timeout (ms) <input id="tcp-timeoutMs" type="number" value="3000" style="width:70px"></label></div>
  <div class="actions"><button id="tcp-run" class="btn primary" data-run="tcp">Run</button><span id="tcp-status" class="muted"></span></div><div id="tcp-error" class="error" hidden></div><div id="tcp-out"></div>
</section>
<section id="view-tls" hidden>
  <div class="form"><label>host or host:port <input id="tls-target" value="example.com:443" size="30"></label><label>SNI (optional) <input id="tls-servername" size="20"></label><label>Repeats <input id="tls-repeats" type="number" min="1" max="50" value="5" style="width:60px"></label></div>
  <div class="actions"><button id="tls-run" class="btn primary" data-run="tls">Run</button><span id="tls-status" class="muted"></span></div><div id="tls-error" class="error" hidden></div><div id="tls-out"></div>
</section>
<section id="view-ws" hidden>
  <div class="form"><label>URL <input id="ws-url" value="wss://example.com/socket" size="40"></label><label>Mode <select id="ws-mode"><option value="ping">Ping frames (any server)</option><option value="echo">Echo a message</option></select></label><label>Message <input id="ws-message" value="ping {i}" size="14"></label><label>Repeats <input id="ws-repeats" type="number" min="1" max="200" value="20" style="width:60px"></label></div>
  <div class="actions"><button id="ws-run" class="btn primary" data-run="ws">Run</button><span id="ws-status" class="muted"></span></div><div id="ws-error" class="error" hidden></div><div id="ws-out"></div>
</section>
<section id="view-grpc" hidden>
  <p class="muted">A unary call made by k6, repeated: needs k6 (Download k6 in the side bar). Health check needs nothing else; reflection needs the server to offer it; or give .proto files.</p>
  <div class="form"><label>Address <input id="grpc-address" value="grpcb.in:9001" size="26"></label><label><input id="grpc-plaintext" type="checkbox"> Plaintext (no TLS)</label><label>Mode <select id="grpc-mode"><option value="health">Health check (grpc.health.v1)</option><option value="reflect">Server reflection</option><option value="proto">.proto files</option></select></label><label>Repeats <input id="grpc-repeats" type="number" min="1" max="200" value="10" style="width:60px"></label></div>
  <div class="form"><label>Method <input id="grpc-method" placeholder="package.Service/Method" size="34"></label><label>.proto files (paths, comma-separated) <input id="grpc-protoFiles" size="30"></label><label>Import paths <input id="grpc-importPaths" size="20"></label></div>
  <label class="label" for="grpc-message">Request (JSON)</label><br><textarea id="grpc-message" spellcheck="false">{}</textarea>
  <div class="actions"><button id="grpc-run" class="btn primary" data-run="grpc">Run</button><span id="grpc-status" class="muted"></span></div><div id="grpc-error" class="error" hidden></div><div id="grpc-out"></div>
</section>
<section id="view-throughput" hidden>
  <label class="label" for="throughput-urls">URLs, one per line (compared side by side; e.g. the same file on servers in several regions)</label><br><textarea id="throughput-urls" spellcheck="false">https://example.com/</textarea>
  <div class="form"><label>Direction <select id="throughput-direction"><option value="download">Download (GET)</option><option value="upload">Upload (POST random data)</option></select></label><label>Parallel streams <input id="throughput-streams" type="number" min="1" max="16" value="1" style="width:50px"></label><label>Upload size (MB) <input id="throughput-uploadMB" type="number" min="1" max="1000" value="10" style="width:60px"></label><label>Max seconds <input id="throughput-maxSeconds" type="number" min="1" max="120" value="20" style="width:50px"></label></div>
  <div class="actions"><button id="throughput-run" class="btn primary" data-run="throughput">Run</button><span id="throughput-status" class="muted"></span></div><div id="throughput-error" class="error" hidden></div><div id="throughput-out"></div>
</section>
<script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}
