import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge, Button, CopyButton, DownloadButton, Empty, Field, Handle, Icon, IconButton, Note, Pane, PaneHead, Panel, PanelGroup,
  Segmented, Select, Switch, TextInput, Toolbar, cn, downloadText, formatBytes,
} from '@/kit';
import { CONNECTION_KEYS } from '@/lib/connections';
import { KafkaRest, filterMessages, newestFirst, pretty, produceConfirmation, toCsv, toJson, toNdjson } from '@/observe/kafka';
import { ConfirmProvider, useConfirm } from '@/devops/ui';
import { ConnectionSelect, EndpointProblem, MissingConnVars, NotConfigured, useConnection, useTabData, ViaBadge } from '@/observe/ui';

const KEEP = 5000;
const SHOW = 500;
const FORMAT_TONE = { json: 'accent', text: 'muted', binary: 'warn', avro: 'info', null: 'muted' };

function Payload({ d }) {
  if (d.format === 'null') return <span className="text-fg-subtle">null</span>;
  const s = d.format === 'json' ? JSON.stringify(d.json) : d.text;
  return <span className="font-mono">{s.length > 300 ? `${s.slice(0, 300)}...` : s}</span>;
}

/**
 * Kafka Topic Viewer. Talks to a Confluent Kafka REST Proxy (v3 for metadata where present,
 * v2 for partitions, offsets and reading messages). Reading changes nothing; Produce writes one
 * record to the topic and always asks first.
 */
function KafkaTopicViewerInner({ tab, setTabs }) {
  const confirm = useConfirm();
  const [data, patch] = useTabData(tab, setTabs);
  const { list, selected, resolved, missing } = useConnection(CONNECTION_KEYS.kafka, data.configId);
  const [topics, setTopics] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [via, setVia] = useState(null);
  const [topicFilter, setTopicFilter] = useState('');
  const [detail, setDetail] = useState(null); // { partitions, configs }
  const [detailError, setDetailError] = useState(null);
  const [messages, setMessages] = useState([]);
  const [reading, setReading] = useState(false);
  const [readInfo, setReadInfo] = useState('');
  const [picked, setPicked] = useState(null);
  const [groups, setGroups] = useState(undefined);
  const [lag, setLag] = useState({});
  const [produce, setProduce] = useState({ open: false, key: '', value: '' });
  const abortRef = useRef(null);
  const clientRef = useRef(null);

  const topic = data.topic ?? '';
  const view = data.view ?? 'messages';
  const start = data.start ?? 'latest';
  const limit = Number(data.limit ?? 100);
  const partition = data.partition ?? 'all';
  const showInternal = !!data.showInternal;

  const client = useCallback(() => {
    const { value: c } = resolved();
    if (!c?.apiUrl) return null;
    clientRef.current = new KafkaRest(c.apiUrl, c.token);
    return clientRef.current;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const stopReading = useCallback(() => { abortRef.current?.abort(); abortRef.current = null; }, []);
  useEffect(() => stopReading, [stopReading]);

  const loadTopics = useCallback(async () => {
    const k = client();
    if (!k) return;
    setLoading(true); setError(null);
    try {
      const t = await k.topics();
      setTopics(t);
      setVia((await k.cluster()) ? 'v3' : 'v2');
    } catch (e) { setError(e); setTopics(null); }
    finally { setLoading(false); }
  }, [client]);

  useEffect(() => { stopReading(); setTopics(null); setDetail(null); setMessages([]); setGroups(undefined); if (selected?.apiUrl) loadTopics(); /* eslint-disable-next-line */ }, [selected?.id, selected?.apiUrl]);

  const loadDetail = useCallback(async (name) => {
    const k = clientRef.current ?? client();
    if (!k || !name) return null;
    setDetailError(null);
    try {
      const d = await k.topic(name);
      d.partitions = await k.offsets(name, d.partitions);
      setDetail(d);
      return d;
    } catch (e) { setDetail(null); setDetailError(e); return null; }
  }, [client]);

  useEffect(() => { stopReading(); setMessages([]); setPicked(null); setDetail(null); setReadInfo(''); if (topic && topics) loadDetail(topic); /* eslint-disable-next-line */ }, [topic, topics !== null]);

  const read = async (tail) => {
    const k = clientRef.current ?? client();
    if (!k || !topic) return;
    stopReading();
    const d = await loadDetail(topic); // fresh offsets
    if (!d) return;
    const parts = partition === 'all' ? d.partitions : d.partitions.filter((p) => String(p.partition) === String(partition));
    if (!parts.length) { toast.error('The topic has no such partition.'); return; }
    const ac = new AbortController();
    abortRef.current = ac;
    setMessages([]); setPicked(null); setReading(tail ? 'tail' : 'read'); setReadInfo('');
    try {
      const r = await k.consume({
        topic, partitions: parts, start: tail && start !== 'offset' && start !== 'beginning' ? (start === 'latest' ? 'latest' : 'end') : start,
        offset: Number(data.offset ?? 0), limit, tail, signal: ac.signal,
        onBatch: (batch) => setMessages((prev) => { const next = prev.concat(batch); return next.length > KEEP ? next.slice(next.length - KEEP) : next; }),
      });
      setReadInfo(`${r.count} message${r.count === 1 ? '' : 's'} read${r.reachedEnd ? ', end of topic reached' : ''}`);
    } catch (e) {
      if (e?.name !== 'AbortError') { setReadInfo(''); toast.error(e.message); }
    } finally { if (abortRef.current === ac) abortRef.current = null; setReading(false); }
  };

  const loadGroups = async () => {
    const k = clientRef.current ?? client();
    if (!k) return;
    setGroups(undefined);
    try { setGroups(await k.groups()); } catch { setGroups(null); }
  };
  useEffect(() => { if (view === 'groups' && groups === undefined && topics) loadGroups(); /* eslint-disable-next-line */ }, [view, topics !== null]);
  const loadLag = async (id) => {
    if (lag[id] !== undefined) { setLag((l) => { const n = { ...l }; delete n[id]; return n; }); return; }
    const k = clientRef.current ?? client();
    setLag((l) => ({ ...l, [id]: 'loading' }));
    const rows = await k.lag(id).catch(() => null);
    setLag((l) => ({ ...l, [id]: rows }));
  };

  // Producing writes to the topic: nothing is sent until the user confirms, with the topic named.
  const sendRecord = async () => {
    if (!topic || !produce.value) return;
    const part = partition === 'all' ? null : Number(partition);
    if (!(await confirm(produceConfirmation({ topic, partition: part, connection: selected?.name, key: produce.key, value: produce.value })))) return;
    const k = clientRef.current ?? client();
    try {
      const r = await k.produce(topic, { key: produce.key, value: produce.value, partition: partition === 'all' ? null : Number(partition) });
      toast.success(`Produced to partition ${r.partition} at offset ${r.offset}`);
      setProduce((p) => ({ ...p, open: false }));
    } catch (e) { toast.error(e.message); }
  };

  const shown = useMemo(() => filterMessages(messages, { text: data.search, in: data.searchIn ?? 'any', jsonPath: data.jsonPath }), [messages, data.search, data.searchIn, data.jsonPath]);
  // Newest first across partitions (by timestamp where the proxy sends one), at most SHOW rows.
  const listed = useMemo(() => newestFirst(shown).slice(0, SHOW), [shown]);
  const visibleTopics = useMemo(() => (topics ?? []).filter((t) => (showInternal || !t.internal) && t.name.toLowerCase().includes(topicFilter.toLowerCase())), [topics, topicFilter, showInternal]);
  const hasTime = messages.some((m) => m.timestamp !== undefined);
  const totalMessages = detail ? detail.partitions.reduce((n, p) => n + Math.max(0, (p.end ?? 0) - (p.beginning ?? 0)), 0) : null;

  if (!list.length) {
    return (
      <NotConfigured service="Kafka" category="Kafka" icon="Radio" fields={[
        <>Set <b className="font-medium text-fg">API URL</b> to a Confluent Kafka REST Proxy, for example <code className="font-mono">http://localhost:8082</code>.</>,
        <>Leave <b className="font-medium text-fg">Token</b> empty, or enter a bearer token, <code className="font-mono">user:password</code> for basic auth, or a <code className="font-mono">{'{{variable}}'}</code>.</>,
      ]}>
        This screen reads topics and messages through the Kafka REST Proxy HTTP API. A browser cannot speak the Kafka protocol to brokers directly.
      </NotConfigured>
    );
  }

  const exportName = `${topic || 'kafka'}-messages`;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        {via && <Badge>{via === 'v3' ? 'REST Proxy v3 + v2' : 'REST Proxy v2'}</Badge>}
        <IconButton label="Reload topics" icon="RefreshCw" onClick={loadTopics} disabled={loading} />
      </>}>
        <ConnectionSelect list={list} value={String(selected?.id ?? '')} onChange={(id) => patch({ configId: id, topic: '' })} />
        <span className="truncate font-mono text-2xs text-fg-subtle">{selected?.apiUrl}</span>
      </Toolbar>
      <MissingConnVars names={missing} />
      {!selected?.apiUrl ? (
        <NotConfigured service="Kafka" category="Kafka" icon="Radio" fields={[<>The connection "{selected?.name}" has no <b className="font-medium text-fg">API URL</b>. Set it to the REST Proxy address.</>]} />
      ) : error ? (
        <EndpointProblem error={error} service="Kafka REST Proxy" onRetry={loadTopics} retrying={loading} />
      ) : (
        <PanelGroup direction="horizontal" className="min-h-0 flex-1">
          <Panel defaultSize={24} minSize={14}>
            <Pane title="Topics" head={<span className="text-2xs text-fg-subtle">{topics ? visibleTopics.length : ''}</span>}
              right={<span className="flex items-center gap-1.5 pr-1 text-2xs text-fg-subtle">Internal<Switch checked={showInternal} onChange={(v) => patch({ showInternal: v })} /></span>}>
              <div className="flex h-full min-h-0 flex-col">
                <div className="border-b border-line p-2"><TextInput placeholder="Filter topics" value={topicFilter} onChange={(e) => setTopicFilter(e.target.value)} /></div>
                <div className="scroll-thin min-h-0 flex-1 overflow-auto p-1">
                  {topics === null ? <div className="p-3 text-xs text-fg-subtle">{loading ? 'Loading topics...' : ''}</div>
                    : visibleTopics.length === 0 ? <div className="p-3 text-xs text-fg-subtle">No topics{topicFilter ? ' match the filter' : ''}.</div>
                    : visibleTopics.map((t) => (
                      <button key={t.name} type="button" onClick={() => patch({ topic: t.name })}
                        className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs', topic === t.name ? 'bg-accent/10 text-accent' : 'text-fg-muted hover:bg-hover hover:text-fg')}>
                        <span className="min-w-0 flex-1 truncate font-mono">{t.name}</span>
                        {t.partitions !== undefined && <span className="shrink-0 text-2xs text-fg-subtle" title="partitions x replication factor">{t.partitions}{t.replication ? ` x${t.replication}` : ''}</span>}
                      </button>
                    ))}
                </div>
              </div>
            </Pane>
          </Panel>
          <Handle />
          <Panel minSize={40}>
            {!topic && view !== 'groups' ? (
              <div className="flex h-full flex-col bg-panel">
                <PaneHead title="Topic"><Segmented value="messages" onChange={(v) => patch({ view: v })} items={[{ value: 'messages', label: 'Messages' }, { value: 'groups', label: 'Consumer groups' }]} /></PaneHead>
                <Empty icon="Radio" title="Choose a topic" hint="Pick a topic on the left to read its messages, partitions and configuration." />
              </div>
            ) : (
              <div className="flex h-full min-h-0 flex-col bg-panel">
                <PaneHead title={topic || 'Cluster'} right={view === 'messages' && <>
                  <CopyButton text={() => toJson(shown)} disabled={!shown.length} label="Copy messages as JSON" />
                  <IconButton label="Download JSON" icon="FileBraces" disabled={!shown.length} onClick={() => downloadText(toJson(shown), `${exportName}.json`, 'application/json')} />
                  <IconButton label="Download NDJSON" icon="FileText" disabled={!shown.length} onClick={() => downloadText(toNdjson(shown), `${exportName}.ndjson`, 'application/x-ndjson')} />
                  <IconButton label="Download CSV" icon="FileSpreadsheet" disabled={!shown.length} onClick={() => downloadText(toCsv(shown), `${exportName}.csv`, 'text/csv')} />
                </>}>
                  <Segmented value={view} onChange={(v) => patch({ view: v })} items={[{ value: 'messages', label: 'Messages' }, { value: 'partitions', label: 'Partitions' }, { value: 'config', label: 'Config' }, { value: 'groups', label: 'Consumer groups' }]} />
                  {totalMessages !== null && view !== 'groups' && <span className="truncate text-2xs text-fg-subtle">{detail.partitions.length} partition{detail.partitions.length === 1 ? '' : 's'}, about {totalMessages.toLocaleString()} messages retained</span>}
                </PaneHead>
                {detailError && view !== 'groups' ? <EndpointProblem error={detailError} service="Kafka REST Proxy" onRetry={() => loadDetail(topic)} />
                  : view === 'messages' ? (
                    <>
                      <div className="flex flex-wrap items-end gap-2 border-b border-line px-3 py-2">
                        <Field label="Start at"><Select className="w-36" value={start} onChange={(v) => patch({ start: v })} choices={[{ value: 'latest', label: 'Newest messages' }, { value: 'beginning', label: 'Beginning' }, { value: 'offset', label: 'Offset' }]} /></Field>
                        {start === 'offset' && <Field label="Offset"><TextInput className="w-24" type="number" min={0} value={data.offset ?? 0} onChange={(e) => patch({ offset: e.target.value })} /></Field>}
                        <Field label="Partition"><Select className="w-24" value={String(partition)} onChange={(v) => patch({ partition: v })} choices={[{ value: 'all', label: 'All' }, ...(detail?.partitions ?? []).map((p) => ({ value: String(p.partition), label: String(p.partition) }))]} /></Field>
                        <Field label="Limit"><Select className="w-20" value={String(limit)} onChange={(v) => patch({ limit: Number(v) })} choices={[50, 100, 500, 1000, 5000].map((n) => ({ value: String(n), label: String(n) }))} /></Field>
                        {reading ? <Button variant="danger" onClick={stopReading}><Icon name="Square" size={12} />{reading === 'tail' ? 'Stop tail' : 'Stop'}</Button>
                          : <>
                            <Button variant="primary" onClick={() => read(false)} disabled={!detail}><Icon name="Download" size={13} />Read</Button>
                            <Button onClick={() => read(true)} disabled={!detail}><Icon name="Radio" size={13} />Live tail</Button>
                          </>}
                        <Button variant="ghost" onClick={() => setProduce((p) => ({ ...p, open: !p.open }))}><Icon name="Send" size={13} />Produce</Button>
                        <div className="flex-1" />
                        <Field label="Contains"><TextInput className="w-40" placeholder="text in key or value" value={data.search ?? ''} onChange={(e) => patch({ search: e.target.value })} /></Field>
                        <Field label="In"><Select className="w-20" value={data.searchIn ?? 'any'} onChange={(v) => patch({ searchIn: v })} choices={[{ value: 'any', label: 'Both' }, { value: 'key', label: 'Key' }, { value: 'value', label: 'Value' }]} /></Field>
                        <Field label="JSONPath on value"><TextInput className="w-44 font-mono" placeholder="$.order[?(@.total>100)]" value={data.jsonPath ?? ''} onChange={(e) => patch({ jsonPath: e.target.value })} /></Field>
                      </div>
                      {produce.open && (
                        <div className="flex flex-wrap items-end gap-2 border-b border-line bg-raised px-3 py-2">
                          <Field label="Key (optional)"><TextInput className="w-40 font-mono" value={produce.key} onChange={(e) => setProduce((p) => ({ ...p, key: e.target.value }))} /></Field>
                          <Field label="Value (JSON, or plain text)" className="min-w-0 flex-1"><TextInput className="font-mono" value={produce.value} onChange={(e) => setProduce((p) => ({ ...p, value: e.target.value }))} /></Field>
                          <Button variant="primary" disabled={!produce.value} onClick={sendRecord}>Produce 1 record to {topic}{partition === 'all' ? '' : ` [${partition}]`}</Button>
                          <span className="w-full text-2xs text-fg-subtle">This writes a record to the topic. It cannot be undone.</span>
                        </div>
                      )}
                      <PanelGroup direction="vertical" className="min-h-0 flex-1">
                        <Panel minSize={25}>
                          <div className="scroll-thin h-full overflow-auto">
                            {messages.length === 0 ? (
                              <Empty icon="Inbox" title={reading ? (reading === 'tail' ? 'Waiting for new messages...' : 'Reading...') : readInfo || 'No messages loaded'}
                                hint={reading ? undefined : 'Read fetches up to the limit and stops. Live tail keeps following the topic until you stop it. Reading uses a temporary consumer that is removed afterwards and commits no offsets.'} />
                            ) : (
                              <table className="w-full border-collapse text-xs">
                                <thead className="sticky top-0 z-10 bg-panel text-left text-2xs uppercase tracking-wide text-fg-subtle">
                                  <tr className="border-b border-line">
                                    <th className="px-2 py-1 font-medium">Part.</th><th className="px-2 py-1 font-medium">Offset</th>
                                    {hasTime && <th className="px-2 py-1 font-medium">Timestamp</th>}
                                    <th className="px-2 py-1 font-medium">Key</th><th className="px-2 py-1 font-medium">Value</th><th className="px-2 py-1 font-medium">Size</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {listed.map((m) => {
                                    const id = `${m.partition}:${m.offset}`;
                                    return (
                                      <tr key={id} onClick={() => setPicked(m)} className={cn('cursor-pointer border-b border-line align-top', picked && `${picked.partition}:${picked.offset}` === id ? 'bg-accent/10' : 'hover:bg-hover')}>
                                        <td className="px-2 py-1 font-mono text-fg-muted">{m.partition}</td>
                                        <td className="px-2 py-1 font-mono text-fg-muted">{m.offset}</td>
                                        {hasTime && <td className="whitespace-nowrap px-2 py-1 font-mono text-fg-muted">{m.timestamp !== undefined ? new Date(m.timestamp).toISOString() : ''}</td>}
                                        <td className="max-w-[180px] truncate px-2 py-1 text-fg-muted"><Payload d={m.key} /></td>
                                        <td className="max-w-0 w-full truncate px-2 py-1 text-fg"><Payload d={m.value} /></td>
                                        <td className="whitespace-nowrap px-2 py-1 text-fg-subtle">{formatBytes(m.value.bytes)}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </Panel>
                        <div className="flex h-6 shrink-0 items-center gap-3 border-t border-line px-3 text-2xs text-fg-subtle">
                          <span>{shown.length.toLocaleString()} shown{shown.length !== messages.length ? ` of ${messages.length.toLocaleString()} loaded` : ''}{shown.length > SHOW ? `, newest ${SHOW} listed (exports include all)` : ''}</span>
                          {reading === 'tail' && <span className="flex items-center gap-1 text-accent"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />following</span>}
                          {readInfo && <span>{readInfo}</span>}
                          {messages.length > 0 && !hasTime && <span title="The v2 consumer API returns topic, partition, offset, key and value only.">This proxy does not return timestamps or headers</span>}
                        </div>
                        {picked && <>
                          <Handle vertical />
                          <Panel defaultSize={42} minSize={15}>
                            <MessageDetail m={picked} onClose={() => setPicked(null)} />
                          </Panel>
                        </>}
                      </PanelGroup>
                    </>
                  ) : view === 'partitions' ? (
                    <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead className="sticky top-0 bg-panel text-left text-2xs uppercase tracking-wide text-fg-subtle"><tr className="border-b border-line">
                          {['Partition', 'Leader', 'Replicas', 'In sync', 'First offset', 'Next offset', 'Messages'].map((h) => <th key={h} className="px-3 py-1.5 font-medium">{h}</th>)}
                        </tr></thead>
                        <tbody>{(detail?.partitions ?? []).map((p) => {
                          const under = p.replicas && p.inSync && p.inSync.length < p.replicas.length;
                          return (
                            <tr key={p.partition} className="border-b border-line font-mono">
                              <td className="px-3 py-1.5">{p.partition}</td><td className="px-3 py-1.5 text-fg-muted">{p.leader ?? ''}</td>
                              <td className="px-3 py-1.5 text-fg-muted">{(p.replicas ?? []).join(', ')}</td>
                              <td className={cn('px-3 py-1.5', under ? 'text-warn' : 'text-fg-muted')}>{(p.inSync ?? []).join(', ')}{under ? ' (under-replicated)' : ''}</td>
                              <td className="px-3 py-1.5 text-fg-muted">{p.beginning ?? ''}</td><td className="px-3 py-1.5 text-fg-muted">{p.end ?? ''}</td>
                              <td className="px-3 py-1.5">{p.end !== undefined ? (p.end - (p.beginning ?? 0)).toLocaleString() : ''}</td>
                            </tr>
                          );
                        })}</tbody>
                      </table>
                      {!detail && <div className="p-3 text-xs text-fg-subtle">Loading...</div>}
                    </div>
                  ) : view === 'config' ? (
                    <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                      <div className="flex justify-end gap-1 px-2 pt-1"><CopyButton text={() => (detail?.configs ?? []).map((c) => `${c.name}=${c.value}`).join('\n')} disabled={!detail} /><DownloadButton text={() => (detail?.configs ?? []).map((c) => `${c.name}=${c.value}`).join('\n')} filename={`${topic}.properties`} disabled={!detail} /></div>
                      <table className="w-full border-collapse text-xs"><tbody>
                        {(detail?.configs ?? []).map((c) => (
                          <tr key={c.name} className="border-b border-line font-mono"><td className="w-1/2 px-3 py-1 text-fg-muted">{c.name}</td>
                            <td className={cn('px-3 py-1', c.isDefault === false ? 'text-accent' : 'text-fg')}>{c.value}{c.isDefault === false ? '  (overridden)' : ''}</td></tr>
                        ))}
                      </tbody></table>
                    </div>
                  ) : (
                    <div className="scroll-thin min-h-0 flex-1 overflow-auto p-3">
                      {groups === undefined ? <div className="text-xs text-fg-subtle">Loading consumer groups...</div>
                        : groups === null ? <Note>This proxy does not list consumer groups. They come from the v3 API (<code className="font-mono">/v3/clusters/&#123;id&#125;/consumer-groups</code>), which the proxy at this address does not serve.</Note>
                        : groups.length === 0 ? <div className="text-xs text-fg-subtle">No consumer groups.</div>
                        : <div className="space-y-1">{groups.map((g) => (
                          <div key={g.id} className="rounded-lg border border-line">
                            <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-hover" onClick={() => loadLag(g.id)}>
                              <Icon name={lag[g.id] !== undefined ? 'ChevronDown' : 'ChevronRight'} size={13} className="text-fg-subtle" />
                              <span className="min-w-0 flex-1 truncate font-mono">{g.id}</span>{g.state && <Badge tone={g.state === 'STABLE' ? 'accent' : 'muted'}>{g.state}</Badge>}
                            </button>
                            {lag[g.id] === 'loading' ? <div className="px-3 pb-2 text-2xs text-fg-subtle">Loading lag...</div>
                              : lag[g.id] === null ? <div className="px-3 pb-2 text-2xs text-fg-subtle">Lag is not available: the lag endpoints exist on Confluent Server only.</div>
                              : Array.isArray(lag[g.id]) && (
                                <table className="w-full border-t border-line text-2xs"><thead className="text-left text-fg-subtle"><tr>{['Topic', 'Partition', 'Committed', 'End', 'Lag'].map((h) => <th key={h} className="px-3 py-1 font-medium">{h}</th>)}</tr></thead>
                                  <tbody>{lag[g.id].map((l) => <tr key={`${l.topic}-${l.partition}`} className="border-t border-line font-mono"><td className="px-3 py-1">{l.topic}</td><td className="px-3 py-1">{l.partition}</td><td className="px-3 py-1">{l.current}</td><td className="px-3 py-1">{l.end}</td><td className={cn('px-3 py-1', l.lag > 0 ? 'text-warn' : 'text-fg-muted')}>{l.lag}</td></tr>)}</tbody></table>
                              )}
                          </div>
                        ))}</div>}
                    </div>
                  )}
              </div>
            )}
          </Panel>
        </PanelGroup>
      )}
    </div>
  );
}

function MessageDetail({ m, onClose }) {
  const [part, setPart] = useState('value');
  const d = part === 'key' ? m.key : m.value;
  const text = part === 'headers' ? JSON.stringify(m.headers ?? [], null, 2) : part === 'record' ? JSON.stringify({ topic: m.topic, partition: m.partition, offset: m.offset, timestamp: m.timestamp, key: pretty(m.key), value: m.value.format === 'json' ? m.value.json : pretty(m.value), headers: m.headers }, null, 2) : pretty(d);
  const ext = part === 'headers' || part === 'record' || d.format === 'json' ? 'json' : 'txt';
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <PaneHead title={`Partition ${m.partition} / offset ${m.offset}`} right={<>
        <CopyButton text={text} /><DownloadButton text={text} filename={`${m.topic}-${m.partition}-${m.offset}-${part}.${ext}`} /><IconButton label="Close" icon="X" onClick={onClose} />
      </>}>
        <Segmented value={part} onChange={setPart} items={[{ value: 'value', label: 'Value' }, { value: 'key', label: 'Key' }, ...(m.headers?.length ? [{ value: 'headers', label: `Headers (${m.headers.length})` }] : []), { value: 'record', label: 'Whole record' }]} />
        {part !== 'headers' && part !== 'record' && <><Badge tone={FORMAT_TONE[d.format]}>{d.format === 'avro' ? `schema registry framed, id ${d.schemaId}` : d.format}</Badge><span className="text-2xs text-fg-subtle">{formatBytes(d.bytes)}</span></>}
      </PaneHead>
      {part !== 'headers' && part !== 'record' && d.format === 'avro' && <div className="px-3 pt-2"><Note>The bytes start with the Confluent wire-format header (schema id {d.schemaId}), so this is Avro, Protobuf or JSON Schema data. Decoding needs the schema from a Schema Registry, which this screen does not fetch; the raw bytes are shown as hex.</Note></div>}
      <pre className="scroll-thin min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all p-3 font-mono text-xs text-fg">{text}</pre>
    </div>
  );
}

export default function KafkaTopicViewer(props) {
  return <ConfirmProvider><KafkaTopicViewerInner {...props} /></ConfirmProvider>;
}
