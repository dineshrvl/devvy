import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import 'katex/dist/katex.min.css';
import { Button, Empty, Handle, Icon, IconButton, Note, PaneHead, Panel, PanelGroup, Segmented, Select, Switch, Tip, Toolbar, cn, copyText, editorOptions, useAppTheme } from '@/kit';
import { usePersist } from '@/json/ui';
import { DocFileBar, DocFileDraft, FILE_TYPES, useDocFile } from '@/lib/docfile';
import { KEEPS_CTRL_K } from '~/shell/paletteKey';
import { saveFileAs } from '~/platform/files';
import { MD_CSS, MD_SAMPLE, inlineImages, mdStats, renderMarkdown, standaloneHtml, toggleLinePrefix, toggleWrap } from '@/misc/markdown';
import { api } from '~/platform/api';
import { htmlToPdf } from '~/tools/_shared/pdf-export';

const VIEWS = [{ value: 'split', label: 'Split' }, { value: 'editor', label: 'Editor' }, { value: 'preview', label: 'Preview' }];
const EXPORT_THEMES = [{ value: 'light', label: 'Light page' }, { value: 'dark', label: 'Dark page' }, { value: 'auto', label: 'Follows the reader' }];
const PAGE_SIZES = ['A4', 'Letter', 'Legal', 'A3', 'A5'].map((v) => ({ value: v, label: v }));
const PERSIST_LIMIT = 400_000;
const IMAGE_PERSIST_LIMIT = 1_000_000;
const DOC_TYPES = [FILE_TYPES.markdown, FILE_TYPES.text];
const TABLE = '| Column A | Column B |\n| -------- | -------- |\n| value    | value    |\n';

const PREVIEW_VARS = {
  '--md-fg': 'rgb(var(--fg))', '--md-muted': 'rgb(var(--fg-muted))', '--md-subtle': 'rgb(var(--fg-subtle))', '--md-line': 'rgb(var(--line))',
  '--md-line-strong': 'rgb(var(--line-strong))', '--md-accent': 'rgb(var(--accent))', '--md-code-bg': 'rgb(var(--raised))', '--md-stripe': 'rgb(var(--canvas))', '--md-danger': 'rgb(var(--danger))',
};
const HL_DARK = { '--md-hl-comment': '#6e7482', '--md-hl-keyword': '#c084fc', '--md-hl-string': '#6ee7b7', '--md-hl-number': '#fbbf24', '--md-hl-title': '#93c5fd', '--md-hl-attr': '#f9a8d4' };
const HL_LIGHT = { '--md-hl-comment': '#6b7280', '--md-hl-keyword': '#9333ea', '--md-hl-string': '#047857', '--md-hl-number': '#b45309', '--md-hl-title': '#1d4ed8', '--md-hl-attr': '#be185d' };

function ToolButton({ label, keys, icon, text, onClick }) {
  return (
    <Tip label={label} keys={keys}>
      <button type="button" aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
        className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-1 text-xs text-fg-muted hover:bg-hover hover:text-fg">
        {icon ? <Icon name={icon} size={14} strokeWidth={1.75} /> : <span className="font-semibold">{text}</span>}
      </button>
    </Tip>
  );
}

/**
 * Markdown Visualizer: a Markdown editor with a live, sanitised preview (GitHub-flavoured
 * Markdown, footnotes, KaTeX maths, highlighted code, heading anchors, contents) and export
 * to .md, standalone .html and PDF.
 */
function MarkdownVisualizer({ tab, setTabs }) {
  const { dark, monacoTheme } = useAppTheme();
  const persist = usePersist(tab, setTabs);
  const [markdown, setMarkdown] = useState(() => (typeof tab.data?.markdown === 'string' ? tab.data.markdown : MD_SAMPLE));
  const [images, setImages] = useState(() => tab.data?.images ?? {});
  const [view, setView] = useState(tab.data?.viewMode ?? 'split');
  const [opts, setOpts] = useState(() => ({ math: true, breaks: false, sync: true, toc: false, exportTheme: 'light', exportToc: false, pageSize: 'A4', ...(tab.data?.options ?? {}) }));
  const [rendered, setRendered] = useState(() => ({ html: '', toc: [], frontMatter: null, footnotes: 0 }));
  const [busy, setBusy] = useState('');
  const [over, setOver] = useState(false);
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const previewRef = useRef(null);
  const fileRef = useRef(null);
  const lock = useRef({ by: '', at: 0 });
  const optsRef = useRef(opts); optsRef.current = opts;
  // The document as it is written to disk: pasted images are part of the text, so the file stands alone.
  const fileText = useMemo(() => inlineImages(markdown, images), [markdown, images]);
  const doc = useDocFile({
    tabId: tab.tabId, kind: 'markdown', value: fileText, types: DOC_TYPES, suggestedName: 'document.md', pristine: MD_SAMPLE,
    onLoad: (text) => { setMarkdown(text); setImages({}); },
  });
  const name = doc.name;

  // render shortly after the last keystroke; longer documents wait a little more
  useEffect(() => {
    const run = () => {
      try {
        const r = renderMarkdown(markdown, { math: opts.math, breaks: opts.breaks, lineAttrs: true, images });
        setRendered(r);
        // ```mermaid blocks are drawn as inline SVG diagrams; the library loads the first time one appears.
        if (r.html.includes('language-mermaid">')) import('~/tools/text/_mermaid').then(({ mermaidInHtml }) => mermaidInHtml(r.html, 'default'))
          .then((html) => { if (!stale) setRendered((cur) => (cur === r ? { ...r, html } : cur)); }).catch(() => {});
      }
      catch (e) { setRendered({ html: '', toc: [], frontMatter: null, footnotes: 0, error: String(e.message ?? e) }); }
    };
    let stale = false;
    const t = setTimeout(run, markdown.length > 200_000 ? 600 : markdown.length > 30_000 ? 250 : 80);
    return () => { stale = true; clearTimeout(t); };
  }, [markdown, opts.math, opts.breaks, images]);

  useEffect(() => {
    const imageBytes = Object.values(images).reduce((n, v) => n + v.length, 0);
    persist({ markdown: markdown.length <= PERSIST_LIMIT ? markdown : '', images: imageBytes <= IMAGE_PERSIST_LIMIT ? images : {}, viewMode: view, options: opts });
  }, [markdown, images, view, opts, persist]);

  const stats = useMemo(() => mdStats(markdown), [markdown]);
  const up = (p) => setOpts((o) => ({ ...o, ...p }));
  const baseName = name.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document';
  const title = (rendered.frontMatter && typeof rendered.frontMatter.title === 'string' && rendered.frontMatter.title) || rendered.toc[0]?.text || baseName;

  /* ----- editing ----- */
  const edit = useCallback((fn) => {
    const ed = editorRef.current;
    if (!ed) return;
    const model = ed.getModel(); const sel = ed.getSelection();
    fn(ed, model, sel);
    ed.focus();
  }, []);
  const wrap = useCallback((mark, placeholder) => edit((ed, model, sel) => {
    const text = model.getValue(); const s = model.getOffsetAt(sel.getStartPosition()); const e = model.getOffsetAt(sel.getEndPosition());
    const r = toggleWrap(text, s, e, mark, placeholder);
    ed.executeEdits('markdown', [{ range: model.getFullModelRange(), text: r.text }]);
    const a = model.getPositionAt(r.start); const b = model.getPositionAt(r.end);
    ed.setSelection({ startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column });
  }), [edit]);
  const prefix = useCallback((p) => edit((ed, model, sel) => {
    const from = sel.startLineNumber; const to = sel.endColumn === 1 && sel.endLineNumber > from ? sel.endLineNumber - 1 : sel.endLineNumber;
    const lines = []; for (let i = from; i <= to; i++) lines.push(model.getLineContent(i));
    const next = toggleLinePrefix(lines, p);
    ed.executeEdits('markdown', [{ range: { startLineNumber: from, startColumn: 1, endLineNumber: to, endColumn: model.getLineMaxColumn(to) }, text: next.join('\n') }]);
    ed.setSelection({ startLineNumber: from, startColumn: 1, endLineNumber: to, endColumn: next[next.length - 1].length + 1 });
  }), [edit]);
  const insert = useCallback((text, block) => edit((ed, model, sel) => {
    const before = block && sel.startColumn > 1 ? '\n\n' : block && sel.startLineNumber > 1 && model.getLineContent(sel.startLineNumber - 1).trim() ? '\n' : '';
    ed.executeEdits('markdown', [{ range: sel, text: before + text, forceMoveMarkers: true }]);
  }), [edit]);
  const link = useCallback(() => edit((ed, model, sel) => {
    const chosen = model.getValueInRange(sel);
    const isUrl = /^https?:\/\//.test(chosen);
    ed.executeEdits('markdown', [{ range: sel, text: isUrl ? `[link text](${chosen})` : `[${chosen || 'link text'}](https://)`, forceMoveMarkers: true }]);
  }), [edit]);

  const addImage = useCallback((file) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      setImages((m) => {
        const next = { ...m, [id]: String(reader.result) };
        if (Object.values(next).reduce((n, v) => n + v.length, 0) > IMAGE_PERSIST_LIMIT) toast.message('Pasted images now exceed 1 MB: they stay for this session and are in every export, but are not restored after a restart.');
        return next;
      });
      resolve(`![${(file.name || 'image').replace(/\.[^.]+$/, '')}](devvy-img:${id})`);
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  }), []);

  const onMount = (ed, monaco) => {
    editorRef.current = ed; monacoRef.current = monaco;
    ed.getContainerDomNode().setAttribute(KEEPS_CTRL_K, ''); // Ctrl+K inserts a link here, not the command palette
    const { KeyMod, KeyCode } = monaco;
    ed.addCommand(KeyMod.CtrlCmd | KeyCode.KeyB, () => wrap('**', 'bold text'));
    ed.addCommand(KeyMod.CtrlCmd | KeyCode.KeyI, () => wrap('*', 'italic text'));
    ed.addCommand(KeyMod.CtrlCmd | KeyCode.KeyK, () => link());
    ed.addCommand(KeyMod.CtrlCmd | KeyCode.KeyE, () => wrap('`', 'code'));
    ed.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyX, () => wrap('~~', 'text'));
    ed.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Digit7, () => prefix('1. '));
    ed.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Digit8, () => prefix('- '));
    ed.onDidScrollChange((e) => {
      if (!e.scrollTopChanged || !optsRef.current.sync) return;
      if (lock.current.by === 'preview' && Date.now() - lock.current.at < 150) return;
      const line = ed.getVisibleRanges()[0]?.startLineNumber ?? 1;
      const box = previewRef.current; if (!box) return;
      const blocks = box.querySelectorAll('[data-line]');
      let prev = null; let next = null;
      for (const b of blocks) { if (Number(b.dataset.line) <= line) prev = b; else { next = b; break; } }
      lock.current = { by: 'editor', at: Date.now() };
      if (!prev) { box.scrollTop = 0; return; }
      const a = Number(prev.dataset.line); const z = next ? Number(next.dataset.line) : a + 1;
      const frac = Math.min(1, (line - a) / Math.max(1, z - a));
      box.scrollTop = prev.offsetTop - box.offsetTop + frac * ((next ? next.offsetTop : prev.offsetTop + prev.offsetHeight) - prev.offsetTop) - 12;
    });
    ed.getDomNode()?.addEventListener('paste', async (e) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (!file) return;
      e.preventDefault(); e.stopPropagation();
      const text = await addImage(file);
      if (text) ed.executeEdits('markdown', [{ range: ed.getSelection(), text, forceMoveMarkers: true }]);
    }, true);
  };

  const onPreviewScroll = () => {
    if (!opts.sync || view !== 'split') return;
    if (lock.current.by === 'editor' && Date.now() - lock.current.at < 150) return;
    const ed = editorRef.current; const box = previewRef.current; if (!ed || !box) return;
    const top = box.scrollTop + 12; let prev = null; let next = null;
    for (const b of box.querySelectorAll('[data-line]')) { if (b.offsetTop - box.offsetTop <= top) prev = b; else { next = b; break; } }
    if (!prev) return;
    const a = Number(prev.dataset.line); const z = next ? Number(next.dataset.line) : a + 1;
    const span = (next ? next.offsetTop : prev.offsetTop + prev.offsetHeight) - prev.offsetTop;
    const line = a + Math.min(1, (top - (prev.offsetTop - box.offsetTop)) / Math.max(1, span)) * (z - a);
    lock.current = { by: 'preview', at: Date.now() };
    ed.setScrollTop(ed.getTopForLineNumber(Math.floor(line)) + (line % 1) * 19);
  };

  const goTo = (entry) => {
    const box = previewRef.current;
    const el = box?.querySelector(`#${CSS.escape(entry.id)}`);
    lock.current = { by: 'preview', at: Date.now() + 400 };
    if (el && box) box.scrollTop = el.offsetTop - box.offsetTop - 8;
    const ed = editorRef.current;
    if (ed) { ed.revealLineNearTop(entry.line); ed.setPosition({ lineNumber: entry.line, column: 1 }); }
  };

  // links inside the preview: anchors scroll the preview, everything else opens outside the app
  const onPreviewClick = (e) => {
    const a = e.target.closest?.('a'); if (!a) return;
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      e.preventDefault();
      const el = previewRef.current?.querySelector(`#${CSS.escape(decodeURIComponent(href.slice(1)))}`);
      if (el) previewRef.current.scrollTop = el.offsetTop - previewRef.current.offsetTop - 8;
    }
  };

  /* ----- files ----- */
  const openFile = async (file) => {
    if (!file) return;
    if (file.type.startsWith('image/')) { const t = await addImage(file); if (t) insert(t); return; }
    try { await doc.openDropped(file); } catch { toast.error(`Could not read ${file.name}`); }
  };

  /* ----- export ----- */
  const exportBody = () => renderMarkdown(markdown, { math: opts.math, breaks: opts.breaks, images, mathOutput: 'mathml' });
  const exportDoc = (theme, print) => { const r = exportBody(); return standaloneHtml(r.html, { title, theme, toc: opts.exportToc ? r.toc : undefined, print }); };
  const exported = (r, what) => { if (r) toast.success(r.writable ? `${what} saved as ${r.name}` : `${what} downloaded as ${r.name}`); };
  const saveHtml = async () => {
    try { exported(await saveFileAs(`${baseName}.html`, exportDoc(opts.exportTheme), [FILE_TYPES.html]), 'HTML'); }
    catch (e) { toast.error(`HTML export failed: ${e.message ?? e}`); }
  };
  const copyHtml = () => copyText(exportBody().html, 'HTML copied');
  const copyRich = async () => {
    try {
      const html = exportBody().html;
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([markdown], { type: 'text/plain' }) })]);
      toast.success('Formatted text copied');
    } catch { toast.error('This browser cannot copy formatted text. Use Copy HTML.'); }
  };
  const savePdf = async () => {
    if (!markdown.trim()) return;
    setBusy('pdf');
    try {
      const blob = await htmlToPdf(api, exportDoc('light', true), { pageSize: opts.pageSize, marginMm: 16 });
      if (blob) { exported(await saveFileAs(`${baseName}.pdf`, blob, [FILE_TYPES.pdf]), 'PDF (selectable text, made by the backend browser engine)'); return; }
      // No backend: draw the page on the device. The result is an image of the text.
      const { default: html2pdf } = await import('html2pdf.js');
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;';
      const r = exportBody();
      host.innerHTML = `<style>${MD_CSS}</style><article class="devvy-md" style="--md-fg:#16181d;--md-muted:#525866;--md-subtle:#808694;--md-line:#e4e6eb;--md-line-strong:#d0d4dc;--md-accent:#0e7490;--md-code-bg:#f4f5f7;--md-stripe:#fafafb;--md-danger:#dc2626;--md-hl-comment:#6b7280;--md-hl-keyword:#9333ea;--md-hl-string:#047857;--md-hl-number:#b45309;--md-hl-title:#1d4ed8;--md-hl-attr:#be185d;font-family:Inter,Arial,sans-serif;padding:8px">${r.html}</article>`;
      document.body.appendChild(host);
      try {
        const pdf = await html2pdf().set({ margin: 12, filename: `${baseName}.pdf`, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, backgroundColor: '#ffffff' },
          jsPDF: { unit: 'mm', format: opts.pageSize.toLowerCase(), orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'] } }).from(host.querySelector('article')).outputPdf('blob');
        if (await saveFileAs(`${baseName}.pdf`, pdf, [FILE_TYPES.pdf])) toast.message('PDF made on this device as page images (text is not selectable). Start the Devvy backend for a text PDF, or use Print.');
      } finally { host.remove(); }
    } catch (e) { toast.error(`PDF export failed: ${e.message ?? e}`); }
    finally { setBusy(''); }
  };
  const print = () => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    frame.srcdoc = exportDoc('light', true);
    frame.onload = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { toast.error('Printing is not available here.'); } setTimeout(() => frame.remove(), 60_000); };
    document.body.appendChild(frame);
  };

  const fm = rendered.frontMatter;
  const editorPane = (
    <div className={cn('relative flex h-full min-h-0 flex-col bg-panel', over && 'ring-1 ring-inset ring-accent')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void openFile(e.dataTransfer.files?.[0]); }}>
      <PaneHead title="Markdown" right={<>
        <IconButton label="Copy Markdown" icon="Copy" disabled={!markdown} onClick={() => copyText(fileText, 'Markdown copied')} />
        <IconButton label="New document" icon="FilePlus" disabled={!markdown} onClick={() => doc.reset('')} />
      </>}>
        <span className="truncate text-2xs text-fg-subtle">Drop a .md file to open it, or an image to insert it</span>
      </PaneHead>
      {/* Wraps onto a second line in a narrow pane, so every button stays in reach. */}
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-0.5 border-b border-line px-2 py-1" data-testid="md-format-bar">
        <ToolButton label="Bold" keys="Ctrl+B" text="B" onClick={() => wrap('**', 'bold text')} />
        <ToolButton label="Italic" keys="Ctrl+I" icon="Italic" onClick={() => wrap('*', 'italic text')} />
        <ToolButton label="Strikethrough" keys="Ctrl+Shift+X" icon="Strikethrough" onClick={() => wrap('~~', 'text')} />
        <ToolButton label="Inline code" keys="Ctrl+E" icon="Code" onClick={() => wrap('`', 'code')} />
        <span className="mx-1 h-4 w-px bg-line" />
        <ToolButton label="Heading 1" text="H1" onClick={() => prefix('# ')} />
        <ToolButton label="Heading 2" text="H2" onClick={() => prefix('## ')} />
        <ToolButton label="Heading 3" text="H3" onClick={() => prefix('### ')} />
        <span className="mx-1 h-4 w-px bg-line" />
        <ToolButton label="Bulleted list" keys="Ctrl+Shift+8" icon="List" onClick={() => prefix('- ')} />
        <ToolButton label="Numbered list" keys="Ctrl+Shift+7" icon="ListOrdered" onClick={() => prefix('1. ')} />
        <ToolButton label="Task list" icon="ListChecks" onClick={() => prefix('- [ ] ')} />
        <ToolButton label="Quote" icon="Quote" onClick={() => prefix('> ')} />
        <span className="mx-1 h-4 w-px bg-line" />
        <ToolButton label="Link" keys="Ctrl+K" icon="Link" onClick={link} />
        <ToolButton label="Image from a file (you can also paste one)" icon="Image" onClick={() => fileRef.current?.click()} />
        <ToolButton label="Table" icon="Table" onClick={() => insert(TABLE, true)} />
        <ToolButton label="Code block" icon="SquareCode" onClick={() => insert('```\n\n```\n', true)} />
        <ToolButton label="Maths block" icon="Sigma" onClick={() => insert('$$\n\n$$\n', true)} />
        <ToolButton label="Horizontal rule" icon="Minus" onClick={() => insert('---\n', true)} />
      </div>
      <input ref={fileRef} type="file" className="hidden" accept="image/*" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="min-h-0 flex-1">
        <Editor value={markdown} language="markdown" theme={monacoTheme} onChange={(v) => setMarkdown(v ?? '')} onMount={onMount}
          options={{ ...editorOptions, lineNumbers: 'on', placeholder: 'Write Markdown here, or drop a .md file' }} />
      </div>
    </div>
  );

  const previewPane = (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <PaneHead title="Preview" right={<>
        <IconButton label="Contents" icon="ListTree" active={opts.toc} onClick={() => up({ toc: !opts.toc })} />
        <IconButton label="Copy as formatted text" icon="ClipboardPaste" disabled={!markdown} onClick={copyRich} />
        <IconButton label="Copy HTML" icon="Copy" disabled={!markdown} onClick={copyHtml} />
      </>}>
        <span className="truncate text-2xs text-fg-subtle">
          {stats.words.toLocaleString()} words · {stats.characters.toLocaleString()} characters · {stats.lines.toLocaleString()} lines{stats.readingMinutes ? ` · ${stats.readingMinutes} min read` : ''}
        </span>
      </PaneHead>
      <div className="flex min-h-0 flex-1">
        {opts.toc && (
          <div className="scroll-thin w-52 shrink-0 overflow-auto border-r border-line p-2">
            <div className="eyebrow mb-1.5">Contents</div>
            {rendered.toc.length ? rendered.toc.map((t, i) => (
              <button key={i} type="button" onClick={() => goTo(t)} title={t.text}
                className="block w-full truncate rounded px-1.5 py-0.5 text-left text-xs text-fg-muted hover:bg-hover hover:text-fg" style={{ paddingLeft: 6 + (t.level - 1) * 10 }}>{t.text}</button>
            )) : <div className="text-2xs text-fg-subtle">No headings yet.</div>}
          </div>
        )}
        <div ref={previewRef} onScroll={onPreviewScroll} onClick={onPreviewClick} className="scroll-thin relative min-h-0 min-w-0 flex-1 overflow-auto px-6 py-5">
          {rendered.error ? <Note tone="danger">{rendered.error}</Note>
            : !markdown.trim() ? <Empty icon="BookOpen" title="Nothing to preview" hint="Write Markdown on the left, open a file, or load the sample."><Button onClick={() => doc.reset(MD_SAMPLE)}>Load sample</Button></Empty>
            : <>
                {rendered.frontMatterError && <Note tone="warn" className="mb-3">The front matter is not valid YAML: {rendered.frontMatterError}</Note>}
                {fm && Object.keys(fm).length > 0 && (
                  <div className="mb-4 rounded-lg border border-line bg-raised px-3 py-2 text-xs">
                    <div className="eyebrow mb-1">Front matter</div>
                    {Object.entries(fm).map(([k, v]) => (
                      <div key={k} className="flex gap-2"><span className="w-28 shrink-0 truncate text-fg-subtle">{k}</span><span className="min-w-0 break-words text-fg">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span></div>
                    ))}
                  </div>
                )}
                <article className="devvy-md mx-auto max-w-[820px]" style={{ ...PREVIEW_VARS, ...(dark ? HL_DARK : HL_LIGHT) }} dangerouslySetInnerHTML={{ __html: rendered.html }} />
              </>}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <style>{MD_CSS}</style>
      <Toolbar right={<>
        <Select value={opts.exportTheme} onChange={(v) => up({ exportTheme: v })} choices={EXPORT_THEMES} className="w-[140px]" />
        <Button onClick={saveHtml} disabled={!markdown}><Icon name="FileDown" size={13} />Export HTML</Button>
        <Select value={opts.pageSize} onChange={(v) => up({ pageSize: v })} choices={PAGE_SIZES} className="w-[76px]" />
        <Button variant="primary" onClick={savePdf} disabled={!markdown || busy === 'pdf'}><Icon name={busy === 'pdf' ? 'LoaderCircle' : 'FileDown'} size={13} className={busy === 'pdf' ? 'animate-spin' : ''} />Export PDF</Button>
        <IconButton label="Print (the print dialog can also save a PDF)" icon="Printer" disabled={!markdown} onClick={print} />
      </>}>
        <DocFileBar doc={doc} />
        <span className="mx-0.5 h-4 w-px bg-line" />
        <Segmented value={view} onChange={setView} items={VIEWS} />
        {[['sync', 'Sync scroll'], ['math', 'Maths'], ['breaks', 'Line breaks'], ['exportToc', 'Contents in exports']].map(([k, label]) => (
          <label key={k} className="flex items-center gap-1.5 whitespace-nowrap text-2xs text-fg-muted"><Switch checked={!!opts[k]} onChange={(v) => up({ [k]: v })} />{label}</label>
        ))}
      </Toolbar>
      <DocFileDraft doc={doc} />
      <div className="min-h-0 flex-1">
        {view === 'split' ? (
          <PanelGroup direction="horizontal" autoSaveId="devvy:markdown">
            <Panel defaultSize={50} minSize={20}>{editorPane}</Panel>
            <Handle />
            <Panel defaultSize={50} minSize={20}>{previewPane}</Panel>
          </PanelGroup>
        ) : view === 'editor' ? editorPane : previewPane}
      </div>
    </div>
  );
}

export default MarkdownVisualizer;
