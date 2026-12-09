/**
 * A company edition's own releases (edition.json updateUrl; set by scripts/build.mjs): the engine
 * release list and the edition's VSIX come from the company's hosted instance, not the public
 * website. At start-up the extension checks <releases>/vscode/latest.json ({ version, url, sha256? })
 * once a day and offers to install a newer VSIX in place. The public extension has none of this.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';

declare const __EDITION_RELEASES__: string | undefined;
declare const __PRODUCT_NAME__: string | undefined;
const PRODUCT = typeof __PRODUCT_NAME__ === 'string' ? __PRODUCT_NAME__ : 'Devvy Studio';
/** The edition's releases folder (https://<host>/releases), or '' for the public extension. */
export const EDITION_RELEASES = typeof __EDITION_RELEASES__ === 'string' ? __EDITION_RELEASES__ : '';

export interface VsixRelease { version: string; url: string; sha256?: string; notes?: string }

/** -1, 0 or 1 for dotted numeric versions (anything after '-' ignored). */
export function compareVersions(a: string, b: string): number {
  const p = (v: string) => v.replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const x = p(a); const y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

/** latest.json checked: a newer https VSIX on the same host as the releases folder, else undefined. */
export function newerRelease(json: unknown, current: string, releases = EDITION_RELEASES): VsixRelease | undefined {
  const j = json as Partial<VsixRelease> | null;
  if (!j || typeof j.version !== 'string' || typeof j.url !== 'string') return undefined;
  let url: URL;
  try { url = new URL(j.url, `${releases}/vscode/`); } catch { return undefined; }
  if (url.protocol !== 'https:' || url.host !== new URL(releases).host) return undefined;
  if (j.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(j.sha256)) return undefined;
  return compareVersions(j.version, current) > 0 ? { version: j.version, url: url.toString(), sha256: j.sha256, notes: j.notes } : undefined;
}

const LAST = 'devvy.editionUpdate.lastCheck';
const DAY = 24 * 3600_000;

export function startEditionUpdates(context: vscode.ExtensionContext, product = PRODUCT): void {
  if (!EDITION_RELEASES) return;
  const last = context.globalState.get<number>(LAST) ?? 0;
  if (Date.now() - last < DAY) return;
  setTimeout(() => { void check(context, product).catch(() => undefined); }, 20_000);
}

async function check(context: vscode.ExtensionContext, product: string): Promise<void> {
  await context.globalState.update(LAST, Date.now());
  const r = await fetch(`${EDITION_RELEASES}/vscode/latest.json`, { cache: 'no-store' });
  if (!r.ok) return;
  const release = newerRelease(await r.json(), String(context.extension.packageJSON.version ?? '0.0.0'));
  if (!release) return;
  const pick = await vscode.window.showInformationMessage(`${product} ${release.version} is available.`, 'Install', 'Later');
  if (pick !== 'Install') return;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing ${product} ${release.version}` }, async () => {
    const res = await fetch(release.url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`The download answered HTTP ${res.status}.`);
    const data = Buffer.from(await res.arrayBuffer());
    if (release.sha256 && crypto.createHash('sha256').update(data).digest('hex') !== release.sha256) throw new Error('The download does not match its checksum.');
    const dir = context.globalStorageUri.fsPath;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `update-${release.version}.vsix`);
    fs.writeFileSync(file, data);
    await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file));
  }).then(async () => {
    const again = await vscode.window.showInformationMessage(`${product} ${release.version} is installed. Reload to use it.`, 'Reload');
    if (again === 'Reload') await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }, (e) => { void vscode.window.showErrorMessage(`${product} could not update: ${(e as Error).message}`); });
}
