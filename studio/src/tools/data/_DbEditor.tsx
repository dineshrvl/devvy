/**
 * The query editor of Database Studio: Monaco with completions from the loaded parts of the schema
 * (tables, columns, schemas and SQL keywords), Ctrl+Enter to run and Ctrl+Shift+E to explain.
 * Loaded on its own (React.lazy), so Monaco is only fetched when a query tab is shown.
 */
import { useEffect, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { monaco } from '~/workbench/monaco';
import { useMonacoTheme } from '~/state/store';
import { SQL_KEYWORDS } from './_dbModel';

export interface Words { tables: string[]; columns: { table: string; name: string; type: string }[]; schemas: string[] }
export interface EditorHandle { selection: () => string; focus: () => void }

/** Words per editor model, read by the one completion provider registered for each language. */
const wordsByModel = new Map<string, () => Words>();
const registered = new Set<string>();

function register(language: string) {
  if (registered.has(language) || !monaco?.languages) return;
  registered.add(language);
  monaco.languages.registerCompletionItemProvider(language, {
    triggerCharacters: ['.', ' '],
    provideCompletionItems(model, position) {
      const get = wordsByModel.get(model.uri.toString());
      if (!get) return { suggestions: [] };
      const w = get();
      const word = model.getWordUntilPosition(position);
      const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
      const before = model.getLineContent(position.lineNumber).slice(0, word.startColumn - 1);
      const dotted = /([\w$]+)\.$/.exec(before)?.[1];
      const K = monaco.languages.CompletionItemKind;
      if (dotted) {
        const cols = w.columns.filter((c) => c.table.toLowerCase() === dotted.toLowerCase());
        const tables = w.schemas.some((s) => s.toLowerCase() === dotted.toLowerCase()) ? w.tables : [];
        return { suggestions: [
          ...cols.map((c) => ({ label: c.name, kind: K.Field, detail: c.type, insertText: c.name, range })),
          ...tables.map((t) => ({ label: t, kind: K.Struct, insertText: t, range })),
        ] };
      }
      const seen = new Set<string>();
      const once = <T extends { label: string }>(x: T) => (seen.has(x.label) ? false : (seen.add(x.label), true));
      return { suggestions: [
        ...w.tables.map((t) => ({ label: t, kind: K.Struct, detail: 'table', insertText: t, range, sortText: `0${t}` })),
        ...w.columns.map((c) => ({ label: c.name, kind: K.Field, detail: `${c.table} ${c.type}`.trim(), insertText: c.name, range, sortText: `1${c.name}` })).filter(once),
        ...w.schemas.map((s) => ({ label: s, kind: K.Module, detail: 'schema', insertText: s, range, sortText: `2${s}` })),
        ...(language === 'sql' ? SQL_KEYWORDS.map((k) => ({ label: k, kind: K.Keyword, insertText: k, range, sortText: `3${k}` })) : []),
      ] };
    },
  });
}

export default function DbEditor({ value, onChange, language, path, words, onRun, onExplain, handle, readOnly }: {
  value: string; onChange: (v: string) => void; language: string; path: string; words: () => Words;
  onRun: () => void; onExplain?: () => void; handle: (h: EditorHandle) => void; readOnly?: boolean;
}) {
  const theme = useMonacoTheme();
  const run = useRef(onRun); run.current = onRun;
  const explain = useRef(onExplain); explain.current = onExplain;
  const getWords = useRef(words); getWords.current = words;
  const uri = `file:///devvy-db/${path}.${language === 'sql' ? 'sql' : language === 'json' ? 'js' : 'txt'}`;

  useEffect(() => { register(language); }, [language]);
  useEffect(() => { wordsByModel.set(monaco?.Uri ? monaco.Uri.parse(uri).toString() : uri, () => getWords.current()); return () => { wordsByModel.delete(monaco?.Uri ? monaco.Uri.parse(uri).toString() : uri); }; }, [uri]);

  const mount: OnMount = (ed, m) => {
    handle({
      selection: () => { const sel = ed.getSelection(); const model = ed.getModel(); return sel && model && !sel.isEmpty() ? model.getValueInRange(sel) : ''; },
      focus: () => ed.focus(),
    });
    ed.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.Enter, () => run.current());
    ed.addCommand(m.KeyMod.CtrlCmd | m.KeyMod.Shift | m.KeyCode.KeyE, () => explain.current?.());
  };

  return (
    <Editor value={value} language={language === 'json' ? 'javascript' : language} path={uri} theme={theme} onChange={(v) => onChange(v ?? '')} onMount={mount}
      loading={<div className="h-full w-full bg-panel" />}
      options={{ fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, monospace', fontSize: 12.5, lineHeight: 19, minimap: { enabled: false }, scrollBeyondLastLine: false,
        automaticLayout: true, renderLineHighlight: 'line', padding: { top: 8, bottom: 8 }, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        overviewRulerLanes: 0, overviewRulerBorder: false, tabSize: 2, stickyScroll: { enabled: false }, fixedOverflowWidgets: true, wordWrap: 'on', lineNumbersMinChars: 3,
        glyphMargin: false, readOnly, quickSuggestions: { other: true, comments: false, strings: false }, suggestOnTriggerCharacters: true,
        unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false } }} />
  );
}
