import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge, Button, CopyButton, DownloadButton, Empty, Field, Icon, IconButton, Note, PaneHead, Segmented, Select, TextInput, Toolbar,
  cn, downloadText, formatBytes,
} from '@/kit';
import { CONNECTION_KEYS } from '@/lib/connections';
import { Vector, graphqlWsUrl, openTap, rates } from '@/observe/vector';
import { ConnectionSelect, EndpointProblem, MissingConnVars, NotConfigured, useConnection, useTabData } from '@/observe/ui';

const KIND_TONE = { source: 'info', transform: 'muted', sink: 'accent' };
const KEEP = 2000;
const n = (v) => (v === null || v === undefined ? '-' : Number(v).toLocaleString());
const perSec = (v) => (v === null || v === undefined ? '-' : v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1));

/**
 * Vector Viewer. Reads Vector's own API: /health, the GraphQL component list with event
 * counters, and the live event tap that `vector tap` uses (GraphQL subscription over WebSocket).
 */
function VectorViewer({ tab, setTabs }) {
  const [data, patch] = useTabData(tab, setTabs);
  const { list, selected, resolved, missing } = useConnection(CONNECTION_KEYS.vector, data.configId);
  const [overview, setOverview] = useState(null);
  const [rate, setRate] = useState({});
  const [healthy, setHealthy] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState([]);
  const [tapState, setTapState] = useState({ state: 'closed', error: null });
  const [picked, setPicked] = useState(null);
  const prevRef = useRef(null);
  const tapRef = useRef(null);

  const view = data.view ?? 'components';
  const every = Number(data.every ?? 2);
  const patterns = data.patterns ?? '*';
  const search = (data.search ?? '').toLowerCase();

  const poll = useCallback(async (showSpinner) => {
    const { value: c } = resolved();
    if (!c?.apiUrl) return;
    if (showSpinner) setLoading(true);
    try {
      const v = new Vector(c.apiUrl, c.token);
      const [ok, o] = await Promise.all([v.health().catch((e) => { if (e?.status === 404) throw e; return false; }), v.overview()]);
      setHealthy(ok);
      setRate(rates(prevRef.current, o));
      prevRef.current = o;
      setOverview(o);
      setError(null);
    } catch (e) { setError(e); setOverview(null); prevRef.current = null; }
    finally { if (showSpinner) setLoading(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  const pollRef = useRef(poll);
  pollRef.current = poll;

  const stopTap = useCallback(() => { tapRef.current?.close(); tapRef.current = null; }, []);
  useEffect(() => {
    stopTap(); setOverview(null); setEvents([]); prevRef.current = null; setError(null);
    if (!selected?.apiUrl) return undefined;
    pollRef.current(true);
    if (!every) return undefined;
    const t = setInterval(() => { if (!document.hidden) pollRef.current(false); }, every * 1000);
    return () => clearInterval(t);
  }, [selected?.id, selected?.apiUrl, every, stopTap]);
  useEffect(() => stopTap, [stopTap]);

  const startTap = () => {
    const { value: c } = resolved();
    if (!c?.apiUrl) return;
    stopTap();
    setEvents([]); setPicked(null);
    const globs = patterns.split(',').map((s) => s.trim()).filter(Boolean);
    tapRef.current = openTap(c.wsUrl || c.apiUrl, globs.length ? globs : ['*'], {
      limit: 100, intervalMs: 500,
      onEvents: (batch) => setEvents((prev) => { const next = prev.concat(batch); return next.length > KEEP ? next.slice(next.length - KEEP) : next; }),
      onState: (state, err) => setTapState({ state, error: err ?? null }),
    });
  };

  const shownEvents = useMemo(() => (search ? events.filter((e) => `${e.componentId} ${e.json}`.toLowerCase().includes(search)) : events), [events, search]);
  const totals = useMemo(() => {
    const c = overview?.components ?? [];
    const sum = (kind, key) => c.filter((x) => x.kind === kind).reduce((a, x) => a + (rate[x.id]?.[key] ?? 0), 0);
    return { sources: c.filter((x) => x.kind === 'source').length, transforms: c.filter((x) => x.kind === 'transform').length, sinks: c.filter((x) => x.kind === 'sink').length, inRate: sum('source', 'outRate'), outRate: sum('sink', 'outRate') };
  }, [overview, rate]);

  if (!list.length) {
    return (
      <NotConfigured service="Vector" category="Vector" icon="Activity" fields={[
        <>Enable the API in Vector's configuration: <code className="font-mono">api.enabled = true</code> (and <code className="font-mono">api.address = "0.0.0.0:8686"</code> to reach it from another machine).</>,
        <>Set <b className="font-medium text-fg">API URL</b> to that address, for example <code className="font-mono">http://127.0.0.1:8686</code>. Vector's API has no authentication; leave Token empty unless a proxy in front of it needs one.</>,
      ]}>
        This screen shows a running Vector instance: its sources, transforms and sinks with event counters, and a live sample of the events flowing through them.
      </NotConfigured>
    );
  }

  const ndjson = () => shownEvents.map((e) => e.json).join('\n');
  const componentsJson = () => JSON.stringify(overview?.components ?? [], null, 2);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        {overview && <Badge tone={healthy ? 'accent' : 'warn'}>{healthy ? 'healthy' : 'health check failed'}</Badge>}
        {overview?.version && <Badge>{overview.version.split(' ').slice(0, 2).join(' ')}</Badge>}
        <IconButton label="Refresh" icon="RefreshCw" onClick={() => poll(true)} disabled={loading} />
      </>}>
        <ConnectionSelect list={list} value={String(selected?.id ?? '')} onChange={(id) => patch({ configId: id })} />
        <span className="truncate font-mono text-2xs text-fg-subtle">{selected?.apiUrl}{overview?.hostname ? `  (${overview.hostname})` : ''}</span>
        <span className="flex items-center gap-1 text-2xs text-fg-subtle">Poll<Select className="w-20" value={String(every)} onChange={(v) => patch({ every: Number(v) })} choices={[{ value: '0', label: 'Off' }, { value: '1', label: '1 s' }, { value: '2', label: '2 s' }, { value: '5', label: '5 s' }, { value: '15', label: '15 s' }]} /></span>
      </Toolbar>
      <MissingConnVars names={missing} />
      {!selected?.apiUrl ? (
        <NotConfigured service="Vector" category="Vector" icon="Activity" fields={[<>The connection "{selected?.name}" has no <b className="font-medium text-fg">API URL</b>.</>]} />
      ) : error ? (
        <EndpointProblem error={error} service="Vector API" onRetry={() => poll(true)} retrying={loading} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col bg-panel">
          <PaneHead title="Vector" right={view === 'components'
            ? <><CopyButton text={componentsJson} disabled={!overview} /><DownloadButton text={componentsJson} filename="vector-components.json" type="application/json" disabled={!overview} /></>
            : <><CopyButton text={ndjson} disabled={!shownEvents.length} label="Copy events as NDJSON" /><IconButton label="Download NDJSON" icon="Download" disabled={!shownEvents.length} onClick={() => downloadText(ndjson(), 'vector-events.ndjson', 'application/x-ndjson')} /></>}>
            <Segmented value={view} onChange={(v) => patch({ view: v })} items={[{ value: 'components', label: 'Components' }, { value: 'tap', label: 'Live events' }]} />
            {overview && view === 'components' && <span className="truncate text-2xs text-fg-subtle">{totals.sources} sources, {totals.transforms} transforms, {totals.sinks} sinks. In {perSec(totals.inRate)} events/s, out {perSec(totals.outRate)} events/s</span>}
          </PaneHead>
          {view === 'components' ? (
            <div className="scroll-thin min-h-0 flex-1 overflow-auto">
              {!overview ? <Empty icon="Activity" title="Loading components..." /> : overview.components.length === 0 ? <Empty icon="Activity" title="This Vector instance has no components" /> : (
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 bg-panel text-left text-2xs uppercase tracking-wide text-fg-subtle"><tr className="border-b border-line">
                    {['Kind', 'Id', 'Type', 'Inputs', 'Events in', 'Events out', 'In / s', 'Out / s', 'Bytes'].map((h, i) => <th key={h} className={cn('px-3 py-1.5 font-medium', i > 3 && 'text-right')}>{h}</th>)}
                  </tr></thead>
                  <tbody>{overview.components.map((c) => {
                    const bytes = c.kind === 'sink' ? c.sentBytes : c.receivedBytes;
                    return (
                      <tr key={c.id} className="border-b border-line">
                        <td className="px-3 py-1.5"><Badge tone={KIND_TONE[c.kind]}>{c.kind}</Badge></td>
                        <td className="px-3 py-1.5 font-mono text-fg">{c.id}</td><td className="px-3 py-1.5 font-mono text-fg-muted">{c.type}</td>
                        <td className="max-w-[220px] truncate px-3 py-1.5 font-mono text-fg-subtle">{c.inputs.join(', ')}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-fg-muted">{n(c.receivedEvents)}</td><td className="px-3 py-1.5 text-right font-mono text-fg-muted">{n(c.sentEvents)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{perSec(rate[c.id]?.inRate)}</td><td className="px-3 py-1.5 text-right font-mono">{perSec(rate[c.id]?.outRate)}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-fg-muted">{bytes === null ? '-' : formatBytes(bytes)}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              )}
              {overview && <div className="p-3 text-2xs text-fg-subtle">Counters are totals since Vector started; rates are worked out between two polls. Bytes are received bytes for sources and sent bytes for sinks.</div>}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-2 border-b border-line px-3 py-2">
                <Field label="Component ids (globs, comma separated)"><TextInput className="w-64 font-mono" value={patterns} onChange={(e) => patch({ patterns: e.target.value })} placeholder="*" /></Field>
                {tapState.state === 'closed' ? <Button variant="primary" onClick={startTap}><Icon name="Play" size={13} />Start tap</Button>
                  : <Button variant="danger" onClick={stopTap}><Icon name="Square" size={12} />Stop</Button>}
                <Button variant="ghost" onClick={() => { setEvents([]); setPicked(null); }} disabled={!events.length}>Clear</Button>
                <div className="flex-1" />
                <Field label="Contains"><TextInput className="w-48" value={data.search ?? ''} onChange={(e) => patch({ search: e.target.value })} placeholder="text in the event" /></Field>
              </div>
              {tapState.error && <div className="border-b border-line px-3 py-1.5"><Note tone="danger">{tapState.error} (<code className="font-mono">{graphqlWsUrl(selected.wsUrl || selected.apiUrl)}</code>)</Note></div>}
              <div className="flex min-h-0 flex-1">
                <div className="scroll-thin min-w-0 flex-1 overflow-auto">
                  {shownEvents.length === 0 ? (
                    <Empty icon="Radio" title={tapState.state === 'open' ? 'Waiting for events...' : tapState.state === 'connecting' ? 'Connecting...' : 'The tap is stopped'}
                      hint="A tap samples the events leaving the matching components, up to 100 every 500 ms, the same as the vector tap command. It opens a WebSocket straight from this app to Vector." />
                  ) : (
                    <table className="w-full border-collapse text-xs"><tbody>
                      {shownEvents.slice(-500).reverse().map((e, i) => (
                        <tr key={`${shownEvents.length - i}`} onClick={() => setPicked(e)} className={cn('cursor-pointer border-b border-line align-top', picked === e ? 'bg-accent/10' : 'hover:bg-hover')}>
                          <td className="whitespace-nowrap px-2 py-1 font-mono text-fg-subtle">{(e.timestamp ?? '').replace('T', ' ').replace(/Z$/, '')}</td>
                          <td className="whitespace-nowrap px-2 py-1"><Badge tone={e.kind === 'notice' ? 'warn' : 'muted'}>{e.kind}</Badge></td>
                          <td className="whitespace-nowrap px-2 py-1 font-mono text-accent">{e.componentId}</td>
                          <td className="max-w-0 w-full truncate px-2 py-1 font-mono text-fg">{e.message ?? e.json}</td>
                        </tr>
                      ))}
                    </tbody></table>
                  )}
                </div>
                {picked && (
                  <div className="flex w-[42%] min-w-0 flex-col border-l border-line">
                    <PaneHead title="Event" right={<><CopyButton text={() => prettyJson(picked.json)} /><DownloadButton text={() => prettyJson(picked.json)} filename="vector-event.json" type="application/json" /><IconButton label="Close" icon="X" onClick={() => setPicked(null)} /></>}>
                      <span className="truncate font-mono text-2xs text-fg-subtle">{picked.componentId}</span>
                    </PaneHead>
                    <pre className="scroll-thin min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all p-3 font-mono text-xs text-fg">{prettyJson(picked.json)}</pre>
                  </div>
                )}
              </div>
              <div className="flex h-6 shrink-0 items-center gap-3 border-t border-line px-3 text-2xs text-fg-subtle">
                <span>{shownEvents.length.toLocaleString()} events{shownEvents.length !== events.length ? ` of ${events.length.toLocaleString()}` : ''} (the newest {KEEP.toLocaleString()} are kept)</span>
                {tapState.state === 'open' && <span className="flex items-center gap-1 text-accent"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />tapping</span>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function prettyJson(s) { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } }

export default VectorViewer;
