/** The Workflows screen: saved workflows and templates, the canvas editor, step inspector and runs. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import * as Popover from '@radix-ui/react-popover';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { activeVars, useStore } from '~/state/store';
import { Badge, Button, Empty, Icon, IconButton, Switch, TextInput } from '~/components/ui';
import { Handle } from '~/workbench/Workbench';
import { cn, downloadText } from '~/lib/util';
import { can, useLicence } from '~/platform/license';
import { downstream, runWorkflow, stepPorts, validate, type RunResult, type StepState } from '../engine';
import { exportFileName, exportWorkflows, importWorkflows } from '../format';
import { appCatalog, appHost } from '../host';
import { newWorkflow, uid, type Graph, type Workflow } from '../model';
import { autoLayout, connect, copySelection, duplicateWorkflow, graphAt, makeStep, paste, removeSteps, renameStep, withGraph, type Clip } from '../ops';
import { availableFields, toRecord } from '../runlog';
import { listVersions, saveRun, type RunRecord, type VersionRecord } from '../storage';
import { useWorkflows } from '../store';
import { fromTemplate, TEMPLATES } from '../templates';
import { BLOCKS, STARTERS } from '../guide';
import { GROUPS } from '../steps';
import { AddStep, type PickedStep } from './AddStep';
import { Canvas, type Selection } from './Canvas';
import { Inspector } from './Inspector';
import { RunForm, RunPanel, type PanelTab } from './RunPanel';
import { SchedulePanel } from './SchedulePanel';
import { askConfirm } from '~/components/ask';
import { useHostFullScreen } from '~/platform/host';

const LAST = 'devvy:workflows:last';
/** Below this width (px) the workflow list is hidden by default. */
const NARROW = 900;
let clipboard: Clip | null = null;

export default function WorkflowsView({ tabId, fullscreen = false }: ToolViewProps) {
  const { list, loaded, load, upsert, remove, openRequest } = useWorkflows();
  const [currentId, setCurrentId] = useState<string | null>(() => { try { return localStorage.getItem(LAST); } catch { return null; } });
  const [listOpen, setListOpen] = useState(true);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (openRequest) setCurrentId(openRequest.id); }, [openRequest]);
  useEffect(() => { try { if (currentId) localStorage.setItem(LAST, currentId); } catch { /* ignore */ } }, [currentId]);
  const wf = list.find((w) => w.id === currentId) ?? null;
  // In a narrow tab the list would leave the canvas no room: it starts hidden there, and opening a
  // workflow hides it again ("Show workflows" brings it back).
  const root = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setNarrow(el.clientWidth > 0 && el.clientWidth < NARROW));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (narrow) setListOpen(false); }, [narrow, currentId]);

  const create = (w: Workflow) => { upsert(w, { version: true, now: true }); setCurrentId(w.id); };
  const importRef = useRef<HTMLInputElement>(null);
  const onImport = async (file: File) => {
    try {
      const wfs = importWorkflows(await file.text());
      wfs.forEach((w) => upsert(w, { version: true, now: true }));
      setCurrentId(wfs[0].id);
      toast.success(`Imported ${wfs.length} workflow${wfs.length === 1 ? '' : 's'}. Review the steps before running; secret variables are off.`);
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div ref={root} className="flex h-full min-h-0">
      <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = ''; }} />
      {listOpen && (
        <WorkflowList list={list} currentId={currentId} onOpen={setCurrentId} onCreate={create}
          onImport={() => importRef.current?.click()} onClose={() => setListOpen(false)}
          onDelete={async (w) => { if (!(await askConfirm({ title: `Delete "${w.name}" and its run history?`, body: 'This cannot be undone. Export it first if you may want it back.', confirmLabel: 'Delete', danger: true }))) return; await remove(w.id); if (w.id === currentId) setCurrentId(null); }}
          onDuplicate={(w) => create(duplicateWorkflow(w))}
          onExport={(w) => downloadText(exportWorkflows([w], appCatalog), exportFileName([w]), 'application/json')} />
      )}
      <div className="relative min-w-0 flex-1">
        {wf ? (
          <ReactFlowProvider>
            <Editor key={wf.id} wf={wf} tabId={tabId} fullscreen={fullscreen} listOpen={listOpen} onShowList={() => setListOpen(true)} />
          </ReactFlowProvider>
        ) : (
          <Start loaded={loaded} onCreate={create} onImport={() => importRef.current?.click()} onShowList={listOpen ? undefined : () => setListOpen(true)} />
        )}
      </div>
    </div>
  );
}

function WorkflowList({ list, currentId, onOpen, onCreate, onImport, onClose, onDelete, onDuplicate, onExport }: {
  list: Workflow[]; currentId: string | null; onOpen(id: string): void; onCreate(w: Workflow): void; onImport(): void; onClose(): void;
  onDelete(w: Workflow): void; onDuplicate(w: Workflow): void; onExport(w: Workflow): void;
}) {
  const [q, setQ] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);
  const shown = list.filter((w) => !q || `${w.name} ${w.description ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <aside className="flex w-[230px] shrink-0 flex-col border-r border-line bg-panel" aria-label="Workflows">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line pl-3 pr-1">
        <span className="eyebrow flex-1">Workflows</span>
        <IconButton label="New workflow" icon="Plus" onClick={() => onCreate(newWorkflow())} />
        <IconButton label="Import a workflow file" icon="Upload" onClick={onImport} />
        <IconButton label="Hide list" icon="PanelLeftClose" onClick={onClose} />
      </div>
      <div className="p-2"><TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" aria-label="Filter workflows" /></div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 scroll-thin">
        {shown.map((w) => (
          <div key={w.id} className={cn('group mb-0.5 flex items-center rounded-md pr-1 text-xs', w.id === currentId ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}>
            <button type="button" onClick={() => onOpen(w.id)} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 text-left">
              <Icon name="Workflow" size={13} className="shrink-0 text-fg-subtle" />
              <span className="truncate">{w.name}</span>
              {w.needsReview && <Icon name="ShieldAlert" size={12} className="shrink-0 text-warn" aria-label="Needs review" />}
            </button>
            <div className="hidden items-center group-hover:flex">
              <IconButton label="Duplicate" icon="Copy" size={12} onClick={() => onDuplicate(w)} />
              <IconButton label="Export" icon="Download" size={12} onClick={() => onExport(w)} />
              <IconButton label="Delete" icon="Trash2" size={12} onClick={() => onDelete(w)} />
            </div>
          </div>
        ))}
        {!list.length && <div className="px-2 py-3 text-2xs text-fg-subtle">No workflows yet. Start from a template below or press +.</div>}
        <button type="button" onClick={() => setShowTemplates(!showTemplates)} className="mt-2 flex w-full items-center gap-1.5 px-1 py-1 text-2xs font-medium uppercase tracking-wider text-fg-subtle hover:text-fg">
          <Icon name="ChevronRight" size={12} className={cn('transition-transform', showTemplates && 'rotate-90')} />Templates ({TEMPLATES.length})
        </button>
        {showTemplates && TEMPLATES.map((t) => (
          <button key={t.id} type="button" title={t.description} onClick={() => onCreate(fromTemplate(t))} className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs text-fg-muted hover:bg-raised hover:text-fg">
            <Icon name="LayoutTemplate" size={13} className="mt-0.5 shrink-0 text-fg-subtle" /><span>{t.name}</span>
          </button>
        ))}
      </div>
    </aside>
  );
}

/**
 * The empty state (#28): what a workflow is in one sentence, three starters that run here with their
 * own sample data, one line on each kind of step, and every other template further down.
 */
function Start({ loaded, onCreate, onImport, onShowList }: { loaded: boolean; onCreate(w: Workflow): void; onImport(): void; onShowList?: () => void }) {
  const [allOpen, setAllOpen] = useState(false);
  if (!loaded) return <div className="p-6 text-xs text-fg-subtle">Loading workflows…</div>;
  const starters = STARTERS.map((s) => ({ ...s, t: TEMPLATES.find((t) => t.id === s.id)! })).filter((s) => s.t);
  const others = TEMPLATES.filter((t) => !STARTERS.some((s) => s.id === t.id));
  return (
    <div className="h-full overflow-auto p-6 scroll-thin" data-testid="workflows-start">
      <div className="mx-auto max-w-3xl">
        <h2 className="text-[15px] font-semibold text-fg">Workflows</h2>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
          A workflow is a chain of steps on a canvas. Data comes in at an input, each step changes it and passes it along an arrow to the next, and the result comes out at an output. Press <b className="text-fg">Run</b> to see every step's result, one by one.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => onCreate(newWorkflow())}><Icon name="Plus" size={13} />Empty workflow</Button>
          <Button onClick={onImport}><Icon name="Upload" size={13} />Import a file</Button>
          {onShowList && <Button variant="ghost" onClick={onShowList}><Icon name="PanelLeftOpen" size={13} />Show list</Button>}
        </div>

        <h3 className="eyebrow mt-6">Start with an example</h3>
        <p className="mt-1 text-2xs text-fg-subtle">Each one runs on this device with sample data already filled in: open it and press Run.</p>
        <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3" role="list" aria-label="Starter workflows">
          {starters.map(({ t, why }) => (
            <button key={t.id} type="button" role="listitem" onClick={() => onCreate(fromTemplate(t))}
              className="flex flex-col rounded-lg border border-line bg-panel p-3 text-left hover:border-accent/60 focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent">
              <span className="flex items-start gap-2 text-xs font-medium text-fg"><Icon name="LayoutTemplate" size={13} className="mt-0.5 shrink-0 text-accent" />{t.name}</span>
              <span className="mt-1 text-2xs leading-snug text-fg-muted">{why}</span>
              <span className="mt-2 font-mono text-[10px] leading-snug text-fg-subtle">{t.description}</span>
              <span className="mt-auto pt-2 text-2xs font-medium text-accent">Open this example →</span>
            </button>
          ))}
        </div>

        <h3 className="eyebrow mt-6">The kinds of step</h3>
        <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2" aria-label="Kinds of step">
          {GROUPS.map((g) => (
            <li key={g.id} className="flex items-start gap-2 text-xs">
              <Icon name={BLOCKS[g.id].icon} size={13} className="mt-0.5 shrink-0 text-fg-subtle" />
              <span><b className="font-medium text-fg">{g.label}</b><span className="text-fg-muted">: {BLOCKS[g.id].line}</span></span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-2xs leading-relaxed text-fg-subtle">
          Connect steps by dragging from an output dot on the right of a step to an input dot on the left of the next. When a step fails, its error shows on the step itself and in the run log.
        </p>

        <button type="button" onClick={() => setAllOpen(!allOpen)} aria-expanded={allOpen}
          className="eyebrow mt-6 flex items-center gap-1 hover:text-fg">
          <Icon name="ChevronRight" size={12} className={cn('transition-transform', allOpen && 'rotate-90')} />More templates ({others.length})
        </button>
        {allOpen && (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {others.map((t) => (
              <button key={t.id} type="button" onClick={() => onCreate(fromTemplate(t))} className="rounded-lg border border-line bg-panel p-3 text-left hover:border-accent/50">
                <div className="flex items-center gap-2 text-xs font-medium text-fg"><Icon name="LayoutTemplate" size={13} className="text-accent" />{t.name}</div>
                <div className="mt-1 text-2xs leading-snug text-fg-muted">{t.description}</div>
                {t.needs && <div className="mt-1 text-2xs text-info">{t.needs}</div>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Editor({ wf, tabId, fullscreen, listOpen, onShowList }: { wf: Workflow; tabId: string; fullscreen: boolean; listOpen: boolean; onShowList(): void }) {
  const upsert = useWorkflows((s) => s.upsert);
  const allWorkflows = useWorkflows((s) => s.list);
  const active = useStore((s) => s.activeTabId === tabId);
  const envAll = useStore(activeVars);
  const env = useMemo(() => envAll.filter((v) => wf.allowSecrets || !v.secret), [envAll, wf.allowSecrets]);
  const cat = appCatalog;
  const licence = useLicence((s) => s.status);
  const rf = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  // In a narrow tab the less used toolbar actions move into a More menu, so Run stays in view.
  const bar = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setCompact(el.clientWidth < 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [path, setPath] = useState<string[]>([]);
  const [sel, setSel] = useState<Selection>({ steps: [], notes: [] });
  const graph = graphAt(wf, path);
  const wfRef = useRef(wf);
  wfRef.current = wf;

  // ----- undo / redo -----
  const past = useRef<Workflow[]>([]);
  const future = useRef<Workflow[]>([]);
  const dragBase = useRef<Workflow | null>(null);
  const [, force] = useState(0);
  const commit = useCallback((next: Workflow, opts: { transient?: boolean; version?: boolean } = {}) => {
    if (opts.transient) { if (!dragBase.current) dragBase.current = wfRef.current; upsert(next); return; }
    past.current.push(dragBase.current ?? wfRef.current);
    if (past.current.length > 200) past.current.shift();
    dragBase.current = null;
    future.current = [];
    upsert(next, { version: opts.version });
    force((n) => n + 1);
  }, [upsert]);
  const setGraph = useCallback((g: Graph, commitIt = true) => commit(withGraph(wfRef.current, path, () => g), { transient: !commitIt }), [commit, path]);
  const undo = () => { const prev = past.current.pop(); if (!prev) return; future.current.push(wfRef.current); upsert(prev); force((n) => n + 1); };
  const redo = () => { const next = future.current.pop(); if (!next) return; past.current.push(wfRef.current); upsert(next); force((n) => n + 1); };

  // ----- validation -----
  const issues = useMemo(() => validate(graph, cat, { env: env.map((v) => v.key), can: (f) => can(licence, f) }), [graph, cat, env, licence]);

  // ----- running -----
  const [states, setStates] = useState<Record<string, StepState>>({});
  const [result, setResult] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<PanelTab>('log');
  const [historyKey, setHistoryKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [lastInputs, setLastInputs] = useState<Record<string, unknown>>({});
  const ac = useRef<AbortController | null>(null);
  const inputSteps = wf.steps.filter((s) => s.kind === 'input');

  const run = useCallback(async (inputs: Record<string, unknown>, scope: { only?: string[]; label: string } = { label: 'all' }) => {
    if (wfRef.current.needsReview) { toast.error('Review this imported workflow first: read its steps, then choose "I have reviewed it".'); return; }
    ac.current?.abort();
    const ctrl = new AbortController();
    ac.current = ctrl;
    setBusy(true); setPanel('log'); setPath([]);
    const reuse = Object.fromEntries(Object.entries(states).filter(([, s]) => s.status === 'done' && s.outputs).map(([id, s]) => [id, s.outputs!]));
    const pending: Record<string, StepState> = {};
    let frame = 0;
    const flush = () => { frame = 0; setStates((prev) => ({ ...prev, ...pending })); };
    if (!scope.only) setStates({});
    setLastInputs(inputs);
    const r = await runWorkflow(wfRef.current, {
      host: appHost(), inputs, signal: ctrl.signal, only: scope.only, reuse: scope.only ? reuse : undefined,
      onEvent: (e) => { if (e.type === 'step') { pending[e.id] = e.state; if (!frame) frame = requestAnimationFrame(flush); } },
    });
    cancelAnimationFrame(frame);
    setStates(r.steps); setResult(r); setBusy(false);
    if (ac.current === ctrl) ac.current = null;
    // Remember tool output ports discovered in this run, so they can be wired.
    const learned = Object.entries(r.learned);
    if (learned.length) {
      const cur = wfRef.current;
      const changed = learned.some(([id, ports]) => JSON.stringify(cur.steps.find((s) => s.id === id)?.learned) !== JSON.stringify(ports));
      if (changed) upsert({ ...cur, steps: cur.steps.map((s) => (r.learned[s.id] ? { ...s, learned: r.learned[s.id] } : s)) });
    }
    // Bring the step that failed into view, close enough to read the error it shows (#28).
    const failed = Object.entries(r.steps).find(([, s]) => s.status === 'failed')?.[0];
    const node = failed ? rf.getNode(failed) : undefined;
    if (node) {
      const w = node.measured?.width ?? 240, h = node.measured?.height ?? 120;
      void rf.setCenter(node.position.x + w / 2, node.position.y + h / 2, { zoom: Math.max(rf.getZoom(), 1), duration: 250 });
    }
    if (r.status === 'failed' && !Object.values(r.steps).some((s) => s.status !== 'pending')) setPanel('problems');
    else if (r.status === 'done' && Object.keys(r.outputs).length) setPanel('outputs');
    await saveRun(toRecord(r, wfRef.current, inputs, scope.label)).catch(() => undefined);
    setHistoryKey((k) => k + 1);
  }, [states, upsert, rf]);

  const startRun = () => { if (inputSteps.length) setFormOpen(true); else run({}); };
  const stop = () => ac.current?.abort();
  const runFrom = (id: string) => run(lastInputs, { only: downstream(wf, cat, id), label: `from:${id}` });
  const runOnly = (id: string) => run(lastInputs, { only: [id], label: `only:${id}` });

  // ----- editing helpers -----
  const [adding, setAdding] = useState<{ x: number; y: number } | null>(null);
  const centre = () => {
    const r = box.current?.getBoundingClientRect();
    return r ? rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 3 }) : { x: 0, y: 0 };
  };
  const addStep = (p: PickedStep, at = adding ?? centre()) => {
    const s = makeStep(graph, p.kind, { x: Math.round(at.x), y: Math.round(at.y) }, { tool: p.tool, name: p.name });
    let g: Graph = { ...graph, steps: [...graph.steps, s] };
    // Connect from the selected step's main output to the new step's first input.
    const from = sel.steps.length === 1 ? graph.steps.find((x) => x.id === sel.steps[0]) : undefined;
    if (from) {
      const outs = stepPorts(from, cat).outputs;
      const a = outs.find((x) => x.primary)?.id ?? outs[0]?.id;
      const b = stepPorts(s, cat).inputs[0]?.id;
      if (a && b) { g = connect(g, { step: from.id, port: a }, { step: s.id, port: b }); s.position = { x: from.position.x + 280, y: from.position.y }; }
    }
    setGraph(g);
    setSel({ steps: [s.id], notes: [] });
    setAdding(null);
  };
  const addNote = () => { const at = centre(); setGraph({ ...graph, notes: [...(graph.notes ?? []), { id: uid('n_'), text: '', position: { x: Math.round(at.x), y: Math.round(at.y) - 120 } }] }); };
  const doLayout = () => { setGraph(autoLayout(graph, cat)); requestAnimationFrame(() => rf.fitView({ padding: 0.15, duration: 200 })); };
  const doCopy = () => { if (sel.steps.length || sel.notes.length) { clipboard = copySelection(graph, sel.steps, sel.notes); toast.success(`Copied ${sel.steps.length} step${sel.steps.length === 1 ? '' : 's'}`); } };
  const doPaste = () => { if (!clipboard) return; const r = paste(graph, clipboard); setGraph(r.graph); setSel({ steps: r.ids, notes: [] }); };
  const doDuplicate = () => { if (!sel.steps.length) return; const r = paste(graph, copySelection(graph, sel.steps, sel.notes)); setGraph(r.graph); setSel({ steps: r.ids, notes: [] }); };
  const doDelete = (ids: string[]) => { setGraph(removeSteps(graph, ids)); setSel({ steps: [], notes: [] }); };

  // ----- keyboard -----
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e: KeyboardEvent) => {
    if (!active || !box.current || box.current.offsetParent === null) return;
    if (document.querySelector('[role="dialog"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    const t = e.target as HTMLElement;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || !!t.closest?.('.monaco-editor'));
    if (mod && k === 'enter') { e.preventDefault(); if (!busy) startRun(); return; }
    if (mod && k === 's') { e.preventDefault(); upsert(wfRef.current, { version: true, now: true }); toast.success('Saved a version'); return; }
    if (typing) return;
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((mod && k === 'z' && e.shiftKey) || (mod && k === 'y')) { e.preventDefault(); redo(); }
    else if (mod && k === 'c') { doCopy(); }
    else if (mod && k === 'v') { e.preventDefault(); doPaste(); }
    else if (mod && k === 'd') { e.preventDefault(); doDuplicate(); }
    else if (mod && k === 'a') { e.preventDefault(); setSel({ steps: graph.steps.map((s) => s.id), notes: (graph.notes ?? []).map((n) => n.id) }); }
    else if (!mod && (e.key === '/' || k === 'n')) { e.preventDefault(); setAdding(centre()); }
    else if (!mod && e.shiftKey && k === 'l') { e.preventDefault(); doLayout(); }
    else if (e.key === 'Escape') { if (sel.steps.length || sel.notes.length) setSel({ steps: [], notes: [] }); else if (path.length) setPath(path.slice(0, -1)); }
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  // Esc that only clears the selection (or leaves a loop body) must not also leave full screen: mark it
  // before the app's own Esc handler sees it (App.tsx skips an Esc whose default was prevented).
  const escUsed = useRef<(e: KeyboardEvent) => boolean>(() => false);
  escUsed.current = (e: KeyboardEvent) => {
    if (!active || !box.current || box.current.offsetParent === null || document.querySelector('[role="dialog"]')) return false;
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || !!t.closest?.('.monaco-editor'))) return false;
    return !!(sel.steps.length || sel.notes.length || path.length);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && escUsed.current(e)) e.preventDefault(); };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);
  useEffect(() => () => ac.current?.abort(), []);
  // Full screen (the app's, or the editor's in VS Code), or the list shown or hidden: fit the canvas to its new size.
  const hostFull = useHostFullScreen();
  const sized = useRef(false);
  useEffect(() => {
    if (!sized.current) { sized.current = true; return undefined; }
    const t = setTimeout(() => { void rf.fitView({ padding: 0.15, duration: 200 }); }, 120);
    return () => clearTimeout(t);
  }, [fullscreen, hostFull, listOpen, rf]);

  // ----- selected step -----
  const selected = sel.steps.length === 1 ? graph.steps.find((s) => s.id === sel.steps[0]) : undefined;
  const shownStates = path.length ? {} : states;
  const fields = useCallback((perItem?: boolean) => availableFields(graph, selected?.id ?? null, cat, env, shownStates, perItem), [graph, selected?.id, cat, env, shownStates]);
  const crumbs = path.map((id, i) => ({ id, name: graphAt(wf, path.slice(0, i)).steps.find((s) => s.id === id)?.name ?? id }));

  return (
    <div ref={box} className="flex h-full min-h-0 flex-col" data-testid="workflow-editor">
      <div ref={bar} className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1">
        {!listOpen && <IconButton label="Show workflows" icon="PanelLeftOpen" onClick={onShowList} />}
        <input value={wf.name} onChange={(e) => commit({ ...wf, name: e.target.value })} aria-label="Workflow name"
          className="h-7 min-w-[120px] max-w-[260px] flex-1 rounded-md bg-transparent px-1.5 text-[13px] font-medium text-fg hover:bg-raised focus:bg-raised focus:outline-none" />
        {crumbs.length > 0 && (
          <div className="flex items-center gap-1 text-xs text-fg-muted">
            <button type="button" className="hover:text-fg" onClick={() => setPath([])}>Workflow</button>
            {crumbs.map((c, i) => <span key={c.id} className="flex items-center gap-1"><Icon name="ChevronRight" size={12} /><button type="button" className="hover:text-fg" onClick={() => setPath(path.slice(0, i + 1))}>{c.name} body</button></span>)}
          </div>
        )}
        <div className="flex-1" />
        <IconButton label="Add a step" keys="/" icon="Plus" onClick={() => setAdding(centre())} />
        {!compact && <>
          <IconButton label="Add a note" icon="StickyNote" onClick={addNote} />
          <IconButton label="Undo" keys="⌘Z" icon="Undo2" onClick={undo} disabled={!past.current.length} />
          <IconButton label="Redo" keys="⇧⌘Z" icon="Redo2" onClick={redo} disabled={!future.current.length} />
          <IconButton label="Tidy up (auto layout)" keys="⇧L" icon="Network" onClick={doLayout} />
        </>}
        <WorkflowMenu wf={wf} onChange={(w) => commit(w)} />
        <Versions wf={wf} onRestore={(v) => { commit({ ...v.workflow, id: wf.id }, { version: true }); toast.success('Version restored. Undo to go back.'); }} />
        {compact ? <MoreMenu items={[
          { label: 'Add a note', icon: 'StickyNote', onSelect: addNote },
          { label: 'Undo', icon: 'Undo2', onSelect: undo, disabled: !past.current.length },
          { label: 'Redo', icon: 'Redo2', onSelect: redo, disabled: !future.current.length },
          { label: 'Tidy up (auto layout)', icon: 'Network', onSelect: doLayout },
          { label: 'Export as a file', icon: 'Download', onSelect: () => downloadText(exportWorkflows([wf], cat), exportFileName([wf]), 'application/json') },
          { label: 'Schedule', icon: 'CalendarClock', onSelect: () => setScheduleOpen(true), disabled: !!wf.needsReview },
        ]} /> : <>
          <IconButton label="Export as a file" icon="Download" onClick={() => downloadText(exportWorkflows([wf], cat), exportFileName([wf]), 'application/json')} />
          <Button onClick={() => setScheduleOpen(true)} disabled={!!wf.needsReview}><Icon name="CalendarClock" size={13} />Schedule</Button>
        </>}
        {busy ? <Button variant="danger" onClick={stop}><Icon name="Square" size={12} />Stop</Button>
          : <Button variant="primary" onClick={startRun} disabled={!!wf.needsReview}><Icon name="Play" size={13} />Run</Button>}
      </div>
      {wf.needsReview && (
        <div className="flex items-center gap-2 border-b border-warn/30 bg-warn/[0.08] px-3 py-1.5 text-xs text-fg-muted">
          <Icon name="ShieldAlert" size={14} className="shrink-0 text-warn" />
          <span className="flex-1">This workflow was imported. Read its steps (especially JavaScript, API requests and saved files) before running it. Secret variables are off for it until you turn them on.</span>
          <Button onClick={() => commit({ ...wf, needsReview: false })}>I have reviewed it</Button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <PanelGroup direction="vertical" autoSaveId="wf-editor-v">
          <Panel id="top" order={1} defaultSize={70} minSize={30}>
            <PanelGroup direction="horizontal" autoSaveId="wf-editor-h">
              <Panel id="canvas" order={1} defaultSize={68} minSize={30}>
                <div className="relative h-full">
                  <Canvas graph={graph} cat={cat} states={shownStates} issues={issues} selection={sel}
                    onGraph={setGraph} onSelect={setSel} onOpenBody={(id) => { setPath([...path, id]); setSel({ steps: [], notes: [] }); }}
                    onCanvasMenu={(p) => setAdding(p)} />
                  {!graph.steps.length && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="pointer-events-auto rounded-xl border border-line bg-panel/95 p-4 text-center shadow-sm">
                        <div className="text-xs font-medium text-fg">An empty canvas</div>
                        <div className="mt-1 max-w-xs text-2xs text-fg-subtle">Add a Workflow input, then tools or transforms, then a Workflow output. Drag from an output dot to an input dot to pass data.</div>
                        <Button className="mt-2" variant="primary" onClick={() => setAdding(centre())}><Icon name="Plus" size={13} />Add a step</Button>
                      </div>
                    </div>
                  )}
                </div>
              </Panel>
              <Handle />
              <Panel id="side" order={2} defaultSize={32} minSize={20}>
                <div className="h-full bg-panel">
                  {selected ? (
                    <Inspector key={selected.id} graph={graph} step={selected} cat={cat} fields={fields} last={shownStates[selected.id]} issues={issues} workflows={allWorkflows.filter((w) => w.id !== wf.id)} busy={busy || path.length > 0}
                      onChange={(s) => setGraph({ ...graph, steps: graph.steps.map((x) => (x.id === selected.id ? s : x)) })}
                      onRename={(to) => { if (graph.steps.some((s) => s.id === to)) return `Another step is already named ${to}.`; setGraph(renameStep(graph, selected.id, to)); setSel({ steps: [to], notes: [] }); return undefined; }}
                      onRunFrom={() => runFrom(selected.id)} onRunOnly={() => runOnly(selected.id)} onDelete={() => doDelete([selected.id])}
                      onDisconnect={(id) => setGraph({ ...graph, edges: graph.edges.filter((e) => e.id !== id) })}
                      onOpenBody={selected.kind === 'foreach' ? () => { setPath([...path, selected.id]); setSel({ steps: [], notes: [] }); } : undefined} />
                  ) : <Overview wf={wf} graph={graph} path={path} selectedCount={sel.steps.length} onChange={(w) => commit(w)} />}
                </div>
              </Panel>
            </PanelGroup>
          </Panel>
          <Handle vertical />
          <Panel id="bottom" order={2} defaultSize={30} minSize={10}>
            <RunPanel tab={panel} setTab={setPanel} graph={wf} states={states} result={result} issues={issues} workflowId={wf.id} historyKey={historyKey} busy={busy}
              onSelectStep={(id) => { setPath([]); setSel({ steps: [id], notes: [] }); }}
              onRerun={(r: RunRecord) => run(Object.fromEntries(Object.entries(r.inputs).filter(([, v]) => !(v && typeof v === 'object' && (v as { kind?: string }).kind === 'file-ref') && !Array.isArray(v))))}
              onShowRecord={(r) => { setStates(Object.fromEntries(Object.entries(r.steps).map(([id, s]) => [id, { ...s, status: s.status as StepState['status'] }]))); setResult({ status: r.status, error: r.error, steps: {}, outputs: r.outputs, learned: {}, issues: [], startedAt: r.startedAt, ms: r.ms }); setPanel('log'); }} />
          </Panel>
        </PanelGroup>
      </div>
      <AddStep open={!!adding} onOpenChange={(v) => { if (!v) setAdding(null); }} onPick={(p) => addStep(p)} />
      {scheduleOpen && <SchedulePanel open={scheduleOpen} onOpenChange={setScheduleOpen} wf={wf} all={allWorkflows} vars={envAll} cat={cat} />}
      <RunForm open={formOpen} onOpenChange={setFormOpen} inputs={inputSteps} values={lastInputs} onRun={(v) => { setFormOpen(false); run(v); }} />
    </div>
  );
}

function Overview({ wf, graph, path, selectedCount, onChange }: { wf: Workflow; graph: Graph; path: string[]; selectedCount: number; onChange(w: Workflow): void }) {
  const ins = graph.steps.filter((s) => s.kind === 'input');
  const outs = graph.steps.filter((s) => s.kind === 'output');
  return (
    <div className="h-full space-y-3 overflow-auto p-3 text-xs scroll-thin">
      <div className="eyebrow">{path.length ? 'Loop body' : 'This workflow'}</div>
      {selectedCount > 1 && <div className="rounded-md border border-line bg-raised p-2 text-fg-muted">{selectedCount} steps selected. ⌘C copies them, ⌘D duplicates, Delete removes.</div>}
      {path.length ? <p className="text-fg-muted">These steps run once per item. Read the current item with the Item input ({'{{inputs.item}}'}) and its position with Index. What reaches the Result output is collected, in order, into the loop's Results.</p> : (
        <label className="block space-y-1"><span className="text-2xs font-medium text-fg-muted">Description</span>
          <textarea value={wf.description ?? ''} onChange={(e) => onChange({ ...wf, description: e.target.value })} rows={3} aria-label="Description"
            className="w-full resize-y rounded-md border border-line bg-raised px-2 py-1.5 text-xs text-fg focus:border-accent/60 focus:outline-none" /></label>
      )}
      <div><div className="mb-1 text-2xs font-medium text-fg-muted">Inputs ({ins.length})</div>{ins.length ? ins.map((s) => <div key={s.id} className="font-mono text-2xs text-fg">inputs.{s.id} <span className="text-fg-subtle">{s.settings.type}</span></div>) : <div className="text-2xs text-fg-subtle">None. Add a Workflow input step to ask for a value when the workflow runs.</div>}</div>
      <div><div className="mb-1 text-2xs font-medium text-fg-muted">Outputs ({outs.length})</div>{outs.length ? outs.map((s) => <div key={s.id} className="font-mono text-2xs text-fg">{s.id} <span className="text-fg-subtle">{s.settings.save !== 'none' ? s.settings.save : ''}</span></div>) : <div className="text-2xs text-fg-subtle">None. Add a Workflow output step to see results after a run.</div>}</div>
      <div className="rounded-md border border-line p-2 text-2xs leading-relaxed text-fg-subtle">
        Select a step to change it. Right-click the canvas or press / to add a step. Drag from an output dot (right) to an input dot (left) to pass data. Shift-drag or ⌘-click to select several.
      </div>
    </div>
  );
}

const menuItemCls = 'flex h-7 cursor-default select-none items-center gap-2 rounded-md px-2 text-xs text-fg outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-40';

/** The toolbar's less used actions, for a narrow tab. */
function MoreMenu({ items }: { items: { label: string; icon: string; onSelect(): void; disabled?: boolean }[] }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild><IconButton label="More actions" icon="Ellipsis" /></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} className="z-[90] min-w-[180px] rounded-lg bg-raised p-1 shadow-pop">
          {items.map((it) => <Menu.Item key={it.label} disabled={it.disabled} onSelect={it.onSelect} className={menuItemCls}><Icon name={it.icon} size={13} />{it.label}</Menu.Item>)}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function WorkflowMenu({ wf, onChange }: { wf: Workflow; onChange(w: Workflow): void }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild><IconButton label="Workflow settings" icon="SlidersHorizontal" /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="z-[80] w-[300px] space-y-3 rounded-xl bg-raised p-3 text-xs shadow-pop">
          <label className="block space-y-1"><span className="text-2xs font-medium text-fg-muted">Steps at the same time</span>
            <TextInput type="number" min={1} max={16} value={wf.concurrency ?? 4} onChange={(e) => onChange({ ...wf, concurrency: Math.max(1, Math.min(16, Number(e.target.value) || 1)) })} aria-label="Steps at the same time" />
            <span className="block text-2xs text-fg-subtle">Independent branches run in parallel up to this many. Use 1 to run one step at a time.</span>
          </label>
          <label className="flex items-start justify-between gap-3"><span><span className="block font-medium text-fg">Use secret variables</span><span className="block text-2xs text-fg-subtle">Lets {'{{env.NAME}}'} read variables marked secret in the active environment. Kept on this device; never exported.</span></span>
            <Switch checked={!!wf.allowSecrets} onChange={(v) => onChange({ ...wf, allowSecrets: v })} /></label>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Versions({ wf, onRestore }: { wf: Workflow; onRestore(v: VersionRecord): void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<VersionRecord[]>([]);
  useEffect(() => { if (open) listVersions(wf.id).then(setList).catch(() => setList([])); }, [open, wf.id]);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild><IconButton label="Versions" icon="History" /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="z-[80] max-h-[360px] w-[300px] overflow-auto rounded-xl bg-raised p-1 text-xs shadow-pop scroll-thin">
          <div className="px-2 py-1.5 text-2xs text-fg-subtle">A version is kept at most once a minute while you edit, and whenever you press ⌘S. The last 30 are kept.</div>
          {list.map((v) => (
            <div key={v.savedAt} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-hover">
              <span className="flex-1">{new Date(v.savedAt).toLocaleString()}</span><Badge>{v.workflow.steps.length} steps</Badge>
              <Button variant="ghost" onClick={() => { onRestore(v); setOpen(false); }}>Restore</Button>
            </div>
          ))}
          {!list.length && <Empty icon="History" title="No versions yet" />}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
