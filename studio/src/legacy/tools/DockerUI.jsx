import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Badge, Button, CopyButton, Empty, Handle, Icon, IconButton, NotConnected, BackendOffline, Note, Pane, PaneHead, Panel, PanelGroup,
  Segmented, Select, Switch, TextInput, Toolbar, cn, copyText, editorOptions, errorText, formatBytes, isUnreachable,
} from '@/kit';
import { ConfirmProvider, LogView, Spinner, StateDot, rowCls, tdCls, thCls, useConfirm } from '@/devops/ui';
import {
  classifyDockerError, containerCounts, dockerfileProblems, filterContainers, filterImages, formatDateTime, normalizeImageRef,
  relativeTime, shortId, stateTone,
} from '@/devops/core';

const SAMPLE_DOCKERFILE = `FROM alpine:3.20
RUN apk add --no-cache curl
CMD ["sh", "-c", "echo container started && sleep 3600"]
`;

const PROBLEMS = {
  missing: {
    title: 'Docker not found',
    text: 'Docker is not installed on this computer, or the backend cannot see it. This screen manages containers and images through Docker, so it needs Docker first.',
    steps: [
      <>Install Docker Desktop (Windows, macOS, Linux) from <a className="text-accent underline" href="https://docs.docker.com/get-docker/" target="_blank" rel="noreferrer">docs.docker.com/get-docker</a>, or Docker Engine on a Linux server (<code className="font-mono">sudo apt install docker.io</code> on Ubuntu and Debian).</>,
      'Start it and wait until it reports "running".',
      <>Check it from a terminal: <code className="font-mono">docker ps</code> should answer without an error. Then choose Try again.</>,
      <>Using Colima, Rancher Desktop or Podman? Start the backend with <code className="font-mono">DOCKER_HOST</code> pointing at its socket.</>,
    ],
  },
  daemon: {
    title: 'Docker is not running',
    text: 'The backend could not reach the Docker daemon on this machine.',
    steps: [
      'Start Docker Desktop (or the docker service: sudo systemctl start docker) and wait until it reports "running".',
      <>Check it from a terminal: <code className="font-mono">docker ps</code> should list containers without an error.</>,
      <>If Docker uses a non-default socket (Colima, Rancher Desktop, Podman), start the backend with <code className="font-mono">DOCKER_HOST</code> pointing at it, for example <code className="font-mono">unix://$HOME/.colima/default/docker.sock</code>.</>,
    ],
  },
  sdk: {
    title: 'The backend is missing the Docker SDK',
    text: 'The Docker routes need the "docker" Python package in the backend environment.',
    steps: [<>Install it in the backend environment: <code className="font-mono">pip install docker</code>.</>, 'Restart the backend, then choose Try again.'],
  },
  permission: {
    title: 'The backend is not allowed to use Docker',
    text: 'The Docker socket refused the backend process.',
    steps: [<>On Linux, add the user that runs the backend to the docker group: <code className="font-mono">sudo usermod -aG docker $USER</code>, then log in again.</>, 'Restart the backend, then choose Try again.'],
  },
  other: { title: 'Docker did not answer as expected', text: 'The backend returned an error for the Docker request.', steps: [] },
};

/** GET /api/docker/status, or null from a backend that does not have it yet (404). */
async function dockerStatus() {
  try {
    const r = await axios.get('/api/docker/status');
    return r?.data ?? null;
  } catch (e) {
    if (e?.response?.status === 404) return null;
    throw e;
  }
}

function DockerUIInner({ tab, setTabs, editorTheme }) {
  const confirm = useConfirm();
  const saved = tab.data ?? {};
  const [view, setView] = useState(saved.view ?? 'containers');
  const [containers, setContainers] = useState([]);
  const [images, setImages] = useState([]);
  const [problem, setProblem] = useState(null); // { kind, detail }
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(null);
  const [auto, setAuto] = useState(saved.auto ?? false);
  const [stateFilter, setStateFilter] = useState(saved.stateFilter ?? 'all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState({}); // id -> action
  const [selected, setSelected] = useState(null); // container id whose logs are open
  const [logs, setLogs] = useState('');
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [follow, setFollow] = useState(false);
  const [imageQuery, setImageQuery] = useState('');
  const [imageSort, setImageSort] = useState('name');
  const [pullRef, setPullRef] = useState('');
  const [pulling, setPulling] = useState(null); // { ref, since }
  const [pullLog, setPullLog] = useState('');
  const [dockerfile, setDockerfile] = useState(saved.dockerfile ?? SAMPLE_DOCKERFILE);
  const [imageName, setImageName] = useState(saved.imageName ?? 'my-image:latest');
  const [building, setBuilding] = useState(false);
  const [buildOutput, setBuildOutput] = useState('');
  const [buildResult, setBuildResult] = useState(null); // { ok, text }
  const [, tick] = useState(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Persist view choices and the build form.
  useEffect(() => {
    const t = setTimeout(() => {
      setTabs((prev) => prev.map((x) => (x.tabId === tab.tabId ? { ...x, data: { ...x.data, view, auto, stateFilter, dockerfile, imageName } } : x)));
    }, 300);
    return () => clearTimeout(t);
  }, [view, auto, stateFilter, dockerfile, imageName, tab.tabId, setTabs]);

  const fail = useCallback((e) => {
    const detail = errorText(e);
    setProblem({ kind: classifyDockerError(detail, isUnreachable(e)), detail });
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      // Ask first whether Docker can be used, so a computer without it gets a clear state instead
      // of 500s from the list routes (#34). An older backend has no status route: go on to the lists.
      const status = await dockerStatus();
      if (!alive.current) return;
      if (status?.available === false) {
        setProblem({ kind: PROBLEMS[status.problem] ? status.problem : 'other', detail: String(status.detail ?? '') });
        return;
      }
      const [c, i] = await Promise.all([axios.get('/api/docker/containers'), axios.get('/api/docker/images')]);
      if (!alive.current) return;
      setContainers(Array.isArray(c?.data?.containers) ? c.data.containers : []);
      setImages(Array.isArray(i?.data?.images) ? i.data.images : []);
      setProblem(null);
      setLoadedAt(new Date());
    } catch (e) {
      if (alive.current) fail(e);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [fail]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!auto || problem) return undefined;
    const t = setInterval(() => { if (!document.hidden) void load(true); }, 5000);
    return () => clearInterval(t);
  }, [auto, problem, load]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);

  const loadLogs = useCallback(async (id, quiet = false) => {
    if (!quiet) setLogsLoading(true);
    try {
      const r = await axios.get(`/api/docker/containers/${encodeURIComponent(id)}/logs`);
      if (!alive.current) return;
      setLogs(typeof r?.data?.logs === 'string' ? r.data.logs : '');
      setLogsError('');
    } catch (e) {
      if (alive.current) setLogsError(errorText(e));
    } finally {
      if (alive.current) setLogsLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!selected) return undefined;
    setLogs(''); setLogsError('');
    void loadLogs(selected);
    return undefined;
  }, [selected, loadLogs]);
  useEffect(() => {
    if (!selected || !follow) return undefined;
    const t = setInterval(() => { if (!document.hidden) void loadLogs(selected, true); }, 3000);
    return () => clearInterval(t);
  }, [selected, follow, loadLogs]);

  const act = async (id, action, run, done) => {
    setBusy((b) => ({ ...b, [id]: action }));
    try { await run(); toast.success(done); await load(true); }
    catch (e) { toast.error(errorText(e)); }
    finally { if (alive.current) setBusy((b) => { const n = { ...b }; delete n[id]; return n; }); }
  };
  const start = (c) => act(c.id, 'start', () => axios.post(`/api/docker/containers/${encodeURIComponent(c.id)}/start`), `Started ${c.name}`);
  const stop = (c) => act(c.id, 'stop', () => axios.post(`/api/docker/containers/${encodeURIComponent(c.id)}/stop`), `Stopped ${c.name}`);
  const restart = (c) => act(c.id, 'restart', async () => {
    await axios.post(`/api/docker/containers/${encodeURIComponent(c.id)}/stop`);
    await axios.post(`/api/docker/containers/${encodeURIComponent(c.id)}/start`);
  }, `Restarted ${c.name}`);
  const removeContainer = async (c) => {
    const ok = await confirm({
      title: 'Remove this container?', danger: true, confirmLabel: 'Remove container', subject: `${c.name}  (${shortId(c.id)}, ${c.image})`,
      body: c.state === 'running'
        ? 'It is running: it will be killed and removed. Data that is not in a volume is lost. This cannot be undone.'
        : 'Data that is not in a volume is lost. This cannot be undone.',
    });
    if (!ok) return;
    if (selected === c.id) setSelected(null);
    await act(c.id, 'remove', () => axios.delete(`/api/docker/containers/${encodeURIComponent(c.id)}`), `Removed ${c.name}`);
  };
  const removeImage = async (img) => {
    const name = img.tags?.[0] ?? shortId(img.id);
    const users = containers.filter((c) => (img.tags ?? []).includes(c.image) || c.image === shortId(img.id));
    const ok = await confirm({
      title: 'Remove this image?', danger: true, confirmLabel: 'Remove image', subject: `${(img.tags ?? []).join('\n') || '<untagged>'}\n${shortId(img.id)}  ${formatBytes(img.size ?? 0)}`,
      body: users.length
        ? `${users.length} container${users.length === 1 ? ' uses' : 's use'} it (${users.map((c) => c.name).join(', ')}). The backend removes images with force, so all tags are removed even then.`
        : 'All of its tags are removed. It can be pulled or built again later.',
    });
    if (!ok) return;
    await act(img.id, 'remove', () => axios.delete(`/api/docker/images/${encodeURIComponent(img.id)}`), `Removed ${name}`);
  };

  const pull = async () => {
    const check = normalizeImageRef(pullRef);
    if (!check.ok) { toast.error(check.error); return; }
    const since = Date.now();
    setPulling({ ref: check.ref, since });
    setPullLog((l) => `${l}${l ? '\n' : ''}$ docker pull ${check.ref}\nPulling. The backend reports only when the pull has finished.`);
    try {
      await axios.post('/api/docker/pull', { image: check.ref });
      if (!alive.current) return;
      setPullLog((l) => `${l}\n\x1b[32mPulled ${check.ref} in ${((Date.now() - since) / 1000).toFixed(1)} s\x1b[0m`);
      setPullRef('');
      toast.success(`Pulled ${check.ref}`);
      await load(true);
    } catch (e) {
      if (alive.current) setPullLog((l) => `${l}\n\x1b[31m${errorText(e)}\x1b[0m`);
      toast.error('Pull failed');
    } finally {
      if (alive.current) setPulling(null);
    }
  };

  const fileProblems = useMemo(() => dockerfileProblems(dockerfile), [dockerfile]);
  const build = async () => {
    const check = normalizeImageRef(imageName);
    if (!check.ok) { toast.error(check.error); return; }
    setBuilding(true); setBuildOutput(''); setBuildResult(null);
    const since = Date.now();
    try {
      const r = await axios.post('/api/docker/build', { dockerfile, imageName: check.ref });
      if (!alive.current) return;
      setBuildOutput(String(r?.data?.output ?? ''));
      setBuildResult({ ok: true, text: `Built ${check.ref} (${shortId(r?.data?.imageId ?? '')}) in ${((Date.now() - since) / 1000).toFixed(1)} s` });
      await load(true);
    } catch (e) {
      if (!alive.current) return;
      setBuildOutput(errorText(e));
      setBuildResult({ ok: false, text: 'Build failed' });
    } finally {
      if (alive.current) setBuilding(false);
    }
  };

  const counts = useMemo(() => containerCounts(containers), [containers]);
  const shownContainers = useMemo(() => filterContainers(containers, stateFilter, query), [containers, stateFilter, query]);
  const shownImages = useMemo(() => filterImages(images, imageQuery, imageSort), [images, imageQuery, imageSort]);
  const imageBytes = useMemo(() => images.reduce((n, i) => n + (i.size ?? 0), 0), [images]);
  const selectedContainer = containers.find((c) => c.id === selected) ?? null;

  if (problem?.kind === 'backend') return <BackendOffline feature="Docker UI" onRetry={() => load()} />;
  if (problem) {
    const p = PROBLEMS[problem.kind] ?? PROBLEMS.other;
    return <NotConnected icon="Container" title={p.title} steps={p.steps} detail={problem.detail} onRetry={() => load()} retrying={loading}>{p.text}</NotConnected>;
  }

  const containersTable = (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-2">
        <Segmented value={stateFilter} onChange={setStateFilter} items={[
          { value: 'all', label: `All ${counts.all}` }, { value: 'running', label: `Running ${counts.running}` }, { value: 'stopped', label: `Stopped ${counts.stopped}` },
        ]} />
        <div className="relative min-w-0 flex-1">
          <Icon name="Search" size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by name, image, ID or state" aria-label="Filter containers" className="h-6 pl-6" />
        </div>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        {shownContainers.length === 0 ? (
          <Empty icon="Container" title={containers.length ? 'No container matches the filter' : 'No containers'}
            hint={containers.length ? undefined : <>Docker is running but has no containers. Create one with <code className="font-mono">docker run</code>, then refresh.</>} />
        ) : (
          <table className="w-full border-collapse">
            <thead><tr>
              <th className={thCls}>Name</th><th className={thCls}>Image</th><th className={thCls}>State</th><th className={thCls}>Created</th><th className={cn(thCls, 'text-right')}>Actions</th>
            </tr></thead>
            <tbody>
              {shownContainers.map((c) => {
                const running = c.state === 'running';
                const b = busy[c.id];
                return (
                  <tr key={c.id} className={cn(rowCls, 'cursor-pointer', selected === c.id && 'bg-accent/10')} onClick={() => setSelected(c.id)}>
                    <td className={tdCls}>
                      <div className="flex items-center gap-2">
                        <StateDot tone={stateTone(c.state)} />
                        <span className="truncate font-medium">{c.name}</span>
                        <button type="button" title="Copy container ID" className="font-mono text-2xs text-fg-subtle hover:text-fg" onClick={(e) => { e.stopPropagation(); copyText(c.id, 'Container ID copied'); }}>{shortId(c.id)}</button>
                      </div>
                    </td>
                    <td className={cn(tdCls, 'max-w-[260px] truncate font-mono text-fg-muted')} title={c.image}>{c.image}</td>
                    <td className={tdCls}><span className={cn(running ? 'text-ok' : stateTone(c.state) === 'warn' ? 'text-warn' : stateTone(c.state) === 'danger' ? 'text-danger' : 'text-fg-muted')}>{c.state}</span></td>
                    <td className={cn(tdCls, 'whitespace-nowrap text-fg-muted')} title={formatDateTime(c.created)}>{relativeTime(c.created)}</td>
                    <td className={cn(tdCls, 'text-right')} onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-0.5">
                        {b ? <span className="flex items-center gap-1.5 pr-1 text-2xs text-fg-subtle"><Spinner />{b}</span> : (
                          <>
                            {running
                              ? <IconButton label="Stop" icon="Square" onClick={() => stop(c)} />
                              : <IconButton label="Start" icon="Play" onClick={() => start(c)} />}
                            <IconButton label="Restart (stop, then start)" icon="RotateCw" disabled={!running} onClick={() => restart(c)} />
                            <IconButton label="Logs" icon="ScrollText" active={selected === c.id} onClick={() => setSelected(c.id)} />
                            <IconButton label="Remove" icon="Trash2" className="hover:text-danger" onClick={() => removeContainer(c)} />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );

  const logsPane = selectedContainer && (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <PaneHead title="Logs" right={<>
        <span className="mr-1 flex items-center gap-1.5 text-2xs text-fg-muted">Follow<Switch checked={follow} onChange={setFollow} /></span>
        <IconButton label="Refresh logs" icon="RefreshCw" onClick={() => loadLogs(selectedContainer.id)} />
        <IconButton label="Close logs" icon="X" onClick={() => { setSelected(null); setFollow(false); }} />
      </>}>
        <span className="truncate text-xs text-fg">{selectedContainer.name}</span>
        <span className="text-2xs text-fg-subtle">last 1,000 lines{follow ? ', refreshed every 3 s' : ''}</span>
        {logsLoading && <Spinner />}
      </PaneHead>
      {logsError
        ? <div className="p-3"><Note tone="danger">{logsError}</Note></div>
        : <div className="min-h-0 flex-1"><LogView text={logs} follow={follow} filename={`${selectedContainer.name}.log`}
            empty={<div className="p-2 font-sans text-xs text-fg-subtle">{logsLoading ? 'Loading logs' : 'This container has written no logs.'}</div>} /></div>}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        {loadedAt && <span className="mr-1 text-2xs text-fg-subtle">Updated {loadedAt.toLocaleTimeString()}</span>}
        <span className="mr-1 flex items-center gap-1.5 text-2xs text-fg-muted">Auto-refresh<Switch checked={auto} onChange={setAuto} /></span>
        <IconButton label="Refresh" icon="RefreshCw" onClick={() => load()} disabled={loading} />
      </>}>
        <Segmented value={view} onChange={setView} items={[
          { value: 'containers', label: `Containers ${containers.length}` }, { value: 'images', label: `Images ${images.length}` }, { value: 'build', label: 'Build' },
        ]} />
        {loading && <Spinner />}
      </Toolbar>

      <div className="min-h-0 flex-1">
        {view === 'containers' && (selectedContainer ? (
          <PanelGroup direction="horizontal" autoSaveId="devvy:docker:containers">
            <Panel defaultSize={55} minSize={30}>{containersTable}</Panel>
            <Handle />
            <Panel defaultSize={45} minSize={25}>{logsPane}</Panel>
          </PanelGroup>
        ) : containersTable)}

        {view === 'images' && (
          <PanelGroup direction="vertical" autoSaveId="devvy:docker:images">
            <Panel id="images" order={1} defaultSize={pullLog ? 70 : 100} minSize={30}>
              <div className="flex h-full min-h-0 flex-col bg-panel">
                <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-2">
                  <div className="relative min-w-0 flex-1">
                    <Icon name="Search" size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
                    <TextInput value={imageQuery} onChange={(e) => setImageQuery(e.target.value)} placeholder="Filter by tag or ID" aria-label="Filter images" className="h-6 pl-6" />
                  </div>
                  <Select className="h-6 w-28" value={imageSort} onChange={setImageSort} choices={[{ value: 'name', label: 'Sort: name' }, { value: 'size', label: 'Sort: size' }]} />
                  <span className="whitespace-nowrap text-2xs text-fg-subtle">{images.length} images, {formatBytes(imageBytes)}</span>
                  <div className="flex items-center gap-1 border-l border-line pl-2">
                    <TextInput value={pullRef} onChange={(e) => setPullRef(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !pulling) void pull(); }}
                      placeholder="nginx:1.27 or ghcr.io/owner/app:tag" aria-label="Image to pull" className="h-6 w-64 font-mono" />
                    <Button variant="primary" className="h-6" onClick={pull} disabled={!!pulling || !pullRef.trim()}>
                      {pulling ? <Spinner /> : <Icon name="Download" size={12} />}{pulling ? 'Pulling' : 'Pull'}
                    </Button>
                  </div>
                </div>
                <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                  {shownImages.length === 0 ? (
                    <Empty icon="Layers" title={images.length ? 'No image matches the filter' : 'No images'} hint={images.length ? undefined : 'Pull an image with the field above, or build one on the Build tab.'} />
                  ) : (
                    <table className="w-full border-collapse">
                      <thead><tr><th className={thCls}>Repository:tag</th><th className={thCls}>ID</th><th className={cn(thCls, 'text-right')}>Size</th><th className={thCls}>Used by</th><th className={cn(thCls, 'text-right')}>Actions</th></tr></thead>
                      <tbody>
                        {shownImages.map((img) => {
                          const users = containers.filter((c) => (img.tags ?? []).includes(c.image));
                          return (
                            <tr key={img.id} className={rowCls}>
                              <td className={cn(tdCls, 'h-auto py-1.5')}>
                                {(img.tags ?? []).length
                                  ? <div className="flex flex-wrap gap-1">{img.tags.map((t) => <button key={t} type="button" title="Copy" onClick={() => copyText(t)} className="rounded border border-line bg-raised px-1.5 font-mono text-2xs text-fg hover:border-line-strong">{t}</button>)}</div>
                                  : <span className="text-fg-subtle">&lt;untagged&gt;</span>}
                              </td>
                              <td className={cn(tdCls, 'font-mono text-fg-muted')}><button type="button" title="Copy image ID" onClick={() => copyText(img.id, 'Image ID copied')} className="hover:text-fg">{shortId(img.id)}</button></td>
                              <td className={cn(tdCls, 'whitespace-nowrap text-right tabular-nums')}>{formatBytes(img.size ?? 0)}</td>
                              <td className={cn(tdCls, 'text-fg-muted')}>{users.length ? users.map((c) => c.name).join(', ') : <span className="text-fg-subtle">-</span>}</td>
                              <td className={cn(tdCls, 'text-right')}>
                                <div className="flex items-center justify-end gap-0.5">
                                  {busy[img.id] ? <span className="flex items-center gap-1.5 pr-1 text-2xs text-fg-subtle"><Spinner />removing</span> : <>
                                    <IconButton label="Pull again (update)" icon="RefreshCcw" disabled={!img.tags?.length || !!pulling} onClick={() => { setPullRef(img.tags[0]); }} />
                                    <IconButton label="Remove" icon="Trash2" className="hover:text-danger" onClick={() => removeImage(img)} />
                                  </>}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </Panel>
            {pullLog && <>
              <Handle vertical />
              <Panel id="pull" order={2} defaultSize={30} minSize={15}>
                <Pane title="Pull output" right={<IconButton label="Clear" icon="Eraser" onClick={() => setPullLog('')} />}>
                  <LogView text={pullLog} follow filename="docker-pull.log" />
                </Pane>
              </Panel>
            </>}
          </PanelGroup>
        )}

        {view === 'build' && (
          <PanelGroup direction="horizontal" autoSaveId="devvy:docker:build">
            <Panel defaultSize={50} minSize={25}>
              <div className="flex h-full min-h-0 flex-col bg-panel">
                <PaneHead title="Dockerfile" right={<>
                  <CopyButton text={dockerfile} />
                  <IconButton label="Reset to sample" icon="RotateCcw" onClick={() => setDockerfile(SAMPLE_DOCKERFILE)} />
                </>} />
                <div className="min-h-0 flex-1">
                  <Editor value={dockerfile} onChange={(v) => setDockerfile(v ?? '')} language="dockerfile" theme={editorTheme} options={editorOptions} />
                </div>
                <div className="flex shrink-0 flex-col gap-2 border-t border-line p-2">
                  {fileProblems.map((p) => <Note key={p} tone="warn">{p}</Note>)}
                  <div className="flex items-center gap-2">
                    <span className="text-2xs text-fg-muted">Tag</span>
                    <TextInput value={imageName} onChange={(e) => setImageName(e.target.value)} placeholder="name:tag" aria-label="Image name and tag" className="font-mono" />
                    <Button variant="primary" onClick={build} disabled={building || !dockerfile.trim() || !imageName.trim()}>
                      {building ? <Spinner /> : <Icon name="Hammer" size={13} />}{building ? 'Building' : 'Build'}
                    </Button>
                  </div>
                  <span className="text-2xs text-fg-subtle">The build runs on this machine's Docker daemon from the Dockerfile alone (no build context), and the output appears when it has finished.</span>
                </div>
              </div>
            </Panel>
            <Handle />
            <Panel defaultSize={50} minSize={25}>
              <Pane title="Build output" head={buildResult && <Badge tone={buildResult.ok ? 'accent' : 'warn'}>{buildResult.ok ? 'done' : 'failed'}</Badge>}>
                <div className="flex h-full min-h-0 flex-col">
                  {buildResult && <div className={cn('shrink-0 border-b border-line px-3 py-1.5 text-xs', buildResult.ok ? 'text-ok' : 'text-danger')}>{buildResult.text}</div>}
                  <div className="min-h-0 flex-1">
                    <LogView text={buildOutput} filename="docker-build.log" tone={buildResult && !buildResult.ok ? 'danger' : 'default'}
                      empty={<Empty icon="Hammer" title={building ? 'Building' : 'No build yet'} hint={building ? 'Waiting for the daemon to finish.' : 'Write a Dockerfile, set a tag and choose Build.'} />} />
                  </div>
                </div>
              </Pane>
            </Panel>
          </PanelGroup>
        )}
      </div>
    </div>
  );
}

export default function DockerUI(props) {
  return <ConfirmProvider><DockerUIInner {...props} /></ConfirmProvider>;
}
