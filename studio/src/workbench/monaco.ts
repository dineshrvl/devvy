import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import { THEMES, monacoTheme } from '~/state/themes';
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

// One editor theme per app theme (devvy-<id>), so editors match whichever theme is on.
for (const t of THEMES) monaco.editor.defineTheme(monacoTheme(t.id), { base: t.monacoBase, inherit: true, rules: [], colors: t.editor });

export { monaco };
