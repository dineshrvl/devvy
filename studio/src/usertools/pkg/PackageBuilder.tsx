/**
 * The Tool Builder for onboarded tools (devvy-tool.json version 2): "Add a tool" from a folder, a
 * zip, a Git URL, a manifest or the engine's library (`devvy-tool dev`), and a tool's page with its
 * details, trust, the live test panel (health, manifest, token, contract cases; or the sandbox's
 * cases for a client-side tool), a sample run, and how to publish it to the team. Loaded lazily.
 */
import { shortName } from '~/platform/edition';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { Output } from '~/core/types';
import { useStore, type UserToolDef } from '~/state/store';
import { Badge, Button, Empty, Icon, IconButton, Segmented, TextInput } from '~/components/ui';
import { askConfirm } from '~/components/ask';
import { api } from '~/platform/api';
import { HOSTED } from '~/platform/hosted';
import { openExternal } from '~/platform/host';
import { requireFeature } from '~/platform/license';
import { copyText, downloadText } from '~/lib/util';
import { OutputView } from '~/workbench/OutputView';
import { parseManifestText, trustSummary } from './manifest.mjs';
import { addFromFolder, addFromGit, addFromManifest, addFromZip, engineTools, fromEngine, InvalidTool, removeTool, testTool, needsEngine, type Check, type EngineTool } from './install';
import { buildRequest, callPackage, replyToOutput, runsWhere } from './run';
import { trustPrompt } from './trust';
import { PackageFrame } from './PackageWebAppView';

export const ONBOARD_DOCS_URL = 'https://github.com/dineshrvl/devvy/blob/main/docs/guide/onboard-a-tool.md';
type Source = 'folder' | 'zip' | 'git' | 'manifest' | 'engine';

function Issues({ error }: { error: string | null }) {
  if (!error) return null;
  return <div role="alert" className="mt-2 whitespace-pre-wrap rounded-lg border border-danger/40 bg-danger/10 p-2.5 text-2xs text-fg">{error}</div>;
}

export function PackageAdd({ onAdded, onCancel, canBuild }: { onAdded: (id: string) => void; onCancel: () => void; canBuild: boolean }) {
  const [src, setSrc] = useState<Source>(HOSTED ? 'zip' : 'folder');
  const [path, setPath] = useState('');
  const [git, setGit] = useState('');
  const [ref, setRef] = useState('');
  const [manifest, setManifest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [library, setLibrary] = useState<EngineTool[] | null>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const preview = useMemo(() => (manifest.trim() ? parseManifestText(manifest) : null), [manifest]);
  useEffect(() => {
    if (src !== 'engine' || HOSTED) return;
    engineTools().then(setLibrary, (e) => { setLibrary([]); setError((e as Error).message); });
  }, [src]);
  const run = async (fn: () => Promise<{ def: UserToolDef; replaced: boolean; engine?: EngineTool }>) => {
    if (!canBuild && !requireFeature('tool-builder')) return;
    setBusy(true); setError(null);
    try {
      const r = await fn();
      const missing = r.engine?.runtimes?.filter((x) => !x.ok) ?? [];
      toast.success(`${r.replaced ? 'Updated' : 'Added'} ${r.def.name} ${r.def.pkg?.manifest.version ?? ''}`);
      if (missing.length) toast.warning(missing.map((x) => x.message).join('\n'));
      onAdded(r.def.id);
    } catch (e) { setError(e instanceof InvalidTool ? e.message : (e as Error).message); }
    finally { setBusy(false); }
  };
  const items: { value: Source; label: string }[] = [
    ...(!HOSTED ? [{ value: 'folder' as const, label: 'Folder' }] : []),
    { value: 'zip', label: 'Zip' },
    ...(!HOSTED ? [{ value: 'git' as const, label: 'Git URL' }] : []),
    { value: 'manifest', label: 'Manifest' },
    ...(!HOSTED ? [{ value: 'engine' as const, label: 'From devvy-tool dev' }] : []),
  ];
  return (
    <div className="mx-auto max-w-[760px] p-6">
      <h2 className="text-[15px] font-semibold text-fg">Add a tool</h2>
      <p className="mt-1 text-xs text-fg-muted">
        A tool is a folder: a <code className="font-mono">tool.json</code> with its name, a backend in any language (Python, Java, Rust, Node, Go…) and optional tests; <code className="font-mono">devvy-tool build</code> works out the rest.
        Start one with <code className="font-mono">node tools/devvy-tool/devvy-tool.mjs new my-tool --lang python</code> (from the {shortName()} repository). <button type="button" className="text-accent hover:underline" onClick={() => void openExternal(ONBOARD_DOCS_URL)}>How to onboard a tool</button>
      </p>
      {HOSTED && <p role="note" className="mt-2 rounded-lg border border-line bg-raised/40 p-2 text-2xs text-fg-muted">In the web app you can add client-side tools and tools that call a remote https service. Tools that run a program, a container or a service on your computer need the desktop app or the editor extension.</p>}
      <Segmented className="mt-4" aria-label="Where the tool is" value={src} onChange={(v) => { setSrc(v); setError(null); }} items={items} />
      <div className="mt-3 space-y-2">
        {src === 'folder' && <>
          <p className="text-2xs text-fg-subtle">The tool's folder on this computer: one with a full devvy-tool.json, or a tool.json folder after <code className="font-mono">devvy-tool build</code> (the engine reads the manifest the build wrote in .devvy/). It is linked, not copied: build again, then Reload.</p>
          <div className="flex gap-2"><TextInput className="flex-1 font-mono" placeholder="/home/me/code/checksum-tool" value={path} onChange={(e) => setPath(e.target.value)} aria-label="Folder path" />
            <Button variant="primary" disabled={busy || !path.trim()} onClick={() => void run(() => addFromFolder(path))}>Add</Button></div>
        </>}
        {src === 'zip' && <>
          <p className="text-2xs text-fg-subtle">A package from <code className="font-mono">devvy-tool build</code> (dist/tools/) or <code className="font-mono">pack</code>; its checksums are verified.</p>
          <Button variant="primary" disabled={busy} onClick={() => zipRef.current?.click()}><Icon name="Upload" size={13} />Choose a zip</Button>
          <input ref={zipRef} type="file" hidden accept=".zip,application/zip" aria-label="Tool package" onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f) void run(async () => addFromZip(new Uint8Array(await f.arrayBuffer()), f.name));
          }} />
        </>}
        {src === 'git' && <>
          <p className="text-2xs text-fg-subtle">An https:// Git repository. The engine clones it (shallow, no submodules); the manifest is at the top or in tool/.</p>
          <div className="flex gap-2"><TextInput className="flex-1 font-mono" placeholder="https://github.com/acme/checksum-tool" value={git} onChange={(e) => setGit(e.target.value)} aria-label="Git URL" />
            <TextInput className="w-32 font-mono" placeholder="branch or tag" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Branch or tag" />
            <Button variant="primary" disabled={busy || !git.trim()} onClick={() => void run(() => addFromGit(git, ref))}>Add</Button></div>
        </>}
        {src === 'manifest' && <>
          <p className="text-2xs text-fg-subtle">A devvy-tool.json alone: for a remote HTTP service, or a service or command already on this computer.</p>
          <textarea className="h-56 w-full rounded-lg border border-line bg-raised/40 p-2 font-mono text-2xs text-fg" spellCheck={false} aria-label="devvy-tool.json" value={manifest} onChange={(e) => setManifest(e.target.value)} placeholder='{ "manifestVersion": 2, "id": "my-tool", … }' />
          {preview && (preview.ok
            ? <div className="text-2xs text-ok">✓ Valid: {preview.manifest!.name} {preview.manifest!.version}, {preview.manifest!.frontend.type} + {preview.manifest!.backend.type}{needsEngine(preview.manifest!) ? ' (runs through the local engine)' : ''}</div>
            : <div className="whitespace-pre-wrap text-2xs text-danger">{preview.issues.slice(0, 12).map((i) => `• ${i}`).join('\n')}</div>)}
          <Button variant="primary" disabled={busy || !preview?.ok} onClick={() => void run(() => addFromManifest(manifest))}>Add</Button>
        </>}
        {src === 'engine' && <>
          <p className="text-2xs text-fg-subtle">Tools in the engine's library: added with <code className="font-mono">devvy-tool dev</code> (which registers the folder with the running engine), or before.</p>
          {library === null ? <div className="text-2xs text-fg-subtle">Loading…</div> : !library.length ? <div className="text-2xs text-fg-subtle">None yet. Run <code className="font-mono">node .devvy-tool/devvy-tool.mjs dev</code> in your tool&apos;s repository.</div>
            : <div className="space-y-1">{library.map((t) => (
              <div key={t.id} className="flex items-center gap-2 rounded-lg border border-line bg-raised/40 px-2.5 py-1.5">
                <Icon name={t.manifest?.icon ?? 'Package'} size={14} className="text-fg-subtle" />
                <div className="min-w-0 flex-1"><div className="truncate text-xs text-fg">{t.manifest?.name ?? t.id} <span className="text-fg-subtle">{t.manifest?.version}</span></div>
                  <div className="truncate text-2xs text-fg-subtle">{t.problem ?? `${t.manifest?.backend?.type} backend${t.linked ? ' · linked folder' : ''}`}</div></div>
                <Button disabled={busy || !!t.problem} onClick={() => void run(() => fromEngine(t))}>Add</Button>
              </div>))}</div>}
        </>}
      </div>
      <Issues error={error} />
      <Button variant="ghost" className="mt-4" onClick={onCancel}>Cancel</Button>
    </div>
  );
}

function CheckList({ checks }: { checks: Check[] }) {
  return (
    <ul className="space-y-1" aria-label="Test results">
      {checks.map((c, i) => (
        <li key={i} className="flex items-start gap-2 text-xs">
          <Icon name={c.skipped ? 'MinusCircle' : c.ok ? 'CheckCircle2' : 'XCircle'} size={14} className={c.skipped ? 'mt-0.5 text-fg-subtle' : c.ok ? 'mt-0.5 text-ok' : 'mt-0.5 text-danger'} />
          <span className="min-w-0"><span className="text-fg">{c.name}</span>{c.detail && <span className="block whitespace-pre-wrap break-words text-2xs text-fg-subtle">{c.detail}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

const WHERE: Record<ReturnType<typeof runsWhere>, string> = {
  sandbox: 'In the app\'s sandbox on this device (no network, no access to the app).',
  engine: 'In the Devvy engine on this computer, after you trust it (time and memory limits, declared secrets only).',
  remote: 'On a remote https service, only at the hosts it declares, after you trust it.',
};

export function PackagePanes({ def, canBuild, onAdd, onNew }: { def: UserToolDef; canBuild: boolean; onAdd: () => void; onNew: () => void }) {
  const s = useStore();
  const m = def.pkg!.manifest;
  const [info, setInfo] = useState<EngineTool | null>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [busy, setBusy] = useState('');
  const [out, setOut] = useState<{ o?: Output; error?: string } | null>(null);
  const where = runsWhere(m);
  const load = () => {
    if (!def.pkg!.engine || HOSTED) { setInfo(null); return; }
    api.json<EngineTool>('GET', `/studio/toolhost/tools/${encodeURIComponent(m.id)}`).then(setInfo, () => setInfo(null));
  };
  useEffect(load, [def.pkg, m.id]);
  const act = async (name: string, fn: () => Promise<void>) => { setBusy(name); try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); } };
  const trust = () => act('trust', async () => {
    const t = await api.json<EngineTool>('GET', `/studio/toolhost/tools/${encodeURIComponent(m.id)}`);
    if (!await askConfirm(trustPrompt(t.manifest))) return;
    await api.json('POST', `/studio/toolhost/tools/${encodeURIComponent(m.id)}/trust`, { fingerprint: t.fingerprint });
    load();
  });
  const untrust = () => act('trust', async () => { await api.json('DELETE', `/studio/toolhost/tools/${encodeURIComponent(m.id)}/trust`); load(); });
  const test = () => act('test', async () => setChecks(await testTool(def)));
  const sample = () => act('sample', async () => {
    try {
      const input = Object.fromEntries(m.inputs.filter((i) => i.kind !== 'file').map((i) => [i.id, i.sample ?? '']));
      const { req, files } = await buildRequest(m, { input, files: {}, opt: {} });
      setOut({ o: replyToOutput(await callPackage(def, req, files), m) });
    } catch (e) { setOut({ error: (e as Error).message }); }
  });
  const reload = () => act('reload', async () => {
    const src = def.pkg!.source;
    if (src.kind === 'folder') await addFromFolder(src.ref);
    else if (src.kind === 'git') { const [url, ref] = src.ref.split('#'); await addFromGit(url, ref ?? ''); }
    else if (info) await fromEngine(info, src);
    toast.success('Reloaded from its source.');
    load();
  });
  const remove = () => { void askConfirm({ title: `Remove "${m.name}"?`, body: def.pkg!.engine ? 'It is removed from My tools and from the engine\'s tool library (a linked folder stays where it is).' : 'It is removed from My tools.', confirmLabel: 'Remove', danger: true }).then((ok) => { if (ok) void removeTool(def).then(() => s.set({ editingUserTool: null })); }); };
  const publishCmd = `node .devvy-tool/devvy-tool.mjs publish --to https://devvy.example.com`;
  return (
    <div className="grid h-full min-h-0 grid-cols-1 overflow-auto bg-panel scroll-thin lg:grid-cols-[minmax(280px,360px)_1fr]">
      <div className="space-y-3 border-r border-line p-3">
        <div className="flex items-center gap-2">
          <Icon name={m.icon} size={16} className="text-accent" />
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-fg">{m.name}</div><div className="text-2xs text-fg-subtle">{m.id} · {m.version}{m.owner?.name ? ` · ${m.owner.name}` : ''}</div></div>
          <IconButton label="New tool" icon="Plus" onClick={onNew} />
        </div>
        {s.userTools.length > 1 && <select aria-label="Tool" className="w-full rounded-md border border-line bg-raised px-2 py-1 text-xs text-fg" value={def.id} onChange={(e) => s.set({ editingUserTool: e.target.value })}>
          {s.userTools.map((t) => <option key={t.id} value={t.id}>{t.name || 'Untitled tool'}</option>)}
        </select>}
        <p className="text-xs text-fg-muted">{m.description}</p>
        <div className="flex flex-wrap gap-1"><Badge tone="accent">{m.frontend.type}</Badge><Badge>{m.backend.type} backend</Badge><Badge>from {def.pkg!.source.kind}</Badge>{m.access?.roles?.length ? <Badge tone="warn">roles: {m.access.roles.join(', ')}</Badge> : null}</div>
        <div className="rounded-lg border border-line p-2.5 text-2xs text-fg-muted"><div className="eyebrow mb-1">Where it runs</div>{WHERE[where]}</div>
        {where !== 'sandbox' && (
          <div className="space-y-1 rounded-lg border border-line p-2.5">
            <div className="eyebrow">What you trust</div>
            {trustSummary(m).map((l) => <div key={l.label} className="text-2xs"><span className="text-fg-subtle">{l.label}: </span><span className={l.mono ? 'break-all font-mono text-fg' : 'text-fg'}>{l.value}</span></div>)}
            {info && <div className="flex items-center gap-2 pt-1">
              {info.trusted ? <><Badge tone="accent">Trusted on this computer</Badge><Button variant="ghost" disabled={!!busy} onClick={() => void untrust()}>Revoke</Button></>
                : <Button variant="primary" disabled={!!busy} onClick={() => void trust()}><Icon name="ShieldCheck" size={13} />Review and trust</Button>}
            </div>}
            {info?.runtimes?.filter((r) => !r.ok).map((r) => <div key={r.requirement} className="text-2xs text-warn">{r.message}</div>)}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => s.openEntry(def.id, { newTab: true })}><Icon name="Play" size={13} />Open tool</Button>
          {(def.pkg!.source.kind === 'folder' || def.pkg!.source.kind === 'git') && !HOSTED && <Button disabled={!!busy} onClick={() => void reload()}><Icon name="RotateCw" size={13} />Reload</Button>}
          <Button variant="ghost" onClick={() => downloadText(JSON.stringify(m, null, 2), 'devvy-tool.json', 'application/json')}><Icon name="Download" size={13} />Manifest</Button>
          <Button variant="danger" onClick={remove}>Remove</Button>
        </div>
        <Button variant="ghost" onClick={onAdd}><Icon name="PackagePlus" size={13} />Add another tool</Button>
        <div className="space-y-1.5 rounded-lg border border-line p-2.5 text-2xs text-fg-muted">
          <div className="eyebrow">Publish</div>
          <p>It is in your <b>My tools</b> on this device{def.pkg!.source.kind === 'catalog' ? ', installed from your company\'s catalog (updates arrive by themselves)' : ''}.</p>
          <p>To give it to your team (Enterprise), publish it to your company's catalog from its repository's CI, or by hand:</p>
          <div className="flex items-center gap-1 rounded-md bg-raised px-2 py-1 font-mono text-fg"><span className="min-w-0 flex-1 truncate">{publishCmd}</span><IconButton label="Copy the command" icon="Copy" onClick={() => copyText(publishCmd)} /></div>
          <p>Everyone subscribed to the catalog (Settings &gt; Tool catalogs) gets it, and each new version.</p>
        </div>
        {!canBuild && <p className="text-2xs text-fg-subtle">Adding tools is part of Pro; tools you have keep working.</p>}
      </div>
      <div className="flex min-h-0 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
          <span className="eyebrow flex-1">Live test</span>
          <Button disabled={!!busy} onClick={() => void test()}><Icon name="ListChecks" size={13} />{busy === 'test' ? 'Testing…' : 'Run the tests'}</Button>
          {m.frontend.type !== 'webapp' && <Button variant="primary" disabled={!!busy} onClick={() => void sample()}><Icon name="Play" size={13} />{busy === 'sample' ? 'Running…' : 'Sample run'}</Button>}
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
          {!checks && !out && m.frontend.type !== 'webapp' && <Empty icon="FlaskConical" title="Test it here" hint={`Run the tests: ${where === 'sandbox' ? 'the cases in its tests file, in the sandbox' : 'GET /health, /devvy/manifest, the token check and every case in its tests file'}. Sample run: the tool once with its sample inputs.`} />}
          {checks && <CheckList checks={checks} />}
          {out && (out.error ? <div className="whitespace-pre-wrap text-xs text-danger">{out.error}</div> : out.o && <div className="h-72 rounded-lg border border-line"><OutputView output={out.o} /></div>)}
          {m.frontend.type === 'webapp' && <div className="h-[420px] overflow-hidden rounded-lg border border-line"><PackageFrame def={def} inputs={Object.fromEntries(m.inputs.map((i) => [i.id, i.sample ?? '']))} options={Object.fromEntries(m.options.map((o) => [o.id, o.default]))} onOutput={(o, error) => setOut(o ? { o } : { error })} /></div>}
        </div>
      </div>
    </div>
  );
}
