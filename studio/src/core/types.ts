import type { ComponentType } from 'react';
import type { ApiClient } from '~/platform/api';

export type Category =
  | 'developer' | 'data' | 'text' | 'security' | 'images' | 'pdf' | 'media' | 'files'
  | 'design' | 'utilities' | 'business' | 'social' | 'api' | 'devops' | 'office' | 'workflows' | 'my-tools';

export type InputSpec =
  | { id: string; kind: 'code'; label?: string; language?: string; placeholder?: string; sample?: string }
  | { id: string; kind: 'file'; label?: string; accept?: string; multiple?: boolean; hint?: string; /** Shown instead of "wrong type" when a dropped file is refused. */ reject?: string };

export type OptValues = Record<string, any>;

interface OptionBase { id: string; label: string; help?: string; showIf?: (opt: OptValues) => boolean }
export type OptionSpec = OptionBase & (
  /** `secret`: a key, password or token. Its value stays in memory with the tab and is never saved (state/store.ts). */
  | { kind: 'text'; default?: string; placeholder?: string; multiline?: boolean; secret?: boolean }
  | { kind: 'number'; default?: number; min?: number; max?: number; step?: number; unit?: string }
  | { kind: 'range'; default?: number; min: number; max: number; step?: number; unit?: string }
  | { kind: 'select'; default?: string; choices: { value: string; label: string }[] }
  | { kind: 'toggle'; default?: boolean }
  | { kind: 'color'; default?: string }
  | { kind: 'date'; default?: string; withTime?: boolean; /** How the reference docs describe a default worked out from today (e.g. "today + 30 days"), so they do not change daily. */ docDefault?: string }
);

export interface KvRow { label: string; value: string; hint?: string }

export type Output =
  | { kind: 'code'; value: string; language?: string; filename?: string }
  /** Key/value results. The first row is shown as the headline result when `hero` is set. */
  | { kind: 'kv'; rows: KvRow[]; hero?: boolean;
      /** Clicking anywhere on a row copies its value (a list of versions of one text, such as every letter case). */
      copyRows?: boolean }
  | { kind: 'table'; columns: string[]; rows: (string | number)[][]; filename?: string }
  | { kind: 'image'; blob: Blob; filename: string }
  | { kind: 'media'; blob: Blob; filename: string; type: 'audio' | 'video' }
  | { kind: 'files'; files: { blob: Blob; filename: string }[] }
  /** Rendered in a sandboxed frame. `source` is what Copy and Download give. */
  | { kind: 'html'; html: string; source?: string; filename?: string;
      /** Copy puts `source` on the clipboard as rich text (HTML) instead of as code, for pasting into an email editor. */
      richCopy?: boolean }
  | { kind: 'multi'; parts: { title: string; output: Output }[] };

/** Documentation shown in the tool's help panel (the info icon) and written to docs/tools in the repo. */
export interface HelpDoc {
  /** One to three plain sentences: what this does and when you would use it. */
  summary?: string;
  /** How to use it, as short steps. */
  steps?: string[];
  /** A small worked example. */
  example?: { input?: string; output?: string; note?: string };
  /** Limits, caveats and anything surprising. */
  notes?: string[];
}

export interface RunContext {
  /** Code inputs by id, with {{variables}} resolved. */
  input: Record<string, string>;
  files: Record<string, File[]>;
  /** Option values by id. Text options have {{variables}} resolved. */
  opt: OptValues;
  api: ApiClient;
  signal: AbortSignal;
}

/**
 * Bulk mode (workbench/bulk): run a mode once per row of a sheet or list, or once per file, through its own
 * `run`. Opt-in per mode; `bulk: true` takes every default. Defaults:
 * - `input`: 'files' when the mode's first input is a file input and it has no code input, 'rows' when it has
 *   no file input, 'both' when it has a code input and a file input (a code input then reads each file as text).
 * - `output`: 'files' when each run gives a picture, a PDF or other files (a ZIP), 'text' when it gives text
 *   or values (new columns in the sheet). Only sets the row limit and what the screen shows first: every run's
 *   text goes into columns and its files into the ZIP whatever it is.
 */
export interface BulkSpec {
  input?: 'rows' | 'files' | 'both';
  output?: 'text' | 'files';
  /** The input or option each row's first column goes into when no column is named after one, and each file goes into. */
  target?: string;
  /** Parts or result columns kept by default (by title or label), e.g. ['PNG'] for a code that also comes as SVG and PDF. */
  keep?: string[];
  /** Offer "one combined PDF" of the files (PDFs and pictures). Default: when output is 'files'. */
  combine?: boolean;
  /** Most rows or files in one batch. Default 50,000 for text, 5,000 for files. */
  max?: number;
}

export interface Mode {
  /** Stable slug. Search finds modes individually and opens the parent screen on this mode. */
  id: string;
  name: string;
  description?: string;
  keywords?: string[];
  inputs?: InputSpec[];
  options?: OptionSpec[];
  /** Run as the user types. Defaults to true for client modes, false for backend modes. */
  live?: boolean;
  runsOn?: 'client' | 'backend';
  /** Set when a device mode also sends its input to the backend if it is running (for a better result). */
  usesBackendWhenAvailable?: boolean;
  help?: HelpDoc;
  /** Can run in bulk: once per row of a sheet or per file (see BulkSpec). Built-in modes are listed in core/bulk.ts. */
  bulk?: true | BulkSpec;
  /** Only on the mobile edition (platform/surface.ts). Elsewhere the mode is left out of its screen's list and of search; its id still opens it. */
  mobileOnly?: boolean;
  /** Left out of its screen's list and of search on every surface, but still a workflow step and openable by id (a step that an interactive screen covers for people). */
  unlisted?: boolean;
  /** An interactive screen shown in place of the input, output and options panes (a player, an editor). `run` then only explains that it cannot run as a step. */
  view?: () => Promise<{ default: ComponentType<ToolViewProps> }>;
  run(ctx: RunContext): Output | Promise<Output>;
}

/**
 * Another name for a screen: a search entry and a slug that opens it. With `mode`, it opens that mode
 * with `opt` preset (the same values a workflow step or the command-line runner gets), which is how a
 * mode that was folded into another one keeps its id: `camel-case` opens All cases set to camelCase.
 */
export interface ToolAlias {
  id: string; name: string; keywords?: string[]; mode?: string; opt?: OptValues;
  /** The folded mode's own options are this mode's options with this prefix: a value saved as `radius` is read as `blur_radius`. */
  prefix?: string;
  /**
   * Only a name for search and a website page, never counted as a tool, even with `mode` set (the format pairs
   * of Convert anything, such as xml-to-json). Ids of folded modes leave it unset: they were tools of their own.
   */
  nameOnly?: boolean;
}

export interface ToolViewProps {
  tabId: string;
  /** The alias or mode slug the tab was opened with, if any. */
  entry?: string;
  fullscreen: boolean;
}

export interface Tool {
  id: string;
  name: string;
  description: string;
  category: Category;
  /** lucide-react icon name */
  icon?: string;
  tier?: 'free' | 'premium';
  keywords?: string[];
  modes?: Mode[];
  /** A custom screen. Used instead of the standard workbench. */
  view?: () => Promise<{ default: ComponentType<ToolViewProps> }>;
  /** The custom screen publishes its state and restores it (state/screenState.ts), so its tabs can be saved to a collection. */
  savesState?: boolean;
  /** Extra search entries: other names of a custom screen, or the ids of modes folded into one of this screen's (see ToolAlias). */
  aliases?: ToolAlias[];
  needsBackend?: boolean;
  /** Set when a custom screen works on the device but sends data to the backend when it is running. */
  usesBackendWhenAvailable?: boolean;
  help?: HelpDoc;
  /** Roles (ids or names) that may use this tool, from an onboarded tool's manifest (access.roles). Missing means every role. */
  roles?: string[];
  /** Only on the mobile edition (platform/surface.ts). Elsewhere it is not listed or searched, but its id still opens it. */
  mobileOnly?: boolean;
  /** Not in the catalogue: not listed, searched or documented, but its id still opens it (a Settings page kept for old links). */
  unlisted?: boolean;
  /** Shown beside the tool's name when it is not Devvy's own: a marketplace plugin's tool says "Plugin" and who publishes it. */
  badge?: { label: string; by?: string };
}

export const defineTool = (t: Tool): Tool => t;

export class ToolError extends Error {}
/** Throw from `run` when there is nothing to do yet (empty input). Shows the idle state, not an error. */
export class Idle extends Error { constructor(msg = '') { super(msg); } }

export const CATEGORIES: { id: Category; name: string; icon: string; hue: number }[] = [
  { id: 'developer', name: 'Developer', icon: 'Code2', hue: 160 },
  { id: 'data', name: 'Data', icon: 'Braces', hue: 200 },
  { id: 'text', name: 'Text', icon: 'Type', hue: 45 },
  { id: 'api', name: 'API', icon: 'Send', hue: 20 },
  { id: 'devops', name: 'DevOps', icon: 'Container', hue: 215 },
  { id: 'office', name: 'Sheets & Office', icon: 'Table2', hue: 140 },
  { id: 'security', name: 'Security', icon: 'ShieldCheck', hue: 350 },
  { id: 'images', name: 'Images', icon: 'Image', hue: 265 },
  { id: 'pdf', name: 'PDF', icon: 'FileText', hue: 5 },
  { id: 'media', name: 'Audio & Video', icon: 'Clapperboard', hue: 300 },
  { id: 'files', name: 'Files', icon: 'FolderArchive', hue: 30 },
  { id: 'design', name: 'Design', icon: 'Palette', hue: 320 },
  { id: 'utilities', name: 'Utilities', icon: 'Calculator', hue: 180 },
  { id: 'business', name: 'Business', icon: 'Briefcase', hue: 240 },
  { id: 'social', name: 'Social', icon: 'Share2', hue: 280 },
  { id: 'workflows', name: 'Workflows', icon: 'Workflow', hue: 110 },
  { id: 'my-tools', name: 'My Tools', icon: 'Wrench', hue: 90 },
];
