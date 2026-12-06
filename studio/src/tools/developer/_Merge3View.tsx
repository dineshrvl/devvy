import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from 'react-resizable-panels';
import { Badge, Button, Empty, Icon, IconButton } from '~/components/ui';
import { cn, copyText, downloadText } from '~/lib/util';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { merge3, mergedText, type Choice, type Region } from './_merge3';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const KEY = 'devvy:diff:merge3';
export const MERGE_SAMPLE = {
  base: 'function greet(name) {\n  console.log("Hello " + name);\n}\n\nconst retries = 3;\nconst mode = "fast";\nconst timeout = 1000;\n\ngreet("world");\n',
  mine: 'function greet(name) {\n  console.log(`Hello, ${name}!`);\n}\n\nconst retries = 5;\nconst mode = "fast";\nconst timeout = 1000;\n\ngreet("world");\n',
  theirs: 'function greet(name, greeting = "Hello") {\n  console.log(greeting + " " + name);\n}\n\nconst retries = 3;\nconst mode = "fast";\nconst timeout = 2500;\n\ngreet("world");\ngreet("team", "Welcome");\n',
};
type Texts = typeof MERGE_SAMPLE;
const load = (): Texts => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (v && typeof v.base === 'string' && typeof v.mine === 'string' && typeof v.theirs === 'string') return v; } catch { /* storage blocked */ } return MERGE_SAMPLE; };

function Source({ title, hint, value, onChange, language }: { title: string; hint: string; value: string; onChange: (v: string) => void; language: string }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title={title} right={<>
        <IconButton label={`Paste ${title.toLowerCase()} from the clipboard`} icon="ClipboardPaste" onClick={async () => { try { onChange(await navigator.clipboard.readText()); } catch { /* denied */ } }} />
        <IconButton label={`Open a file as ${title.toLowerCase()}`} icon="FolderOpen" onClick={() => file.current?.click()} />
        <input ref={file} type="file" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await f.text()); e.target.value = ''; }} />
      </>}><span className="truncate text-2xs text-fg-subtle">{hint}</span></PaneHead>
      <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()} onDrop={async (e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); onChange(await f.text()); } }}>
        <Suspense fallback={null}><CodeEditor value={value} onChange={onChange} language={language} placeholder={`${title}: paste text or drop a file`} /></Suspense>
      </div>
    </div>
  );
}

const Block = ({ label, tone, lines }: { label: string; tone: string; lines: string[] }) => (
  <div className={cn('min-w-0 flex-1 rounded border border-line', tone)}>
    <div className="border-b border-line px-2 py-0.5 text-2xs font-medium text-fg-muted">{label}</div>
    <pre className="m-0 max-h-40 overflow-auto whitespace-pre px-2 py-1 font-mono text-2xs text-fg scroll-thin">{lines.length ? lines.join('\n') : <span className="italic text-fg-subtle">(nothing: the lines were deleted)</span>}</pre>
  </div>
);
const CHOICES: { value: Choice; label: string }[] = [
  { value: 'mine', label: 'Accept mine' }, { value: 'theirs', label: 'Accept theirs' }, { value: 'mine-theirs', label: 'Both, mine first' }, { value: 'theirs-mine', label: 'Both, theirs first' }, { value: 'base', label: 'Keep base' },
];

export default function Merge3Pane({ language }: { language: string }) {
  const [texts, setTexts] = useState<Texts>(load);
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const set = (k: keyof Texts) => (v: string) => { setTexts((t) => ({ ...t, [k]: v })); setChoices({}); };
  useEffect(() => {
    const t = setTimeout(() => { try { if (texts.base.length + texts.mine.length + texts.theirs.length < 400_000) localStorage.setItem(KEY, JSON.stringify(texts)); else localStorage.removeItem(KEY); } catch { /* storage blocked */ } }, 400);
    return () => clearTimeout(t);
  }, [texts]);

  const merged = useMemo(() => {
    try { return { m: merge3(texts.base, texts.mine, texts.theirs), error: '' }; }
    catch (e) { return { m: null, error: String((e as Error)?.message ?? e) }; }
  }, [texts]);
  const result = useMemo(() => (merged.m ? mergedText(merged.m, choices, {}, [texts.mine, texts.theirs, texts.base].some((t) => t.endsWith('\n'))) : null), [merged, choices, texts]);
  const conflicts = (merged.m?.regions.filter((r) => r.kind === 'conflict') ?? []) as Extract<Region, { kind: 'conflict' }>[];
  const empty = !texts.base && !texts.mine && !texts.theirs;
  const all = (c: Choice) => setChoices(Object.fromEntries(conflicts.map((r) => [r.id, c])));
  const auto = merged.m?.auto;

  return (
    <PanelGroup direction="vertical" autoSaveId="devvy-merge3-v">
      <Panel defaultSize={38} minSize={12}>
        <PanelGroup direction="horizontal" autoSaveId="devvy-merge3-h">
          <Panel defaultSize={33} minSize={12}><Source title="Mine" hint="your version" value={texts.mine} onChange={set('mine')} language={language} /></Panel>
          <Handle />
          <Panel defaultSize={34} minSize={12}><Source title="Base" hint="the version both started from" value={texts.base} onChange={set('base')} language={language} /></Panel>
          <Handle />
          <Panel defaultSize={33} minSize={12}><Source title="Theirs" hint="the other version" value={texts.theirs} onChange={set('theirs')} language={language} /></Panel>
        </PanelGroup>
      </Panel>
      <Handle vertical />
      <Panel defaultSize={62} minSize={15}>
        <div className="flex h-full min-h-0 flex-col">
          <PaneHead title="Result" right={<>
            <Button variant="ghost" onClick={() => { setTexts(MERGE_SAMPLE); setChoices({}); }}><Icon name="FlaskConical" size={13} />Sample</Button>
            <Button variant="ghost" disabled={empty} onClick={() => { setTexts({ base: '', mine: '', theirs: '' }); setChoices({}); }}><Icon name="Eraser" size={13} />Clear</Button>
            <IconButton label="Copy the merged text" icon="Copy" disabled={!result?.text} onClick={() => copyText(result!.text, result!.unresolved ? 'Copied, with conflict markers' : 'Merged text copied')} />
            <IconButton label="Download the merged text" icon="Download" disabled={!result?.text} onClick={() => downloadText(result!.text, 'merged.txt', 'text/plain')} />
          </>}>
            {result && !empty && (result.unresolved
              ? <Badge tone="warn">{result.unresolved} of {conflicts.length} {conflicts.length === 1 ? 'conflict' : 'conflicts'} open</Badge>
              : <Badge tone="accent">{conflicts.length ? 'All conflicts resolved' : 'Merged cleanly'}</Badge>)}
            {auto && !empty && <span className="truncate text-2xs text-fg-subtle">Merged automatically: {auto.mine} from mine, {auto.theirs} from theirs, {auto.both} changed the same way on both sides.</span>}
          </PaneHead>
          {empty ? <Empty icon="GitMerge" title="Add the three versions" hint="Base is the common starting point. Mine and Theirs are two edits of it. The merged text appears here." />
            : merged.error ? <Empty icon="OctagonX" title="Could not merge" hint={merged.error} />
            : (
              <PanelGroup direction="horizontal" autoSaveId="devvy-merge3-result">
                {conflicts.length > 0 && <>
                  <Panel defaultSize={42} minSize={20}>
                    <div className="flex h-full min-h-0 flex-col">
                      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line px-3 py-1.5 text-2xs text-fg-muted">
                        <span className="mr-1">All conflicts:</span>
                        <Button variant="ghost" className="h-6 px-1.5 text-2xs" onClick={() => all('mine')}>Accept all mine</Button>
                        <Button variant="ghost" className="h-6 px-1.5 text-2xs" onClick={() => all('theirs')}>Accept all theirs</Button>
                        <Button variant="ghost" className="h-6 px-1.5 text-2xs" disabled={!Object.keys(choices).length} onClick={() => setChoices({})}>Reset</Button>
                      </div>
                      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2 scroll-thin" data-testid="conflicts">
                        {conflicts.map((c) => (
                          <div key={c.id} className={cn('rounded-lg border p-2', choices[c.id] ? 'border-line' : 'border-warn/40 bg-warn/[0.04]')} data-conflict={c.id}>
                            <div className="mb-1.5 flex items-center gap-2 text-xs">
                              <span className="font-medium text-fg">Conflict {c.id + 1}</span>
                              <span className="text-2xs text-fg-subtle">line {result?.conflictLines.get(c.id)} of the result</span>
                              {choices[c.id] && <Badge tone="accent">{CHOICES.find((x) => x.value === choices[c.id])!.label}</Badge>}
                            </div>
                            <div className="flex gap-2">
                              <Block label="Mine" tone="bg-ok/[0.05]" lines={c.mine} />
                              <Block label="Theirs" tone="bg-info/[0.05]" lines={c.theirs} />
                            </div>
                            <details className="mt-1.5"><summary className="cursor-pointer text-2xs text-fg-subtle">Base (before either change)</summary><div className="mt-1 flex"><Block label="Base" tone="bg-raised/50" lines={c.base} /></div></details>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {CHOICES.map((x) => (
                                <Button key={x.value} variant={choices[c.id] === x.value ? 'soft' : 'ghost'} aria-pressed={choices[c.id] === x.value} className="h-6 px-1.5 text-2xs"
                                  onClick={() => setChoices((cur) => { const next = { ...cur }; if (next[c.id] === x.value) delete next[c.id]; else next[c.id] = x.value; return next; })}>{x.label}</Button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </Panel>
                  <Handle />
                </>}
                <Panel defaultSize={58} minSize={20}>
                  <Suspense fallback={null}><CodeEditor value={result?.text ?? ''} language={language} readOnly /></Suspense>
                </Panel>
              </PanelGroup>
            )}
        </div>
      </Panel>
    </PanelGroup>
  );
}
