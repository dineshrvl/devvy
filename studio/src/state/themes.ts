/**
 * App themes. Each one is a set of CSS variables in index.css (`:root[data-theme="<id>"]`; Dark and Light are the
 * defaults in `.dark` and `:root`) and declares whether it is dark or light, so the `dark` class, editors, charts and
 * code highlighting follow. Swatches and editor colours here match the CSS.
 */
import { editionThemeColours } from '~/platform/edition';

export type ThemeId = 'dark' | 'light' | 'midnight' | 'ember' | 'graphite' | 'contrast' | 'paper' | 'contrast-light';
/** What the user picked: a theme, or follow the system's light/dark setting. */
export type ThemeChoice = ThemeId | 'system';

export interface ThemeDef {
  id: ThemeId; name: string; dark: boolean; blurb: string;
  monacoBase: 'vs' | 'vs-dark' | 'hc-black' | 'hc-light';
  swatch: { canvas: string; panel: string; raised: string; line: string; fg: string; muted: string; accent: string };
  editor: Record<string, string>;
}

export const THEMES: ThemeDef[] = [
  { id: 'dark', name: 'Dark', dark: true, blurb: 'The Devvy default', monacoBase: 'vs-dark',
    swatch: { canvas: '#0a0b0d', panel: '#0f1013', raised: '#16181c', line: '#30343c', fg: '#e8eaee', muted: '#6e7482', accent: '#22d3ee' },
    editor: {
      'editor.background': '#0f1013', 'editor.foreground': '#e8eaee',
      'editor.lineHighlightBackground': '#16181c', 'editorLineNumber.foreground': '#4a4f5a',
      'editorLineNumber.activeForeground': '#a0a6b2', 'editor.selectionBackground': '#22d3ee40',
      'editorCursor.foreground': '#22d3ee', 'editorIndentGuide.background1': '#1e2126',
      'editorWidget.background': '#16181c', 'editorWidget.border': '#30343c',
      'scrollbarSlider.background': '#30343c80', 'scrollbarSlider.hoverBackground': '#6e748280',
      'editorGutter.background': '#0f1013', 'editorStickyScroll.background': '#0f1013',
    } },
  { id: 'light', name: 'Light', dark: false, blurb: 'Clean and bright', monacoBase: 'vs',
    swatch: { canvas: '#fafafb', panel: '#ffffff', raised: '#f4f5f7', line: '#d0d4dc', fg: '#16181d', muted: '#808694', accent: '#0e7490' },
    editor: {
      'editor.background': '#ffffff', 'editor.lineHighlightBackground': '#f4f5f7',
      'editorLineNumber.foreground': '#b0b6c4', 'editor.selectionBackground': '#0e749033', 'editorCursor.foreground': '#0e7490',
    } },
  { id: 'midnight', name: 'Midnight', dark: true, blurb: 'Deep blue-black', monacoBase: 'vs-dark',
    swatch: { canvas: '#070a14', panel: '#0b0f1c', raised: '#12182a', line: '#2e3858', fg: '#e2e8f6', muted: '#6e7a98', accent: '#38d6f5' },
    editor: { 'editor.background': '#0b0f1c', 'editor.foreground': '#e2e8f6', 'editor.lineHighlightBackground': '#12182a', 'editorLineNumber.foreground': '#4b556d', 'editorLineNumber.activeForeground': '#98a4c0', 'editor.selectionBackground': '#38d6f540', 'editorCursor.foreground': '#38d6f5', 'editorIndentGuide.background1': '#1a2138', 'editorWidget.background': '#12182a', 'editorWidget.border': '#2e3858', 'scrollbarSlider.background': '#2e385880', 'scrollbarSlider.hoverBackground': '#6e7a9880', 'editorGutter.background': '#0b0f1c', 'editorStickyScroll.background': '#0b0f1c' } },
  { id: 'ember', name: 'Ember', dark: true, blurb: 'Warm, low contrast', monacoBase: 'vs-dark',
    swatch: { canvas: '#171311', panel: '#1d1815', raised: '#26201c', line: '#483e36', fg: '#e6dccf', muted: '#86796c', accent: '#4eccd6' },
    editor: { 'editor.background': '#1d1815', 'editor.foreground': '#e6dccf', 'editor.lineHighlightBackground': '#26201c', 'editorLineNumber.foreground': '#61574e', 'editorLineNumber.activeForeground': '#b2a494', 'editor.selectionBackground': '#4eccd640', 'editorCursor.foreground': '#4eccd6', 'editorIndentGuide.background1': '#302924', 'editorWidget.background': '#26201c', 'editorWidget.border': '#483e36', 'scrollbarSlider.background': '#483e3680', 'scrollbarSlider.hoverBackground': '#86796c80', 'editorGutter.background': '#1d1815', 'editorStickyScroll.background': '#1d1815' } },
  { id: 'graphite', name: 'Graphite', dark: true, blurb: 'Soft neutral grey', monacoBase: 'vs-dark',
    swatch: { canvas: '#1e1f22', panel: '#25262a', raised: '#2d2f33', line: '#4e5158', fg: '#ecedf0', muted: '#8a8d95', accent: '#22d3ee' },
    editor: { 'editor.background': '#25262a', 'editor.foreground': '#ecedf0', 'editor.lineHighlightBackground': '#2d2f33', 'editorLineNumber.foreground': '#676970', 'editorLineNumber.activeForeground': '#b0b3ba', 'editor.selectionBackground': '#22d3ee40', 'editorCursor.foreground': '#22d3ee', 'editorIndentGuide.background1': '#37393e', 'editorWidget.background': '#2d2f33', 'editorWidget.border': '#4e5158', 'scrollbarSlider.background': '#4e515880', 'scrollbarSlider.hoverBackground': '#8a8d9580', 'editorGutter.background': '#25262a', 'editorStickyScroll.background': '#25262a' } },
  { id: 'contrast', name: 'High contrast', dark: true, blurb: 'Black, bold edges', monacoBase: 'hc-black',
    swatch: { canvas: '#000000', panel: '#060606', raised: '#161616', line: '#bebebe', fg: '#ffffff', muted: '#c8c8c8', accent: '#00e8ff' },
    editor: { 'editor.background': '#060606', 'editor.foreground': '#ffffff', 'editor.lineHighlightBackground': '#161616', 'editorLineNumber.foreground': '#848484', 'editorLineNumber.activeForeground': '#e6e6e6', 'editor.selectionBackground': '#00e8ff40', 'editorCursor.foreground': '#00e8ff', 'editorIndentGuide.background1': '#2c2c2c', 'editorWidget.background': '#161616', 'editorWidget.border': '#bebebe', 'scrollbarSlider.background': '#bebebe80', 'scrollbarSlider.hoverBackground': '#c8c8c880', 'editorGutter.background': '#060606', 'editorStickyScroll.background': '#060606' } },
  { id: 'paper', name: 'Paper', dark: false, blurb: 'Soft and warm', monacoBase: 'vs',
    swatch: { canvas: '#f4f0e8', panel: '#fbf8f2', raised: '#eee9df', line: '#ccc3b2', fg: '#26211c', muted: '#7a6f62', accent: '#0a6a80' },
    editor: { 'editor.background': '#fbf8f2', 'editor.foreground': '#26211c', 'editor.lineHighlightBackground': '#eee9df', 'editorLineNumber.foreground': '#a79f94', 'editorLineNumber.activeForeground': '#5c5348', 'editor.selectionBackground': '#0a6a8033', 'editorCursor.foreground': '#0a6a80', 'editorIndentGuide.background1': '#e6e0d4', 'editorWidget.background': '#eee9df', 'editorWidget.border': '#ccc3b2', 'scrollbarSlider.background': '#ccc3b280', 'scrollbarSlider.hoverBackground': '#7a6f6280', 'editorGutter.background': '#fbf8f2', 'editorStickyScroll.background': '#fbf8f2' } },
  { id: 'contrast-light', name: 'High contrast light', dark: false, blurb: 'White, bold edges', monacoBase: 'hc-light',
    swatch: { canvas: '#ffffff', panel: '#ffffff', raised: '#f0f0f0', line: '#282828', fg: '#000000', muted: '#404040', accent: '#00546e' },
    editor: { 'editor.background': '#ffffff', 'editor.foreground': '#000000', 'editor.lineHighlightBackground': '#f0f0f0', 'editorLineNumber.foreground': '#838383', 'editorLineNumber.activeForeground': '#1c1c1c', 'editor.selectionBackground': '#00546e33', 'editorCursor.foreground': '#00546e', 'editorIndentGuide.background1': '#e0e0e0', 'editorWidget.background': '#f0f0f0', 'editorWidget.border': '#282828', 'scrollbarSlider.background': '#28282880', 'scrollbarSlider.hoverBackground': '#40404080', 'editorGutter.background': '#ffffff', 'editorStickyScroll.background': '#ffffff' } },];

// A company edition (platform/edition.ts) recolours the default Dark and Light themes.
for (const t of THEMES) {
  const c = (t.id === 'dark' || t.id === 'light') ? editionThemeColours(t.dark) : null;
  if (c) { Object.assign(t.swatch, c.swatch); Object.assign(t.editor, c.editor); t.blurb = t.dark ? 'The default dark look' : 'The default light look'; }
}

export const themeDef = (id: string | undefined): ThemeDef | undefined => THEMES.find((t) => t.id === id);
export const isThemeChoice = (v: unknown): v is ThemeChoice => v === 'system' || THEMES.some((t) => t.id === v);

/** The theme to show for a choice: "system" uses the preferred dark or light theme. */
export function resolveTheme(choice: ThemeChoice, pair: { darkTheme: ThemeId; lightTheme: ThemeId }, systemDark: boolean): ThemeDef {
  const id = choice === 'system' ? (systemDark ? pair.darkTheme : pair.lightTheme) : choice;
  return themeDef(id) ?? THEMES[0];
}

/** Monaco theme name for an app theme. */
export const monacoTheme = (id: ThemeId) => `devvy-${id}`;
