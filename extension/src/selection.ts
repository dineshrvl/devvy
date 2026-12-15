/**
 * Run a Devvy tool on the editor selection (or the whole file when nothing is selected).
 *
 * Text tools run in the extension itself through the headless core. Tools that need a browser
 * are run in the tool's own Devvy tab instead, which opens beside the editor if it is not open.
 */
import * as vscode from 'vscode';
import { offerEnterprise } from './backend';
import { engine } from './engine';
import * as path from 'node:path';
import { loadCore, needsBrowser, type TextMode } from './core';
import { ToolPanel } from './toolPanel';
import { plainFiles, plainText, type PlainOutput } from './protocol';
import { settings, type ResultAction } from './settings';
import { ACCESS_KEY, allowedOnly, blockedText, roleAllows, type ToolAccessRule } from './access';
import { categoryName, textModeFor } from './browse';

const accessRule = (context: vscode.ExtensionContext) => context.globalState.get<ToolAccessRule>(ACCESS_KEY);

const RECENT_KEY = 'devvy.recentTools';
const LAST_KEY = 'devvy.lastTool';

export interface RunOutcome { slug: string; results: (PlainOutput | { error: string } | { idle: string })[] }

/** Language ids VS Code knows, for the tools' language names. */
export function languageId(lang?: string): string | undefined {
  if (!lang) return undefined;
  const l = lang.toLowerCase();
  const map: Record<string, string> = { js: 'javascript', ts: 'typescript', yml: 'yaml', md: 'markdown', text: 'plaintext', txt: 'plaintext', sh: 'shellscript', bash: 'shellscript', 'c++': 'cpp', 'c#': 'csharp', csv: 'csv' };
  return map[l] ?? l;
}

/** Ranges to run on: each non-empty selection, or the whole document when all are empty. */
export function targetRanges(doc: { lineCount: number; lineAt(n: number): { range: { end: vscode.Position } } }, selections: readonly vscode.Selection[]): vscode.Range[] {
  const nonEmpty = selections.filter((s) => !s.isEmpty);
  if (nonEmpty.length) return [...nonEmpty];
  const last = doc.lineAt(doc.lineCount - 1).range.end;
  return [new vscode.Range(new vscode.Position(0, 0), last)];
}

/** Text to insert below a selection: on its own line after the selection's last line. */
export function belowText(result: string, eol: string): string {
  return `${eol}${result.replace(/\r?\n/g, eol)}`;
}

async function pickTool(context: vscode.ExtensionContext): Promise<TextMode | undefined> {
  // Only the tools the active role may use (access.ts).
  const modes = allowedOnly(accessRule(context), loadCore().textModes());
  const recent = context.globalState.get<string[]>(RECENT_KEY, []);
  const byId = new Map(modes.map((m) => [m.id, m]));
  const cats = loadCore().categories?.();
  const item = (m: TextMode): vscode.QuickPickItem & { mode: TextMode } => ({
    label: m.name, description: m.toolName === m.name ? categoryName(m.category, cats) : `${m.toolName} · ${categoryName(m.category, cats)}`,
    detail: m.description + (m.needsBackend ? '  (free, runs in the Devvy engine on your machine)' : ''), mode: m,
  });
  const recentItems = recent.map((id) => byId.get(id)).filter((m): m is TextMode => !!m).map(item);
  const rest = modes.filter((m) => !recent.includes(m.id)).sort((a, b) => a.name.localeCompare(b.name)).map(item);
  const items: (vscode.QuickPickItem & { mode?: TextMode })[] = [
    ...(recentItems.length ? [{ label: 'Recently used', kind: vscode.QuickPickItemKind.Separator }, ...recentItems, { label: 'All text tools', kind: vscode.QuickPickItemKind.Separator }] : []),
    ...rest,
  ];
  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Run a Devvy tool on the selection', matchOnDescription: true, matchOnDetail: true });
  return picked?.mode;
}

async function remember(context: vscode.ExtensionContext, slug: string) {
  const recent = context.globalState.get<string[]>(RECENT_KEY, []);
  await context.globalState.update(RECENT_KEY, [slug, ...recent.filter((r) => r !== slug)].slice(0, 8));
  await context.globalState.update(LAST_KEY, slug);
  void vscode.commands.executeCommand('setContext', 'devvy.hasLastTool', true);
}

/** Run one tool on one text, in the extension, or in its tool tab if it needs a browser. */
export async function runText(context: vscode.ExtensionContext, slug: string, text: string): Promise<PlainOutput | { error: string } | { idle: string }> {
  const core = loadCore();
  // The engine in use (with its key), else the configured address as before.
  const conn = engine().current;
  core.setBackendUrl(engine().pageBackendUrl(), conn?.key);
  const r = await core.run({ slug, text });
  if (r.ok) return r.output;
  if (r.idle) return { idle: r.error };
  if (!needsBrowser(r.error)) return { error: r.error };
  const panel = ToolPanel.open(context, slug, { background: true });
  if (!panel) return { error: `Devvy has no tool called "${slug}".` };
  await panel.host.whenReady();
  const reply = await panel.host.run(slug, text);
  if (reply.output) return reply.output;
  return { idle: reply.idle || 'Nothing to do with this input.' };
}

async function chooseAction(): Promise<ResultAction | undefined> {
  const configured = settings().selectionResult;
  if (configured !== 'ask') return configured;
  const choices: (vscode.QuickPickItem & { action: ResultAction })[] = [
    { label: '$(replace) Replace the selection', action: 'replace' },
    { label: '$(insert) Insert below', action: 'insertBelow' },
    { label: '$(new-file) Open in a new tab', action: 'newTab' },
    { label: '$(copy) Copy to the clipboard', action: 'copy' },
  ];
  const c = await vscode.window.showQuickPick(choices, { placeHolder: 'What to do with the result (set devvy.selectionResult to stop asking)' });
  return c?.action;
}

async function saveBinary(files: { base64: string; filename: string }[], near?: vscode.Uri) {
  for (const f of files) {
    const folder = near ? vscode.Uri.joinPath(near, '..') : vscode.workspace.workspaceFolders?.[0]?.uri;
    const target = await vscode.window.showSaveDialog({ defaultUri: folder ? vscode.Uri.joinPath(folder, f.filename) : undefined, saveLabel: 'Save result' });
    if (!target) continue;
    await vscode.workspace.fs.writeFile(target, Buffer.from(f.base64, 'base64'));
    const open = await vscode.window.showInformationMessage(`Saved ${path.basename(target.path)}`, 'Open');
    if (open) await vscode.commands.executeCommand('vscode.open', target);
  }
}

/** The command: pick a tool (or use `slug`), run it on each selection, then apply the result. */
export async function runOnSelection(context: vscode.ExtensionContext, slug?: string): Promise<RunOutcome | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) { void vscode.window.showInformationMessage('Open a file and select some text to run a Devvy tool on it.'); return undefined; }
  let mode: TextMode | undefined;
  if (slug) {
    const found = textModeFor(loadCore().textModes(), slug);
    if (Array.isArray(found)) {
      // A screen (the tool browser's rows) with several text modes: ask which one.
      const pick = await vscode.window.showQuickPick(found.map((m) => ({ label: m.name, description: m.description, mode: m })), { placeHolder: 'Run which tool on the selection?', matchOnDescription: true });
      if (!pick) return undefined;
      mode = pick.mode;
    } else mode = found;
  } else mode = await pickTool(context);
  if (!mode) { if (slug) void vscode.window.showErrorMessage(`Devvy has no text tool called "${slug}".`); return undefined; }
  const rule = accessRule(context);
  if (rule && !roleAllows(rule, mode)) { void vscode.window.showWarningMessage(`${mode.name}: ${blockedText(rule)}`); return undefined; }
  await remember(context, mode.id);
  // Find the engine, or start or set it up (free, one prompt). Every tool is free; only an Enterprise
  // feature (the AI features) gets 402 from the engine, and offerEnterprise below explains.
  if (mode.needsBackend && !(await engine().ensure({ interactive: true }))) return undefined;

  const doc = editor.document;
  const ranges = targetRanges(doc, editor.selections);
  const texts = ranges.map((r) => doc.getText(r));
  const results = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: `Devvy: ${mode.name}` },
    () => Promise.all(texts.map((t) => runText(context, mode!.id, t).catch((e: Error) => ({ error: e.message })))),
  );

  const failed = results.find((r): r is { error: string } => 'error' in r);
  if (failed && /part of Devvy Studio (Pro|Enterprise)/.test(failed.error)) { void offerEnterprise(mode.name); return { slug: mode.id, results }; }
  if (failed) { void vscode.window.showErrorMessage(`${mode.name}: ${failed.error}`); return { slug: mode.id, results }; }
  const idle = results.find((r): r is { idle: string } => 'idle' in r);
  if (idle) { void vscode.window.showInformationMessage(`${mode.name}: ${idle.idle || 'nothing to do with this text.'}`); return { slug: mode.id, results }; }

  const outputs = results as PlainOutput[];
  const texts2 = outputs.map(plainText);
  if (texts2.some((t) => !t)) {
    await saveBinary(outputs.flatMap(plainFiles), doc.uri.scheme === 'file' ? doc.uri : undefined);
    return { slug: mode.id, results };
  }
  const action = await chooseAction();
  if (!action) return { slug: mode.id, results };
  const values = texts2.map((t) => t!.value);
  const eol = doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';

  if (action === 'replace') {
    await editor.edit((b) => ranges.forEach((r, i) => b.replace(r, values[i])));
  } else if (action === 'insertBelow') {
    await editor.edit((b) => ranges.forEach((r, i) => b.insert(doc.lineAt(r.end.line).range.end, belowText(values[i], eol))));
  } else if (action === 'copy') {
    await vscode.env.clipboard.writeText(values.join(eol));
    void vscode.window.setStatusBarMessage(`Devvy: ${mode.name} result copied`, 3000);
  } else {
    const language = languageId(texts2[0]!.language);
    const d = await vscode.workspace.openTextDocument({ content: values.join(eol + eol), language });
    await vscode.window.showTextDocument(d, { viewColumn: vscode.ViewColumn.Beside, preview: false });
  }
  return { slug: mode.id, results };
}

export async function runLast(context: vscode.ExtensionContext) {
  const last = context.globalState.get<string>(LAST_KEY);
  if (!last) return runOnSelection(context);
  return runOnSelection(context, last);
}

/** Open the selection (or file) in the chosen tool's tab, to adjust options there. */
export async function openSelectionInStudio(context: vscode.ExtensionContext) {
  const editor = vscode.window.activeTextEditor;
  const mode = await pickTool(context);
  if (!mode) return;
  const text = editor ? editor.document.getText(editor.selection.isEmpty ? undefined : editor.selection) : undefined;
  ToolPanel.open(context, mode.id, { input: text });
}
