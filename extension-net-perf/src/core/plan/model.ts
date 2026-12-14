/**
 * The Test Plan tree: nodes with a type from the catalog, a name, enabled or not, properties and children.
 * A node imported from a .jmx keeps the JMX bits Dmeter does not edit (unknown properties, the original
 * class names, or the whole element when it is not supported), so writing it back loses nothing.
 */
import { CONTAINS, defaults, TYPE, type PropValue, type Row } from './catalog';

export interface PlanNode {
  id: string;
  type: string;
  name: string;
  enabled: boolean;
  comment?: string;
  props: Record<string, PropValue>;
  children: PlanNode[];
  jmx?: {
    /** The element's tag, guiclass and testclass as read (written back the same). */
    tag?: string; guiclass?: string; testclass?: string;
    /** Properties Dmeter does not edit, as XML, written back as they were. */
    extra?: string[];
    /** Unsupported elements: the element and its hashTree, verbatim. */
    raw?: string;
    rawTree?: string;
  };
}

let seq = 0;
export const nodeId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

export function newNode(type: string, name?: string, props: Record<string, PropValue> = {}): PlanNode {
  const t = TYPE.get(type);
  if (!t) throw new Error(`Unknown element type ${type}`);
  return { id: nodeId(), type, name: name ?? t.label, enabled: true, props: { ...defaults(type), ...props }, children: [] };
}

/** A new plan: Test Plan › Thread Group › HTTP Request, with a Summary Report and View Results Tree. */
export function newPlan(name = 'Test Plan'): PlanNode {
  const plan = newNode('TestPlan', name);
  const tg = newNode('ThreadGroup', 'Users', { threads: '1', rampUp: '1', loops: '10' });
  const req = newNode('HttpRequest', 'Home page', { protocol: 'https', domain: 'example.com', path: '/' });
  req.children.push(newNode('ResponseAssertion', 'Status is 200', { field: 'Assertion.response_code', rule: 'equals', patterns: [{ value: '200' }] }));
  tg.children.push(newNode('CookieManager'), req);
  plan.children.push(tg, newNode('ViewResultsTree'), newNode('SummaryReport'), newNode('AggregateReport'));
  return plan;
}

export function walk(n: PlanNode, fn: (n: PlanNode, parents: PlanNode[]) => void | false, parents: PlanNode[] = []): void {
  if (fn(n, parents) === false) return;
  for (const c of n.children) walk(c, fn, [...parents, n]);
}

export function findNode(root: PlanNode, id: string): { node: PlanNode; parent?: PlanNode; index: number } | null {
  if (root.id === id) return { node: root, index: -1 };
  let out: { node: PlanNode; parent?: PlanNode; index: number } | null = null;
  walk(root, (n) => { if (out) return false; const i = n.children.findIndex((c) => c.id === id); if (i >= 0) out = { node: n.children[i], parent: n, index: i }; });
  return out;
}

export function cloneNode(n: PlanNode, freshIds = true): PlanNode {
  const c: PlanNode = JSON.parse(JSON.stringify(n));
  if (freshIds) walk(c, (x) => { x.id = nodeId(); });
  return c;
}

export const categoryOf = (n: PlanNode) => TYPE.get(n.type)?.category ?? 'unsupported';

/** Whether `child` may go under `parent` (JMeter's rules). */
export function allowedUnder(parent: PlanNode, child: PlanNode): boolean {
  return CONTAINS[categoryOf(parent)].includes(categoryOf(child));
}

/** Move a node under a new parent at an index (drag and drop). False when the move is not allowed. */
export function moveNode(root: PlanNode, id: string, parentId: string, index: number): boolean {
  const from = findNode(root, id), to = findNode(root, parentId);
  if (!from?.parent || !to) return false;
  let inside = false;
  walk(from.node, (x) => { if (x.id === parentId) inside = true; });
  if (inside || !allowedUnder(to.node, from.node)) return false;
  from.parent.children.splice(from.index, 1);
  const i = from.parent === to.node && from.index < index ? index - 1 : index;
  to.node.children.splice(Math.max(0, Math.min(to.node.children.length, i)), 0, from.node);
  return true;
}

/** Fill in properties a node is missing (a plan read from an older file or from the page). */
export function normalizePlan(raw: unknown): PlanNode {
  const fix = (n: Partial<PlanNode>): PlanNode => {
    const type = typeof n.type === 'string' && TYPE.has(n.type) ? n.type : 'Unsupported';
    return {
      id: typeof n.id === 'string' && n.id ? n.id : nodeId(), type, name: typeof n.name === 'string' ? n.name : TYPE.get(type)!.label, enabled: n.enabled !== false,
      ...(n.comment ? { comment: String(n.comment) } : {}),
      props: { ...defaults(type), ...(n.props && typeof n.props === 'object' ? n.props : {}) },
      children: Array.isArray(n.children) ? n.children.map(fix) : [],
      ...(n.jmx ? { jmx: n.jmx } : {}),
    };
  };
  const p = fix((raw ?? {}) as Partial<PlanNode>);
  if (p.type !== 'TestPlan') { const root = newNode('TestPlan'); root.children.push(p); return root; }
  return p;
}

export const str = (v: PropValue | undefined) => (typeof v === 'string' ? v : typeof v === 'boolean' ? String(v) : '');
export const rows = (v: PropValue | undefined): Row[] => (Array.isArray(v) ? v : []);
export const bool = (v: PropValue | undefined) => v === true || v === 'true';

/** Everything that is enabled, with disabled subtrees left out. */
export function enabledChildren(n: PlanNode): PlanNode[] { return n.children.filter((c) => c.enabled && c.type !== 'Unsupported'); }

/** A one-line summary of a node, for the tree. */
export function describe(n: PlanNode): string {
  const p = n.props;
  switch (n.type) {
    case 'ThreadGroup': case 'SetupThreadGroup': case 'PostThreadGroup': return `${str(p.threads)} users · ramp ${str(p.rampUp)} s · ${p.scheduler === true && str(p.duration) ? `${str(p.duration)} s` : `${str(p.loops) === '-1' ? '∞' : str(p.loops)} loops`}${str(p.executor) !== 'auto' && p.executor ? ` · ${str(p.executor)}` : ''}`;
    case 'OpenModelThreadGroup': return str(p.schedule);
    case 'HttpRequest': return `${str(p.method)} ${str(p.protocol) ? `${str(p.protocol)}://` : ''}${str(p.domain)}${str(p.port) ? `:${str(p.port)}` : ''}${str(p.path)}`;
    case 'GraphQLRequest': return `${str(p.domain)}${str(p.path)}${str(p.operationName) ? ` · ${str(p.operationName)}` : ''}`;
    case 'SoapRequest': case 'WebSocketRequest': return str(p.url);
    case 'GrpcRequest': return `${str(p.host)}:${str(p.port)} ${str(p.method)}`;
    case 'LoopController': return `× ${str(p.loops)}`;
    case 'IfController': case 'WhileController': return str(p.condition);
    case 'ThroughputController': return str(p.style) === '0' ? `${str(p.max)} executions` : `${str(p.percent)} %`;
    case 'CsvDataSet': return `${str(p.filename)} → ${str(p.variableNames)}`;
    case 'ConstantTimer': return `${str(p.delay)} ms`;
    case 'UniformRandomTimer': case 'GaussianRandomTimer': case 'PoissonRandomTimer': return `${str(p.delay)} ms + ${str(p.range)} ms`;
    case 'ConstantThroughputTimer': return `${str(p.throughput)}/min`;
    case 'JsonExtractor': return `${str(p.names)} ← ${str(p.paths)}`;
    case 'RegexExtractor': case 'XPathExtractor': case 'BoundaryExtractor': return `${str(p.refname)}`;
    case 'ResponseAssertion': return `${str(p.rule)} ${rows(p.patterns).map((r) => str(r.value as string)).join(', ')}`;
    case 'DurationAssertion': return `≤ ${str(p.duration)} ms`;
    case 'Unsupported': return n.jmx?.testclass ?? n.jmx?.tag ?? '';
    default: return '';
  }
}
