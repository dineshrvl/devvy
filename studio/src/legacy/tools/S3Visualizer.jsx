import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Badge, Button, ConnectionsButton, Empty, Handle, Icon, IconButton, MissingVars, NotConnected, BackendOffline, Note, PaneHead, Panel, PanelGroup,
  Segmented, Select, TextInput, Toolbar, cn, copyText, download, errorText, formatBytes, isUnreachable, readOnlyEditorOptions, useVars, backendBase,
} from '@/kit';
import { CONNECTION_KEYS, resolveConnection, useConnections } from '@/lib/connections';
import { ConfirmProvider, Modal, SortHead, Spinner, rowCls, tdCls, thCls, useConfirm } from '@/devops/ui';
import { S3ProfileDialog } from '@/devops/S3Profile';
import {
  LIST_LIMIT, PREVIEW_FULL_LIMIT, S3_PROBLEM_TEXT, arrangeS3Objects, classifyS3Error, formatDateTime, looksLikeText, relativeTime,
  s3BaseName, s3Breadcrumbs, s3Credentials, s3HttpUrl, s3ParentPrefix, s3PreviewKind, s3ProfileProblems, s3RouteProblem, s3Totals, s3UploadForm, s3Uri,
} from '@/devops/core';

/** axios errors of blob requests carry the JSON error as a Blob: read it. */
async function readError(e) {
  const d = e?.response?.data;
  if (typeof Blob !== 'undefined' && d instanceof Blob) {
    try { const t = await d.text(); try { return JSON.parse(t).detail ?? t; } catch { return t; } } catch { /* fall through */ }
  }
  return errorText(e);
}

/**
 * Credentials are only ever sent in a request body. A backend from before that rule has an upload
 * route that reads them from the URL: this finds out (once per session, from the backend's own
 * OpenAPI document) so the screen can refuse to upload rather than send them that way.
 * Resolves to a message for the user, or null when the route is fine or could not be checked;
 * in the second case the upload still sends body fields only, which an old backend rejects.
 */
let uploadRouteCheck = null;
function checkUploadRoute() {
  uploadRouteCheck ??= fetch(`${backendBase()}/openapi.json`, { signal: AbortSignal.timeout(4000) })
    .then((r) => r.json()).then(s3RouteProblem)
    .catch(() => { uploadRouteCheck = null; return null; });
  return uploadRouteCheck;
}

function S3VisualizerInner({ tab, setTabs, editorTheme }) {
  const confirm = useConfirm();
  useVars(); // re-render when the active environment's variables change
  const [profiles, setProfiles] = useConnections(CONNECTION_KEYS.s3, []);
  const list = Array.isArray(profiles) ? profiles : [];
  const saved = tab.data ?? {};
  const [profileId, setProfileId] = useState(saved.profileId ?? null);
  const [bucket, setBucket] = useState(saved.bucket ?? '');
  const [prefix, setPrefix] = useState(saved.prefix ?? '');
  const [editing, setEditing] = useState(undefined); // undefined closed, null new, profile edit
  const [buckets, setBuckets] = useState(null);
  const [bucketFilter, setBucketFilter] = useState('');
  const [bucketsLoading, setBucketsLoading] = useState(false);
  const [problem, setProblem] = useState(null); // { kind, detail }
  const [missing, setMissing] = useState([]);
  const [objects, setObjects] = useState([]);
  const [objectsLoading, setObjectsLoading] = useState(false);
  const [objectsError, setObjectsError] = useState(null);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState('name');
  const [desc, setDesc] = useState(false);
  const [checked, setChecked] = useState(() => new Set());
  const [current, setCurrent] = useState(null); // selected object
  const [detailTab, setDetailTab] = useState('preview');
  const [preview, setPreview] = useState(null); // { state, kind, ... }
  const [presigned, setPresigned] = useState(null); // { key, url, at }
  const [uploads, setUploads] = useState([]); // { id, name, size, done, state, error }
  const [dragging, setDragging] = useState(false);
  const [pathDraft, setPathDraft] = useState(null);
  const alive = useRef(true);
  const objectUrl = useRef(null);
  const listSeq = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }; }, []);

  const profile = list.find((p) => p.id === profileId) ?? (list.length === 1 ? list[0] : null);
  const profileProblems = profile ? s3ProfileProblems(profile) : [];

  useEffect(() => {
    setTabs((prev) => prev.map((t) => (t.tabId === tab.tabId ? { ...t, data: { ...t.data, profileId: profile?.id ?? null, bucket, prefix } } : t)));
  }, [profile?.id, bucket, prefix, tab.tabId, setTabs]);

  /** Credentials for a request, with {{variables}} filled in. Null (and a message) when something is missing. */
  const creds = useCallback(() => {
    if (!profile) return null;
    const { value, missing: m } = resolveConnection(profile);
    setMissing(m);
    if (m.length) return null;
    return s3Credentials(value);
  }, [profile]);

  const fail = async (e) => {
    const detail = await readError(e);
    return { kind: classifyS3Error(detail, isUnreachable(e)), detail };
  };

  const loadBuckets = useCallback(async () => {
    const c = creds();
    if (!c) { setBuckets(null); return; }
    setBucketsLoading(true);
    try {
      const r = await axios.post('/api/s3/list-buckets', c);
      if (!alive.current) return;
      setBuckets(Array.isArray(r?.data?.buckets) ? r.data.buckets : []);
      setProblem(null);
    } catch (e) {
      const p = await fail(e);
      if (alive.current) { setProblem(p); setBuckets(null); }
    } finally {
      if (alive.current) setBucketsLoading(false);
    }
  }, [creds]);

  const loadObjects = useCallback(async (b = bucket, p = prefix) => {
    if (!b) return;
    const c = creds();
    if (!c) return;
    const seq = ++listSeq.current;
    setObjectsLoading(true); setObjectsError(null);
    try {
      const r = await axios.post('/api/s3/list-objects', { ...c, bucket: b, prefix: p });
      if (!alive.current || seq !== listSeq.current) return;
      setObjects(Array.isArray(r?.data?.objects) ? r.data.objects : []);
    } catch (e) {
      const pr = await fail(e);
      if (alive.current && seq === listSeq.current) { setObjects([]); setObjectsError(pr); }
    } finally {
      if (alive.current && seq === listSeq.current) setObjectsLoading(false);
    }
  }, [bucket, prefix, creds]);

  // A profile that can be used: list its buckets.
  const profileKey = profile ? JSON.stringify([profile.id, profile.accessKeyId, profile.secretAccessKey, profile.region, profile.endpoint]) : '';
  useEffect(() => {
    setBuckets(null); setProblem(null);
    if (profile && profileProblems.length === 0) void loadBuckets();
  }, [profileKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setChecked(new Set()); setCurrent(null); setFilter('');
    if (bucket && profile && profileProblems.length === 0) void loadObjects(bucket, prefix); else setObjects([]);
  }, [bucket, prefix, profileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (b, p = '') => { setBucket(b); setPrefix(p); setPathDraft(null); };
  const body = (key) => ({ ...creds(), bucket, key });

  /* ---------- object actions ---------- */
  const fetchBlob = async (key) => (await axios.post('/api/s3/download', body(key), { responseType: 'blob' })).data;

  const downloadObject = async (o) => {
    if (!creds()) return;
    const t = toast.loading(`Downloading ${o.name}`);
    try { download(await fetchBlob(o.key), s3BaseName(o.key)); toast.success(`Downloaded ${o.name}`, { id: t }); }
    catch (e) { toast.error(await readError(e), { id: t }); }
  };

  const openPreview = useCallback(async (o) => {
    if (objectUrl.current) { URL.revokeObjectURL(objectUrl.current); objectUrl.current = null; }
    const kind = s3PreviewKind(o.key);
    if (!creds()) return;
    if (['pdf', 'audio', 'video'].includes(kind.kind) || (kind.kind === 'binary')) {
      setPreview({ state: 'none', key: o.key, reason: kind.kind === 'binary' ? `No preview for .${kind.ext} files. Download the object to open it.` : `${kind.kind.toUpperCase()} files are not previewed here. Download the object to open it.` });
      return;
    }
    setPreview({ state: 'loading', key: o.key });
    try {
      if ((o.size ?? 0) > PREVIEW_FULL_LIMIT) {
        if (kind.kind === 'image') { setPreview({ state: 'none', key: o.key, reason: `Images over ${formatBytes(PREVIEW_FULL_LIMIT)} are not previewed. Download the object to open it.` }); return; }
        const r = await axios.post('/api/s3/preview', body(o.key));
        if (!alive.current) return;
        setPreview({ state: 'ready', key: o.key, kind: 'text', language: kind.language, text: String(r?.data?.content ?? ''), truncated: true });
        return;
      }
      const blob = await fetchBlob(o.key);
      if (!alive.current) return;
      if (kind.kind === 'image') {
        const typed = kind.ext === 'svg' ? new Blob([blob], { type: 'image/svg+xml' }) : blob;
        objectUrl.current = URL.createObjectURL(typed);
        setPreview({ state: 'ready', key: o.key, kind: 'image', url: objectUrl.current, type: blob.type });
        return;
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (!looksLikeText(bytes)) { setPreview({ state: 'none', key: o.key, reason: 'This object is binary data. Download it to open it.' }); return; }
      let text = new TextDecoder('utf-8').decode(bytes);
      if (kind.kind === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* JSON lines or invalid JSON: show as is */ } }
      if (kind.kind === 'table') {
        const Papa = (await import('papaparse')).default;
        const parsed = Papa.parse(text, { skipEmptyLines: true, preview: 501, delimiter: kind.ext === 'tsv' ? '\t' : undefined });
        if (!alive.current) return;
        setPreview({ state: 'ready', key: o.key, kind: 'table', rows: parsed.data ?? [], text, language: 'plaintext', more: (parsed.data?.length ?? 0) > 500 });
        return;
      }
      setPreview({ state: 'ready', key: o.key, kind: 'text', language: kind.language, text });
    } catch (e) {
      const detail = await readError(e);
      if (alive.current) setPreview({ state: 'error', key: o.key, error: detail });
    }
  }, [bucket, creds]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (o) => {
    if (o.isFolder) { go(bucket, o.key); return; }
    setCurrent(o); setPresigned(null); setDetailTab('preview');
    void openPreview(o);
  };

  const presign = async (o) => {
    if (!creds()) return;
    try {
      const r = await axios.post('/api/s3/presigned-url', body(o.key));
      const url = r?.data?.url;
      if (!url) throw new Error('The backend returned no URL.');
      setPresigned({ key: o.key, url, at: Date.now() });
      await copyText(url, 'Presigned URL copied (valid for 1 hour)');
    } catch (e) { toast.error(await readError(e)); }
  };

  const deleteObjects = async (items) => {
    const files = items.filter((o) => !o.isFolder);
    if (!files.length || !creds()) return;
    const ok = await confirm({
      title: files.length === 1 ? 'Delete this object?' : `Delete ${files.length} objects?`, danger: true, confirmLabel: files.length === 1 ? 'Delete object' : `Delete ${files.length} objects`,
      subject: files.slice(0, 12).map((o) => s3Uri(bucket, o.key)).join('\n') + (files.length > 12 ? `\n... and ${files.length - 12} more` : ''),
      body: 'The object is removed from the bucket. Unless the bucket has versioning turned on, this cannot be undone.',
    });
    if (!ok) return;
    let done = 0; const failed = [];
    const t = toast.loading(`Deleting 0 of ${files.length}`);
    for (const o of files) {
      try { await axios.post('/api/s3/delete', body(o.key)); done++; toast.loading(`Deleting ${done} of ${files.length}`, { id: t }); }
      catch (e) { failed.push(`${o.name}: ${await readError(e)}`); }
    }
    if (failed.length) toast.error(`${failed.length} not deleted. ${failed[0]}`, { id: t, duration: 6000 }); else toast.success(`Deleted ${done} object${done === 1 ? '' : 's'}`, { id: t });
    if (current && files.some((f) => f.key === current.key)) { setCurrent(null); setPreview(null); }
    setChecked(new Set());
    void loadObjects();
  };

  /* ---------- upload ---------- */
  const upload = async (fileList) => {
    const files = [...(fileList ?? [])].filter((f) => f && f.name);
    if (!files.length || !bucket) return;
    const c = creds();
    if (!c) return;
    const outdated = await checkUploadRoute();
    if (outdated) { toast.error(outdated, { duration: 12000 }); return; }
    const existing = new Set(objects.map((o) => o.key));
    const clash = files.filter((f) => existing.has(prefix + f.name));
    if (clash.length && !(await confirm({ title: clash.length === 1 ? 'Replace the existing object?' : `Replace ${clash.length} existing objects?`, confirmLabel: 'Replace', danger: true, subject: clash.map((f) => s3Uri(bucket, prefix + f.name)).join('\n') }))) return;
    const batch = files.map((f, i) => ({ id: `${Date.now()}-${i}`, name: f.name, size: f.size, done: 0, state: 'waiting' }));
    setUploads((u) => [...batch, ...u].slice(0, 50));
    const patch = (id, p) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...p } : x)));
    for (let i = 0; i < files.length; i++) {
      const f = files[i]; const id = batch[i].id;
      patch(id, { state: 'uploading' });
      try {
        // Credentials, bucket and prefix are form fields in the body. Never pass `params` here.
        await axios.post('/api/s3/upload', s3UploadForm(f, c, bucket, prefix), { onUploadProgress: (ev) => patch(id, { done: ev.loaded ?? 0 }) });
        patch(id, { state: 'done', done: f.size });
      } catch (e) { patch(id, { state: 'failed', error: await readError(e) }); }
    }
    if (alive.current) void loadObjects();
  };

  /* ---------- derived ---------- */
  const shown = useMemo(() => arrangeS3Objects(objects, filter, sort, desc), [objects, filter, sort, desc]);
  const totals = useMemo(() => s3Totals(objects), [objects]);
  const crumbs = bucket ? s3Breadcrumbs(bucket, prefix) : [];
  const shownBuckets = (buckets ?? []).filter((b) => !bucketFilter.trim() || b.name.toLowerCase().includes(bucketFilter.trim().toLowerCase()));
  const checkedObjects = objects.filter((o) => checked.has(o.key) && !o.isFolder);
  const fileKeys = shown.filter((o) => !o.isFolder).map((o) => o.key);
  const allChecked = fileKeys.length > 0 && fileKeys.every((k) => checked.has(k));
  const setSortBy = (k) => { if (sort === k) setDesc((d) => !d); else { setSort(k); setDesc(k !== 'name'); } };
  const uploading = uploads.some((u) => u.state === 'uploading' || u.state === 'waiting');

  const saveProfile = (p) => {
    setProfiles(list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]);
    setProfileId(p.id); setEditing(undefined);
    toast.success('Profile saved');
  };
  const deleteProfile = async (p) => {
    if (!(await confirm({ title: 'Delete this profile?', danger: true, confirmLabel: 'Delete profile', subject: p.name, body: 'Only the saved credentials are removed. Nothing in the bucket changes.' }))) return;
    setProfiles(list.filter((x) => x.id !== p.id));
    if (profileId === p.id) { setProfileId(null); setBucket(''); setPrefix(''); }
    setEditing(undefined);
  };

  const profileDialog = (
    <S3ProfileDialog open={editing !== undefined} profile={editing ?? null} names={list.map((p) => p.name)} onClose={() => setEditing(undefined)} onSave={saveProfile} onDelete={deleteProfile} />
  );

  /* ---------- states before the browser ---------- */
  if (problem?.kind === 'backend') return <>{profileDialog}<BackendOffline feature="S3 Visualizer" onRetry={loadBuckets} /></>;
  if (!list.length) {
    return <>{profileDialog}
      <NotConnected icon="Cloud" title="No S3 credentials yet" action={<><Button variant="primary" onClick={() => setEditing(null)}><Icon name="Plus" size={13} />Add profile</Button><ConnectionsButton /></>}
        steps={[
          'Add a profile with an access key ID, a secret access key and a region.',
          <>For LocalStack, MinIO or Cloudflare R2, also set the endpoint URL (LocalStack: <code className="font-mono">http://localhost:4566</code>, keys <code className="font-mono">test</code> / <code className="font-mono">test</code>).</>,
          <>To keep the secret across restarts, store it as a secret variable and enter <code className="font-mono">{'{{aws_secret_access_key}}'}</code> in the profile.</>,
        ]}>
        S3 Visualizer needs credentials for Amazon S3 or an S3-compatible store.
      </NotConnected></>;
  }

  const toolbar = (
    <Toolbar right={<>
      {bucket && <>
        <label className={cn('inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 text-xs text-fg hover:bg-hover', uploading && 'pointer-events-none opacity-40')}>
          <input type="file" multiple className="hidden" onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
          <Icon name="Upload" size={13} />Upload
        </label>
        <IconButton label="Refresh" icon="RefreshCw" onClick={() => loadObjects()} disabled={objectsLoading} />
      </>}
    </>}>
      <Icon name="KeyRound" size={13} className="text-fg-subtle" />
      <Select className="w-48" value={profile?.id ?? '__none'} onChange={(v) => { if (v !== '__none') { setProfileId(v); setBucket(''); setPrefix(''); } }}
        choices={[...(profile ? [] : [{ value: '__none', label: 'Choose a profile' }]), ...list.map((p) => ({ value: p.id, label: p.name || '(unnamed)' }))]} />
      <IconButton label="Edit profile" icon="Pencil" disabled={!profile} onClick={() => setEditing(profile)} />
      <IconButton label="New profile" icon="Plus" onClick={() => setEditing(null)} />
      {profile && <span className="truncate font-mono text-2xs text-fg-subtle">{profile.endpoint ? profile.endpoint : 'Amazon S3'} · {profile.region}</span>}
      {(bucketsLoading || objectsLoading) && <Spinner />}
    </Toolbar>
  );

  let blocked = null;
  if (!profile) blocked = <Empty icon="KeyRound" title="Choose a profile" hint="Pick the credentials to browse with, in the toolbar above." />;
  else if (profileProblems.length) {
    blocked = <NotConnected icon="KeyRound" title={`Profile "${profile.name}" is incomplete`} steps={profileProblems} action={<Button variant="primary" onClick={() => setEditing(profile)}><Icon name="Pencil" size={13} />Edit profile</Button>}>
      Credentials are needed before anything can be listed.
    </NotConnected>;
  } else if (missing.length) {
    blocked = <div className="p-4"><MissingVars names={missing} /><div className="mt-2"><Button onClick={loadBuckets}><Icon name="RefreshCw" size={13} />Try again</Button></div></div>;
  } else if (problem) {
    blocked = <NotConnected icon="Cloud" title={problem.kind === 'credentials' ? 'The credentials were rejected' : problem.kind === 'endpoint' ? 'The endpoint could not be reached' : problem.kind === 'denied' ? 'Not allowed to list buckets' : 'Could not list buckets'}
      detail={problem.detail} onRetry={loadBuckets} retrying={bucketsLoading}
      action={<Button onClick={() => setEditing(profile)}><Icon name="Pencil" size={13} />Edit profile</Button>}
      steps={problem.kind === 'denied' ? ['If you know a bucket name these credentials may read, type it into the path field below and press Enter.'] : undefined}>
      {S3_PROBLEM_TEXT[problem.kind]}
      {problem.kind === 'denied' && (
        <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('b')?.toString().trim().replace(/^s3:\/\//, '') ?? ''; if (v) { const [b, ...rest] = v.split('/'); setProblem(null); setBuckets([]); go(b, rest.join('/')); } }}>
          <TextInput name="b" placeholder="bucket-name/optional/prefix/" className="font-mono" /><Button type="submit">Open</Button>
        </form>
      )}
    </NotConnected>;
  }

  const bucketsPane = (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <PaneHead title="Buckets" right={<IconButton label="Reload buckets" icon="RefreshCw" onClick={loadBuckets} />}><span className="text-2xs text-fg-subtle">{buckets?.length ?? 0}</span></PaneHead>
      <div className="shrink-0 border-b border-line p-1.5">
        <TextInput value={bucketFilter} onChange={(e) => setBucketFilter(e.target.value)} placeholder="Filter buckets" aria-label="Filter buckets" className="h-6" />
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-auto py-1">
        {buckets && buckets.length === 0 && <div className="px-3 py-2 text-xs text-fg-subtle">These credentials see no buckets.</div>}
        {shownBuckets.map((b) => (
          <button key={b.name} type="button" onClick={() => go(b.name)} title={b.creationDate ? `Created ${formatDateTime(b.creationDate)}` : b.name}
            className={cn('flex h-7 w-full items-center gap-2 px-3 text-left text-xs hover:bg-hover/60', bucket === b.name ? 'bg-accent/10 text-accent' : 'text-fg')}>
            <Icon name="Database" size={13} className="shrink-0 opacity-70" /><span className="truncate">{b.name}</span>
          </button>
        ))}
        {bucket && buckets && !buckets.some((b) => b.name === bucket) && (
          <div className="flex h-7 items-center gap-2 bg-accent/10 px-3 text-xs text-accent"><Icon name="Database" size={13} className="shrink-0 opacity-70" /><span className="truncate">{bucket}</span></div>
        )}
      </div>
    </div>
  );

  const objectsPane = !bucket ? <Empty icon="Database" title="Choose a bucket" hint="Its folders and objects are listed here." /> : (
    <div className={cn('relative flex h-full min-h-0 flex-col bg-panel', dragging && 'ring-2 ring-inset ring-accent')}
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void upload(e.dataTransfer?.files); }}>
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2">
        <IconButton label="Up one level" icon="CornerLeftUp" disabled={!prefix} onClick={() => go(bucket, s3ParentPrefix(prefix))} />
        {pathDraft === null ? (
          <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-xs" onDoubleClick={() => setPathDraft(prefix)}>
            {crumbs.map((c, i) => (
              <React.Fragment key={c.prefix}>
                {i > 0 && <Icon name="ChevronRight" size={12} className="shrink-0 text-fg-subtle" />}
                <button type="button" onClick={() => go(bucket, c.prefix)} className={cn('truncate rounded px-1 py-0.5 hover:bg-hover', i === crumbs.length - 1 ? 'font-medium text-fg' : 'text-fg-muted')}>{c.label}</button>
              </React.Fragment>
            ))}
            <IconButton label="Type a prefix (lists keys that start with it)" icon="Pencil" size={12} className="h-5 w-5" onClick={() => setPathDraft(prefix)} />
          </div>
        ) : (
          <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); go(bucket, pathDraft.replace(/^\/+/, '')); }}>
            <span className="shrink-0 font-mono text-2xs text-fg-subtle">s3://{bucket}/</span>
            <TextInput autoFocus value={pathDraft} onChange={(e) => setPathDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setPathDraft(null); }} onBlur={() => setPathDraft(null)}
              placeholder="prefix, for example logs/2025-" aria-label="Prefix" className="h-6 font-mono" />
          </form>
        )}
        <IconButton label="Copy s3:// URI of this location" icon="Copy" onClick={() => copyText(s3Uri(bucket, prefix))} />
        <div className="relative w-44 shrink-0">
          <Icon name="Search" size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter this listing" aria-label="Filter objects" className="h-6 pl-6" />
        </div>
      </div>
      {checkedObjects.length > 0 && (
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line bg-accent/10 px-3 text-xs text-fg">
          <span>{checkedObjects.length} selected, {formatBytes(checkedObjects.reduce((n, o) => n + (o.size ?? 0), 0))}</span>
          <Button className="h-6" onClick={async () => { for (const o of checkedObjects) await downloadObject(o); }}><Icon name="Download" size={12} />Download</Button>
          <Button className="h-6" onClick={() => copyText(checkedObjects.map((o) => s3Uri(bucket, o.key)).join('\n'), 'URIs copied')}><Icon name="Copy" size={12} />Copy URIs</Button>
          <Button variant="danger" className="h-6" onClick={() => deleteObjects(checkedObjects)}><Icon name="Trash2" size={12} />Delete</Button>
          <Button variant="ghost" className="ml-auto h-6" onClick={() => setChecked(new Set())}>Clear selection</Button>
        </div>
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        {objectsError ? (
          <NotConnected icon="Cloud" title="Could not list this location" detail={objectsError.detail} onRetry={() => loadObjects()}>{S3_PROBLEM_TEXT[objectsError.kind]}</NotConnected>
        ) : shown.length === 0 ? (
          objectsLoading ? <div className="flex h-full items-center justify-center"><Spinner size={16} /></div>
            : <Empty icon="FolderOpen" title={objects.length ? 'Nothing matches the filter' : prefix ? 'No objects under this prefix' : 'This bucket is empty'} hint={objects.length ? undefined : 'Drop files here or choose Upload.'} />
        ) : (
          <table className="w-full border-collapse">
            <thead><tr>
              <th className={cn(thCls, 'w-8 px-2')}><input type="checkbox" aria-label="Select all files" className="accent-[rgb(var(--accent))]" checked={allChecked} onChange={() => setChecked(allChecked ? new Set() : new Set(fileKeys))} /></th>
              <SortHead label="Name" active={sort === 'name'} desc={desc} onClick={() => setSortBy('name')} className="px-1" />
              <SortHead label="Size" active={sort === 'size'} desc={desc} onClick={() => setSortBy('size')} className="w-24 text-right" />
              <SortHead label="Modified" active={sort === 'modified'} desc={desc} onClick={() => setSortBy('modified')} className="w-36" />
              <th className={cn(thCls, 'w-32 text-right')}>Actions</th>
            </tr></thead>
            <tbody>
              {shown.map((o) => (
                <tr key={o.key} className={cn(rowCls, 'cursor-pointer', current?.key === o.key && 'bg-accent/10')} onClick={() => select(o)}>
                  <td className={cn(tdCls, 'px-2')} onClick={(e) => e.stopPropagation()}>
                    {!o.isFolder && <input type="checkbox" aria-label={`Select ${o.name}`} className="accent-[rgb(var(--accent))]" checked={checked.has(o.key)}
                      onChange={() => setChecked((s) => { const n = new Set(s); if (n.has(o.key)) n.delete(o.key); else n.add(o.key); return n; })} />}
                  </td>
                  <td className={cn(tdCls, 'max-w-0 px-1')}>
                    <div className="flex items-center gap-2">
                      <Icon name={o.isFolder ? 'Folder' : fileIcon(o.key)} size={14} className={cn('shrink-0', o.isFolder ? 'text-accent' : 'text-fg-subtle')} />
                      <span className="truncate" title={o.key}>{o.name}{o.isFolder ? '/' : ''}</span>
                    </div>
                  </td>
                  <td className={cn(tdCls, 'whitespace-nowrap text-right tabular-nums text-fg-muted')}>{o.isFolder ? '' : formatBytes(o.size ?? 0)}</td>
                  <td className={cn(tdCls, 'whitespace-nowrap text-fg-muted')} title={o.isFolder ? '' : formatDateTime(o.lastModified)}>{o.isFolder ? '' : relativeTime(o.lastModified)}</td>
                  <td className={cn(tdCls, 'text-right')} onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-0.5 opacity-60 group-hover:opacity-100">
                      <IconButton label="Copy s3:// URI" icon="Copy" onClick={() => copyText(s3Uri(bucket, o.key))} />
                      {!o.isFolder && <>
                        <IconButton label="Download" icon="Download" onClick={() => downloadObject(o)} />
                        <IconButton label="Copy presigned URL (1 hour)" icon="Link" onClick={() => presign(o)} />
                        <IconButton label="Delete" icon="Trash2" className="hover:text-danger" onClick={() => deleteObjects([o])} />
                      </>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {uploads.length > 0 && (
        <div className="scroll-thin max-h-28 shrink-0 overflow-auto border-t border-line">
          <div className="flex h-6 items-center justify-between px-3"><span className="eyebrow">Uploads</span>{!uploading && <button type="button" className="text-2xs text-fg-subtle hover:text-fg" onClick={() => setUploads([])}>Clear</button>}</div>
          {uploads.map((u) => (
            <div key={u.id} className="flex h-6 items-center gap-2 px-3 text-2xs">
              <span className="w-48 truncate text-fg">{u.name}</span>
              <div className="h-1 flex-1 overflow-hidden rounded bg-raised"><div className={cn('h-full', u.state === 'failed' ? 'bg-danger' : 'bg-accent')} style={{ width: `${u.size ? Math.min(100, (u.done / u.size) * 100) : u.state === 'done' ? 100 : 0}%` }} /></div>
              <span className={cn('w-56 truncate text-right', u.state === 'failed' ? 'text-danger' : 'text-fg-subtle')} title={u.error}>
                {u.state === 'failed' ? u.error : u.state === 'done' ? `Done, ${formatBytes(u.size)}` : u.state === 'waiting' ? 'Waiting' : `${formatBytes(u.done)} of ${formatBytes(u.size)}`}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="flex h-6 shrink-0 items-center gap-3 border-t border-line px-3 text-2xs text-fg-subtle">
        <span>{totals.folders} folder{totals.folders === 1 ? '' : 's'}, {totals.files} object{totals.files === 1 ? '' : 's'}, {formatBytes(totals.bytes)}</span>
        {filter && <span>{shown.length} shown</span>}
        {objects.length >= LIST_LIMIT && <span className="text-warn">Only the first {LIST_LIMIT.toLocaleString()} entries are listed. Type a longer prefix (pencil icon) to narrow the listing.</span>}
        <span className="ml-auto">Drop files on the list to upload here</span>
      </div>
      {dragging && <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-canvas/70 text-[13px] font-medium text-accent">Drop to upload to {s3Uri(bucket, prefix)}</div>}
    </div>
  );

  const detailPane = current && (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <PaneHead title="Object" right={<>
        <IconButton label="Download" icon="Download" onClick={() => downloadObject(current)} />
        {preview?.state === 'ready' && preview.text != null && <IconButton label="Copy content" icon="Copy" onClick={() => copyText(preview.text)} />}
        <IconButton label="Close" icon="X" onClick={() => { setCurrent(null); setPreview(null); }} />
      </>}>
        <span className="truncate text-xs text-fg" title={current.key}>{current.name}</span>
      </PaneHead>
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-2">
        <Segmented value={detailTab} onChange={setDetailTab} items={[{ value: 'preview', label: 'Preview' }, { value: 'details', label: 'Details' }]} />
        {detailTab === 'preview' && preview?.truncated && <Badge tone="warn">first 10,000 characters</Badge>}
        {detailTab === 'preview' && preview?.kind === 'table' && <span className="text-2xs text-fg-subtle">{Math.min(500, Math.max(0, preview.rows.length - 1))} rows{preview.more ? ' (first 500)' : ''}</span>}
      </div>
      <div className="min-h-0 flex-1">
        {detailTab === 'details' ? (
          <div className="scroll-thin h-full overflow-auto p-3">
            <dl className="flex flex-col gap-2.5 text-xs">
              {[
                ['Key', current.key], ['S3 URI', s3Uri(bucket, current.key)], ['Object URL', s3HttpUrl(profile, bucket, current.key)],
                ['Size', `${formatBytes(current.size ?? 0)} (${(current.size ?? 0).toLocaleString()} bytes)`], ['Last modified', `${formatDateTime(current.lastModified)} (${relativeTime(current.lastModified)})`],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-2xs font-medium text-fg-muted">{k}</dt>
                  <dd className="mt-0.5 flex items-start gap-1"><span className="min-w-0 flex-1 break-all font-mono text-fg">{v}</span><IconButton label={`Copy ${k.toLowerCase()}`} icon="Copy" className="h-5 w-5" size={12} onClick={() => copyText(String(v))} /></dd>
                </div>
              ))}
            </dl>
            <div className="mt-2 text-2xs text-fg-subtle">The object URL only opens when the object is public. Content type, storage class, ETag, tags and versions are not available from this backend.</div>
            <div className="mt-4 rounded-lg border border-line p-2.5">
              <div className="flex items-center justify-between"><span className="eyebrow">Presigned URL</span><Button className="h-6" onClick={() => presign(current)}><Icon name="Link" size={12} />Create and copy</Button></div>
              <div className="mt-1 text-2xs text-fg-subtle">A link that lets anyone download this object without credentials. Valid for 1 hour (fixed by the backend).</div>
              {presigned?.key === current.key && <>
                <textarea readOnly value={presigned.url} rows={4} className="scroll-thin mt-2 w-full resize-none rounded-md border border-line bg-raised p-1.5 font-mono text-2xs text-fg" onFocus={(e) => e.target.select()} />
                <div className="mt-1 flex items-center gap-2 text-2xs text-fg-subtle"><span>Expires {formatDateTime(presigned.at + 3600_000)}</span>
                  <button type="button" className="underline" onClick={() => copyText(presigned.url)}>Copy</button>
                  <button type="button" className="underline" onClick={() => copyText(`curl -L -o ${JSON.stringify(s3BaseName(current.key))} ${JSON.stringify(presigned.url)}`, 'curl command copied')}>Copy as curl</button></div>
              </>}
            </div>
          </div>
        ) : !preview || preview.state === 'loading' ? <div className="flex h-full items-center justify-center"><Spinner size={16} /></div>
          : preview.state === 'error' ? <div className="p-3"><Note tone="danger">{preview.error}</Note></div>
          : preview.state === 'none' ? <Empty icon="File" title="No preview" hint={preview.reason}><Button onClick={() => downloadObject(current)}><Icon name="Download" size={13} />Download</Button></Empty>
          : preview.kind === 'image' ? <div className="checker scroll-thin flex h-full items-center justify-center overflow-auto p-3"><img src={preview.url} alt={current.name} className="max-h-full max-w-full object-contain" /></div>
          : preview.kind === 'table' ? (
            <div className="scroll-thin h-full overflow-auto">
              <table className="border-collapse text-xs">
                <thead><tr>{(preview.rows[0] ?? []).map((h, i) => <th key={i} className={thCls}>{String(h)}</th>)}</tr></thead>
                <tbody>{preview.rows.slice(1, 501).map((r, i) => <tr key={i} className={rowCls}>{r.map((c, j) => <td key={j} className={cn(tdCls, 'h-6 max-w-[320px] truncate whitespace-nowrap font-mono')} title={String(c)}>{String(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          ) : <Editor value={preview.text} language={preview.language} theme={editorTheme} options={readOnlyEditorOptions} />}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {profileDialog}
      {toolbar}
      <div className="min-h-0 flex-1">
        {blocked ?? (
          <PanelGroup direction="horizontal" autoSaveId="devvy:s3:main">
            <Panel id="buckets" order={1} defaultSize={18} minSize={12} maxSize={35}>{bucketsPane}</Panel>
            <Handle />
            <Panel id="objects" order={2} defaultSize={current ? 47 : 82} minSize={30}>{objectsPane}</Panel>
            {current && <><Handle /><Panel id="detail" order={3} defaultSize={35} minSize={20}>{detailPane}</Panel></>}
          </PanelGroup>
        )}
      </div>
    </div>
  );
}

function fileIcon(key) {
  const k = s3PreviewKind(key).kind;
  return k === 'image' ? 'FileImage' : k === 'json' ? 'FileBraces' : k === 'table' ? 'FileSpreadsheet' : k === 'text' ? 'FileText' : 'File';
}

export default function S3Visualizer(props) {
  return <ConfirmProvider><S3VisualizerInner {...props} /></ConfirmProvider>;
}
