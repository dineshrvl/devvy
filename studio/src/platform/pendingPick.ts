/**
 * Text waiting for a tool: the JetBrains plugin's "Run Tool on Selection…" shows the app's tool search
 * (Palette) with the editor's selection held here; the tool picked there opens with it as its input.
 * Kept apart from platform/hostApp.ts so the Palette does not import the host code.
 */
let pending: { input: string } | null = null;
let onPicked: ((slug: string, input: string) => void) | null = null;
let query = '';

/** Hold `input` for the next tool picked in the search (null: forget it). */
export function setPendingInput(input: string | null): void { pending = input === null ? null : { input }; }
export const hasPendingInput = (): boolean => pending !== null;
/** Who opens the picked tool with the text (platform/hostApp.ts). */
export function onPendingPick(fn: ((slug: string, input: string) => void) | null): void { onPicked = fn; }

/** The search text the palette opens with, once ("Open Tool…" in the IDE can pass one). */
export function setPaletteQuery(q: string): void { query = q; }
export function takePaletteQuery(): string { const q = query; query = ''; return q; }

/** A tool was picked: hand it the waiting text. True when there was some (the caller opens nothing itself). */
export function takePendingPick(slug: string): boolean {
  const p = pending;
  pending = null;
  if (!p || !onPicked) return false;
  onPicked(slug, p.input);
  return true;
}
