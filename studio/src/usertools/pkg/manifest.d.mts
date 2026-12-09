/** Types for manifest.mjs (devvy-tool.json, manifest version 2). */
export type FrontendType = 'form' | 'webapp' | 'view';
export type BackendType = 'none' | 'command' | 'http' | 'container';

export interface ManifestInput { id: string; label?: string; kind: 'text' | 'code' | 'file'; language?: string; placeholder?: string; sample?: string; accept?: string; multiple?: boolean; required?: boolean; hint?: string }
export interface ManifestOption {
  id: string; label: string; kind: 'text' | 'number' | 'range' | 'select' | 'toggle' | 'color' | 'date';
  default?: string | number | boolean; help?: string; min?: number; max?: number; step?: number; unit?: string;
  choices?: { value: string; label?: string }[]; placeholder?: string; multiline?: boolean; secret?: boolean;
}
export interface ManifestOutput { id: string; label?: string; kind: 'text' | 'code' | 'json' | 'table' | 'html' | 'kv' | 'file'; language?: string }
export interface ManifestSecret { name: string; variable: string; header?: string; prefix?: string; description?: string; required?: boolean }
export interface Backend {
  type: BackendType;
  script?: string;
  command?: string[]; commandWindows?: string[]; cwd?: string;
  start?: string[]; startWindows?: string[]; url?: string; hosts?: string[]; healthPath?: string; startTimeoutSeconds?: number;
  image?: string; port?: number; engine?: 'docker' | 'podman';
  timeoutSeconds?: number; memoryMB?: number; env?: Record<string, string>; secrets?: ManifestSecret[];
}
export interface Frontend { type: FrontendType; entry?: string; view?: string }
export interface Manifest {
  $schema?: string; manifestVersion: 2;
  id: string; name: string; version: string; description: string; category: string; icon: string; keywords: string[];
  owner?: { name: string; team?: string; email?: string; url?: string };
  audiences?: { teams?: string[]; industries?: string[] };
  access?: { roles?: string[] };
  homepage?: string; repository?: string; license?: string;
  inputs: ManifestInput[]; options: ManifestOption[]; outputs: ManifestOutput[];
  bulk?: { supported: boolean; maxItems: number };
  frontend: Frontend; backend: Backend; runtimes: string[]; tests: string;
}
export interface Validation { ok: boolean; issues: string[]; manifest: Manifest | null }
export interface Requirement { name: string; op: string; version: string }

export const MANIFEST_VERSION: 2;
export const MANIFEST_FILE: string;
export const SCHEMA_URL_V2: string;
export const CATEGORIES: string[];
export const FRONTENDS: FrontendType[];
export const BACKENDS: BackendType[];
export const INPUT_KINDS: string[];
export const OPTION_KINDS: string[];
export const OUTPUT_KINDS: string[];
export const RUNTIMES: string[];
export const LIMITS: { timeoutSeconds: { min: number; max: number; default: number }; startTimeoutSeconds: { min: number; max: number; default: number }; memoryMB: { min: number; max: number; default: number }; bundleBytes: number };

export function parseRequirement(text: string): Requirement | null;
export function compareNumeric(a: string, b: string): number;
export function satisfies(found: string, req: Requirement): boolean;
export function safeRelPath(p: string): boolean;
export function hostAllowed(urlHost: string, hosts: string[] | undefined): boolean;
export function stableStringify(v: unknown): string;
export function trustMaterial(m: Manifest): unknown;
export function needsTrust(m: Manifest): boolean;
export function trustSummary(m: Manifest): { label: string; value: string; mono?: boolean }[];
export function validateManifest(data: unknown, opts?: { files?: Set<string> }): Validation;
export function parseManifestText(text: string, opts?: { files?: Set<string> }): Validation;
export function checkReply(reply: unknown, manifest: Pick<Manifest, 'outputs'>): string[];
