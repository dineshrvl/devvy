/**
 * The API Client's collection folder in VS Code (studio/src/legacy/api/rest-folder.ts,
 * docs/guide/git-collections.md): the page asks the extension to pick, read and write the folder,
 * because a webview has no file access of its own.
 *
 * Only folders the user picked here, or folders inside the open workspace, are read or written,
 * and only YAML files at most two levels down (devvy.yaml, environments/x.yaml, folder/request.yaml).
 *
 * When the workspace holds a collection (a devvy.yaml that says `devvy: collection`), the extension
 * offers once per workspace to open it in the API Client.
 */
import * as vscode from 'vscode';
import * as path from 'node:path';

const GRANTED_KEY = 'devvy.restFolders';
const DECLINED_KEY = 'devvy.restFolderOffer.declined';
const MAX_FILES = 2000;

let context: vscode.ExtensionContext | undefined;
/** A folder the user chose to open from the workspace offer: the API Client links it when it starts. */
let pending: string | undefined;

export function initRestFolders(ctx: vscode.ExtensionContext) {
  context = ctx;
  // Look for a collection a little after start-up, so the editor is not slowed down while it opens.
  const t = setTimeout(() => { void offerWorkspaceCollection(); }, 4000);
  ctx.subscriptions.push({ dispose: () => clearTimeout(t) });
}

const granted = (): string[] => context?.globalState.get<string[]>(GRANTED_KEY, []) ?? [];
async function grant(root: string) {
  const list = granted().filter((r) => r !== root);
  await context?.globalState.update(GRANTED_KEY, [root, ...list].slice(0, 50));
}
const inside = (child: string, parent: string) => { const rel = path.relative(parent, child); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

/** The folder may be used: picked by the user here, or inside the workspace. */
export function allowedRoot(root: string, grantedList: string[] = granted(), workspace: string[] = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath)): boolean {
  if (!root || !path.isAbsolute(root)) return false;
  const r = path.resolve(root);
  return grantedList.some((g) => path.resolve(g) === r) || workspace.some((w) => inside(r, w));
}
/** A relative path the page may write: YAML, at most two folders deep, no "..", no hidden parts. */
export function safeRelative(rel: string): boolean {
  if (typeof rel !== 'string' || !rel || rel.length > 300) return false;
  const parts = rel.split('/');
  return parts.length <= 3 && parts.every((p) => p && p !== '.' && p !== '..' && !p.startsWith('.') && !/[\\:*?"<>|\0]/.test(p)) && /\.ya?ml$/i.test(rel);
}

async function readCollection(root: vscode.Uri): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  let count = 0;
  const walk = async (dir: vscode.Uri, rel: string, depth: number) => {
    for (const [name, type] of await vscode.workspace.fs.readDirectory(dir)) {
      if (name.startsWith('.') || name === 'node_modules' || count >= MAX_FILES) continue;
      const r = rel ? `${rel}/${name}` : name;
      const uri = vscode.Uri.joinPath(dir, name);
      if (type & vscode.FileType.Directory) { if (depth < 2) await walk(uri, r, depth + 1); }
      else if (type & vscode.FileType.File && /\.ya?ml$/i.test(name)) { files[r] = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)); count++; }
    }
  };
  await walk(root, '', 0);
  return files;
}

/** The page's `restFolder` requests: pick, read, write, pending. */
export async function handleRestFolder(params: Record<string, unknown>, defaultFolder?: vscode.Uri): Promise<unknown> {
  const op = String(params.op ?? '');
  if (op === 'pending') { const root = pending; pending = undefined; return root ? { root } : null; }
  if (op === 'pick') {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false, canSelectFolders: true, canSelectMany: false, defaultUri: defaultFolder,
      openLabel: params.purpose === 'save' ? 'Save the collection here' : 'Open this collection',
      title: params.purpose === 'save' ? 'Save the API collection to a folder' : 'Open an API collection folder',
    });
    if (!picked?.[0]) return null;
    await grant(picked[0].fsPath);
    return { root: picked[0].fsPath };
  }
  const root = String(params.root ?? '');
  if (!allowedRoot(root)) throw new Error('That folder was not picked in this editor. Open it again from the API Client.');
  const uri = vscode.Uri.file(root);
  if (op === 'read') return { files: await readCollection(uri) };
  if (op === 'write') {
    const changes = (params.changes ?? {}) as Record<string, unknown>;
    for (const [rel, text] of Object.entries(changes)) {
      if (!safeRelative(rel)) throw new Error(`Refused to write "${rel}": only YAML files of the collection.`);
      const target = vscode.Uri.joinPath(uri, ...rel.split('/'));
      if (text === null) { try { await vscode.workspace.fs.delete(target); } catch { /* already gone */ } continue; }
      if (typeof text !== 'string') throw new Error(`Refused to write "${rel}": not text.`);
      await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(text));
    }
    return { ok: true };
  }
  throw new Error('Unknown collection folder request.');
}

/** devvy.yaml files in the workspace that start a collection. */
export async function findWorkspaceCollections(): Promise<vscode.Uri[]> {
  const found = await vscode.workspace.findFiles('**/devvy.yaml', '**/{node_modules,.git}/**', 20);
  const out: vscode.Uri[] = [];
  for (const f of found) {
    try { if (/^devvy:\s*collection\s*$/m.test(new TextDecoder().decode(await vscode.workspace.fs.readFile(f)))) out.push(vscode.Uri.file(path.dirname(f.fsPath))); } catch { /* unreadable */ }
  }
  return out;
}

/** Offer to open the workspace's collection in the API Client (once per workspace, unless asked again). */
export async function offerWorkspaceCollection(force = false): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) return;
  if (!force && context?.workspaceState.get<boolean>(DECLINED_KEY)) return;
  const folders = await findWorkspaceCollections();
  if (!folders.length) { if (force) void vscode.window.showInformationMessage('There is no Devvy API collection (devvy.yaml) in this workspace.'); return; }
  const label = (u: vscode.Uri) => vscode.workspace.asRelativePath(u, true) || u.fsPath;
  let folder = folders[0];
  if (folders.length > 1) {
    const pick = await vscode.window.showQuickPick(folders.map((u) => ({ label: label(u), uri: u })), { placeHolder: 'Which API collection should the API Client open?' });
    if (!pick) return;
    folder = pick.uri;
  }
  const choice = force ? 'Open' : await vscode.window.showInformationMessage(
    `This workspace has a Devvy API collection in ${label(folder)}. Open it in the API Client? Its requests replace the collection there, and changes are written back to the files.`,
    'Open', 'Not now', "Don't ask for this workspace",
  );
  if (choice === "Don't ask for this workspace") { await context?.workspaceState.update(DECLINED_KEY, true); return; }
  if (choice !== 'Open') return;
  await grant(folder.fsPath);
  pending = folder.fsPath;
  await vscode.commands.executeCommand('devvy.openTool', 'rest-api-tester');
}
