import { useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import '~/workbench/monaco';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Segmented, Switch } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { useMonacoTheme, useStore } from '~/state/store';
import { api } from '~/platform/api';
import { htmlToPdf } from '~/tools/_shared/pdf-export';
import { copyText, download, downloadText } from '~/lib/util';
import { KEEPS_CTRL_K } from '~/shell/paletteKey';
import { FILE_TYPES } from '~/platform/files';
import { DocFileBar, readClipboard, useDebounced, useDocFile, usePersisted } from './_kit';
import { firstHeading, htmlDocument, mdToHtml, printDocument, PROSE_CSS } from './_md';
import { applyFormat, FORMAT_ACTIONS, type FormatAction } from './_mdedit';
import { planDrop } from './_mdDrop';
import { MD_SAMPLE } from './markdown';
import { countText, duration } from './stats';

type Layout = 'split' | 'edit' | 'preview';
const WELCOME = `# Welcome

Type **Markdown** on the left and see it rendered on the right.

- Lists, [links](https://example.com) and \`code\`
- Tables and task lists
- [ ] Try the export buttons above

> Your text is saved on this device as you type.

| Shortcut | Result |
|:--|:--|
| \`**text**\` | **bold** |
| \`_text_\` | _italic_ |

\`\`\`js
console.log('Hello, Markdown');
\`\`\`
`;

const editorOptions = {
  fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, monospace', fontSize: 12.5, lineHeight: 19,
  minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true, wordWrap: 'on' as const,
  renderLineHighlight: 'line' as const, smoothScrolling: true, padding: { top: 10, bottom: 10 },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  overviewRulerLanes: 0, overviewRulerBorder: false, lineNumbersMinChars: 3, glyphMargin: false, tabSize: 2,
  stickyScroll: { enabled: false }, fixedOverflowWidgets: true, quickSuggestions: false,
  unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
  placeholder: 'Write Markdown here, or drop a .md file or a picture',
};

export default function MarkdownView({ entry }: ToolViewProps) {
  const theme = useStore((s) => s.theme);
  const monaco = useMonacoTheme();
  const [md, setMd] = usePersisted('devvy:markdown:doc', WELCOME);
  const [layout, setLayout] = usePersisted<Layout>('devvy:markdown:layout', 'split');
  const [sync, setSync] = usePersisted('devvy:markdown:sync', true);
  const [breaks, setBreaks] = usePersisted('devvy:markdown:breaks', false);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const preview = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [note, setNote] = useState('');
  const syncRef = useRef(sync);
  syncRef.current = sync;
  // Which side the user is scrolling. The other side follows and its own scroll events are ignored for a moment.
  const driver = useRef<{ side: 'editor' | 'preview'; at: number } | null>(null);
  const leads = (side: 'editor' | 'preview') => {
    const d = driver.current, now = performance.now();
    if (d && d.side !== side && now - d.at < 160) return false;
    driver.current = { side, at: now };
    return true;
  };
  const slow = useDebounced(md, 120);

  // "Markdown preview" opens with the rendered side in view; an explicit choice afterwards is kept.
  const opened = useRef(false);
  useEffect(() => { if (!opened.current) { opened.current = true; if (entry === 'markdown-preview' && layout === 'edit') setLayout('split'); } }, [entry, layout, setLayout]);

  useEffect(() => {
    let live = true;
    mdToHtml(slow, { gfm: true, breaks, sanitize: true, headingIds: true, mermaid: theme === 'dark' ? 'dark' : 'default' })
      .then((h) => { if (live) { setHtml(h); setError(''); } })
      .catch((e) => { if (live) setError(String(e?.message ?? e)); });
    return () => { live = false; };
  }, [slow, breaks, theme]);

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    editor.getContainerDomNode().setAttribute(KEEPS_CTRL_K, ''); // Ctrl+K inserts a link here, not the command palette
    editor.onDidScrollChange((e) => {
      const el = preview.current;
      if (!el || !syncRef.current || !e.scrollTopChanged || !leads('editor')) return;
      const max = editor.getScrollHeight() - editor.getLayoutInfo().height;
      el.scrollTop = max > 0 ? (e.scrollTop / max) * (el.scrollHeight - el.clientHeight) : 0;
    });
    const key = (k: number, a: FormatAction) => editor.addCommand(k, () => format(a));
    key(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyB, 'bold');
    key(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI, 'italic');
    key(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, 'link');
    key(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyX, 'strike');
    key(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyE, 'code');
  };
  const onPreviewScroll = () => {
    const el = preview.current, editor = editorRef.current;
    if (!el || !editor || !syncRef.current || !leads('preview')) return;
    const max = el.scrollHeight - el.clientHeight;
    editor.setScrollTop(max > 0 ? (el.scrollTop / max) * (editor.getScrollHeight() - editor.getLayoutInfo().height) : 0);
  };
  /** Apply a toolbar action to the selection, as one undo step. */
  const format = (action: FormatAction) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const sel = editor?.getSelection();
    if (!editor || !model || !sel) return;
    const value = model.getValue();
    const r = applyFormat(value, model.getOffsetAt(sel.getStartPosition()), model.getOffsetAt(sel.getEndPosition()), action);
    const a = model.getPositionAt(r.from), b = model.getPositionAt(r.to);
    editor.pushUndoStop();
    editor.executeEdits('toolbar', [{ range: { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }, text: r.insert, forceMoveMarkers: true }]);
    editor.pushUndoStop();
    const m2 = editor.getModel()!;
    const s1 = m2.getPositionAt(r.selectFrom), s2 = m2.getPositionAt(r.selectTo);
    editor.setSelection({ startLineNumber: s1.lineNumber, startColumn: s1.column, endLineNumber: s2.lineNumber, endColumn: s2.column });
    editor.focus();
  };
  /** The HTML for files: diagrams are redrawn in the light theme when the app is dark, since pages and PDFs are white. */
  const fileHtml = async () => (theme === 'dark' && html.includes('class="mermaid"') ? mdToHtml(md, { gfm: true, breaks, sanitize: true, headingIds: true, mermaid: 'default' }) : html);
  const exportPdf = async () => {
    setPdfBusy(true); setNote('');
    try {
      const page = printDocument(await fileHtml(), { title, pageNumbers: true });
      const blob = await htmlToPdf(api, page, { useCssPage: true });
      if (blob) { download(blob, `${base}.pdf`); return; }
      const { markdownToPdf } = await import('./_pdf');
      const r = await markdownToPdf(md, { title, pageNumbers: true });
      download(r.blob, `${base}.pdf`);
      const lost = /```mermaid/.test(md) ? ' Mermaid diagrams appear as their source text in this fallback; start the backend to print them as drawings.' : '';
      setNote((r.replaced ? `The backend is not running, so the PDF was drawn on this device and ${r.replaced} characters outside Latin, Greek and Cyrillic show as "?". Start the Devvy backend for every script.`
        : 'The backend is not running, so the PDF was drawn on this device with a simpler layout.') + lost);
    } catch (e) { setNote(`The PDF could not be made: ${String((e as Error)?.message ?? e)}`); }
    finally { setPdfBusy(false); }
  };

  const stats = useMemo(() => countText(slow), [slow]);
  const title = firstHeading(md) || 'Document';
  const base = title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'document';
  const doc = useDocFile({ types: [FILE_TYPES.markdown, FILE_TYPES.text], version: md, getData: () => md, onOpen: async (f) => setMd(await f.text()), suggestedName: `${base}.md` });
  const load = (f: File) => doc.adopt(f);
  /** Files dropped on the editor: pictures are inserted at the cursor, one text file is opened, anything else is refused. */
  const dropFiles = async (files: File[]) => {
    setNote('');
    try {
      const plan = await planDrop(files);
      const ed = editorRef.current, sel = ed?.getSelection();
      if (plan.insert && ed && sel) {
        ed.pushUndoStop();
        ed.executeEdits('drop', [{ range: sel, text: plan.insert, forceMoveMarkers: true }]);
        ed.pushUndoStop();
      } else if (plan.insert) setMd(md ? `${md.replace(/\n*$/, '')}\n\n${plan.insert}\n` : `${plan.insert}\n`);
      if (plan.open) await load(plan.open);
      if (plan.notes.length) setNote(plan.notes.join(' '));
    } catch (e) { setNote(`The dropped file could not be used: ${String((e as Error)?.message ?? e)}`); }
  };
  /** Replace the whole document with other text, after asking about unsaved changes. */
  const replaceAll = (text: string) => { void doc.detach().then((ok) => { if (ok) setMd(text); }); };

  const editorPane = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Markdown" right={<>
        <IconButton label="Replace with the clipboard text" icon="ClipboardPaste" onClick={async () => { const t = await readClipboard(); if (t !== null) replaceAll(t); }} />
        <IconButton label="Copy Markdown" icon="Copy" disabled={!md} onClick={() => copyText(md, 'Markdown copied')} />
      </>} />
      <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-line bg-panel px-1.5 py-1" role="toolbar" aria-label="Formatting">
        {FORMAT_ACTIONS.map((a) => a.id === 'sep'
          ? <span key={a.key} className="mx-1 h-4 w-px bg-line" />
          : <IconButton key={a.id} label={a.keys ? `${a.label} (${a.keys})` : a.label} icon={a.icon} onClick={() => format(a.id as FormatAction)} />)}
      </div>
      <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { const files = Array.from(e.dataTransfer.files); if (files.length) { e.preventDefault(); void dropFiles(files); } }}>
        <Editor value={md} language="markdown" theme={monaco} onChange={(v) => setMd(v ?? '')}
          onMount={onMount} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
      </div>
    </div>
  );
  const previewPane = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Preview" right={<>
        <IconButton label="Copy HTML" icon="Code" disabled={!html} onClick={async () => copyText(await fileHtml(), 'HTML copied')} />
        <IconButton label="Export HTML page" icon="FileDown" disabled={!html} onClick={async () => downloadText(htmlDocument(await fileHtml(), title), `${base}.html`, 'text/html')} />
      </>} />
      <div ref={preview} onScroll={onPreviewScroll} className="min-h-0 flex-1 overflow-auto bg-panel scroll-thin">
        {error ? <div className="m-3 rounded-lg border border-danger/30 bg-danger/[0.07] p-3 text-xs text-danger">The preview could not be drawn: {error}</div>
          : md.trim() ? <div className="dv-prose" dangerouslySetInnerHTML={{ __html: html }} />
          : <Empty icon="FileText" title="Nothing to preview" hint="Start typing, or load the sample."><Button className="mt-1" onClick={() => replaceAll(MD_SAMPLE)}>Load a sample</Button></Empty>}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={doc.onKeyDown}>
      <style>{PROSE_CSS}</style>
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
        <DocFileBar doc={doc} />
        <span className="h-4 w-px bg-line" />
        <Segmented value={layout} onChange={setLayout} items={[{ value: 'edit', label: 'Editor' }, { value: 'split', label: 'Split' }, { value: 'preview', label: 'Preview' }]} />
        {layout === 'split' && <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted"><Switch checked={sync} onChange={setSync} />Scroll together</label>}
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted" title="Treat every line break as a new line, as chat apps do"><Switch checked={breaks} onChange={setBreaks} />Line breaks</label>
        <span className="font-mono text-2xs text-fg-subtle">{stats.words.toLocaleString()} words · {stats.characters.toLocaleString()} characters · {md ? md.split('\n').length.toLocaleString() : 0} lines · {duration(stats.words / 230)} read</span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          <Button variant="ghost" onClick={() => replaceAll(MD_SAMPLE)}><Icon name="FlaskConical" size={13} />Sample</Button>
          <Button variant="ghost" onClick={() => replaceAll('')} disabled={!md}><Icon name="FilePlus" size={13} />New</Button>
          <Button onClick={async () => copyText(await fileHtml(), 'HTML copied')} disabled={!html}><Icon name="Copy" size={13} />Copy HTML</Button>
          <Button onClick={async () => downloadText(htmlDocument(await fileHtml(), title), `${base}.html`, 'text/html')} disabled={!html}><Icon name="Download" size={13} />Export HTML</Button>
          <Button variant="primary" onClick={exportPdf} disabled={!html || pdfBusy}><Icon name={pdfBusy ? 'LoaderCircle' : 'FileDown'} size={13} className={pdfBusy ? 'animate-spin' : ''} />Export PDF</Button>
        </div>
      </div>
      {note && <div className="flex shrink-0 items-start gap-2 border-b border-line bg-warn/[0.07] px-3 py-1.5 text-xs text-fg-muted"><Icon name="Info" size={13} className="mt-0.5 shrink-0 text-warn" /><span className="min-w-0 flex-1">{note}</span><button className="text-fg-subtle hover:text-fg" onClick={() => setNote('')}>Dismiss</button></div>}
      <div className="min-h-0 flex-1">
        {layout === 'edit' ? editorPane : layout === 'preview' ? previewPane : (
          <PanelGroup direction="horizontal" autoSaveId="markdown-studio">
            <Panel defaultSize={50} minSize={20}>{editorPane}</Panel>
            <Handle />
            <Panel defaultSize={50} minSize={20}>{previewPane}</Panel>
          </PanelGroup>
        )}
      </div>
    </div>
  );
}
