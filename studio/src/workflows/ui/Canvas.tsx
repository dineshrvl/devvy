/** The node canvas: steps, notes and arrows on @xyflow/react. The workflow model stays the source of truth. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background, BackgroundVariant, Controls, MiniMap, ReactFlow, useReactFlow, useViewportStore,
  type Connection, type Edge as FlowEdge, type Node, type NodeChangeset, type EdgeChangeset, type IsValidConnection,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { stepPorts, type Issue, type StepState } from '../engine';
import type { Graph } from '../model';
import { connect } from '../ops';
import { getKind, type Catalog } from '../steps';
import { canConvert } from '../values';
import { nodeTypes, TYPE_COLOUR, type StepNodeData, type NoteNodeData } from './nodes';

export interface Selection { steps: string[]; notes: string[] }

export function Canvas({ graph, cat, states, issues, selection, onGraph, onSelect, onOpenBody, onCanvasMenu }: {
  graph: Graph; cat: Catalog; states: Record<string, StepState>; issues: Issue[]; selection: Selection;
  /** `commit` false while dragging (no undo entry yet). */
  onGraph(g: Graph, commit?: boolean): void;
  onSelect(s: Selection): void;
  onOpenBody(stepId: string): void;
  onCanvasMenu?(pos: { x: number; y: number }): void;
}) {
  const rf = useReactFlow();
  const paneWidth = useViewportStore((s) => s.width);
  const graphRef = useRef(graph);
  graphRef.current = graph;

  const build = useCallback((prev: Node[]): Node[] => {
    const byId = new Map(prev.map((n) => [n.id, n]));
    const sel = new Set([...selection.steps, ...selection.notes.map((n) => `note:${n}`)]);
    const steps: Node[] = graph.steps.map((s) => {
      const k = getKind(s.kind);
      const ports = stepPorts(s, cat);
      const st = states[s.id];
      const hit = s.kind === 'tool' ? cat.mode(s.settings.tool) : undefined;
      const data: StepNodeData = {
        step: s, title: s.name || s.id, subtitle: `${s.id} · ${hit ? hit.mode.name : k?.label ?? s.kind}`, icon: hit?.tool.icon ?? k?.icon ?? 'Box',
        inputs: ports.inputs, outputs: ports.outputs, status: st?.status, ms: st?.ms, error: st?.error, note: st?.note,
        problems: issues.filter((i) => i.step === s.id).map((i) => ({ level: i.level, message: i.message })),
        onOpenBody: s.kind === 'foreach' ? () => onOpenBody(s.id) : undefined,
      };
      const old = byId.get(s.id);
      return { ...(old ?? {}), id: s.id, type: 'step', position: old?.dragging ? old.position : s.position, data, selected: sel.has(s.id) };
    });
    const notes: Node[] = (graph.notes ?? []).map((n) => {
      const id = `note:${n.id}`;
      const old = byId.get(id);
      const data: NoteNodeData = { text: n.text, onText: (t) => onGraph({ ...graphRef.current, notes: (graphRef.current.notes ?? []).map((x) => (x.id === n.id ? { ...x, text: t } : x)) }) };
      return { ...(old ?? {}), id, type: 'note', position: old?.dragging ? old.position : n.position, data, selected: sel.has(id), zIndex: -1 };
    });
    return [...notes, ...steps];
  }, [graph, cat, states, issues, selection, onGraph, onOpenBody]);

  const [nodes, setNodes] = useState<Node[]>(() => build([]));
  useEffect(() => { setNodes((prev) => build(prev)); }, [build]);

  const edges: FlowEdge[] = useMemo(() => graph.edges.map((e) => {
    const src = graph.steps.find((s) => s.id === e.from.step);
    const type = src ? stepPorts(src, cat).outputs.find((p) => p.id === e.from.port)?.type ?? 'any' : 'any';
    const st = states[e.from.step]?.status;
    const tgt = states[e.to.step]?.status;
    const bad = issues.some((i) => i.edge === e.id && i.level === 'error');
    return {
      id: e.id, source: e.from.step, sourceHandle: `out:${e.from.port}`, target: e.to.step, targetHandle: `in:${e.to.port}`,
      animated: tgt === 'running', style: { stroke: bad ? 'rgb(var(--danger))' : st === 'done' ? TYPE_COLOUR[type] : 'rgb(var(--line-strong))', strokeWidth: st === 'done' ? 2 : 1.5, strokeDasharray: tgt === 'skipped' ? '4 4' : undefined },
    };
  }), [graph, cat, states, issues]);

  const onNodesChange = useCallback((changes: NodeChangeset<Node>) => {
    setNodes((ns) => changes.applyTo(ns));
    let moved = false, ended = false;
    const g = graphRef.current;
    const pos = new Map<string, { x: number; y: number }>();
    const selected = new Map<string, boolean>();
    for (const c of changes) {
      if (c.type === 'position' && c.position) { pos.set(c.id, c.position); moved = true; if (!c.dragging) ended = true; }
      if (c.type === 'position' && c.dragging === false) ended = true;
      if (c.type === 'select') selected.set(c.id, c.selected);
    }
    if (moved || ended) {
      const next = {
        ...g,
        steps: g.steps.map((s) => (pos.has(s.id) ? { ...s, position: { x: Math.round(pos.get(s.id)!.x), y: Math.round(pos.get(s.id)!.y) } } : s)),
        notes: (g.notes ?? []).map((n) => (pos.has(`note:${n.id}`) ? { ...n, position: pos.get(`note:${n.id}`)! } : n)),
      };
      onGraph(next, ended);
    }
    if (selected.size) {
      const stepsSel = new Set(selection.steps), notesSel = new Set(selection.notes);
      for (const [id, on] of selected) {
        const set = id.startsWith('note:') ? notesSel : stepsSel;
        const key = id.startsWith('note:') ? id.slice(5) : id;
        if (on) set.add(key); else set.delete(key);
      }
      onSelect({ steps: [...stepsSel], notes: [...notesSel] });
    }
  }, [onGraph, onSelect, selection]);

  const onEdgesChange = useCallback((changes: EdgeChangeset<FlowEdge>) => {
    const removed = new Set<string>();
    for (const c of changes) if (c.type === 'remove') removed.add(c.id);
    if (removed.size) onGraph({ ...graphRef.current, edges: graphRef.current.edges.filter((e) => !removed.has(e.id)) });
  }, [onGraph]);

  const onNodesDelete = useCallback((deleted: Node[]) => {
    const ids = new Set(deleted.map((n) => n.id));
    const g = graphRef.current;
    onGraph({ ...g, steps: g.steps.filter((s) => !ids.has(s.id)), edges: g.edges.filter((e) => !ids.has(e.from.step) && !ids.has(e.to.step)), notes: (g.notes ?? []).filter((n) => !ids.has(`note:${n.id}`)) });
    onSelect({ steps: [], notes: [] });
  }, [onGraph, onSelect]);

  const onConnect = useCallback((c: Connection) => {
    if (!c.source || !c.target || !c.sourceHandle || !c.targetHandle) return;
    onGraph(connect(graphRef.current, { step: c.source, port: c.sourceHandle.replace(/^out:/, '') }, { step: c.target, port: c.targetHandle.replace(/^in:/, '') }));
  }, [onGraph]);

  const isValidConnection: IsValidConnection = useCallback((c) => {
    if (c.source === c.target) return false;
    const g = graphRef.current;
    const a = g.steps.find((s) => s.id === c.source), b = g.steps.find((s) => s.id === c.target);
    if (!a || !b) return false;
    const out = stepPorts(a, cat).outputs.find((p) => `out:${p.id}` === c.sourceHandle);
    const inn = stepPorts(b, cat).inputs.find((p) => `in:${p.id}` === c.targetHandle);
    return !!out && !!inn && canConvert(out.type, inn.type) !== 'no';
  }, [cat]);

  return (
    <ReactFlow
      nodes={nodes} edges={edges} nodeTypes={nodeTypes}
      onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onNodesDelete={onNodesDelete}
      onConnect={onConnect} isValidConnection={isValidConnection}
      onPaneClick={() => onSelect({ steps: [], notes: [] })}
      onPaneContextMenu={(e) => { e.preventDefault(); onCanvasMenu?.(rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })); }}
      deleteKeyCode={['Backspace', 'Delete']} multiSelectionKeyCode={['Meta', 'Control', 'Shift']} selectionOnDrag={false}
      fitView minZoom={0.2} maxZoom={2} proOptions={{ hideAttribution: true }}
      className="!bg-canvas" defaultEdgeOptions={{ type: 'default' }}>
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
      {/* A small map, and none on a narrow canvas, where it would cover the steps (and their errors). */}
      {paneWidth >= 640 && <MiniMap pannable zoomable className="!bg-panel" style={{ width: 150, height: 96 }} nodeColor={(n) => (n.type === 'note' ? 'rgb(var(--warn) / 0.4)' : 'rgb(var(--accent) / 0.5)')} />}
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
