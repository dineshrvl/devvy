import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';

// Monaco is bundled with the app, so editors work offline (no CDN).
(self as any).MonacoEnvironment = {
  getWorker(_: unknown, label: string) {
    if (label === 'json') return new jsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};
loader.config({ monaco });

monaco.editor.defineTheme('devvy-dark', {
  base: 'vs-dark', inherit: true, rules: [],
  colors: {
    'editor.background': '#0f1013', 'editor.foreground': '#e8eaee',
    'editor.lineHighlightBackground': '#16181c', 'editorLineNumber.foreground': '#4a4f5a',
    'editorLineNumber.activeForeground': '#a0a6b2', 'editor.selectionBackground': '#22d3ee40',
    'editorCursor.foreground': '#22d3ee', 'editorIndentGuide.background1': '#1e2126',
    'editorWidget.background': '#16181c', 'editorWidget.border': '#30343c',
    'scrollbarSlider.background': '#30343c80', 'scrollbarSlider.hoverBackground': '#6e748280',
    'editorGutter.background': '#0f1013', 'editorStickyScroll.background': '#0f1013',
  },
});
monaco.editor.defineTheme('devvy-light', {
  base: 'vs', inherit: true, rules: [],
  colors: {
    'editor.background': '#ffffff', 'editor.lineHighlightBackground': '#f4f5f7',
    'editorLineNumber.foreground': '#b0b6c4', 'editor.selectionBackground': '#0e749033', 'editorCursor.foreground': '#0e7490',
  },
});

export { monaco };
