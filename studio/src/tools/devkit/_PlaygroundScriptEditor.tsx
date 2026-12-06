import Editor from '@monaco-editor/react';
import '~/workbench/monaco';
import { useStore } from '~/state/store';

/**
 * The script editor for JSX and TSX. It differs from the shared code editor in one way: the model has a .tsx
 * file name, which is what makes the TypeScript language service read JSX tags instead of underlining them.
 */
export default function PlaygroundScriptEditor({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const theme = useStore((s) => s.theme);
  return (
    <Editor value={value} language="typescript" path="file:///devvy-playground/editor.tsx" theme={theme === 'dark' ? 'devvy-dark' : 'devvy-light'} onChange={(v) => onChange(v ?? '')}
      loading={<div className="h-full w-full bg-panel" />}
      options={{ fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, monospace', fontSize: 12.5, lineHeight: 19, fontLigatures: true, minimap: { enabled: false }, scrollBeyondLastLine: false,
        automaticLayout: true, renderLineHighlight: 'line', smoothScrolling: true, padding: { top: 10, bottom: 10 }, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        overviewRulerLanes: 0, hideCursorInOverviewRuler: true, overviewRulerBorder: false, tabSize: 2, bracketPairColorization: { enabled: true }, guides: { indentation: true }, stickyScroll: { enabled: false },
        fixedOverflowWidgets: true, wordWrap: 'on', lineNumbersMinChars: 3, glyphMargin: false, placeholder, unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false } }} />
  );
}
