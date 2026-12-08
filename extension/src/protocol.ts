/**
 * Messages between the extension and the Devvy app in its webviews.
 * The app's side is studio/src/platform/host.ts; keep the two in step.
 */

/** A file handed to the app. `id` is the extension's handle for writing it back. */
export interface HostFile { id: string; name: string; bytes: Uint8Array; writable: boolean }

/** Injected as window.__DEVVY_HOST__ before the app loads. */
export interface HostConfig {
  kind: 'vscode';
  /** 'panel': the full app. 'document': a custom editor. 'tool': one tool in its own editor tab. */
  view: 'panel' | 'document' | 'tool';
  /** For 'tool': the slug it opens (a screen, mode or alias), or a page: '@settings', '@variables'. */
  tool?: string;
  backendUrl?: string;
  /** The local engine's key, sent only to backendUrl (studio/src/platform/engine.ts). */
  engineKey?: string;
  theme?: 'auto' | 'light' | 'dark';
}

export type PlainOutput =
  | { kind: 'text'; value: string; language?: string; filename?: string }
  | { kind: 'binary'; base64: string; filename: string; mime: string }
  | { kind: 'files'; files: { base64: string; filename: string; mime: string }[] }
  | { kind: 'multi'; parts: { title: string; output: PlainOutput }[] };

// ---- extension → app ----
export interface OpenMsg { type: 'open'; slug: string; file?: HostFile; input?: string }
export interface RunMsg { type: 'run'; id: string; slug: string; text: string; opt?: Record<string, unknown> }
export interface ReplyMsg { type: 'reply'; id: string; ok: boolean; result?: unknown; error?: string }
export interface ThemeMsg { type: 'theme'; theme: 'light' | 'dark' }
export interface ProbeMsg { type: 'probe'; id: string; key?: string; ctrl?: boolean; meta?: boolean; shift?: boolean }
export interface SelfTestMsg { type: 'selfTest'; id: string }
/** Both ways: the saved state every Devvy view shares changed in one of them (studio/src/state/panelStorage.ts). */
export interface SharedMsg { type: 'shared'; name: string; value: string }
export type ToApp = OpenMsg | RunMsg | ReplyMsg | ThemeMsg | ProbeMsg | SelfTestMsg | SharedMsg;

// ---- app → extension ----
// 'secrets': secret variable values kept in VS Code's SecretStorage while no engine runs (secretVars.ts).
export interface ReadyMsg { type: 'ready' }
export interface RequestMsg { type: 'request'; id: string; method: 'openDialog' | 'write' | 'saveAs' | 'ensureEngine' | 'openExternal' | 'openTool' | 'openPanel' | 'setToolAccess' | 'secrets'; params: Record<string, unknown> }
export interface RunResultMsg {
  type: 'runResult'; id: string; ok: boolean; error?: string;
  result?: { output?: PlainOutput; ms?: number; idle?: string };
}
export interface ProbeResultMsg { type: 'probeResult'; id: string; text: string; errors?: string[] }
export interface SelfTestResultMsg { type: 'selfTestResult'; id: string; result: Record<string, string> }
export type FromApp = ReadyMsg | RequestMsg | RunResultMsg | ProbeResultMsg | SelfTestResultMsg | SharedMsg;

export interface FileTypeFilter { description: string; extensions: string[] }

export function isFromApp(m: unknown): m is FromApp {
  if (!m || typeof m !== 'object') return false;
  const t = (m as { type?: unknown }).type;
  if (t === 'ready') return true;
  if (t === 'request') return typeof (m as RequestMsg).id === 'string' && typeof (m as RequestMsg).method === 'string';
  if (t === 'runResult' || t === 'probeResult' || t === 'selfTestResult') return typeof (m as RunResultMsg).id === 'string';
  if (t === 'shared') return typeof (m as SharedMsg).name === 'string' && typeof (m as SharedMsg).value === 'string' && (m as SharedMsg).value.length < 5_000_000;
  return false;
}

/** The text to put in an editor for a result, or undefined when it is only binary. */
export function plainText(o: PlainOutput): { value: string; language?: string } | undefined {
  if (o.kind === 'text') return { value: o.value, language: o.language };
  if (o.kind === 'multi') for (const p of o.parts) { const t = plainText(p.output); if (t) return t; }
  return undefined;
}

/** Every binary file in a result. */
export function plainFiles(o: PlainOutput): { base64: string; filename: string; mime: string }[] {
  if (o.kind === 'binary') return [{ base64: o.base64, filename: o.filename, mime: o.mime }];
  if (o.kind === 'files') return o.files;
  if (o.kind === 'multi') return o.parts.flatMap((p) => plainFiles(p.output));
  return [];
}
