/**
 * "Report this" on an error a tool shows: opens a new GitHub issue in the browser, filled in with
 * the tool, the version, where the app runs and the error (platform/report.ts). Nothing is sent.
 */
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { Button, Icon } from './ui';
import { hostConfig, inHost, openExternal } from '~/platform/host';
import { APP_VERSION } from '~/platform/version';
import { reportUrl, type ReportWhere } from '~/platform/report';
import { noteToolError } from '~/platform/toolErrors';
import { hidesDevvy } from '~/platform/edition';

interface ReportTool { id: string; name: string }
const ToolContext = createContext<ReportTool | null>(null);

/** Names the tool on screen for every "Report this" inside it (ToolFrame wraps each tool in one). */
export function ReportToolProvider({ tool, children }: { tool: ReportTool; children: ReactNode }) {
  return <ToolContext.Provider value={tool}>{children}</ToolContext.Provider>;
}

/** The operating system's name, from the browser: nothing more precise than that. */
export function osName(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const p = `${nav.userAgentData?.platform ?? ''} ${nav.platform ?? ''} ${nav.userAgent ?? ''}`;
  if (/CrOS/i.test(p)) return 'ChromeOS';
  if (/Win/i.test(p)) return 'Windows';
  if (/Android/i.test(p)) return 'Android';
  if (/iPhone|iPad|iOS/i.test(p)) return 'iOS';
  if (/Mac/i.test(p)) return 'macOS';
  if (/Linux|X11/i.test(p)) return 'Linux';
  return undefined;
}

/** Where the app runs now: a VS Code-family editor (and which), the desktop app, or a browser. */
export function reportWhere(): ReportWhere {
  const os = osName();
  if (inHost()) {
    const ed = hostConfig()?.editor;
    return { kind: 'editor', editor: ed?.name || 'VS Code', editorVersion: ed?.version, os };
  }
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) return { kind: 'desktop', os };
  return { kind: 'web', os };
}

/**
 * The link "Report this" opens, for an error shown in `tool` (or the tool on screen). With `extra`
 * (from "Report an issue"): the user's message, and whether a screenshot waits on the clipboard.
 */
export function reportLink(error: string, tool?: ReportTool | null, extra?: { message?: string; screenshot?: boolean }): string {
  const ext = inHost() ? hostConfig()?.editor?.extension : undefined;
  return reportUrl({ toolId: tool?.id, toolName: tool?.name, error, ...extra, version: ext ? `${APP_VERSION} (extension ${ext})` : APP_VERSION, where: reportWhere() });
}

export function ReportButton({ error, tool, className }: { error: string; tool?: ReportTool; className?: string }) {
  const onScreen = useContext(ToolContext);
  const t = tool ?? onScreen;
  // Kept for "Report an issue" (by the screen's id: a mode's error belongs to its screen).
  const errorOf = onScreen?.id ?? t?.id;
  useEffect(() => { noteToolError(errorOf, error); }, [errorOf, error]);
  // A company edition never sends its people to the public issue tracker.
  if (hidesDevvy()) return null;
  return (
    <Button variant="ghost" className={className}
      title="Opens a new GitHub issue in your browser with this error filled in (no inputs or files). You check it before you submit; nothing is sent until then."
      onClick={() => { void openExternal(reportLink(error, t)).catch(() => undefined); }}>
      <Icon name="Bug" size={13} />Report this
    </Button>
  );
}
