import { Idle, type RunContext } from '~/core/types';

/** The single file for an input, or an idle state when none is chosen yet. */
export function oneFile(ctx: RunContext, id = 'file'): File {
  const f = ctx.files[id]?.[0];
  if (!f) throw new Idle('Choose a file to begin');
  return f;
}
export function manyFiles(ctx: RunContext, id = 'files', min = 1): File[] {
  const f = ctx.files[id] ?? [];
  if (f.length < min) throw new Idle(min > 1 ? `Add at least ${min} files` : 'Add files to begin');
  return f;
}
/** Non-empty text input, or idle. */
export function text(ctx: RunContext, id = 'src'): string {
  const s = ctx.input[id] ?? '';
  if (!s.trim()) throw new Idle();
  return s;
}
/** "photo.png" + ("-resized", "jpg") -> "photo-resized.jpg" */
export function rename(name: string, suffix = '', ext?: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const e = ext ?? (dot > 0 ? name.slice(dot + 1) : '');
  return `${base}${suffix}${e ? `.${e}` : ''}`;
}
/** A finite number from an option value, or a clear error. */
export function num(v: unknown, label: string): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  if (!isFinite(n)) throw new Idle(`Enter ${label}`);
  return n;
}
export const fmt = (n: number, digits = 2) =>
  isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: digits }) : '-';
export const fixed = (n: number, digits = 2) =>
  isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '-';
