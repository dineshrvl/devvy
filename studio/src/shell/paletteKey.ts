/**
 * Ctrl+K (Cmd+K on a Mac) opens the command palette, also while typing in a code editor.
 *
 * Monaco takes Ctrl+K for itself on Windows and Linux: it is the first key of its chords (Ctrl+K Ctrl+C
 * comments lines and so on), and Monaco stops the key from reaching the page. So the key is caught before
 * the editor sees it, in the capture phase. Nothing in Devvy relies on those chords: each has a direct key
 * as well (Ctrl+/ comments a line, Ctrl+Shift+[ folds). An editor that gives Ctrl+K a meaning of its own
 * (the Markdown editors' Insert link) marks its box with `data-keeps-ctrl-k` and keeps the key. On a Mac,
 * Ctrl+K stays the editor's "delete to end of line"; Cmd+K opens the palette.
 */
export const KEEPS_CTRL_K = 'data-keeps-ctrl-k';

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** True for the palette key pressed inside a code editor that does not keep the key. */
export function isEditorPaletteKey(e: KeyboardEvent, mac = isMac()): boolean {
  if (e.key.toLowerCase() !== 'k' || e.shiftKey || e.altKey || !(mac ? e.metaKey : e.ctrlKey)) return false;
  const t = e.target instanceof Element ? e.target : null;
  return !!t?.closest('.monaco-editor') && !t.closest(`[${KEEPS_CTRL_K}]`);
}

/** Listen for the palette key inside code editors; returns the function that stops listening. */
export function listenEditorPaletteKey(toggle: () => void, mac?: boolean): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!isEditorPaletteKey(e, mac)) return;
    e.preventDefault();
    e.stopPropagation();
    toggle();
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}
