import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch } from '~/components/ui';
import { cn, copyText, downloadText } from '~/lib/util';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { screenStart, useScreenState } from '~/state/screenState';
import { fitText, oneOf, seedOver } from '~/state/screenSeed';
import { colourLines, paintLine, type Seg } from './_diffColour';
import { findMoves, type Moves } from './_diffCore';
import { applyHunk, computeDiff, inlineSpans, patchFromDiff, prepare, splitLines, summarize, unifiedPatch, type DiffOptions, type Granularity, type Hunk, type LineDiff, type Row, type Span, type Whitespace } from './_diff';

// One shared load: the editors and the diff come from the same module.
let editorModule: Promise<typeof import('~/workbench/CodeEditor')> | null = null;
const loadEditor = () => (editorModule ??= import('~/workbench/CodeEditor'));
const CodeEditor = lazy(loadEditor);
const Merge3Pane = lazy(() => import('./_Merge3View'));

const LANGUAGES = [
  { value: 'plaintext', label: 'Plain text' }, { value: 'json', label: 'JSON' }, { value: 'yaml', label: 'YAML' }, { value: 'xml', label: 'XML' },
  { value: 'html', label: 'HTML' }, { value: 'css', label: 'CSS' }, { value: 'javascript', label: 'JavaScript' }, { value: 'typescript', label: 'TypeScript' },
  { value: 'sql', label: 'SQL' }, { value: 'markdown', label: 'Markdown' }, { value: 'python', label: 'Python' }, { value: 'shell', label: 'Shell' },
  { value: 'java', label: 'Java' }, { value: 'csharp', label: 'C#' }, { value: 'cpp', label: 'C / C++' }, { value: 'go', label: 'Go' }, { value: 'rust', label: 'Rust' },
  { value: 'php', label: 'PHP' }, { value: 'ruby', label: 'Ruby' }, { value: 'swift', label: 'Swift' }, { value: 'kotlin', label: 'Kotlin' }, { value: 'scss', label: 'SCSS' },
  { value: 'dockerfile', label: 'Dockerfile' }, { value: 'ini', label: 'INI / TOML' }, { value: 'graphql', label: 'GraphQL' }, { value: 'powershell', label: 'PowerShell' },
];
const NO_MOVES: Moves = { list: [], left: new Map(), right: new Map() };
/** Colours for one side of the comparison, tokenised a moment after the text settles. */
function useColours(text: string, language: string, on: boolean): Seg[][] | null {
  const [segs, setSegs] = useState<{ text: string; language: string; lines: Seg[][] | null }>({ text: '', language: '', lines: null });
  useEffect(() => {
    if (!on) return;
    let live = true;
    const t = setTimeout(() => { colourLines(text, language).then((lines) => { if (live) setSegs({ text, language, lines }); }); }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [text, language, on]);
  return on && segs.text === text && segs.language === language ? segs.lines : null;
}
const EXT: Record<string, string> = { plaintext: 'txt', json: 'json', yaml: 'yaml', xml: 'xml', html: 'html', css: 'css', javascript: 'js', typescript: 'ts', sql: 'sql', markdown: 'md', python: 'py', shell: 'sh', java: 'java', csharp: 'cs', cpp: 'cpp', go: 'go', rust: 'rs', php: 'php', ruby: 'rb', swift: 'swift', kotlin: 'kt', scss: 'scss', dockerfile: 'dockerfile', ini: 'ini', graphql: 'graphql', powershell: 'ps1' };

const TEXT_SAMPLE: [string, string] = [
  'Shopping list\n\n- 2 apples\n- 1 loaf of bread\n- milk\n- coffee beans\n\nPick up before 6 pm.\n',
  'Shopping list\n\n- 3 apples\n- 1 loaf of bread\n- oat milk\n- coffee beans\n- dark chocolate\n\nPick up before 5 pm.\n',
];
const MD_SAMPLE: [string, string] = [
  '# Release notes\n\n## Added\n- Dark theme\n- Export to PDF\n\n## Fixed\n- Crash on start\n',
  '# Release notes\n\n## Added\n- Dark theme\n- Export to **PDF** and HTML\n- Keyboard shortcuts\n\n## Fixed\n- Crash on start\n- Slow search\n',
];
const JSON_SAMPLE: [string, string] = [
  '{"name":"devvy","version":"1.4.0","private":true,"scripts":{"dev":"vite","build":"vite build"},"dependencies":{"react":"^18.2.0","zod":"^3.22.0"}}',
  '{\n  "version": "1.5.0",\n  "name": "devvy",\n  "private": true,\n  "dependencies": { "zod": "^3.25.0", "react": "^18.2.0", "zustand": "^5.0.0" },\n  "scripts": { "build": "vite build", "dev": "vite", "test": "vitest run" }\n}',
];

function Side({ title, value, onChange, language }: { title: string; value: string; onChange: (v: string) => void; language: string }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title={title} right={<>
        <IconButton label="Paste from clipboard" icon="ClipboardPaste" onClick={async () => { try { onChange(await navigator.clipboard.readText()); } catch { /* denied */ } }} />
        <IconButton label="Open a file" icon="FolderOpen" onClick={() => file.current?.click()} />
        <IconButton label={`Copy ${title.toLowerCase()}`} icon="Copy" disabled={!value} onClick={() => copyText(value)} />
        <IconButton label={`Clear ${title.toLowerCase()}`} icon="Eraser" disabled={!value} onClick={() => onChange('')} />
        <input ref={file} type="file" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await f.text()); e.target.value = ''; }} />
      </>}>
        <span className="font-mono text-2xs text-fg-subtle">{value ? `${value.split('\n').length.toLocaleString('en-US')} lines` : 'empty'}</span>
      </PaneHead>
      <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); onChange(await f.text()); } }}>
        <Suspense fallback={null}><CodeEditor value={value} onChange={onChange} language={language} placeholder="Paste text here, or drop a file" /></Suspense>
      </div>
    </div>
  );
}

type Layout = 'side' | 'inline' | 'summary' | 'merge';
interface Saved { left: string; right: string; language: string; moves?: boolean; layout: Layout; json: boolean; trim?: boolean; whitespace: Whitespace; ignoreCase: boolean; ignoreBlank: boolean; granularity: Granularity }
type Flavour = 'text' | 'json' | 'markdown';
const SAMPLES: Record<Flavour, [string, string]> = { text: TEXT_SAMPLE, json: JSON_SAMPLE, markdown: MD_SAMPLE };
/** Texts the separate Text Diff screen (now merged into this one) kept, so they are not lost. */
function oldTextDiff(flavour: Flavour): [string, string] | null {
  if (flavour === 'json') return null;
  const ns = `devvy:text-diff:${flavour === 'markdown' ? 'md' : 'text'}`;
  try {
    const a = JSON.parse(localStorage.getItem(`${ns}:a`) ?? '""'), b = JSON.parse(localStorage.getItem(`${ns}:b`) ?? '""');
    return typeof a === 'string' && typeof b === 'string' && (a || b) ? [a, b] : null;
  } catch { return null; }
}
function load(key: string, flavour: Flavour, tabId: string): Saved {
  const [left, right] = SAMPLES[flavour];
  const base: Saved = { left, right, language: flavour === 'text' ? 'plaintext' : flavour, layout: 'side', json: flavour === 'json', whitespace: 'exact', ignoreCase: false, ignoreBlank: false, granularity: 'word', moves: false };
  const start = screenStart(tabId);
  if (start) return seedOver(base, start, { layout: oneOf(['side', 'inline', 'summary', 'merge']), whitespace: oneOf(['exact', 'trailing', 'amount', 'all']), granularity: oneOf(['word', 'char', 'line']) });
  try {
    const stored = localStorage.getItem(key);
    const old = stored === null ? oldTextDiff(flavour) : null;
    const saved = { ...base, ...(old ? { left: old[0], right: old[1] } : {}), ...JSON.parse(stored ?? '{}') } as Saved;
    if (saved.trim && saved.whitespace === 'exact') saved.whitespace = 'trailing'; // setting from the earlier version
    return saved;
  } catch { return base; }
}

const WHITESPACE: { value: Whitespace; label: string }[] = [
  { value: 'exact', label: 'Whitespace: exact' }, { value: 'trailing', label: 'Ignore trailing spaces' },
  { value: 'amount', label: 'Ignore amount of whitespace' }, { value: 'all', label: 'Ignore all whitespace' },
];
const INLINE_ASYNC_FROM = 300_000; // characters; above this the comparison runs in a worker

/** Compares in a worker for large texts (and cancels a run that is no longer wanted); small texts are compared directly. */
function useLineDiff(left: string, right: string, options: DiffOptions, enabled: boolean): { diff: LineDiff | null; busy: boolean; error: string } {
  const [state, setState] = useState<{ diff: LineDiff | null; busy: boolean; error: string }>({ diff: null, busy: false, error: '' });
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);
  const { whitespace, ignoreCase, ignoreBlankLines } = options;
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => {
    const id = ++seq.current;
    if (!enabled) { worker.current?.terminate(); worker.current = null; setState({ diff: null, busy: false, error: '' }); return; }
    const opts: DiffOptions = { whitespace, ignoreCase, ignoreBlankLines };
    const direct = (timeoutMs: number) => {
      try { setState({ diff: computeDiff(left, right, { ...opts, timeoutMs }), busy: false, error: '' }); }
      catch (e) { setState({ diff: null, busy: false, error: (e as Error).message }); }
    };
    const t = setTimeout(() => {
      if (left.length + right.length < INLINE_ASYNC_FROM || typeof Worker === 'undefined') return direct(4000);
      try {
        worker.current?.terminate(); // a newer request replaces whatever is still running
        const w = new Worker(new URL('./_diff.worker.ts', import.meta.url), { type: 'module' });
        worker.current = w;
        w.onmessage = (e: MessageEvent<{ id: number; result?: LineDiff; error?: string }>) => {
          if (e.data.id !== seq.current) return;
          setState({ diff: e.data.result ?? null, busy: false, error: e.data.error ?? '' });
          w.terminate(); if (worker.current === w) worker.current = null;
        };
        w.onerror = () => { w.terminate(); if (worker.current === w) worker.current = null; if (id === seq.current) direct(4000); };
        setState((s) => ({ ...s, busy: true, error: '' }));
        w.postMessage({ id, left, right, options: { ...opts, timeoutMs: 30_000 } });
      } catch { direct(4000); }
    }, 150);
    return () => clearTimeout(t);
  }, [left, right, whitespace, ignoreCase, ignoreBlankLines, enabled]);
  return state;
}

const ROW = 20;
/** Only the rows in view are in the page, so a comparison with hundreds of thousands of lines still scrolls smoothly. */
function VirtualRows({ count, width, jump, children, ...rest }: { count: number; width: string; jump: { index: number; n: number } | null; children: (index: number) => React.ReactNode } & Record<`data-${string}`, string>) {
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => { if (el.clientHeight) setHeight(el.clientHeight); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (jump && box.current) box.current.scrollTop = Math.max(0, jump.index * ROW - 3 * ROW); }, [jump]);
  const from = Math.max(0, Math.floor(top / ROW) - 10), to = Math.min(count, Math.ceil((top + height) / ROW) + 10);
  const items: React.ReactNode[] = [];
  for (let i = from; i < to; i++) items.push(children(i));
  return (
    <div ref={box} {...rest} onScroll={(e) => setTop(e.currentTarget.scrollTop)} className="h-full overflow-auto scroll-thin font-mono text-[12.5px] leading-[20px] [tab-size:4]">
      <div style={{ height: count * ROW, width, minWidth: '100%', position: 'relative' }}>
        <div style={{ position: 'absolute', top: from * ROW, left: 0, right: 0 }}>{items}</div>
      </div>
    </div>
  );
}

const num = 'select-none border-r border-line px-1.5 text-right text-2xs tabular-nums text-fg-subtle';
const Spans = ({ spans, tone }: { spans: Span[]; tone: 'del' | 'add' }) => <>{spans.map((s, i) => (s.changed ? <span key={i} className={cn('rounded-[2px]', tone === 'del' ? 'bg-danger/30' : 'bg-ok/30')}>{s.text}</span> : s.text))}</>;

function MergeButtons({ hunk, onMerge }: { hunk: Hunk; onMerge: (h: Hunk, dir: 'toRight' | 'toLeft') => void }) {
  const b = 'flex h-4 w-4 items-center justify-center rounded text-fg-subtle hover:bg-hover hover:text-fg';
  return (
    <span className="flex items-center justify-center gap-0.5">
      <button type="button" className={b} title="Keep the original here: copy this block into the changed text" aria-label={`Change ${hunk.id + 1}: copy original to changed`} onClick={() => onMerge(hunk, 'toRight')}><Icon name="ArrowRight" size={11} /></button>
      <button type="button" className={b} title="Accept the change here: copy this block into the original" aria-label={`Change ${hunk.id + 1}: copy changed to original`} onClick={() => onMerge(hunk, 'toLeft')}><Icon name="ArrowLeft" size={11} /></button>
    </span>
  );
}

interface InlineRow { kind: 'same' | 'del' | 'add'; left: number; right: number; src: Row; first: boolean }

function SummaryList({ title, tone, count, shown, text, children }: { title: string; tone: string; count: number; shown: number; text: string; children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title={title} right={<IconButton label={`Copy ${title.toLowerCase()}`} icon="Copy" disabled={!count} onClick={() => copyText(text)} />}>
        <span className={cn('font-mono text-2xs', tone)}>{count.toLocaleString('en-US')}</span>
      </PaneHead>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin font-mono text-xs">
        {count ? children : <div className="p-3 font-sans text-xs text-fg-subtle">None</div>}
        {count > shown && <div className="p-2 text-center font-sans text-2xs text-fg-subtle">First {shown.toLocaleString('en-US')} of {count.toLocaleString('en-US')} shown</div>}
      </div>
    </div>
  );
}

export default function DiffView({ entry, tabId }: ToolViewProps) {
  const flavour: Flavour = entry === 'json-diff' ? 'json' : entry === 'markdown-diff' ? 'markdown' : 'text';
  const key = `devvy:diff:${flavour}`;
  const initial = useMemo(() => load(key, flavour, tabId), [key, flavour, tabId]);
  const [left, setLeft] = useState(initial.left);
  const [right, setRight] = useState(initial.right);
  const [language, setLanguage] = useState(initial.language);
  const [layout, setLayout] = useState<Layout>(entry === 'three-way-merge' ? 'merge' : initial.layout);
  const [json, setJson] = useState(initial.json);
  const [whitespace, setWhitespace] = useState<Whitespace>(initial.whitespace);
  const [ignoreCase, setIgnoreCase] = useState(initial.ignoreCase);
  const [ignoreBlank, setIgnoreBlank] = useState(initial.ignoreBlank);
  const [granularity, setGranularity] = useState<Granularity>(initial.granularity);
  const [moved, setMoved] = useState(!!initial.moves);
  const [jump, setJump] = useState<{ index: number; n: number } | null>(null);
  const [current, setCurrent] = useState(-1);
  // Each side is saved up to 256 KB; a longer side is left out of the saved state.
  useScreenState(tabId, { left: fitText(left), right: fitText(right), language, layout, json, whitespace, ignoreCase, ignoreBlank, granularity, moves: moved });

  useEffect(() => {
    const t = setTimeout(() => {
      const big = left.length + right.length > 400_000;
      try { localStorage.setItem(key, JSON.stringify({ left: big ? '' : left, right: big ? '' : right, language, layout: layout === 'merge' ? 'side' : layout, json, whitespace, ignoreCase, ignoreBlank, granularity, moves: moved })); } catch { /* storage blocked */ }
    }, 400);
    return () => clearTimeout(t);
  }, [key, left, right, language, layout, json, whitespace, ignoreCase, ignoreBlank, granularity, moved]);

  const prepared = useMemo(() => prepare(left, right, { json }), [left, right, json]);
  const empty = !left && !right;
  const { diff, busy, error } = useLineDiff(prepared.left, prepared.right, { whitespace, ignoreCase, ignoreBlankLines: ignoreBlank }, !prepared.error && !empty);
  const leftLines = useMemo(() => splitLines(prepared.left), [prepared.left]);
  const rightLines = useMemo(() => splitLines(prepared.right), [prepared.right]);
  // A result belongs to the texts it was computed from; while a newer one is on its way the old one must not index new lines.
  const fresh = !!diff && diff.leftCount === leftLines.length && diff.rightCount === rightLines.length;
  const stats = fresh ? diff!.stats : null;
  const plain = whitespace === 'exact' && !ignoreCase && !ignoreBlank;

  const spanCache = useMemo(() => new Map<Row, { left: Span[]; right: Span[] }>(), [diff, granularity, ignoreCase]); // eslint-disable-line react-hooks/exhaustive-deps
  const spansOf = (r: Row) => {
    let s = spanCache.get(r);
    if (!s) { s = inlineSpans(leftLines[r.left] ?? '', rightLines[r.right] ?? '', granularity, ignoreCase); spanCache.set(r, s); }
    return s;
  };

  const inline = useMemo(() => {
    const rows: InlineRow[] = [];
    const hunkAt: number[] = [];
    if (!fresh || layout !== 'inline') return { rows, hunkAt };
    const src = diff!.rows;
    for (let i = 0; i < src.length;) {
      const r = src[i];
      if (r.hunk < 0) { rows.push({ kind: 'same', left: r.left, right: r.right, src: r, first: false }); i++; continue; }
      let j = i;
      while (j < src.length && src[j].hunk === r.hunk) j++;
      hunkAt[r.hunk] = rows.length;
      const at = rows.length;
      for (let k = i; k < j; k++) if (src[k].left >= 0) rows.push({ kind: 'del', left: src[k].left, right: -1, src: src[k], first: false });
      for (let k = i; k < j; k++) if (src[k].right >= 0) rows.push({ kind: 'add', left: -1, right: src[k].right, src: src[k], first: false });
      rows[at].first = true;
      i = j;
    }
    return { rows, hunkAt };
  }, [diff, fresh, layout]);
  const summary = useMemo(() => (fresh && layout === 'summary' ? summarize(diff!, leftLines, rightLines) : null), [diff, fresh, layout, leftLines, rightLines]);

  const width = useMemo(() => {
    let max = 0;
    for (const l of leftLines) if (l.length > max) max = l.length;
    for (const l of rightLines) if (l.length > max) max = l.length;
    return Math.min(max + 2, 4000);
  }, [leftLines, rightLines]);

  const shownLanguage = json ? 'json' : language;
  const showRows = layout === 'side' || layout === 'inline';
  const leftColours = useColours(prepared.left, shownLanguage, showRows && fresh);
  const rightColours = useColours(prepared.right, shownLanguage, showRows && fresh);
  const moves = useMemo(() => (moved && fresh ? findMoves(diff!, leftLines, rightLines, { whitespace, ignoreCase }) : NO_MOVES), [moved, fresh, diff, leftLines, rightLines, whitespace, ignoreCase]);
  /** The text of one line with syntax colours and, for a changed line, the changed words marked. */
  const cell = (side: 'l' | 'r', i: number, spans?: Span[] | null) => {
    if (i < 0) return '';
    const line = (side === 'l' ? leftLines[i] : rightLines[i]) ?? '';
    const segs = (side === 'l' ? leftColours : rightColours)?.[i];
    if (!segs && !spans) return line;
    return paintLine(line, segs, spans).map((p, n) => <span key={n} className={cn(p.cls, p.changed && 'rounded-[2px]', p.changed && (side === 'l' ? 'bg-danger/30' : 'bg-ok/30'))}>{p.text}</span>);
  };
  const movedTitle = (side: 'l' | 'r', i: number) => {
    const id = (side === 'l' ? moves.left : moves.right).get(i);
    if (id === undefined) return undefined;
    const m = moves.list[id];
    return side === 'l' ? `Moved to line ${m.rightStart + 1 + (i - m.leftStart)} of the changed text` : `Moved from line ${m.leftStart + 1 + (i - m.rightStart)} of the original`;
  };
  const patchText = useCallback(async () => {
    const name = `file.${EXT[shownLanguage] ?? 'txt'}`;
    return plain || !diff ? unifiedPatch(prepared.left, prepared.right, `a/${name}`, `b/${name}`) : patchFromDiff(diff, leftLines, rightLines, `a/${name}`, `b/${name}`);
  }, [plain, diff, prepared, leftLines, rightLines, shownLanguage]);
  const patch = async (how: 'copy' | 'save') => {
    const text = await patchText();
    if (how === 'copy') copyText(text, 'Patch copied'); else downloadText(text, 'changes.patch', 'text/x-diff');
  };
  const merge = (h: Hunk, dir: 'toRight' | 'toLeft') => {
    const lines = applyHunk(leftLines, rightLines, h, dir);
    const target = dir === 'toRight' ? prepared.right : prepared.left, source = dir === 'toRight' ? prepared.left : prepared.right;
    const text = lines.join('\n') + (lines.length && (target ? target.endsWith('\n') : source.endsWith('\n')) ? '\n' : '');
    if (dir === 'toRight') { setRight(text); if (json) setLeft(prepared.left); } else { setLeft(text); if (json) setRight(prepared.right); }
  };
  const go = (step: 1 | -1) => {
    if (!fresh || !diff!.hunks.length) return;
    const n = diff!.hunks.length, next = ((current < 0 ? (step > 0 ? -1 : 0) : current) + step + n) % n;
    setCurrent(next);
    setJump({ index: layout === 'inline' ? inline.hunkAt[next] ?? 0 : diff!.hunks[next].row, n: Date.now() });
  };
  useEffect(() => { setCurrent(-1); }, [diff]);
  const sample = () => { const [l, r] = json ? JSON_SAMPLE : language === 'markdown' ? MD_SAMPLE : TEXT_SAMPLE; setLeft(l); setRight(r); };
  const canPatch = !prepared.error && !!stats && !stats.identical;

  const sideRow = (i: number) => {
    const r = diff!.rows[i];
    const h = r.hunk >= 0 ? diff!.hunks[r.hunk] : null;
    const firstOfHunk = !!h && h.row === i;
    const sp = r.kind === 'mod' ? spansOf(r) : null;
    const lMoved = movedTitle('l', r.left), rMoved = movedTitle('r', r.right);
    const lTone = lMoved ? 'bg-info/15' : r.kind === 'del' || r.kind === 'mod' ? 'bg-danger/10' : r.left < 0 ? 'bg-raised/50' : '';
    const rTone = rMoved ? 'bg-info/15' : r.kind === 'add' || r.kind === 'mod' ? 'bg-ok/10' : r.right < 0 ? 'bg-raised/50' : '';
    return (
      <div key={i} className={cn('grid', h && r.hunk === current && 'shadow-[inset_2px_0_0_rgb(var(--accent))]')} style={{ gridTemplateColumns: '48px 1fr 40px 48px 1fr', height: ROW }}>
        <span className={cn(num, lTone)}>{r.left >= 0 ? r.left + 1 : ''}</span>
        <span title={lMoved} data-moved={lMoved ? 'out' : undefined} className={cn('overflow-hidden whitespace-pre px-2 text-fg', lTone)}>{cell('l', r.left, lMoved ? null : sp?.left)}</span>
        <span className="flex items-center justify-center border-x border-line bg-panel">{firstOfHunk && <MergeButtons hunk={h!} onMerge={merge} />}</span>
        <span className={cn(num, rTone)}>{r.right >= 0 ? r.right + 1 : ''}</span>
        <span title={rMoved} data-moved={rMoved ? 'in' : undefined} className={cn('overflow-hidden whitespace-pre px-2 text-fg', rTone)}>{cell('r', r.right, rMoved ? null : sp?.right)}</span>
      </div>
    );
  };
  const inlineRow = (i: number) => {
    const r = inline.rows[i];
    if (!r) return null;
    const mv = r.kind === 'del' ? movedTitle('l', r.left) : r.kind === 'add' ? movedTitle('r', r.right) : undefined;
    const tone = mv ? 'bg-info/15' : r.kind === 'del' ? 'bg-danger/10' : r.kind === 'add' ? 'bg-ok/10' : '';
    const sp = r.src.kind === 'mod' && !mv ? spansOf(r.src) : null;
    return (
      <div key={i} className={cn('grid', r.src.hunk >= 0 && r.src.hunk === current && 'shadow-[inset_2px_0_0_rgb(var(--accent))]')} style={{ gridTemplateColumns: '48px 48px 40px 20px 1fr', height: ROW }}>
        <span className={cn(num, tone)}>{r.left >= 0 ? r.left + 1 : ''}</span>
        <span className={cn(num, tone)}>{r.right >= 0 ? r.right + 1 : ''}</span>
        <span className="flex items-center justify-center border-r border-line bg-panel">{r.first && <MergeButtons hunk={diff!.hunks[r.src.hunk]} onMerge={merge} />}</span>
        <span className={cn('select-none text-center', tone, mv ? 'text-info' : r.kind === 'del' ? 'text-danger' : 'text-ok')}>{mv ? (r.kind === 'del' ? '↓' : '↑') : r.kind === 'del' ? '-' : r.kind === 'add' ? '+' : ''}</span>
        <span title={mv} data-moved={mv ? (r.kind === 'del' ? 'out' : 'in') : undefined} className={cn('overflow-hidden whitespace-pre pr-2 text-fg', tone)}>
          {r.kind === 'del' ? cell('l', r.left, sp?.left) : r.kind === 'add' ? cell('r', r.right, sp?.right) : cell(r.left >= 0 ? 'l' : 'r', r.left >= 0 ? r.left : r.right)}
        </span>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
        <Segmented value={layout} onChange={setLayout} items={[{ value: 'side', label: 'Side by side' }, { value: 'inline', label: 'Inline' }, { value: 'summary', label: 'Summary' }, { value: 'merge', label: '3-way merge' }]} />
        <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-muted" title="Colours the code in the editors, the comparison and the merge result for this language">Language<Select value={shownLanguage} onChange={setLanguage} choices={LANGUAGES} className="w-28" /></label>
        {layout !== 'merge' && <>
        <Select value={granularity} onChange={(v) => setGranularity(v as Granularity)} className="w-36" choices={[{ value: 'word', label: 'Highlight words' }, { value: 'char', label: 'Highlight characters' }, { value: 'line', label: 'Whole lines only' }]} />
        <Select value={whitespace} onChange={(v) => setWhitespace(v as Whitespace)} className="w-48" choices={WHITESPACE} />
        <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-muted"><Switch checked={ignoreCase} onChange={setIgnoreCase} />Ignore case</label>
        <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-muted"><Switch checked={ignoreBlank} onChange={setIgnoreBlank} />Ignore blank lines</label>
        <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-muted" title="Parses both sides, sorts keys and re-indents them, so key order and formatting are not reported as changes.">
          <Switch checked={json} onChange={setJson} />JSON-aware
        </label>
        <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-muted" title="Marks in blue a block that was removed in one place and added unchanged in another, instead of showing it as a deletion and an addition.">
          <Switch checked={moved} onChange={setMoved} />Moved lines
        </label>
        </>}
        {layout !== 'merge' && <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
          {busy && <Badge>Comparing</Badge>}
          {moved && moves.list.length > 0 && <Badge tone="info">{moves.list.length} moved {moves.list.length === 1 ? 'block' : 'blocks'}</Badge>}
          {stats && !prepared.error && (stats.identical
            ? <Badge tone="accent">{prepared.left === prepared.right ? 'Identical' : 'No differences with these options'}</Badge>
            : <span className="flex items-center gap-2 whitespace-nowrap font-mono text-xs"><span className="text-ok">+{stats.added.toLocaleString('en-US')}</span><span className="text-danger">-{stats.removed.toLocaleString('en-US')}</span><span className="font-sans text-2xs text-fg-subtle">lines, {Math.round(stats.similarity * 100)}% alike</span></span>)}
          <IconButton label="Previous change" icon="ChevronUp" disabled={!canPatch || layout === 'summary'} onClick={() => go(-1)} />
          <IconButton label="Next change" icon="ChevronDown" disabled={!canPatch || layout === 'summary'} onClick={() => go(1)} />
          <Button variant="ghost" onClick={() => { setLeft(right); setRight(left); }} disabled={empty}><Icon name="ArrowLeftRight" size={13} />Swap</Button>
          <Button variant="ghost" onClick={sample}><Icon name="FlaskConical" size={13} />Sample</Button>
          <Button variant="ghost" onClick={() => { setLeft(''); setRight(''); }} disabled={empty}><Icon name="Eraser" size={13} />Clear</Button>
          <IconButton label="Copy as a unified patch" icon="Copy" disabled={!canPatch} onClick={() => patch('copy')} />
          <IconButton label="Download .patch" icon="Download" disabled={!canPatch} onClick={() => patch('save')} />
        </div>}
      </div>

      {layout === 'merge' ? <div className="min-h-0 flex-1"><Suspense fallback={null}><Merge3Pane language={shownLanguage} /></Suspense></div> : <div className="min-h-0 flex-1">
        <PanelGroup direction="vertical" autoSaveId="devvy-diff-v">
          <Panel defaultSize={38} minSize={12}>
            <PanelGroup direction="horizontal" autoSaveId="devvy-diff-h">
              <Panel defaultSize={50} minSize={15}><Side title="Original" value={left} onChange={setLeft} language={shownLanguage} /></Panel>
              <Handle />
              <Panel defaultSize={50} minSize={15}><Side title="Changed" value={right} onChange={setRight} language={shownLanguage} /></Panel>
            </PanelGroup>
          </Panel>
          <Handle vertical />
          <Panel defaultSize={62} minSize={15}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Differences">
                <span className="truncate text-2xs text-fg-subtle">
                  {json && !prepared.error && !empty ? 'Compared after sorting keys and re-indenting both sides. ' : ''}
                  {stats && !stats.identical ? `${diff!.hunks.length.toLocaleString('en-US')} ${diff!.hunks.length === 1 ? 'change' : 'changes'}${current >= 0 ? `, at ${current + 1}` : ''}. The arrows on a change copy that block to the other side.` : ''}
                </span>
              </PaneHead>
              <div className="min-h-0 flex-1">
                {empty ? <Empty icon="GitCompare" title="Add text to both sides" hint="Differences appear here as you type." />
                  : prepared.error ? (
                    <div className="p-3">
                      <div className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3">
                        <Icon name="OctagonX" size={15} className="mt-0.5 shrink-0 text-danger" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-danger">{prepared.error.side} is not valid JSON</div>
                          <pre className="m-0 mt-1 whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">{prepared.error.message}</pre>
                          <Button className="mt-2" onClick={() => setJson(false)}>Compare as plain text instead</Button>
                        </div>
                      </div>
                    </div>
                  ) : error ? <Empty icon="OctagonX" title="Could not compare" hint={error} />
                  : !fresh ? <Empty icon="GitCompare" title="Comparing" hint="Large texts are compared in the background." />
                  : layout === 'summary' && summary ? (
                    <div className="flex h-full min-h-0 flex-col" data-testid="diff-summary">
                      <div className="flex shrink-0 flex-wrap gap-x-5 gap-y-1 border-b border-line px-3 py-1.5 text-xs text-fg-muted">
                        <span><b className="font-mono text-danger">{(stats!.removed - stats!.modified).toLocaleString('en-US')}</b> lines removed</span>
                        <span><b className="font-mono text-warn">{stats!.modified.toLocaleString('en-US')}</b> lines changed</span>
                        <span><b className="font-mono text-ok">{(stats!.added - stats!.modified).toLocaleString('en-US')}</b> lines added</span>
                        <span><b className="font-mono text-fg">{stats!.unchanged.toLocaleString('en-US')}</b> unchanged</span>
                        <span><b className="font-mono text-fg">{Math.round(stats!.similarity * 100)}%</b> alike</span>
                      </div>
                      <div className="min-h-0 flex-1">
                        <PanelGroup direction="horizontal" autoSaveId="devvy-diff-summary">
                          <Panel defaultSize={30} minSize={12}>
                            <SummaryList title="Removed" tone="text-danger" count={stats!.removed - stats!.modified} shown={summary.removed.length} text={summary.removed.map((r) => r.text).join('\n')}>
                              {summary.removed.map((r) => <div key={r.line} className="flex gap-2 bg-danger/[0.06] px-2 py-px"><span className="w-10 shrink-0 select-none text-right text-2xs text-fg-subtle">{r.line}</span><span className="whitespace-pre-wrap break-all text-fg">{r.text}</span></div>)}
                            </SummaryList>
                          </Panel>
                          <Handle />
                          <Panel defaultSize={40} minSize={12}>
                            <SummaryList title="Changed" tone="text-warn" count={stats!.modified} shown={summary.changed.length} text={summary.changed.map((r) => `- ${r.before}\n+ ${r.after}`).join('\n')}>
                              {summary.changed.map((r) => {
                                const sp = inlineSpans(r.before, r.after, granularity, ignoreCase);
                                return (
                                  <div key={r.left} className="border-b border-line px-2 py-0.5">
                                    <div className="flex gap-2 bg-danger/[0.06]"><span className="w-10 shrink-0 select-none text-right text-2xs text-fg-subtle">{r.left}</span><span className="whitespace-pre-wrap break-all text-fg"><Spans spans={sp.left} tone="del" /></span></div>
                                    <div className="flex gap-2 bg-ok/[0.06]"><span className="w-10 shrink-0 select-none text-right text-2xs text-fg-subtle">{r.right}</span><span className="whitespace-pre-wrap break-all text-fg"><Spans spans={sp.right} tone="add" /></span></div>
                                  </div>
                                );
                              })}
                            </SummaryList>
                          </Panel>
                          <Handle />
                          <Panel defaultSize={30} minSize={12}>
                            <SummaryList title="Added" tone="text-ok" count={stats!.added - stats!.modified} shown={summary.added.length} text={summary.added.map((r) => r.text).join('\n')}>
                              {summary.added.map((r) => <div key={r.line} className="flex gap-2 bg-ok/[0.06] px-2 py-px"><span className="w-10 shrink-0 select-none text-right text-2xs text-fg-subtle">{r.line}</span><span className="whitespace-pre-wrap break-all text-fg">{r.text}</span></div>)}
                            </SummaryList>
                          </Panel>
                        </PanelGroup>
                      </div>
                    </div>
                  ) : layout === 'inline'
                    ? <VirtualRows data-testid="diff" data-side="false" count={inline.rows.length} width={`calc(${width}ch + 172px)`} jump={jump}>{inlineRow}</VirtualRows>
                    : <VirtualRows data-testid="diff" data-side="true" count={diff!.rows.length} width={`calc(${width * 2}ch + 168px)`} jump={jump}>{sideRow}</VirtualRows>}
              </div>
            </div>
          </Panel>
        </PanelGroup>
      </div>}
    </div>
  );
}
