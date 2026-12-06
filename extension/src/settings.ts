import * as vscode from 'vscode';

export type ResultAction = 'ask' | 'replace' | 'insertBelow' | 'newTab' | 'copy';

export interface Settings {
  backendUrl: string;
  theme: 'auto' | 'light' | 'dark';
  selectionResult: ResultAction;
  checkBackend: boolean;
}

export function settings(): Settings {
  const c = vscode.workspace.getConfiguration('devvy');
  return {
    backendUrl: String(c.get('backendUrl') || 'http://127.0.0.1:8001').replace(/\/+$/, ''),
    theme: (c.get('theme') as Settings['theme']) || 'auto',
    selectionResult: (c.get('selectionResult') as ResultAction) || 'ask',
    checkBackend: c.get('checkBackend') !== false,
  };
}
