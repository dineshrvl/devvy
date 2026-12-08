import { afterEach, describe, expect, it } from 'vitest';
import { KEEPS_CTRL_K, listenEditorPaletteKey } from './paletteKey';

let stop = () => {};
afterEach(() => { stop(); document.body.innerHTML = ''; });

/** A stand-in for Monaco: its box swallows the key, as Monaco does for the first key of a chord. */
function editor(keeps = false) {
  const box = document.createElement('div');
  if (keeps) box.setAttribute(KEEPS_CTRL_K, '');
  const ed = document.createElement('div');
  ed.className = 'monaco-editor';
  const input = document.createElement('textarea');
  ed.appendChild(input); box.appendChild(ed); document.body.appendChild(box);
  let editorGot = 0;
  ed.addEventListener('keydown', (e) => { editorGot++; e.preventDefault(); e.stopPropagation(); });
  return { input, got: () => editorGot };
}
const press = (el: Element, init: KeyboardEventInit) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true, ...init }));

describe('Ctrl+K inside a code editor', () => {
  it('opens the palette on Windows and Linux although the editor stops the key', () => {
    let toggled = 0;
    stop = listenEditorPaletteKey(() => { toggled++; }, false);
    const ed = editor();
    press(ed.input, { ctrlKey: true });
    expect(toggled).toBe(1);
    expect(ed.got()).toBe(0);
    press(ed.input, { metaKey: true }); // not the palette key off a Mac: the editor gets it
    expect(toggled).toBe(1);
  });
  it('uses Cmd on a Mac and leaves Ctrl+K (delete to line end) to the editor', () => {
    let toggled = 0;
    stop = listenEditorPaletteKey(() => { toggled++; }, true);
    const ed = editor();
    press(ed.input, { ctrlKey: true });
    expect(toggled).toBe(0);
    expect(ed.got()).toBe(1);
    press(ed.input, { metaKey: true });
    expect(toggled).toBe(1);
  });
  it('leaves the key to an editor that gives it a meaning (Markdown: insert link) and to the page outside editors', () => {
    let toggled = 0;
    stop = listenEditorPaletteKey(() => { toggled++; }, false);
    const md = editor(true);
    press(md.input, { ctrlKey: true });
    expect(toggled).toBe(0);
    expect(md.got()).toBe(1);
    const plain = document.createElement('input');
    document.body.appendChild(plain);
    press(plain, { ctrlKey: true }); // handled by the app's ordinary shortcut listener
    expect(toggled).toBe(0);
    press(editor().input, { ctrlKey: true, shiftKey: true });
    expect(toggled).toBe(0);
  });
});
