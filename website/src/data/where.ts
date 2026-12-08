/**
 * Where a tool runs, in words, for every place the site says so: the tool list, the tool pages' meta descriptions and
 * the app mock-ups. One function, so a tool that can send its input to the Devvy engine is never described as "no
 * upload" in one place and correctly in another. It mirrors the app's own wording (studio/src/core/locality.ts).
 */
import type { ToolEntry } from './tools';

export type Where = 'browser' | 'browser-or-engine' | 'heavy' | 'desktop';

export function whereOf(t: Pick<ToolEntry, 'needsBackend' | 'desktopOnly' | 'usesBackendWhenAvailable'>): Where {
  if (t.needsBackend) return t.desktopOnly ? 'desktop' : 'heavy';
  return t.usesBackendWhenAvailable ? 'browser-or-engine' : 'browser';
}

export const WHERE_TEXT: Record<Where, {
  /** A few words for a list row. */
  short: string;
  /** A sentence for a tool's details. */
  long: string;
  /** Appended to a meta description: starts with a space and ends with a full stop. */
  meta: string;
  /** Whether "nothing is uploaded" is true wherever the tool runs. */
  noUpload: boolean;
}> = {
  browser: {
    short: 'In browser',
    long: 'Runs in your browser: nothing is uploaded, no signup',
    meta: ' Runs in your browser, no upload.',
    noUpload: true,
  },
  'browser-or-engine': {
    short: 'In browser + engine',
    long: 'Runs in your browser; for some files it uses the Devvy engine: on your own machine in the desktop app or VS Code, or Devvy’s server in the web app, which does not keep them',
    meta: ' Runs in your browser; some files use the Devvy engine.',
    noUpload: false,
  },
  heavy: {
    short: 'Free, on your machine',
    long: 'Heavy tool: free, runs on your own machine in the desktop app or VS Code',
    meta: ' Free, runs on your own machine.',
    noUpload: false,
  },
  desktop: {
    short: 'Desktop app & VS Code',
    long: 'Free in the desktop app and VS Code: it works with your own computer and accounts, which a web page cannot reach',
    meta: ' Free in the desktop app and VS Code.',
    noUpload: false,
  },
};

export const whereText = (t: Parameters<typeof whereOf>[0]) => WHERE_TEXT[whereOf(t)];
