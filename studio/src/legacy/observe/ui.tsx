/** Pieces shared by the screens that read a connection from Connections. */
import { useMemo, type ReactNode } from 'react';
import { Badge, ConnectionsButton, MissingVars, NotConnected, Select } from '@/kit';
import { resolveConnection, useConnections } from '@/lib/connections';
import { explain } from './transport';

export interface Conn { id: string; name: string; apiUrl?: string; token?: string; wsUrl?: string; [k: string]: any }

/** The saved connections of one category and the selected one, with {{variables}} resolved at call time. */
export function useConnection(key: string, selectedId: string | undefined) {
  const [raw] = useConnections<Conn[]>(key, []);
  const list = useMemo(() => (Array.isArray(raw) ? raw.filter((c) => c && typeof c === 'object') : []), [raw]);
  const selected = list.find((c) => String(c.id) === String(selectedId)) ?? list[0] ?? null;
  /** Read at call time so edits to variables and to the connection apply to the next request. */
  const resolved = () => (selected ? resolveConnection(selected) : { value: null as Conn | null, missing: [] as string[] });
  const missing = selected ? resolveConnection(selected).missing : [];
  return { list, selected, resolved, missing };
}

export function ConnectionSelect({ list, value, onChange }: { list: Conn[]; value: string; onChange: (id: string) => void }) {
  if (list.length <= 1) return <span className="truncate text-xs text-fg-muted">{list[0]?.name || list[0]?.apiUrl || ''}</span>;
  return <Select className="w-44" value={value} onChange={onChange} choices={list.map((c) => ({ value: String(c.id), label: c.name || c.apiUrl || String(c.id) }))} />;
}

/** Shown when the category has no saved connection. */
export function NotConfigured({ service, category, fields, children, icon }: { service: string; category: string; fields: ReactNode[]; children?: ReactNode; icon?: string }) {
  return (
    <NotConnected icon={icon ?? 'PlugZap'} title={`No ${service} connection is set up`} action={<ConnectionsButton />}
      steps={[<>Open Connections and choose <b className="font-medium text-fg">{category}</b>.</>, ...fields, 'Come back to this tab: the connection appears here at once.']}>
      {children}
    </NotConnected>
  );
}

/** Shown when the endpoint did not answer or answered with an error. */
export function EndpointProblem({ error, service, onRetry, retrying }: { error: unknown; service: string; onRetry?: () => void; retrying?: boolean }) {
  const x = explain(error, service);
  return <NotConnected icon="Unplug" title={x.title} steps={x.steps} detail={x.detail} onRetry={onRetry} retrying={retrying} action={<ConnectionsButton label="Connections" />} />;
}

export function ViaBadge({ via }: { via?: 'backend' | 'browser' | null }) {
  if (!via) return null;
  return <Badge tone={via === 'backend' ? 'muted' : 'warn'}>{via === 'backend' ? 'via local proxy' : 'direct from browser'}</Badge>;
}

export function MissingConnVars({ names }: { names: string[] }) {
  return names.length ? <div className="border-b border-line bg-panel px-3 py-1.5"><MissingVars names={names} /></div> : null;
}

/** Tab data with a merge-patch setter: `{ ...t.data, ...patch }`, so nothing else on the tab is lost. */
export function useTabData(tab: { tabId: string; data: Record<string, any> }, setTabs: (fn: (prev: any[]) => any[]) => void) {
  const patch = (p: Record<string, any>) => setTabs((prev) => prev.map((t) => (t.tabId === tab.tabId ? { ...t, data: { ...t.data, ...p } } : t)));
  return [tab.data ?? {}, patch] as const;
}
