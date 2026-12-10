/**
 * Spreadsheets, PDFs, Word documents, presentations and (under Open With) Jupyter notebooks open in Devvy's viewers inside the editor.
 * Spreadsheets save back to the file (Ctrl/Cmd+S in the sheet, or its Save button).
 */
import * as vscode from 'vscode';
import * as path from 'node:path';
import { AppHost } from './appHost';
import { engine } from './engine';

export interface EditorKind {
  viewType: string;
  /** The tool that shows it. */
  slug: string;
  /** Whether Save in the tool writes back to the file. */
  writable: boolean;
}

export const EDITORS: EditorKind[] = [
  { viewType: 'devvy.spreadsheet', slug: 'sheet-vue', writable: true },
  // CSV and TSV stay text files by default; this editor is offered under Open With and Open with Devvy.
  { viewType: 'devvy.csv', slug: 'sheet-vue', writable: true },
  { viewType: 'devvy.pdf', slug: 'pdf-workspace', writable: false },
  { viewType: 'devvy.word', slug: 'word-viewer', writable: false },
  { viewType: 'devvy.slides', slug: 'powerpoint-viewer', writable: false },
  // Notebooks keep VS Code's own notebook editor by default; this read-only view is under Open With.
  { viewType: 'devvy.notebook', slug: 'notebook-viewer', writable: false },
];

/** The editor for a file name, by extension. */
export function editorFor(fileName: string): EditorKind | undefined {
  const ext = path.extname(fileName).toLowerCase().slice(1);
  const by = (v: string) => EDITORS.find((e) => e.viewType === v);
  if (['xlsx', 'xlsm', 'xls', 'ods'].includes(ext)) return by('devvy.spreadsheet');
  if (['csv', 'tsv'].includes(ext)) return by('devvy.csv');
  if (ext === 'pdf') return by('devvy.pdf');
  if (['docx', 'docm', 'dotx'].includes(ext)) return by('devvy.word');
  if (ext === 'pptx') return by('devvy.slides');
  if (ext === 'ipynb') return by('devvy.notebook');
  return undefined;
}

/** Open Devvy editors by file, for tests and diagnostics. */
export const openEditors = new Map<string, AppHost>();

class DevvyDocument implements vscode.CustomDocument {
  constructor(readonly uri: vscode.Uri) {}
  dispose() { /* nothing held */ }
}

class Provider implements vscode.CustomReadonlyEditorProvider<DevvyDocument> {
  constructor(private readonly context: vscode.ExtensionContext, private readonly kind: EditorKind) {}

  openCustomDocument(uri: vscode.Uri): DevvyDocument { return new DevvyDocument(uri); }

  async resolveCustomEditor(doc: DevvyDocument, panel: vscode.WebviewPanel): Promise<void> {
    // Build the page with the engine's address if one is running (the app reads it once).
    await engine().whenDiscovered();
    const host = new AppHost(this.context, panel.webview, 'document', () => vscode.Uri.joinPath(doc.uri, '..'));
    openEditors.set(doc.uri.toString(), host);
    panel.onDidDispose(() => { host.dispose(); if (openEditors.get(doc.uri.toString()) === host) openEditors.delete(doc.uri.toString()); });
    try {
      const file = await host.fileFor(doc.uri, this.kind.writable);
      host.open({ slug: this.kind.slug, file });
    } catch (e) {
      void vscode.window.showErrorMessage(`Devvy could not read ${path.basename(doc.uri.path)}: ${(e as Error).message}`);
    }
  }
}

export function registerEditors(context: vscode.ExtensionContext) {
  for (const kind of EDITORS) {
    context.subscriptions.push(vscode.window.registerCustomEditorProvider(kind.viewType, new Provider(context, kind), {
      // Keep the sheet and its unsaved edits when the tab is in the background.
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }));
  }
}
