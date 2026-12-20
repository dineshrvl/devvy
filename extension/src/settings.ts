import * as vscode from 'vscode';
import { previewHostList } from './previewHosts';

export type ResultAction = 'ask' | 'replace' | 'insertBelow' | 'newTab' | 'copy';

export interface Settings {
  backendUrl: string;
  theme: 'auto' | 'light' | 'dark';
  selectionResult: ResultAction;
  checkBackend: boolean;
  /** Minutes with no Devvy view open before our engine stops (idleStop.ts); 0: never. */
  idleStopMinutes: number;
  /** Extra origins previews may load from (previewHosts.ts). */
  previewHosts: string[];
}

export function settings(): Settings {
  const c = vscode.workspace.getConfiguration('devvy');
  return {
    backendUrl: String(c.get('backendUrl') || 'http://127.0.0.1:8001').replace(/\/+$/, ''),
    theme: (c.get('theme') as Settings['theme']) || 'auto',
    selectionResult: (c.get('selectionResult') as ResultAction) || 'ask',
    checkBackend: c.get('checkBackend') !== false,
    idleStopMinutes: Math.max(0, Number(c.get('engine.idleStopMinutes') ?? 15) || 0),
    previewHosts: previewHostList(c.get('previewHosts')),
  };
}
