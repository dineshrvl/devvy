import Editor, { DiffEditor } from '@monaco-editor/react';
import './monaco';
import { useStore } from '~/state/store';

export interface CodeEditorProps {
  value: string;
  onChange?: (v: string) => void;
  language?: string;
  readOnly?: boolean;
  placeholder?: string;
  wrap?: boolean;
  lineNumbers?: boolean;
}

const base = {
  fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, monospace',
  fontSize: 12.5, lineHeight: 19, fontLigatures: true,
  minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true,
  renderLineHighlight: 'line' as const, smoothScrolling: true, padding: { top: 10, bottom: 10 },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  overviewRulerLanes: 0, hideCursorInOverviewRuler: true, overviewRulerBorder: false,
  tabSize: 2, bracketPairColorization: { enabled: true }, guides: { indentation: true },
  stickyScroll: { enabled: false }, contextmenu: true, fixedOverflowWidgets: true,
  unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
};

export default function CodeEditor({ value, onChange, language = 'plaintext', readOnly, placeholder, wrap = true, lineNumbers = true }: CodeEditorProps) {
  const theme = useStore((s) => s.theme);
  return (
    <Editor
      value={value}
      language={language}
      theme={theme === 'dark' ? 'devvy-dark' : 'devvy-light'}
      onChange={(v) => onChange?.(v ?? '')}
      loading={<div className="h-full w-full bg-panel" />}
      options={{ ...base, readOnly, domReadOnly: readOnly, placeholder, wordWrap: wrap ? 'on' : 'off',
        lineNumbers: lineNumbers ? 'on' : 'off', lineNumbersMinChars: 3, folding: lineNumbers, glyphMargin: false,
        renderValidationDecorations: readOnly ? 'off' : 'on' }}
    />
  );
}

export function CodeDiff({ original, modified, language = 'plaintext', sideBySide = true }: { original: string; modified: string; language?: string; sideBySide?: boolean }) {
  const theme = useStore((s) => s.theme);
  return (
    <DiffEditor original={original} modified={modified} language={language} keepCurrentOriginalModel keepCurrentModifiedModel
      theme={theme === 'dark' ? 'devvy-dark' : 'devvy-light'}
      options={{ ...base, readOnly: true, renderSideBySide: sideBySide, originalEditable: false, useInlineViewWhenSpaceIsLimited: false }} />
  );
}
