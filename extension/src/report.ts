/**
 * "Report this" in the extension's own messages (engine setup and start failures): opens a new
 * GitHub issue in the browser with the error filled in, after the app's redaction
 * (studio/src/platform/report.ts). Nothing is sent; the user reads it and decides.
 */
import * as vscode from 'vscode';
import * as os from 'node:os';
import { reportUrl } from '../../studio/src/platform/report';

export const REPORT_ACTION = 'Report this';
/** publisher.name in package.json. */
const EXTENSION_ID = 'Devvy.devvy';

const OS_NAMES: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
export const osLabel = (platform: string = os.platform()): string => OS_NAMES[platform] ?? platform;

/** This extension's version, from its package.json. */
export function extensionVersion(): string {
  return String(vscode.extensions?.getExtension(EXTENSION_ID)?.packageJSON?.version ?? '');
}

/** The editor, its version and this extension's: what the app's pages are told (HostConfig.editor). */
export function editorInfo(): { name: string; version: string; extension: string } {
  return { name: vscode.env.appName, version: vscode.version, extension: extensionVersion() };
}

/** The "new issue" link for an error the extension showed. `what` names the part that failed. */
export function extensionReportUrl(error: string, what: { id: string; name: string }, info = editorInfo(), platform = os.platform()): string {
  return reportUrl({
    toolId: what.id, toolName: what.name, error,
    version: info.extension ? `extension ${info.extension}` : 'extension',
    where: { kind: 'editor', editor: info.name, editorVersion: info.version, os: osLabel(platform) },
  });
}

/**
 * Open a web link exactly as given. `Uri.parse` decodes the query and encodes it again in its own
 * way, which breaks values with `&`, `=`, `#` or `%` in them (an issue's title and body). VS Code
 * takes the link as a string too, and then opens that string; an editor that does not falls back
 * to the parsed Uri.
 */
export async function openExternalUrl(url: string): Promise<boolean> {
  try {
    return await vscode.env.openExternal(url as unknown as vscode.Uri);
  } catch {
    return vscode.env.openExternal(vscode.Uri.parse(url));
  }
}

export function openReport(error: string, what: { id: string; name: string }): void {
  void openExternalUrl(extensionReportUrl(error, what));
}
