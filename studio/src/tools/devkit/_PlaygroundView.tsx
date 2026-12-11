import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { fitText, oneOf, seedOver } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Switch, TextInput, inputCls } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { cn, copyText, downloadText } from '~/lib/util';
import {
  buildDocument, cleanUrls, compileTypeScript, decodeShare, encodeShare, exportDocument, isExpandable, isReactLang, nodeText, normalizeCode, pushLog, reactRuntime, readExported,
  REACT_AMBIENT, REACT_SAMPLE, SAMPLE_CODE, type ConsoleNode, type LogLine, type PlayCode, type PlayLang,
} from './_playground';
import { SandboxFrame } from '~/components/SandboxFrame';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const ScriptEditor = lazy(() => import('./_PlaygroundScriptEditor'));
const LANGS: { value: PlayLang; label: string }[] = [{ value: 'js', label: 'JS' }, { value: 'ts', label: 'TS' }, { value: 'jsx', label: 'JSX' }, { value: 'tsx', label: 'TSX' }];
const LANG_TITLE: Record<PlayLang, string> = { js: 'JavaScript', ts: 'TypeScript', jsx: 'JSX (React)', tsx: 'TSX (React)' };
const sameCode = (a: PlayCode, b: PlayCode) => a.html === b.html && a.css === b.css && a.js === b.js;
const KEY = 'devvy:playground:code';
const UI_KEY = 'devvy:playground:ui';
const LEVEL: Record<LogLine['level'], { cls: string; icon: string }> = {
  log: { cls: 'text-fg', icon: 'ChevronRight' }, info: { cls: 'text-info', icon: 'Info' }, debug: { cls: 'text-fg-muted', icon: 'Bug' },
  warn: { cls: 'text-warn bg-warn/[0.06]', icon: 'TriangleAlert' }, error: { cls: 'text-danger bg-danger/[0.06]', icon: 'CircleX' },
  input: { cls: 'text-fg-muted', icon: 'ChevronsRight' }, result: { cls: 'text-fg', icon: 'CornerDownLeft' },
};
const SIZES: Record<string, { label: string; width: string }> = { full: { label: 'Fill', width: '100%' }, phone: { label: 'Phone', width: '390px' }, tablet: { label: 'Tablet', width: '768px' } };
type Layout = 'columns' | 'rows' | 'tabs';
type EditorKey = 'html' | 'css' | 'js';
type Filter = 'all' | 'error' | 'warn' | 'log';
const LEVELS = ['log', 'info', 'warn', 'error', 'debug', 'result'];

function load(entry?: string): PlayCode {
  try {
    const m = /[#&]play=([^&\s]+)/.exec(window.location.hash);
    if (m) return decodeShare(m[1]);
  } catch { /* fall through to the saved code */ }
  if (entry === 'react-playground') {
    // Opened as the React playground: keep the user's own React code, otherwise start from the React sample.
    try { const raw = localStorage.getItem(KEY); const c = raw ? normalizeCode(JSON.parse(raw)) : null; if (c && isReactLang(c.lang)) return c; } catch { /* use the sample */ }
    return REACT_SAMPLE;
  }
  try { const raw = localStorage.getItem(KEY); if (raw) { const c = normalizeCode(JSON.parse(raw)); if (c) return c; } } catch { /* use the sample */ }
  return SAMPLE_CODE;
}
/** The code a saved item (or the tab this one is a copy of) holds, with its layout and editor. */
function savedStart(tabId: string) {
  const start = screenStart(tabId);
  const code = start ? normalizeCode(start.code) : null;
  if (!start || !code) return undefined;
  return { code, ...seedOver({ layout: 'columns' as Layout, auto: true, tab: 'html' as EditorKey }, start, { layout: oneOf(['columns', 'rows', 'tabs']), tab: oneOf(['html', 'css', 'js']) }) };
}
function loadUi(): { layout: Layout; auto: boolean } {
  try { const j = JSON.parse(localStorage.getItem(UI_KEY) || '{}'); return { layout: ['columns', 'rows', 'tabs'].includes(j.layout) ? j.layout : 'columns', auto: j.auto !== false }; } catch { return { layout: 'columns', auto: true }; }
}

const NODE_CLS: Partial<Record<ConsoleNode['t'], string>> = { str: 'text-ok', num: 'text-info', big: 'text-info', bool: 'text-accent', null: 'text-fg-subtle', undef: 'text-fg-subtle', fn: 'text-fg-muted italic', sym: 'text-warn', date: 'text-info', re: 'text-warn', err: 'text-danger', circ: 'text-fg-subtle italic' };

/** One console value. Objects and arrays open into their entries, like a browser's inspector. */
function NodeView({ node, top }: { node: ConsoleNode; top?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!isExpandable(node)) return <span className={cn('whitespace-pre-wrap break-words', top && node.t === 'str' ? undefined : NODE_CLS[node.t])}>{nodeText(node, top)}</span>;
  return (
    <span className="inline-block max-w-full align-top">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex max-w-full items-start gap-0.5 rounded text-left hover:bg-raised">
        <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={11} className="mt-[3px] shrink-0 opacity-60" />
        <span className={cn('break-words', open && 'text-fg-muted')}>{open ? `${node.c}${node.t === 'arr' || node.c === 'Map' || node.c === 'Set' ? `(${node.n})` : ''}` : nodeText(node)}</span>
      </button>
      {open && (
        <span className="ml-[5px] block border-l border-line pl-3">
          {node.e.map(([k, v], i) => (
            <span key={i} className="block"><span className="text-fg-muted">{k}</span><span className="text-fg-subtle">: </span><NodeView node={v} /></span>
          ))}
          {node.n > node.e.length && <span className="block text-fg-subtle">… {node.n - node.e.length} more not shown</span>}
        </span>
      )}
    </span>
  );
}

function LogBody({ line }: { line: LogLine }) {
  if (line.table) {
    return (
      <div className="min-w-0 flex-1 overflow-auto">
        <table className="border-collapse text-left">
          <thead><tr><th className="border border-line px-2 py-0.5 font-medium text-fg-muted">(index)</th>{line.table.columns.map((c) => <th key={c} className="border border-line px-2 py-0.5 font-medium text-fg-muted">{c}</th>)}</tr></thead>
          <tbody>{line.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="border border-line px-2 py-0.5">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  if (!line.args?.length) return <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono">{line.text}</pre>;
  return <div className="min-w-0 flex-1 font-mono">{line.args.map((a, i) => <span key={i}>{i > 0 && ' '}<NodeView node={a} top={line.level !== 'result'} /></span>)}</div>;
}

export default function PlaygroundView({ entry, tabId }: ToolViewProps) {
  const [seed] = useState(() => savedStart(tabId));
  const [code, setCode] = useState<PlayCode>(() => seed?.code ?? load(entry));
  const ui0 = useMemo(() => seed ?? loadUi(), [seed]);
  const [auto, setAuto] = useState(ui0.auto);
  const [layout, setLayout] = useState<Layout>(ui0.layout);
  const [srcDoc, setSrcDoc] = useState('');
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [size, setSize] = useState('full');
  const [runs, setRuns] = useState(0);
  const [panel, setPanel] = useState<null | 'resources' | 'share'>(null);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const [compiling, setCompiling] = useState(false);
  const [repl, setRepl] = useState('');
  const focus: EditorKey = entry === 'css-playground' ? 'css' : entry === 'javascript-playground' || entry === 'react-playground' ? 'js' : 'html';
  const [tab, setTab] = useState<EditorKey>(seed?.tab ?? focus);
  // Each editor is saved up to 256 KB; a longer one is left out.
  useScreenState(tabId, { code: { ...code, html: fitText(code.html), css: fitText(code.css), js: fitText(code.js) }, layout, auto, tab });
  const frame = useRef<HTMLIFrameElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const logEnd = useRef<HTMLDivElement>(null);
  const history = useRef<{ list: string[]; at: number }>({ list: [], at: -1 });
  const token = useMemo(() => `${tabId}-${Math.random().toString(36).slice(2)}`, [tabId]);
  const codeRef = useRef(code); codeRef.current = code;
  const seq = useRef(0);
  const lang: PlayLang = code.lang ?? 'js';
  const needsCompile = (c: PlayCode) => !!c.lang && c.lang !== 'js';

  /** The JavaScript that runs: the editor's text, or the compiler's output for TypeScript, JSX and TSX. */
  const compiled = useCallback(async (c: PlayCode): Promise<{ js: string; errors: string[] }> => {
    if (!needsCompile(c) || !c.js.trim()) return { js: c.js, errors: [] };
    return compileTypeScript(c.js, c.lang);
  }, []);
  // The ambient React types stop the TSX editor underlining React and JSX before the first run registers them.
  useEffect(() => {
    if (!isReactLang(lang)) return;
    import('~/workbench/monaco').then(({ monaco }) => {
      const ts = (monaco as any).typescript ?? (monaco as any).languages.typescript;
      const opts = ts.typescriptDefaults.getCompilerOptions();
      if (opts.jsx !== ts.JsxEmit.React) ts.typescriptDefaults.setCompilerOptions({ ...opts, jsx: ts.JsxEmit.React });
      ts.typescriptDefaults.addExtraLib(REACT_AMBIENT, 'file:///devvy-playground/react-globals.d.ts');
    }).catch(() => { /* the editor is not available here */ });
  }, [lang]);

  const run = useCallback(async () => {
    const c = codeRef.current, mine = ++seq.current;
    let js = c.js, errors: string[] = [];
    let runtime: string[] | undefined;
    if (needsCompile(c)) {
      setCompiling(true);
      try {
        ({ js, errors } = await compiled(c));
        if (isReactLang(c.lang)) runtime = await reactRuntime('development');
      } catch (e) { js = ''; errors = [`${LANG_TITLE[c.lang ?? 'ts']} could not be compiled: ${(e as Error).message}`]; }
      if (mine !== seq.current) return;
      setCompiling(false);
    }
    let list: LogLine[] = [];
    for (const e of errors) list = pushLog(list, 'error', e);
    setLogs(list);
    setSrcDoc(buildDocument(c, { captureToken: token, compiledJs: js, runtime }));
    setRuns((n) => n + 1);
  }, [token, compiled]);

  // Re-run shortly after typing stops, and save the code on this device.
  useEffect(() => {
    const save = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(code)); } catch { /* ignore */ } }, 400);
    if (!auto) return () => clearTimeout(save);
    const t = setTimeout(run, runs === 0 ? 0 : 600);
    return () => { clearTimeout(t); clearTimeout(save); };
  }, [code, auto]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(UI_KEY, JSON.stringify({ layout, auto })); } catch { /* ignore */ } }, [layout, auto]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d || d.__devvyPlay !== token || e.source !== frame.current?.contentWindow) return;
      if (d.level === 'clear') setLogs([]);
      else if (LEVELS.includes(d.level)) {
        const args = Array.isArray(d.args) ? (d.args as ConsoleNode[]) : undefined;
        const table = d.table && Array.isArray(d.table.columns) && Array.isArray(d.table.rows) ? d.table : undefined;
        setLogs((l) => pushLog(l, d.level, String(d.text).slice(0, 20000), 500, { args, table }));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [token]);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [logs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && frame.current?.closest('[data-playground]')?.contains(document.activeElement)) { e.preventDefault(); e.stopPropagation(); void run(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [run]);

  const set = (k: EditorKey) => (v: string) => setCode((c) => ({ ...c, [k]: v }));
  const standalone = async (embedSource: boolean) => {
    let js = code.js;
    try { ({ js } = await compiled(code)); } catch (e) { throw new Error(`${LANG_TITLE[lang]} could not be compiled: ${(e as Error).message}`); }
    // A saved page carries the minified React runtime inside it, so it runs on its own without a network.
    const runtime = isReactLang(lang) ? await reactRuntime('production') : undefined;
    return embedSource ? exportDocument(code, { compiledJs: js, runtime }) : buildDocument(code, { compiledJs: js, runtime });
  };
  const copyHtml = () => standalone(false).then((d) => copyText(d, 'Copied as one HTML file'), (e) => setLogs((l) => pushLog(l, 'error', (e as Error).message)));
  const downloadHtml = () => standalone(true).then((d) => downloadText(d, 'playground.html', 'text/html'), (e) => setLogs((l) => pushLog(l, 'error', (e as Error).message)));
  const share = useMemo(() => (panel === 'share' ? encodeShare(code) : ''), [panel, code]);
  const shareLink = share ? `${window.location.origin}${window.location.pathname}#play=${share}` : '';
  const applyImport = (c: PlayCode) => { setCode(c); setImportText(''); setImportError(''); setPanel(null); };
  const importFromText = () => { try { applyImport(decodeShare(importText)); } catch (e) { setImportError((e as Error).message); } };
  const importFromFile = async (f: File | undefined) => {
    if (!f) return;
    const textValue = await f.text();
    const found = readExported(textValue);
    if (found) return applyImport(found);
    try { const j = normalizeCode(JSON.parse(textValue)); if (j) return applyImport(j); } catch { /* not JSON */ }
    // Any other HTML file opens in the HTML editor as it is.
    applyImport({ html: textValue, css: '', js: '', lang: 'js', scripts: [], styles: [], module: false });
  };
  const evalRepl = () => {
    const src = repl.trim();
    if (!src) return;
    history.current.list.push(src); history.current.at = history.current.list.length;
    setLogs((l) => pushLog(l, 'input', src));
    setRepl('');
    const w = frame.current?.contentWindow;
    if (!w) { setLogs((l) => pushLog(l, 'error', 'Run the playground first; the console evaluates inside the preview.')); return; }
    w.postMessage({ __devvyEval: token, code: src }, '*');
  };
  const replKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const h = history.current;
    if (e.key === 'Enter') { e.preventDefault(); evalRepl(); }
    else if (e.key === 'ArrowUp' && h.list.length) { e.preventDefault(); h.at = Math.max(0, h.at - 1); setRepl(h.list[h.at]); }
    else if (e.key === 'ArrowDown' && h.list.length) { e.preventDefault(); h.at = Math.min(h.list.length, h.at + 1); setRepl(h.list[h.at] ?? ''); }
  };

  const errors = logs.filter((l) => l.level === 'error').reduce((n, l) => n + l.count, 0);
  const warns = logs.filter((l) => l.level === 'warn').reduce((n, l) => n + l.count, 0);
  const shown = filter === 'all' ? logs : logs.filter((l) => (filter === 'log' ? !['error', 'warn'].includes(l.level) : l.level === filter));
  const sz = (k: string) => (k === focus ? 46 : 27);
  const editors: { k: EditorKey; title: string; lang: string }[] = [
    { k: 'html', title: 'HTML', lang: 'html' }, { k: 'css', title: 'CSS', lang: 'css' },
    { k: 'js', title: LANG_TITLE[lang], lang: lang === 'js' ? 'javascript' : 'typescript' },
  ];
  const nScripts = cleanUrls(code.scripts).length, nStyles = cleanUrls(code.styles).length;

  const editorPane = (ed: (typeof editors)[number], tabs = false) => (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title={tabs ? '' : ed.title} right={<IconButton label={`Copy ${ed.title}`} icon="Copy" disabled={!code[ed.k]} onClick={() => copyText(code[ed.k])} />}>
        {tabs && <Segmented value={tab} onChange={(v) => setTab(v as EditorKey)} items={editors.map((e) => ({ value: e.k, label: e.title }))} />}
        {ed.k === 'js' && <Segmented value={lang} onChange={(v) => setCode((c) => {
          // An untouched sample follows the language: the React sample for JSX and TSX, the plain one otherwise.
          if (isReactLang(v) && sameCode(c, SAMPLE_CODE)) return { ...c, ...REACT_SAMPLE, lang: v };
          if (!isReactLang(v) && sameCode(c, REACT_SAMPLE)) return { ...c, ...SAMPLE_CODE, lang: v };
          return { ...c, lang: v };
        })} items={LANGS} />}
        {ed.k === 'js' && compiling && <span className="text-2xs text-fg-subtle">Compiling</span>}
        <span className="font-mono text-2xs text-fg-subtle">{code[ed.k].split('\n').length} lines</span>
      </PaneHead>
      <div className="min-h-0 flex-1"><Suspense fallback={null}>{ed.k === 'js' && isReactLang(lang)
        ? <ScriptEditor value={code.js} onChange={set('js')} placeholder={`Write ${ed.title} here`} />
        : <CodeEditor value={code[ed.k]} onChange={set(ed.k)} language={ed.lang} placeholder={`Write ${ed.title} here`} />}</Suspense></div>
    </div>
  );

  const previewPane = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Preview" right={<IconButton label="Run again" icon="RefreshCw" onClick={() => void run()} />}>
        <span className="truncate text-2xs text-fg-subtle">Sandboxed: the page cannot reach Devvy, its storage or your files.</span>
      </PaneHead>
      <div className={cn('min-h-0 flex-1 overflow-auto', size !== 'full' && 'checker flex justify-center p-3')}>
        {srcDoc
          ? <SandboxFrame ref={frame} key={runs} title="Playground preview" sandbox="allow-scripts allow-modals allow-forms allow-popups" html={srcDoc} style={{ width: SIZES[size].width }}
              className={cn('h-full max-w-full bg-white', size !== 'full' && 'rounded-md shadow-lg')} />
          : <Empty icon="Play" title="Nothing has run yet" hint="Press Run, or turn on Run as I type." />}
      </div>
    </div>
  );

  const consolePane = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Console" right={<>
        <IconButton label="Copy console output" icon="Copy" disabled={!logs.length} onClick={() => copyText(logs.map((l) => `[${l.level}] ${l.text}${l.count > 1 ? ` (x${l.count})` : ''}`).join('\n'))} />
        <IconButton label="Clear console" icon="Trash2" disabled={!logs.length} onClick={() => setLogs([])} />
      </>}>
        <Segmented value={filter} onChange={(v) => setFilter(v as Filter)} items={[{ value: 'all', label: 'All' }, { value: 'error', label: 'Errors' }, { value: 'warn', label: 'Warnings' }, { value: 'log', label: 'Logs' }]} />
        {errors > 0 && <Badge tone="warn">{errors} error{errors === 1 ? '' : 's'}</Badge>}
        {warns > 0 && <Badge tone="muted">{warns} warning{warns === 1 ? '' : 's'}</Badge>}
        {logs.length > 0 && <span className="font-mono text-2xs text-fg-subtle">{logs.length} line{logs.length === 1 ? '' : 's'}</span>}
      </PaneHead>
      <div className="min-h-0 flex-1 overflow-auto bg-canvas/40 scroll-thin">
        {!logs.length && <div className="p-3 text-xs text-fg-subtle">console.log output and errors from the preview appear here.</div>}
        {shown.map((l) => (
          <div key={l.id} className={cn('flex items-start gap-2 border-b border-line/60 px-3 py-1 font-mono text-xs', LEVEL[l.level].cls)}>
            <Icon name={LEVEL[l.level].icon} size={12} className="mt-0.5 shrink-0 opacity-70" />
            <LogBody line={l} />
            {l.count > 1 && <span className="shrink-0 rounded-full bg-raised px-1.5 text-[10px] text-fg-muted">{l.count}</span>}
          </div>
        ))}
        <div ref={logEnd} />
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-line bg-panel px-3 py-1">
        <Icon name="ChevronRight" size={12} className="shrink-0 text-accent" />
        <input value={repl} onChange={(e) => setRepl(e.target.value)} onKeyDown={replKey} spellCheck={false} aria-label="Evaluate JavaScript in the preview"
          placeholder="Evaluate JavaScript in the preview, then press Enter" className="min-w-0 flex-1 bg-transparent font-mono text-xs text-fg outline-none placeholder:text-fg-subtle" />
      </div>
    </div>
  );

  const outputColumn = (
    <PanelGroup direction="vertical" autoSaveId="devkit-playground-out">
      <Panel id="preview" order={1} defaultSize={70} minSize={20}>{previewPane}</Panel>
      <Handle vertical />
      <Panel id="console" order={2} defaultSize={30} minSize={8}>{consolePane}</Panel>
    </PanelGroup>
  );

  return (
    <div className="flex h-full min-h-0 flex-col" data-playground>
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1">
        <Button variant="primary" onClick={() => void run()}><Icon name="Play" size={13} />Run</Button>
        <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-fg-muted"><Switch checked={auto} onChange={setAuto} />Run as I type</label>
        <Button variant={panel === 'resources' ? 'primary' : 'ghost'} onClick={() => setPanel((p) => (p === 'resources' ? null : 'resources'))}>
          <Icon name="Link" size={13} />Resources{nScripts + nStyles > 0 ? ` (${nScripts + nStyles})` : ''}
        </Button>
        <div className="flex-1" />
        <span className="hidden text-2xs text-fg-subtle lg:inline">Layout</span>
        <Segmented value={layout} onChange={(v) => setLayout(v as Layout)} items={[{ value: 'columns', label: 'Columns' }, { value: 'rows', label: 'Rows' }, { value: 'tabs', label: 'Tabs' }]} />
        <span className="hidden text-2xs text-fg-subtle lg:inline">Preview width</span>
        <Segmented value={size} onChange={setSize} items={Object.entries(SIZES).map(([value, s]) => ({ value, label: s.label }))} />
        <Button variant={panel === 'share' ? 'primary' : 'ghost'} onClick={() => setPanel((p) => (p === 'share' ? null : 'share'))}><Icon name="Share2" size={13} />Share</Button>
        <Button variant="ghost" onClick={copyHtml}><Icon name="Copy" size={13} />Copy HTML</Button>
        <Button onClick={downloadHtml}><Icon name="Download" size={13} />Download</Button>
        <IconButton label="Start again from the example" icon="RotateCcw" onClick={() => setCode(SAMPLE_CODE)} />
        <IconButton label="Empty all three editors" icon="Eraser" onClick={() => setCode((c) => ({ ...c, html: '', css: '', js: '' }))} />
      </div>

      {panel === 'resources' && (
        <div className="grid shrink-0 gap-3 border-b border-line bg-panel px-3 py-2 md:grid-cols-[1fr_1fr_auto]">
          <label className="flex min-w-0 flex-col gap-1 text-2xs text-fg-muted">External stylesheets, one URL per line (loaded before your CSS)
            <textarea rows={3} spellCheck={false} className={cn(inputCls, 'h-auto resize-y py-1 font-mono text-xs')} placeholder="https://cdn.jsdelivr.net/npm/water.css@2/out/water.css"
              value={(code.styles ?? []).join('\n')} onChange={(e) => setCode((c) => ({ ...c, styles: e.target.value.split('\n') }))} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-2xs text-fg-muted">External scripts, one URL per line (loaded in order before your script)
            <textarea rows={3} spellCheck={false} className={cn(inputCls, 'h-auto resize-y py-1 font-mono text-xs')} placeholder="https://cdn.jsdelivr.net/npm/dayjs@1/dayjs.min.js"
              value={(code.scripts ?? []).join('\n')} onChange={(e) => setCode((c) => ({ ...c, scripts: e.target.value.split('\n') }))} />
          </label>
          <div className="flex flex-col gap-1.5 text-xs text-fg-muted">
            <label className="flex cursor-pointer select-none items-center gap-1.5"><Switch checked={!!code.module} onChange={(v) => setCode((c) => ({ ...c, module: v }))} />Run script as an ES module</label>
            <span className="max-w-56 text-2xs text-fg-subtle">Modules allow import from a URL and top-level await. Only http(s) URLs are used; other lines are ignored. External files need a network connection.</span>
          </div>
        </div>
      )}

      {panel === 'share' && (
        <div className="grid shrink-0 gap-3 border-b border-line bg-panel px-3 py-2 md:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-2xs text-fg-muted">Share code: the whole playground packed into text ({share.length.toLocaleString()} characters). Nothing is uploaded.</span>
            <div className="flex items-center gap-2">
              <TextInput readOnly value={share} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Share code" />
              <Button onClick={() => copyText(share, 'Share code copied')}><Icon name="Copy" size={13} />Copy code</Button>
              <Button variant="ghost" onClick={() => copyText(shareLink, 'Link copied')}><Icon name="Link" size={13} />Copy link</Button>
            </div>
            <span className="text-2xs text-fg-subtle">The link carries the code after #play=. It restores the playground when this screen is opened at that address; otherwise paste the code or link on the right.</span>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-2xs text-fg-muted">Open a share code or link, a playground.html downloaded here, or any HTML file.</span>
            <div className="flex items-center gap-2">
              <TextInput value={importText} onChange={(e) => { setImportText(e.target.value); setImportError(''); }} onKeyDown={(e) => { if (e.key === 'Enter') importFromText(); }}
                placeholder="Paste a share code or link" className="min-w-0 flex-1 font-mono text-xs" aria-label="Share code to open" />
              <Button disabled={!importText.trim()} onClick={importFromText}>Open</Button>
              <Button variant="ghost" onClick={() => fileInput.current?.click()}><Icon name="FolderOpen" size={13} />File</Button>
              <input ref={fileInput} type="file" accept=".html,.htm,.json,text/html,application/json" className="hidden" onChange={(e) => { void importFromFile(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            {importError && <span className="text-2xs text-danger">{importError}</span>}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1">
        {layout === 'columns' && (
          <PanelGroup direction="horizontal" autoSaveId="devkit-playground-h">
            <Panel id="code" order={1} defaultSize={46} minSize={20}>
              <PanelGroup direction="vertical" autoSaveId={`devkit-playground-v-${focus}`}>
                {editors.map((ed, i) => <FragmentPanel key={ed.k} first={i === 0} vertical id={ed.k} order={i} size={sz(ed.k)}>{editorPane(ed)}</FragmentPanel>)}
              </PanelGroup>
            </Panel>
            <Handle />
            <Panel id="out" order={2} defaultSize={54} minSize={20}>{outputColumn}</Panel>
          </PanelGroup>
        )}
        {layout === 'rows' && (
          <PanelGroup direction="vertical" autoSaveId="devkit-playground-rows">
            <Panel id="code" order={1} defaultSize={45} minSize={15}>
              <PanelGroup direction="horizontal" autoSaveId={`devkit-playground-rows-h-${focus}`}>
                {editors.map((ed, i) => <FragmentPanel key={ed.k} first={i === 0} id={ed.k} order={i} size={sz(ed.k)}>{editorPane(ed)}</FragmentPanel>)}
              </PanelGroup>
            </Panel>
            <Handle vertical />
            <Panel id="out" order={2} defaultSize={55} minSize={15}>
              <PanelGroup direction="horizontal" autoSaveId="devkit-playground-rows-out">
                <Panel id="preview" order={1} defaultSize={65} minSize={20}>{previewPane}</Panel>
                <Handle />
                <Panel id="console" order={2} defaultSize={35} minSize={10}>{consolePane}</Panel>
              </PanelGroup>
            </Panel>
          </PanelGroup>
        )}
        {layout === 'tabs' && (
          <PanelGroup direction="horizontal" autoSaveId="devkit-playground-tabs">
            <Panel id="code" order={1} defaultSize={46} minSize={20}>{editorPane(editors.find((e) => e.k === tab)!, true)}</Panel>
            <Handle />
            <Panel id="out" order={2} defaultSize={54} minSize={20}>{outputColumn}</Panel>
          </PanelGroup>
        )}
      </div>
    </div>
  );
}

function FragmentPanel({ children, first, id, order, size, vertical }: { children: React.ReactNode; first: boolean; id: string; order: number; size: number; vertical?: boolean }) {
  return <>{!first && <Handle vertical={vertical} />}<Panel id={id} order={order} defaultSize={size} minSize={8}>{children}</Panel></>;
}
