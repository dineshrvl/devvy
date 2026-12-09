/**
 * Shared pieces for the carried-over devvy tools, so every one of them uses the v2 design
 * system, the app's variables and the same handling of secrets and backend state.
 * Import from '@/kit' in src/legacy.
 */
import { isSingleToolView, request } from '~/platform/host';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { activeVars, useMonacoTheme, useStore } from '~/state/store';
import { resolveTemplate, type Variable } from '~/core/variables';
import { pendingSecretNote } from '~/core/secretValues';
import { useSecretStatus } from '~/state/useSecretStatus';
import { Badge, Button, Empty, FitTabs, Icon, IconButton, Segmented, Select, Switch, TextInput, Tip, inputCls } from '~/components/ui';
import { PaneHead, Handle } from '~/workbench/Workbench';
import { cn, copyText, download, downloadText, formatBytes } from '~/lib/util';
import { backendBase } from '@/lib/http';
import { KEEP_SECRETS_KEY, SECRET_KEY, type LegacyTab } from './tabState';
import { ReportButton } from '~/components/ReportButton';
import { noteToolError } from '~/platform/toolErrors';

export { Badge, Button, Empty, FitTabs, Icon, IconButton, Segmented, Select, Switch, TextInput, Tip, inputCls, PaneHead, Handle };
export { cn, copyText, download, downloadText, formatBytes, backendBase };
export { Panel, PanelGroup } from '~/components/panels';

/* ----------------------------------------------------------------------------------------- */
/* Theme and editors                                                                          */
/* ----------------------------------------------------------------------------------------- */

/** devvy-<theme id>: one Monaco theme per app theme. */
export type MonacoTheme = string;
export function useAppTheme(): { dark: boolean; monacoTheme: MonacoTheme } {
  const theme = useStore((s) => s.theme);
  const monacoTheme = useMonacoTheme();
  return { dark: theme === 'dark', monacoTheme };
}

/** Options every Monaco editor in a carried-over tool uses, the same as the v2 workbench editor. */
export const editorOptions = {
  fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, monospace',
  fontSize: 12.5, lineHeight: 19, fontLigatures: true,
  minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true,
  renderLineHighlight: 'line' as const, smoothScrolling: true, padding: { top: 10, bottom: 10 },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  overviewRulerLanes: 0, hideCursorInOverviewRuler: true, overviewRulerBorder: false,
  tabSize: 2, bracketPairColorization: { enabled: true }, guides: { indentation: true },
  stickyScroll: { enabled: false }, contextmenu: true, fixedOverflowWidgets: true, wordWrap: 'on' as const,
  lineNumbersMinChars: 3, glyphMargin: false,
  unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
};
export const readOnlyEditorOptions = { ...editorOptions, readOnly: true, domReadOnly: true, renderValidationDecorations: 'off' as const };

/* ----------------------------------------------------------------------------------------- */
/* Layout                                                                                     */
/* ----------------------------------------------------------------------------------------- */

/** The strip under the v2 tool header that holds a tool's own actions. 36px, same on every tool. */
export function Toolbar({ children, right, className }: { children?: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1', className)}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      {right && <div className="flex shrink-0 items-center gap-1">{right}</div>}
    </div>
  );
}

/** A pane: 32px header, then content that fills the rest. */
export function Pane({ title, head, right, children, className }: { title: string; head?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex h-full min-h-0 min-w-0 flex-col bg-panel', className)}>
      <PaneHead title={title} right={right}>{head}</PaneHead>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-2xs font-medium text-fg-muted">{label}</span>
      {children}
      {hint && <span className="text-2xs text-fg-subtle">{hint}</span>}
    </label>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-lg border border-line bg-panel', className)}>{children}</div>;
}

export function Note({ tone = 'muted', icon, children, className }: { tone?: 'muted' | 'warn' | 'danger' | 'info' | 'ok'; icon?: string; children: ReactNode; className?: string }) {
  const tones = {
    muted: 'border-line bg-raised text-fg-muted', warn: 'border-warn/30 bg-warn/10 text-warn', danger: 'border-danger/30 bg-danger/10 text-danger',
    info: 'border-info/30 bg-info/10 text-info', ok: 'border-ok/30 bg-ok/10 text-ok',
  };
  const icons = { muted: 'Info', warn: 'TriangleAlert', danger: 'CircleAlert', info: 'Info', ok: 'CircleCheck' };
  // An error shown as text: kept (redacted) for "Report an issue" on this tool.
  useEffect(() => { if (tone === 'danger' && typeof children === 'string') noteToolError(undefined, children); }, [tone, children]);
  return (
    <div className={cn('flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs', tones[tone], className)}>
      <Icon name={icon ?? icons[tone]} size={13} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Outputs                                                                                    */
/* ----------------------------------------------------------------------------------------- */

type Lazy<T> = T | (() => T);
const take = <T,>(v: Lazy<T>): T => (typeof v === 'function' ? (v as () => T)() : v);

export function CopyButton({ text, label = 'Copy', disabled }: { text: Lazy<string>; label?: string; disabled?: boolean }) {
  return <IconButton label={label} icon="Copy" disabled={disabled} onClick={() => copyText(take(text))} />;
}
export function DownloadButton({ text, blob, filename, type, label = 'Download', disabled }: { text?: Lazy<string>; blob?: Lazy<Blob>; filename: string; type?: string; label?: string; disabled?: boolean }) {
  return <IconButton label={label} icon="Download" disabled={disabled}
    onClick={() => (blob ? download(take(blob), filename) : downloadText(take(text ?? ''), filename, type))} />;
}
/** Copy and Download for a text output. Put it in the `right` slot of the output's pane header. */
export function OutputActions({ text, filename, type, disabled }: { text: Lazy<string>; filename: string; type?: string; disabled?: boolean }) {
  return <><CopyButton text={text} disabled={disabled} /><DownloadButton text={text} filename={filename} type={type} disabled={disabled} /></>;
}

/* ----------------------------------------------------------------------------------------- */
/* App variables: {{name}}                                                                    */
/* ----------------------------------------------------------------------------------------- */

/** Resolve {{name}} in every string of a value (deep), with the active environment's variables. */
export function resolveDeep<T>(value: T, vars: Variable[], missing: Set<string> = new Set()): T {
  if (typeof value === 'string') {
    const r = resolveTemplate(value, vars);
    r.missing.forEach((m) => missing.add(m));
    return r.text as unknown as T;
  }
  if (Array.isArray(value)) return value.map((v) => resolveDeep(v, vars, missing)) as unknown as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveDeep(v, vars, missing);
    return out as T;
  }
  return value;
}

/**
 * The active environment's variables and helpers that read them at call time, so a request
 * sent after the user edited a variable uses the new value.
 *   const { resolve, resolveAll } = useVars();
 *   const { text, missing } = resolve(url);
 */
export function useVars() {
  const vars = useStore(activeVars);
  const envName = useStore((s) => s.envs.find((e) => e.id === s.activeEnvId)?.name ?? '');
  const resolve = useCallback((text: string) => resolveTemplate(text ?? '', activeVars(useStore.getState())), []);
  const resolveAll = useCallback(<T,>(value: T): { value: T; missing: string[] } => {
    const missing = new Set<string>();
    const out = resolveDeep(value, activeVars(useStore.getState()), missing);
    return { value: out, missing: [...missing] };
  }, []);
  return { vars, envName, resolve, resolveAll };
}

/** Open the app's Variables pane (where {{name}} values and secret variables are defined). */
export function openVariables() {
  // In an editor tab there is no side panel: the editor opens Settings at its Variables section.
  if (isSingleToolView()) { void request('openPanel', { panel: 'variables' }).catch(() => undefined); return; }
  useStore.getState().set({ pane: 'variables', sidebarOpen: true });
}
/** Open another screen by its id, for example 'devvy-connections'. */
export function openScreen(id: string) { useStore.getState().openEntry(id); }

/** Names of the variables a text refers to. */
export function templateNames(text: string): string[] {
  const out = new Set<string>();
  for (const m of (text ?? '').matchAll(/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g)) out.add(m[1]);
  return [...out];
}

/** A small line under a form that says which {{names}} are not defined in the active environment. */
export function MissingVars({ names }: { names: string[] }) {
  const envs = useStore((s) => s.envs);
  const activeEnvId = useStore((s) => s.activeEnvId);
  useSecretStatus();
  if (!names.length) return null;
  const secretNote = pendingSecretNote(names, envs);
  // An environment that defines them all, such as the one an OpenAPI import created.
  const other = envs.find((e) => e.id !== activeEnvId && names.every((n) => e.vars.some((v) => v.key === n)));
  return (
    <Note tone="warn">
      Not defined in the active environment: {names.map((n) => <code key={n} className="mx-0.5 font-mono">{`{{${n}}}`}</code>)}.{' '}
      {secretNote && <>{secretNote}{' '}</>}
      {other && <><button type="button" className="font-medium underline" onClick={() => useStore.getState().set({ activeEnvId: other.id })}>Switch to {other.name}</button>{' · '}</>}
      <button type="button" className="underline" onClick={openVariables}>Open Variables</button>
    </Note>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Secrets                                                                                    */
/* ----------------------------------------------------------------------------------------- */

type SetTabs = (next: LegacyTab[] | ((prev: LegacyTab[]) => LegacyTab[])) => void;

/**
 * Secret fields of a tab (passwords, tokens, keys). They are kept under `tab.data.__secret`,
 * which the Adapter holds in memory only: it is never written to localStorage or saved to a
 * collection unless the user turns `keep` on.
 *
 * A tool that replaces `tab.data` wholesale must carry `__secret` and `__keepSecrets` over,
 * or simply always update with `{ ...t.data, ...patch }`.
 */
export function useSecrets<T extends Record<string, any>>(tab: LegacyTab, setTabs: SetTabs, initial?: T) {
  const secrets = (tab.data?.[SECRET_KEY] ?? initial ?? {}) as T;
  const keep = tab.data?.[KEEP_SECRETS_KEY] === true;
  const tabId = tab.tabId;
  const setSecrets = useCallback((patch: Partial<T> | ((prev: T) => T)) => {
    setTabs((prev) => prev.map((t) => {
      if (t.tabId !== tabId) return t;
      const cur = (t.data?.[SECRET_KEY] ?? initial ?? {}) as T;
      const next = typeof patch === 'function' ? patch(cur) : { ...cur, ...patch };
      return { ...t, data: { ...t.data, [SECRET_KEY]: next } };
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, setTabs]);
  const setKeep = useCallback((on: boolean) => {
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, data: { ...t.data, [KEEP_SECRETS_KEY]: on } } : t)));
  }, [tabId, setTabs]);
  return { secrets, setSecrets, keep, setKeep };
}

/** Says where secrets are kept and lets the user opt in to storing them. Show it next to secret fields. */
/**
 * `secure`: remembered secrets go to the system keychain (connections in the desktop app and the
 * editor, legacy/lib/connections.ts) instead of this device's storage in plain text.
 */
export function SecretNotice({ keep, onKeep, what = 'Secrets on this tab', className, secure }: { keep?: boolean; onKeep?: (on: boolean) => void; what?: string; className?: string; secure?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2 rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs text-fg-muted', className)}>
      <Icon name="ShieldCheck" size={13} className="shrink-0 text-fg-subtle" />
      <span className="min-w-0 flex-1">
        {keep && secure
          ? `${what} are remembered in the system keychain on this device, not in plain text.`
          : keep && secure === false
          ? `${what} are stored on this device in plain text: no system keychain is available here.`
          : keep
          ? `${what} are stored on this device in plain text and are included when you save this tab to a collection.`
          : `${what} stay in memory only: they are not written to disk, not saved to collections, and are gone when the tab or the app closes.`}
        {' '}Use a secret variable such as <code className="font-mono">{'{{token}}'}</code> to keep a value across sessions.{' '}
        <button type="button" className="underline" onClick={openVariables}>Variables</button>
      </span>
      {onKeep && (
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <span>Remember on this device</span>
          <Switch checked={!!keep} onChange={onKeep} />
        </span>
      )}
    </div>
  );
}

/** A password-style input with a show/hide button. Accepts a value or a {{variable}} reference. */
export function SecretInput({ value, onChange, placeholder, className, id }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; id?: string }) {
  const [show, setShow] = useState(false);
  const isRef = /\{\{.+\}\}/.test(value ?? '');
  return (
    <div className={cn('relative', className)}>
      <TextInput id={id} type={show || isRef ? 'text' : 'password'} value={value ?? ''} placeholder={placeholder} autoComplete="off"
        onChange={(e) => onChange(e.target.value)} className="pr-7 font-mono" />
      <button type="button" aria-label={show ? 'Hide value' : 'Show value'} onClick={() => setShow((s) => !s)}
        className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-fg-subtle hover:text-fg">
        <Icon name={show ? 'EyeOff' : 'Eye'} size={13} />
      </button>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Backend and connection state                                                               */
/* ----------------------------------------------------------------------------------------- */

/** Plain message for a failed axios or fetch call. */
export function errorText(e: any): string {
  const d = e?.response?.data;
  if (typeof d?.detail === 'string') return d.detail;
  if (Array.isArray(d?.detail)) return d.detail.map((x: any) => x?.msg ?? String(x)).join('; ');
  if (typeof d === 'string' && d && d.length < 400) return d;
  if (e?.code === 'ERR_NETWORK' || e?.message === 'Network Error' || e?.name === 'TypeError') return 'Could not reach the server.';
  return e?.message ?? String(e);
}
/** True when the request never reached a server (as opposed to the server answering with an error). */
export const isUnreachable = (e: any) => !e?.response && (e?.code === 'ERR_NETWORK' || e?.message === 'Network Error' || e?.name === 'TypeError' || e?.code === 'ECONNABORTED');

/** Whether the local Devvy backend answers. Re-checks on demand. */
export function useBackend() {
  const [up, setUp] = useState<boolean | null>(null);
  const alive = useRef(true);
  const check = useCallback(async () => {
    try {
      const r = await fetch(`${backendBase()}/api/`, { signal: AbortSignal.timeout(2500) });
      if (alive.current) setUp(r.ok);
      return r.ok;
    } catch { if (alive.current) setUp(false); return false; }
  }, []);
  useEffect(() => { alive.current = true; void check(); return () => { alive.current = false; }; }, [check]);
  return useMemo(() => ({ up, check, url: backendBase() }), [up, check]);
}

/**
 * The state a screen shows when what it needs is missing: the backend is offline, a daemon
 * is not running, or a connection is not set up. Says what is wrong and what to set up.
 */
export function NotConnected({ icon = 'PlugZap', title, children, steps, onRetry, retrying, action, detail }: {
  icon?: string; title: string; children?: ReactNode; steps?: ReactNode[]; onRetry?: () => void; retrying?: boolean; action?: ReactNode; detail?: string;
}) {
  return (
    <div className="flex h-full min-h-[220px] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-lg border border-line bg-panel p-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-fg-subtle"><Icon name={icon} size={16} strokeWidth={1.6} /></div>
          <div className="text-[13px] font-medium text-fg">{title}</div>
        </div>
        {children && <div className="mt-2.5 text-xs text-fg-muted">{children}</div>}
        {steps && steps.length > 0 && (
          <ol className="mt-3 list-decimal space-y-1 pl-4 text-xs text-fg-muted marker:text-fg-subtle">
            {steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        )}
        {detail && <pre className="scroll-thin mt-3 max-h-24 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-raised p-2 font-mono text-2xs text-fg-subtle">{detail}</pre>}
        {(onRetry || action) && (
          <div className="mt-4 flex items-center gap-2">
            {onRetry && <Button variant="primary" onClick={onRetry} disabled={retrying}><Icon name="RefreshCw" size={13} className={retrying ? 'animate-spin' : ''} />Try again</Button>}
            {action}
          </div>
        )}
      </div>
    </div>
  );
}

/** NotConnected for the Devvy backend itself. */
export function BackendOffline({ onRetry, feature }: { onRetry?: () => void; feature: string }) {
  return (
    <NotConnected icon="ServerOff" title="The Devvy backend is not running" onRetry={onRetry}
      action={<ReportButton error={`The Devvy backend is not running (${feature} needs it).`} />}
      steps={[<>Start the desktop app's backend service (it listens on <code className="font-mono">{backendBase()}</code>).</>, 'Then choose Try again.']}>
      {feature} runs through the local backend service.
    </NotConnected>
  );
}

/** A button that opens the Connections screen. */
export function ConnectionsButton({ label = 'Open Connections' }: { label?: string }) {
  return <Button onClick={() => openScreen('devvy-connections')}><Icon name="PlugZap" size={13} />{label}</Button>;
}
