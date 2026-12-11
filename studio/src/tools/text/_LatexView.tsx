import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { chooseAgain, fitText, oneOf, seedOver, strings } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Segmented } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { monaco } from '~/workbench/monaco';
import { api } from '~/platform/api';
import { copyText, download, downloadText, formatBytes } from '~/lib/util';
import { useMonacoTheme, useStore } from '~/state/store';
import { htmlToPdf } from '~/tools/_shared/pdf-export';
import { FILE_TYPES } from '~/platform/files';
import { DocFileBar, FileButton, readClipboard, useDebounced, useDocFile, usePersisted } from './_kit';
import { renderLatex, type Rendered } from './_latexjs';
import { LATEX_SAMPLE, latexPreview } from './_latex';
import { PROSE_CSS } from './_md';
import { SandboxFrame } from '~/components/SandboxFrame';

// Basic colouring for LaTeX source. Monaco has no built-in LaTeX grammar.
if (!monaco.languages.getLanguages().some((l) => l.id === 'latex')) {
  monaco.languages.register({ id: 'latex', extensions: ['.tex'] });
  monaco.languages.setMonarchTokensProvider('latex', {
    tokenizer: {
      root: [
        [/%.*$/, 'comment'],
        [/\\(?:begin|end)(?=\{)/, 'keyword'],
        [/\\(?:documentclass|usepackage|newcommand|renewcommand|section|subsection|subsubsection|chapter|title|author|date)\b/, 'keyword'],
        [/\\[A-Za-z@]+\*?/, 'tag'],
        [/\\./, 'string.escape'],
        [/\$\$?/, 'number'],
        [/[{}[\]]/, 'delimiter.bracket'],
        [/[&^_~]/, 'operator'],
      ],
    },
  });
  monaco.languages.setLanguageConfiguration('latex', {
    comments: { lineComment: '%' },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' }, { open: '$', close: '$' }],
  });
}

const TEX_CSS = `${PROSE_CSS}
.dv-prose .dv-tex-title{text-align:center;border:0;margin-bottom:.2em}
.dv-prose .dv-tex-by{text-align:center;color:rgb(var(--fg-muted))}
.dv-prose .dv-tex-display{margin:1em 0;overflow-x:auto;overflow-y:hidden;padding:2px 0}
.dv-prose .dv-tex-error{display:inline-block;font-family:"JetBrains Mono Variable",Menlo,monospace;font-size:12px;color:rgb(var(--danger));background:rgb(var(--danger)/.08);border:1px solid rgb(var(--danger)/.3);border-radius:6px;padding:3px 7px;white-space:pre-wrap}
.dv-prose .dv-tex-error small{display:block;color:rgb(var(--fg-muted));font-size:11px;margin-top:2px}
.dv-prose .dv-tex-ref{color:rgb(var(--fg-subtle));font-size:.9em}
.dv-prose .dv-tex-skip{border:1px dashed rgb(var(--line-strong));border-radius:8px;padding:10px 12px;margin:0 0 1em;color:rgb(var(--fg-muted));font-size:12.5px}
.dv-prose .dv-tex-skip span{color:rgb(var(--fg-subtle))}`;

type Side = 'preview' | 'pdf';
interface Issue { line: number | null; message: string; file?: string; context?: string }
interface Pdf { blob: Blob; url: string; seconds: number; engine: string }
interface EngineInfo { available: boolean; engine: string | null; message: string | null; first_run?: boolean; bundled?: boolean }
interface CompileResult { ok: boolean; pdf_base64: string | null; errors: Issue[]; warnings: Issue[]; log: string; engine: string; seconds: number; timed_out?: boolean }

const editorOptions = {
  fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, monospace', fontSize: 12.5, lineHeight: 19,
  minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true, wordWrap: 'on' as const,
  renderLineHighlight: 'line' as const, smoothScrolling: true, padding: { top: 10, bottom: 10 },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  overviewRulerLanes: 2, overviewRulerBorder: false, lineNumbersMinChars: 3, glyphMargin: false, tabSize: 2,
  stickyScroll: { enabled: false }, fixedOverflowWidgets: true, quickSuggestions: false,
  unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
  placeholder: 'Write LaTeX here, or drop a .tex file',
};

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export default function LatexView({ tabId }: ToolViewProps) {
  const theme = useStore((s) => s.theme);
  const monacoThemeName = useMonacoTheme();
  // Saved: the source (up to 256 KB), the engine on show and the names of attached files (they have to be attached again).
  const [seed] = useState(() => { const st = screenStart(tabId); return st ? seedOver({ src: '', side: 'preview' as Side, attached: [] as string[] }, st, { side: oneOf(['preview', 'pdf']), attached: strings }) : undefined; });
  const [src, setSrc] = usePersisted('devvy:latex:doc', LATEX_SAMPLE, seed?.src);
  const [side, setSide] = useState<Side>(seed?.side ?? 'preview');
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [busy, setBusy] = useState(false);
  const [waited, setWaited] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ errors: Issue[]; warnings: Issue[]; log: string } | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [rawLog, setRawLog] = useState(false);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [attached, setAttached] = useState<File[]>([]);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [shell, setShell] = useState('');
  const [frameReady, setFrameReady] = useState(0); // counts loads of the preview frame; it reloads whenever it is shown again
  const [printing, setPrinting] = useState(false);
  const [note, setNote] = useState(seed?.attached.length ? chooseAgain(seed.attached.join(', ')) : '');
  useScreenState(tabId, { src: fitText(src), side, attached: attached.length ? attached.map((f) => f.name) : seed?.attached ?? [] });
  const abort = useRef<AbortController | null>(null);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const slow = useDebounced(src, 200);

  const doc = useDocFile({ types: [FILE_TYPES.latex, FILE_TYPES.text], version: src, getData: () => src, onOpen: async (f) => setSrc(await f.text()), suggestedName: 'document.tex' });
  const replaceAll = (text: string) => { void doc.detach().then((ok) => { if (ok) setSrc(text); }); };

  // Preview engine: latex.js on this device, as you type.
  useEffect(() => {
    let live = true;
    if (!slow.trim()) { setRendered(null); return; }
    renderLatex(slow).then((r) => { if (live) setRendered(r); })
      .catch((e) => { if (live) setRendered({ ok: false, message: String((e as Error)?.message ?? e), line: null, column: null, prepared: { source: slow, equations: 0, figures: 0, tables: 0, footnotes: 0, macros: 0, dropped: [] } }); });
    return () => { live = false; };
  }, [slow]);
  // The frame page (styles, fonts, layout script) is built once.
  useEffect(() => {
    let live = true;
    import('./_latexAssets').then(async (m) => { const a = await m.latexAssets(); if (live) setShell(m.previewShell(a)); }).catch(() => { /* the simplified view is used instead */ });
    const ready = (e: MessageEvent) => { if (e.source === frame.current?.contentWindow && e.data?.type === 'dv-latex-ready') setFrameReady((n) => n + 1); };
    window.addEventListener('message', ready);
    return () => { live = false; window.removeEventListener('message', ready); };
  }, []);
  const lastGood = useRef<Extract<Rendered, { ok: true }> | null>(null);
  if (rendered?.ok) lastGood.current = rendered;
  useEffect(() => {
    if (!frameReady || !rendered?.ok) return;
    frame.current?.contentWindow?.postMessage({ type: 'dv-latex', body: rendered.body, rootStyle: rendered.rootStyle, cls: rendered.documentClass }, '*');
  }, [rendered, frameReady, side]);

  // When latex.js cannot read the document, the text-and-maths view still shows something useful.
  const simple = useMemo(() => {
    if (!rendered || rendered.ok) return null;
    try { return latexPreview(slow, katex); } catch { return null; }
  }, [rendered, slow]);

  const askEngine = useCallback(() => api.json<EngineInfo>('GET', '/studio/latex/engine', undefined, AbortSignal.timeout(4000)).then((e) => { setEngine(e); return e; }).catch(() => { setEngine(null); return null; }), []);
  useEffect(() => { void askEngine(); }, [askEngine]);
  useEffect(() => () => { abort.current?.abort(); }, []);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  useEffect(() => {
    if (!busy) { setWaited(0); return; }
    const t0 = Date.now();
    const t = setInterval(() => setWaited(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const goTo = (line: number | null, column = 1) => {
    const ed = editorRef.current;
    if (!ed || !line) return;
    ed.revealLineInCenter(line);
    ed.setPosition({ lineNumber: line, column });
    ed.focus();
  };

  // Mark problems in the editor: Full TeX errors and warnings, and the preview engine's error.
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const max = model.getLineCount();
    const mark = (i: Issue, severity: number) => ({ severity, message: i.message, startLineNumber: Math.min(max, i.line!), startColumn: 1, endLineNumber: Math.min(max, i.line!), endColumn: model.getLineMaxColumn(Math.min(max, i.line!)) });
    const tex = [...(result?.errors ?? []).filter((i) => i.line).map((i) => mark(i, monaco.MarkerSeverity.Error)), ...(result?.warnings ?? []).filter((i) => i.line).map((i) => mark(i, monaco.MarkerSeverity.Warning))];
    monaco.editor.setModelMarkers(model, 'latex-compile', tex);
    monaco.editor.setModelMarkers(model, 'latex-preview', rendered && !rendered.ok && rendered.line ? [mark({ line: rendered.line, message: `Preview engine: ${rendered.message}` }, monaco.MarkerSeverity.Info)] : []);
  }, [result, rendered]);
  // Compile results describe the text as it was; clear them once the text changes.
  const compiledSrc = useRef('');
  useEffect(() => { if (result && src !== compiledSrc.current) setResult((r) => (r ? { ...r, errors: [], warnings: [] } : r)); }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  const compile = async () => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true); setError(''); setSide('pdf'); setNote('');
    compiledSrc.current = src;
    const t0 = performance.now();
    try {
      const form = new FormData();
      form.append('source', src);
      form.append('format', 'json');
      attached.forEach((f) => form.append('files', f, f.name));
      const raw = await api.blob('/studio/latex/compile', form, ac.signal);
      // A backend from before the log panel answers with the PDF itself.
      if (raw.type.includes('pdf')) {
        setPdf({ blob: raw, url: URL.createObjectURL(raw), seconds: (performance.now() - t0) / 1000, engine: engine?.engine ?? 'tex' });
        setResult(null);
      } else {
        const r = JSON.parse(await raw.text()) as CompileResult;
        setResult({ errors: r.errors ?? [], warnings: r.warnings ?? [], log: r.log ?? '' });
        if (r.ok && r.pdf_base64) {
          const blob = new Blob([fromBase64(r.pdf_base64) as BlobPart], { type: 'application/pdf' });
          setPdf({ blob, url: URL.createObjectURL(blob), seconds: r.seconds, engine: r.engine });
          if (r.warnings?.length) setShowLog(true);
        } else {
          setPdf(null); setShowLog(true); setRawLog(false);
          setError(r.timed_out ? 'The run was stopped for taking too long.' : `${r.engine} could not build the document. ${r.errors?.length === 1 ? 'The error is' : 'The errors are'} listed below; click one to go to its line.`);
          const first = r.errors?.find((i) => i.line);
          if (first) goTo(first.line);
        }
      }
      void askEngine();
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      setPdf(null); setResult(null);
      setError(String((e as Error)?.message ?? e));
    } finally { if (abort.current === ac) setBusy(false); }
  };
  const stop = () => { abort.current?.abort(); setBusy(false); };

  /** PDF of the preview, printed by the browser engine. Needs no TeX at all. */
  const printPreview = async () => {
    const r = lastGood.current;
    if (!r || !rendered?.ok) return;
    setPrinting(true); setNote('');
    try {
      const m = await import('./_latexAssets');
      const blob = await htmlToPdf(api, m.printPage(await m.latexAssets(), r), { useCssPage: true, javascript: true });
      if (blob) download(blob, doc.name.replace(/\.[^.]+$/, '') + '-preview.pdf');
      else setNote('The preview PDF is printed by the browser engine on the Devvy backend, which is not reachable. Start the backend and try again.');
    } catch (e) { setNote(`The preview PDF could not be made: ${String((e as Error)?.message ?? e)}`); }
    finally { setPrinting(false); }
  };

  const onMount: OnMount = (editor, m) => {
    editorRef.current = editor;
    editor.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.Enter, () => { void compileRef.current(); });
  };
  const compileRef = useRef(compile);
  compileRef.current = compile;

  const full = !!engine?.available;
  const missing = engine && !engine.available;
  const offline = engine === null;
  const base = doc.name.replace(/\.[^.]+$/, '') || 'document';
  const firstRun = busy && (engine?.first_run || waited >= 12);
  const stats = rendered?.prepared;
  const issues = result ? [...result.errors.map((i) => ({ ...i, kind: 'error' as const })), ...result.warnings.map((i) => ({ ...i, kind: 'warning' as const }))] : [];

  const banner = (tone: 'warn' | 'danger', title: string, text: React.ReactNode, extra?: React.ReactNode) => (
    <div className={`flex gap-2.5 rounded-lg border p-3 ${tone === 'warn' ? 'border-warn/30 bg-warn/[0.07]' : 'border-danger/30 bg-danger/[0.07]'}`}>
      <Icon name={tone === 'warn' ? 'TriangleAlert' : 'CircleAlert'} size={15} className={`mt-0.5 shrink-0 ${tone === 'warn' ? 'text-warn' : 'text-danger'}`} />
      <div className="min-w-0 flex-1">
        <div className={`text-xs font-medium ${tone === 'warn' ? 'text-warn' : 'text-danger'}`}>{title}</div>
        <div className="mt-1 select-text whitespace-pre-wrap break-words text-xs leading-5 text-fg-muted">{text}</div>
        {extra}
      </div>
    </div>
  );

  const previewPane = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Preview" right={<>
        <IconButton label="Download PDF of this preview (printed by the browser engine, no TeX needed)" icon={printing ? 'LoaderCircle' : 'FileDown'} disabled={!rendered?.ok || printing} onClick={printPreview} />
      </>}>
        <span className="truncate text-2xs text-fg-subtle">Preview engine (fast, common LaTeX): latex.js on this device. Not TeX: packages are not run.</span>
      </PaneHead>
      {rendered && !rendered.ok && (
        <div className="shrink-0 border-b border-line p-2">
          {banner('warn', 'The preview engine cannot show this document', rendered.message, <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {rendered.line && <Button onClick={() => goTo(rendered.line, rendered.column ?? 1)}>Go to line {rendered.line}</Button>}
            {full && <Button variant="primary" onClick={compile} disabled={busy}>Compile with the Full TeX engine</Button>}
            <span className="text-2xs text-fg-subtle">Below: text and maths only.</span>
          </div>)}
        </div>
      )}
      <div className="relative min-h-0 flex-1 bg-white">
        {!src.trim() ? <div className="h-full bg-panel"><Empty icon="Sigma" title="Nothing to preview" hint="Type a formula between dollar signs, for example $e^{i\pi} + 1 = 0$."><Button className="mt-1" onClick={() => replaceAll(LATEX_SAMPLE)}>Load a sample</Button></Empty></div>
          : rendered && !rendered.ok ? (
            <div className="h-full overflow-auto bg-panel scroll-thin">
              {simple?.html ? <div className="dv-prose" dangerouslySetInnerHTML={{ __html: simple.html }} /> : <Empty icon="Sigma" title="Nothing to show" hint="Fix the line above, or compile with the Full TeX engine." />}
            </div>
          ) : shell ? <SandboxFrame ref={frame} title="LaTeX preview" sandbox="allow-scripts" html={shell} className="h-full w-full border-0 bg-white" />
          : <div className="h-full bg-panel"><Empty icon="LoaderCircle" title="Loading the preview engine" hint="Fonts and styles are loaded once." /></div>}
      </div>
    </div>
  );

  const pdfPane = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="PDF" right={pdf && <>
        <IconButton label="Open in a new window" icon="ExternalLink" onClick={() => window.open(pdf.url, '_blank')} />
        <IconButton label="Download PDF" icon="Download" onClick={() => download(pdf.blob, `${base}.pdf`)} />
      </>}>
        {busy ? <span className="flex items-center gap-1.5 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />Full TeX engine is compiling · {waited} s</span>
          : pdf ? <span className="font-mono text-2xs text-fg-subtle">Full TeX engine ({pdf.engine}) · {formatBytes(pdf.blob.size)} · {pdf.seconds.toFixed(1)} s</span>
          : <span className="truncate text-2xs text-fg-subtle">Full TeX engine: real TeX with every package, on the Devvy backend.</span>}
      </PaneHead>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {busy ? <Empty icon="LoaderCircle" title={firstRun ? 'The first compile is downloading TeX files' : 'Compiling'}
            hint={firstRun ? 'Tectonic fetches the TeX support files it needs once and keeps them. This can take a minute or two; later compiles take a second or less.' : 'Tectonic reruns by itself until references and the table of contents settle.'}>
            <Button className="mt-1" onClick={stop}>Stop</Button></Empty>
          : error ? <div className="p-3">{banner('danger', 'The PDF was not built', error, <div className="mt-2 flex gap-1.5">
              <Button onClick={compile}>Try again</Button>
              <Button variant="ghost" onClick={() => copyText(result?.log || error, 'Log copied')}><Icon name="Copy" size={13} />Copy log</Button>
            </div>)}</div>
          : pdf ? <iframe title="Compiled PDF" src={pdf.url} className="h-full w-full bg-white" />
          : missing ? <div className="p-3">{banner('warn', 'The Full TeX engine is not installed with this backend', engine?.message, <div className="mt-2 flex flex-wrap gap-1.5">
              <Button onClick={() => void askEngine()}>Check again</Button>
              <Button variant="ghost" onClick={printPreview} disabled={!rendered?.ok || printing}><Icon name="FileDown" size={13} />Download PDF of the preview instead</Button>
            </div>)}</div>
          : offline ? <div className="p-3">{banner('warn', 'The Devvy backend is not reachable', 'The Full TeX engine runs on the Devvy backend on this computer. Start the backend, then check again. The preview keeps working on this device.', <div className="mt-2"><Button onClick={() => void askEngine()}>Check again</Button></div>)}</div>
          : <Empty icon="FileText" title="No PDF yet" hint={`Compile sends the source to the Devvy backend on this computer, which runs ${engine?.engine ?? 'TeX'} with shell commands turned off. Ctrl/Cmd+Enter compiles.`}><Button className="mt-1" variant="primary" onClick={compile} disabled={!src.trim()}>Compile</Button></Empty>}
      </div>
    </div>
  );

  const logPanel = result && showLog && (
    <div className="flex max-h-[42%] min-h-[96px] shrink-0 flex-col border-t border-line bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="eyebrow">Log</span>
        <span className="font-mono text-2xs text-fg-subtle">{result.errors.length} {result.errors.length === 1 ? 'error' : 'errors'} · {result.warnings.length} {result.warnings.length === 1 ? 'warning' : 'warnings'}</span>
        <div className="ml-auto flex items-center gap-1">
          <Segmented value={rawLog ? 'raw' : 'issues'} onChange={(v) => setRawLog(v === 'raw')} items={[{ value: 'issues', label: 'Problems' }, { value: 'raw', label: 'Full log' }]} />
          <IconButton label="Copy the full log" icon="Copy" onClick={() => copyText(result.log, 'Log copied')} />
          <IconButton label="Download the log" icon="Download" onClick={() => downloadText(result.log, `${base}.log`)} />
          <IconButton label="Hide the log" icon="X" onClick={() => setShowLog(false)} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {rawLog ? <pre className="select-text whitespace-pre-wrap break-words p-3 font-mono text-2xs leading-4 text-fg-muted">{result.log || 'The engine wrote no log.'}</pre>
          : issues.length ? issues.map((i, k) => (
            <button key={k} type="button" disabled={!i.line} onClick={() => goTo(i.line)}
              className="flex w-full items-start gap-2 border-b border-line px-3 py-1.5 text-left text-xs hover:bg-raised disabled:cursor-default disabled:hover:bg-transparent">
              <Icon name={i.kind === 'error' ? 'CircleAlert' : 'TriangleAlert'} size={13} className={`mt-0.5 shrink-0 ${i.kind === 'error' ? 'text-danger' : 'text-warn'}`} />
              <span className="w-14 shrink-0 font-mono text-2xs leading-5 text-fg-subtle">{i.line ? `line ${i.line}` : ''}</span>
              <span className="min-w-0 flex-1 select-text">
                <span className="break-words text-fg">{i.message}</span>
                {i.context && <span className="mt-0.5 block truncate font-mono text-2xs text-fg-subtle">{i.context}</span>}
              </span>
            </button>
          )) : <div className="p-3 text-xs text-fg-muted">No errors or warnings. The full log has the details of the run.</div>}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={doc.onKeyDown}>
      <style>{TEX_CSS}</style>
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
        <DocFileBar doc={doc} />
        <span className="h-4 w-px bg-line" />
        <Segmented value={side} onChange={setSide} items={[{ value: 'preview', label: 'Preview engine' }, { value: 'pdf', label: 'Full TeX engine' }]} />
        {full && <Badge tone="info">{engine?.engine}{engine?.bundled ? ' (built in)' : ''}</Badge>}
        {missing && <Badge tone="warn">Full TeX engine not installed</Badge>}
        {stats && rendered?.ok && <span className="font-mono text-2xs text-fg-subtle">{stats.equations} numbered equations · {stats.figures + stats.tables} floats{stats.dropped.length ? ` · not shown: ${stats.dropped.join(', ')}` : ''}</span>}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" onClick={() => replaceAll(LATEX_SAMPLE)}><Icon name="FlaskConical" size={13} />Sample</Button>
          {result && !showLog && <Button variant="ghost" onClick={() => setShowLog(true)}><Icon name="ScrollText" size={13} />Log{result.errors.length + result.warnings.length ? ` (${result.errors.length + result.warnings.length})` : ''}</Button>}
          {!full && <Button variant="primary" onClick={printPreview} disabled={!rendered?.ok || printing}><Icon name={printing ? 'LoaderCircle' : 'FileDown'} size={13} className={printing ? 'animate-spin' : ''} />Download PDF (preview engine)</Button>}
          {pdf && <Button onClick={() => download(pdf.blob, `${base}.pdf`)}><Icon name="Download" size={13} />PDF</Button>}
          {(full || offline) && <Button variant={full ? 'primary' : 'ghost'} onClick={busy ? stop : compile} disabled={!busy && !src.trim()} title="Full TeX engine (Ctrl/Cmd+Enter)">
            <Icon name={busy ? 'Square' : 'Play'} size={13} />{busy ? 'Stop' : 'Compile'}
          </Button>}
        </div>
      </div>
      {note && <div className="flex shrink-0 items-start gap-2 border-b border-line bg-warn/[0.07] px-3 py-1.5 text-xs text-fg-muted"><Icon name="Info" size={13} className="mt-0.5 shrink-0 text-warn" /><span className="min-w-0 flex-1">{note}</span><button className="text-fg-subtle hover:text-fg" onClick={() => setNote('')}>Dismiss</button></div>}
      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="latex-studio">
          <Panel defaultSize={50} minSize={20}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="LaTeX" right={<>
                <FileButton label="Attach files the document reads (images, .bib, .sty)" icon="Paperclip" accept="image/*,.pdf,.bib,.sty,.cls,.tex,.bst,.csv,.eps" onFile={(f) => setAttached((a) => [...a.filter((x) => x.name !== f.name), f])} />
                <IconButton label="Replace with the clipboard text" icon="ClipboardPaste" onClick={async () => { const t = await readClipboard(); if (t !== null) replaceAll(t); }} />
                <IconButton label="Copy source" icon="Copy" disabled={!src} onClick={() => copyText(src, 'LaTeX copied')} />
                <IconButton label="New document" icon="FilePlus" disabled={!src} onClick={() => replaceAll('')} />
              </>} />
              {attached.length > 0 && (
                <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-2 py-1 text-2xs text-fg-muted">
                  <span className="text-fg-subtle">Sent with Compile:</span>
                  {attached.map((f) => <span key={f.name} className="flex items-center gap-1 rounded border border-line bg-raised px-1.5 py-0.5 font-mono">{f.name}
                    <button type="button" aria-label={`Remove ${f.name}`} className="text-fg-subtle hover:text-fg" onClick={() => setAttached((a) => a.filter((x) => x !== f))}>×</button></span>)}
                </div>
              )}
              <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { const f = e.dataTransfer.files[0]; if (!f) return; e.preventDefault(); if (/\.(tex|ltx|txt)$/i.test(f.name)) void doc.adopt(f); else setAttached((a) => [...a.filter((x) => x.name !== f.name), f]); }}>
                <Editor value={src} language="latex" theme={monacoThemeName} onChange={(v) => setSrc(v ?? '')}
                  onMount={onMount} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
              </div>
            </div>
          </Panel>
          <Handle />
          <Panel defaultSize={50} minSize={20}>
            <div className="flex h-full min-h-0 flex-col">
              <div className="min-h-0 flex-1">{side === 'preview' ? previewPane : pdfPane}</div>
              {logPanel}
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}
