/**
 * Helpers for screens that save their state to a collection (state/screenState.ts): checking the
 * shape of a saved state, which can come from an older version of the app, and the one-line note a
 * screen shows when it was saved with files that are not kept (their bytes never leave the device).
 */
import { useState } from 'react';
import { screenStart, type ScreenState } from '~/state/screenState';

export const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The state this tab's screen starts from, read once when the screen mounts. */
export function useScreenStart(tabId: string): ScreenState | undefined {
  return useState(() => screenStart(tabId))[0];
}

/**
 * Settings from a saved state, over the defaults: only keys the defaults have, of the same kind
 * (finite numbers, strings, booleans; arrays and objects as they are), and, where `allowed` lists
 * the choices for a key, only one of those.
 */
export function pickOpts<T extends object>(defaults: T, raw: unknown, allowed: Partial<Record<keyof T, readonly unknown[]>> = {}): T {
  const out = { ...defaults } as Record<string, unknown>;
  if (!isRec(raw)) return out as T;
  for (const [k, d] of Object.entries(defaults)) {
    const v = raw[k];
    if (v === undefined || v === null) continue;
    if (typeof d === 'number' ? typeof v !== 'number' || !Number.isFinite(v) : typeof v !== typeof d) continue;
    if (typeof d === 'object' && d !== null && Array.isArray(d) !== Array.isArray(v)) continue;
    const choices = (allowed as Record<string, readonly unknown[] | undefined>)[k];
    if (choices && !choices.includes(v)) continue;
    out[k] = v;
  }
  return out as T;
}

export const oneOf = <T extends string>(v: unknown, choices: readonly T[], d: T): T => (choices.includes(v as T) ? (v as T) : d);
export const numIn = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
export const str = (v: unknown, d = '', max = 200_000): string => (typeof v === 'string' ? v.slice(0, max) : d);

/** File names from a saved state (at most 200). */
export function fileNames(v: unknown): string[] {
  const list = typeof v === 'string' ? [v] : Array.isArray(v) ? v : [];
  return list.filter((x): x is string => typeof x === 'string' && !!x).slice(0, 200).map((x) => x.slice(0, 260));
}

/** "Choose the file again: <name>" for a screen restored from a saved item whose files are not kept. */
export function ReopenNote({ names, className = '' }: { names: string[]; className?: string }) {
  if (!names.length) return null;
  const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return (
    <div role="note" data-testid="reopen-note" className={`truncate rounded-md border border-line bg-panel px-2 py-1 text-xs text-fg-muted ${className}`} title={names.join(', ')}>
      Choose the {names.length > 1 ? 'files' : 'file'} again: {shown}
    </div>
  );
}
