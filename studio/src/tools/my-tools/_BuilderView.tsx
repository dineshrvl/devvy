import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { activeVars, useStore, type HttpToolSpec, type UserToolDef, type UserToolKind } from '~/state/store';
import { Badge, Button, Empty, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { toast } from 'sonner';
import { copyText, downloadText, cn } from '~/lib/util';
import { KIND_INFO, newUserTool, runHttpTool, TRANSFORM_TEMPLATE } from '~/usertools/convert';
import { runUserCode, type SandboxResult } from '~/usertools/sandbox';
import { buildHttpRequest } from '~/usertools/http';
import { FORMAT_DOCS_URL, HTTP_METHODS, isManifestV2, KINDS } from '~/usertools/format';
import { ThirdPartyNotice, WebAppFrame, webAppBlocker } from '~/usertools/WebAppView';
import { can, requireFeature, useLicence } from '~/platform/license';
import { HOSTED } from '~/platform/hosted';
import { openExternal } from '~/platform/host';
import { exportFromBuilder, importIntoBuilder } from './_share';
import { askConfirm } from '~/components/ask';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const PackageAdd = lazy(() => import('~/usertools/pkg/PackageBuilder').then((m) => ({ default: m.PackageAdd })));
const PackagePanes = lazy(() => import('~/usertools/pkg/PackageBuilder').then((m) => ({ default: m.PackagePanes })));
const LANGS = ['plaintext', 'json', 'yaml', 'xml', 'html', 'css', 'javascript', 'typescript', 'sql', 'markdown', 'csv', 'shell'].map((v) => ({ value: v, label: v }));

/** editingUserTool value that opens the builder on its kind picker (Settings > My tools > New tool). */
export const NEW_TOOL = '@new';

/** Whether this device may create, edit and import custom tools (Pro). Running them is free. */
export const useCanBuild = () => can(useLicence((s) => s.status), 'tool-builder');

/** Where custom tools are kept, said the same way everywhere. */
export const STORAGE_NOTE = 'Your tools are stored on this device, in the app\'s local store (the desktop engine\'s database, or this browser\'s storage). There is no limit on how many you keep, and they are never sent to Devvy\'s servers. To share them, export a file; Enterprise teams can also ship them as signed company tool packs.';

/** The kinds, to choose one when making a tool, and Add a tool (an onboarded devvy-tool.json, usertools/pkg). */
export function KindPicker({ onPick, onCancel }: { onPick: (k: UserToolKind) => void; onCancel?: () => void }) {
  return (
    <div className="mx-auto max-w-[720px] p-6">
      <h2 className="text-[15px] font-semibold text-fg">What kind of tool?</h2>
      <p className="mt-1 text-xs text-fg-muted">Each gets a place in search, the sidebar and tabs. Make a script, an HTTP front or a web app here, or add a tool someone built in any language from its devvy-tool.json. You can export any of them as a <button type="button" className="text-accent hover:underline" onClick={() => void openExternal(FORMAT_DOCS_URL)}>devvy-tool file</button>.</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="list">
        {[...KINDS, 'package' as const].map((k) => (
          <button key={k} type="button" role="listitem" onClick={() => onPick(k)} aria-label={k === 'package' ? 'Add a tool from a folder, zip, Git URL or manifest' : `New ${KIND_INFO[k].label} tool`}
            className="flex flex-col items-start gap-2 rounded-xl border border-line bg-raised/40 p-3 text-left transition-colors hover:border-accent/60 hover:bg-raised">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/10 text-accent"><Icon name={KIND_INFO[k].icon} size={16} /></span>
            <span className="text-xs font-medium text-fg">{k === 'package' ? 'Add a tool (any stack)' : KIND_INFO[k].label}</span>
            <span className="text-2xs leading-4 text-fg-subtle">{KIND_INFO[k].blurb}</span>
          </button>
        ))}
      </div>
      {onCancel && <Button variant="ghost" className="mt-3" onClick={onCancel}>Cancel</Button>}
    </div>
  );
}

export default function BuilderView({ tabId }: ToolViewProps) {
  const s = useStore();
  // A tab opened from a saved item (or a copy of a tab) opens the tool it showed, if it is still here.
  // Only which tool is open is saved: the tools themselves are kept by My tools.
  const [startTool] = useState(() => { const t = screenStart(tabId)?.tool; return typeof t === 'string' && useStore.getState().userTools.some((u) => u.id === t) ? t : undefined; });
  const wantsNew = s.editingUserTool === NEW_TOOL;
  const [starting, setStarting] = useState(!!startTool);
  const editing = starting ? startTool : s.editingUserTool;
  const def = wantsNew && !starting ? undefined : s.userTools.find((t) => t.id === editing) ?? s.userTools[0];
  useEffect(() => { if (startTool) { useStore.getState().set({ editingUserTool: startTool }); setStarting(false); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useScreenState(tabId, { tool: def?.id ?? null });
  const canBuild = useCanBuild();
  const [picking, setPickingState] = useState(false);
  const setPicking = (v: boolean) => { setPickingState(v); if (!v && wantsNew) s.set({ editingUserTool: null }); };
  const kind: UserToolKind = def?.kind ?? 'script';

  const patch = (p: Partial<UserToolDef>) => {
    if (!canBuild) { requireFeature('tool-builder'); return; }
    s.saveUserTools(s.userTools.map((t) => (t.id === def?.id ? { ...t, ...p } : t)));
  };
  const patchHttp = (p: Partial<HttpToolSpec>) => patch({ http: { ...(def?.http ?? newUserTool('http').http!), ...p } });
  const startNew = () => { if (requireFeature('tool-builder')) setPicking(true); };
  const [adding, setAdding] = useState(false);
  const create = (k: UserToolKind) => {
    if (k === 'package') { setAdding(true); setPickingState(false); return; }
    const t = newUserTool(k); s.saveUserTools([...s.userTools, t]); s.set({ editingUserTool: t.id }); setPickingState(false);
  };

  // Import and export. Imported tools are added beside the existing ones with no permissions,
  // and the first one is opened here so it can be read before it is run or trusted.
  const fileRef = useRef<HTMLInputElement>(null);
  const [toReview, setToReview] = useState<string[]>([]);
  const pickFile = () => { if (requireFeature('tool-builder')) fileRef.current?.click(); };
  const onImport = async (f?: File) => {
    if (!f || !requireFeature('tool-builder')) return;
    try {
      const text = await f.text();
      if (isManifestV2(text)) {
        const { addFromManifest } = await import('~/usertools/pkg/install');
        const r = await addFromManifest(text);
        s.set({ editingUserTool: r.def.id });
        toast.success(`${r.replaced ? 'Updated' : 'Added'} ${r.def.name}.`);
        return;
      }
      const r = importIntoBuilder(text, s.userTools);
      s.saveUserTools(r.tools);
      setToReview((ids) => [...ids, ...r.added.map((t) => t.id)]);
      s.set({ editingUserTool: r.reviewId });
      toast.success(`Imported ${r.added.length} tool${r.added.length === 1 ? '' : 's'} with no permissions. Review before running.`);
    } catch (e) { toast.error((e as Error).message); }
  };
  const exportDefs = (defs: UserToolDef[]) => { const x = exportFromBuilder(defs); downloadText(x.text, x.filename, 'application/json'); };
  const fileInput = <input ref={fileRef} type="file" accept=".json,application/json" hidden aria-label="Tools file to import" onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ''; }} />;

  if (adding) {
    return (
      <div className="h-full overflow-auto bg-panel scroll-thin">
        <Suspense fallback={null}><PackageAdd canBuild={canBuild} onCancel={() => { setAdding(false); if (wantsNew) s.set({ editingUserTool: null }); }}
          onAdded={(id) => { setAdding(false); s.set({ editingUserTool: id }); }} /></Suspense>
      </div>
    );
  }
  if (!picking && !wantsNew && def?.kind === 'package') {
    return <Suspense fallback={null}><PackagePanes def={def} canBuild={canBuild} onAdd={() => { if (requireFeature('tool-builder')) setAdding(true); }} onNew={startNew} /></Suspense>;
  }
  if (picking || wantsNew || !def) {
    return (
      <div className="h-full overflow-auto bg-panel scroll-thin">
        {!def && !picking && !(wantsNew && canBuild) ? (
          <Empty icon="Hammer" title="Build your first tool" hint="A script that turns input into output, a front for your own HTTP service, or a web app of your own in a tab. It then shows up in search and the sidebar like any other tool.">
            <div className="mt-2 flex gap-2">
              <Button variant="primary" onClick={startNew}><Icon name="Plus" size={13} />New tool</Button>
              <Button onClick={pickFile}><Icon name="Upload" size={13} />Import</Button>
              <Button variant="ghost" onClick={() => void openExternal(FORMAT_DOCS_URL)}><Icon name="FileJson" size={13} />Format</Button>
            </div>
            {!canBuild && <ProNote />}
            {fileInput}
          </Empty>
        ) : <KindPicker onPick={create} onCancel={s.userTools.length ? () => setPicking(false) : undefined} />}
      </div>
    );
  }

  return (
    <PanelGroup direction="horizontal" autoSaveId="builder">
      <Panel defaultSize={26} minSize={18} maxSize={40}>
        <div className="flex h-full flex-col">
          <PaneHead title="Details" right={<IconButton label="New tool" icon="Plus" onClick={startNew} />}>
            {s.userTools.length > 1 && <div className="w-40"><Select value={def.id} onChange={(v) => s.set({ editingUserTool: v })} choices={s.userTools.map((t) => ({ value: t.id, label: t.name || 'Untitled tool' }))} /></div>}
          </PaneHead>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line p-2">
            <Button onClick={pickFile} title="Add the tools from a devvy-tool file. They get no permissions."><Icon name="Upload" size={13} />Import</Button>
            <Button onClick={() => exportDefs([def])} title="Download this tool as a devvy-tool file, without its permissions"><Icon name="Download" size={13} />Export</Button>
            {s.userTools.length > 1 && <Button variant="ghost" onClick={() => exportDefs(s.userTools)} title="Download every tool in one devvy-tools file, without permissions">Export all ({s.userTools.length})</Button>}
            <Button variant="ghost" onClick={() => void openExternal(FORMAT_DOCS_URL)} title="The devvy-tool file format, with an example of each kind"><Icon name="FileJson" size={13} />Format</Button>
            {fileInput}
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
            {!canBuild && <ProNote />}
            {toReview.includes(def.id) && (
              <div role="status" className="rounded-lg border border-warn/40 bg-warn/10 p-2.5 text-xs text-fg">
                <div className="font-medium">Imported tool: review before use</div>
                <div className="mt-1 text-2xs text-fg-muted">This tool came from a file. It was added with no permissions: it cannot read secret variables{kind === 'webapp' ? ' or load its page' : ' or use the network'}. {kind === 'script' ? 'Read its code in the middle pane' : kind === 'http' ? 'Check where it sends your input in the middle pane' : 'Check its address in the middle pane'} before you run it on real input or turn a permission on.{toReview.length > 1 ? ` ${toReview.length} imported tools are waiting for review; pick each one in the list above.` : ''}</div>
                <Button variant="ghost" className="mt-1.5" onClick={() => setToReview((ids) => ids.filter((id) => id !== def.id))}>{kind === 'script' ? 'I have read the code' : 'I have checked it'}</Button>
              </div>
            )}
            <div className="flex items-center gap-2 text-xs text-fg-muted"><Icon name={KIND_INFO[kind].icon} size={13} className="text-accent" /><span>Kind:</span><Badge tone="accent">{KIND_INFO[kind].label}</Badge></div>
            <Lbl t="Name"><TextInput value={def.name} readOnly={!canBuild} onChange={(e) => patch({ name: e.target.value })} /></Lbl>
            <Lbl t="Description"><TextInput value={def.description} readOnly={!canBuild} placeholder="What it does, in a sentence" onChange={(e) => patch({ description: e.target.value })} /></Lbl>
            {kind !== 'webapp' && <div className="grid grid-cols-2 gap-2">
              <Lbl t="Input language"><Select value={def.inputLanguage} onChange={(v) => patch({ inputLanguage: v })} choices={LANGS} /></Lbl>
              <Lbl t="Output language"><Select value={def.outputLanguage} onChange={(v) => patch({ outputLanguage: v })} choices={LANGS} /></Lbl>
            </div>}
            <div>
              <div className="mb-1 flex items-center justify-between"><span className="text-xs text-fg-muted">Options</span>
                <Button variant="ghost" onClick={() => patch({ options: [...def.options, { id: `opt${def.options.length + 1}`, label: 'Option', kind: 'text', default: '' }] })}><Icon name="Plus" size={12} />Add</Button></div>
              {!def.options.length && <div className="text-2xs text-fg-subtle">Options appear in the tool's side panel and reach {kind === 'script' ? <>your code as <code className="font-mono">options.id</code></> : kind === 'http' ? <>the request as <code className="font-mono">{'{{options.id}}'}</code></> : <>the page in <code className="font-mono">devvy:init</code></>}.</div>}
              <div className="space-y-1.5">
                {def.options.map((o, i) => {
                  const set = (p: Partial<typeof o>) => patch({ options: def.options.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  return (
                    <div key={i} className="rounded-lg border border-line bg-raised/50 p-1.5">
                      <div className="flex gap-1">
                        <TextInput value={o.id} aria-label="Option id" className="w-[38%] font-mono" readOnly={!canBuild} onChange={(e) => set({ id: e.target.value.replace(/[^\w-]/g, '') })} />
                        <TextInput value={o.label} aria-label="Option label" readOnly={!canBuild} onChange={(e) => set({ label: e.target.value })} />
                        <IconButton label="Remove option" icon="X" onClick={() => patch({ options: def.options.filter((_, j) => j !== i) })} />
                      </div>
                      <div className="mt-1 flex gap-1">
                        <div className="w-[38%]"><Select value={o.kind} onChange={(v) => set({ kind: v as typeof o.kind })} choices={[{ value: 'text', label: 'Text' }, { value: 'number', label: 'Number' }, { value: 'toggle', label: 'Toggle' }]} /></div>
                        <TextInput value={o.default ?? ''} readOnly={!canBuild} placeholder={o.kind === 'toggle' ? 'true or false' : 'Default'} aria-label="Default value" onChange={(e) => set({ default: e.target.value })} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="space-y-2 rounded-lg border border-line p-2.5">
              <div className="eyebrow">Permissions on this device</div>
              {kind !== 'webapp' && <Perm t="Use secret variables" d={kind === 'http' ? 'Fill {{name}} in the request with variables marked secret.' : 'Pass variables marked secret to this tool.'} on={!!def.allowSecrets} set={(v) => patch({ allowSecrets: v })} />}
              <Perm t={kind === 'webapp' ? 'Load the web page' : 'Network access'} d={kind === 'script' ? 'Let this tool call web addresses with fetch.' : kind === 'http' ? 'Send requests to the address in the middle pane.' : 'Show the page at the address in the middle pane.'} on={!!def.allowNetwork} set={(v) => patch({ allowNetwork: v })} />
              <div className="text-2xs text-fg-subtle">{kind === 'script' ? 'Off by default. ' : 'On for a tool you make, off for an imported one. '}Not included when you export the tool.</div>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => s.openEntry(def.id, { newTab: true })}><Icon name="Play" size={13} />Open tool</Button>
              <Button variant="danger" onClick={() => { void askConfirm({ title: `Delete "${def.name}"?`, body: 'This cannot be undone.', confirmLabel: 'Delete', danger: true }).then((ok) => { if (ok) { s.saveUserTools(s.userTools.filter((t) => t.id !== def.id)); s.set({ editingUserTool: null }); } }); }}>Delete</Button>
            </div>
            <p className="text-2xs leading-4 text-fg-subtle">{STORAGE_NOTE}</p>
          </div>
        </div>
      </Panel>
      <Handle />
      {kind === 'script' && <ScriptPanes def={def} patch={patch} readOnly={!canBuild} />}
      {kind === 'http' && <HttpPanes def={def} patchHttp={patchHttp} readOnly={!canBuild} />}
      {kind === 'webapp' && <WebAppPanes def={def} patch={patch} readOnly={!canBuild} />}
    </PanelGroup>
  );
}

function ProNote() {
  return (
    <div role="note" className="mt-2 rounded-lg border border-accent/30 bg-accent/10 p-2.5 text-left text-xs text-fg">
      <div className="font-medium">Making and editing tools is part of Pro</div>
      <div className="mt-1 text-2xs text-fg-muted">The tools you already have keep working on Free, and you can always export or delete them. Tools from your company's tool packs work on any plan.</div>
      <Button variant="primary" className="mt-1.5" onClick={() => requireFeature('tool-builder')}><Icon name="Sparkles" size={12} />Get Pro</Button>
    </div>
  );
}

function useOptValues(def: UserToolDef) {
  return useMemo(() => Object.fromEntries(def.options.map((o) => [o.id, o.kind === 'toggle' ? o.default === 'true' : o.kind === 'number' ? Number(o.default ?? 0) : o.default ?? ''])), [def.options]);
}

function TestOutput({ result, busy, language, meta }: { result: SandboxResult | null; busy: boolean; language: string; meta?: string }) {
  return (
    <div className="flex h-full flex-col">
      <PaneHead title="Test output" right={result?.ok && <IconButton label="Copy output" icon="Copy" onClick={() => copyText(result.text ?? '')} />}>
        {busy ? <span className="text-2xs text-fg-subtle">Running</span> : result && <Badge tone={result.ok ? 'accent' : 'warn'}>{result.ok ? 'OK' : 'Error'}</Badge>}
        {meta && !busy && <span className="truncate text-2xs text-fg-subtle">{meta}</span>}
      </PaneHead>
      <div className="min-h-0 flex-1">
        {result && !result.ok
          ? <div className="whitespace-pre-wrap p-3 font-mono text-xs text-danger">{result.error}{result.logs.length ? `\n\n${result.logs.join('\n')}` : ''}</div>
          : <Suspense fallback={null}><CodeEditor value={(result?.text ?? '') + (result?.logs.length ? `\n\n// console\n${result.logs.join('\n')}` : '')} language={result?.json ? 'json' : language} readOnly lineNumbers={false} /></Suspense>}
      </div>
    </div>
  );
}

function ScriptPanes({ def, patch, readOnly }: { def: UserToolDef; patch: (p: Partial<UserToolDef>) => void; readOnly: boolean }) {
  const [sample, setSample] = useState('  hello  \n\n  world  ');
  const [result, setResult] = useState<SandboxResult | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const vars = useStore(activeVars);
  const optValues = useOptValues(def);
  // Live test run, shortly after the code or sample changes.
  useEffect(() => {
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      const r = await runUserCode(def.code, { input: sample, options: optValues, vars: Object.fromEntries(vars.filter((v) => v.key && (def.allowSecrets || !v.secret)).map((v) => [v.key, v.value])) }, { allowNetwork: def.allowNetwork });
      if (my === seq.current) { setResult(r); setBusy(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [def.code, def.allowNetwork, def.allowSecrets, sample, optValues, vars]);
  return (<>
    <Panel defaultSize={44} minSize={25}>
      <div className="flex h-full flex-col">
        <PaneHead title="Code" right={<IconButton label="Copy code" icon="Copy" onClick={() => copyText(def.code)} />}><span className="font-mono text-2xs text-fg-subtle">javascript · (input, options, vars) → output</span></PaneHead>
        <div className="min-h-0 flex-1"><Suspense fallback={null}><CodeEditor value={def.code} onChange={(v) => patch({ code: v })} language="javascript" readOnly={readOnly} /></Suspense></div>
      </div>
    </Panel>
    <Handle />
    <Panel defaultSize={30} minSize={18}>
      <PanelGroup direction="vertical" autoSaveId="builder-test">
        <Panel defaultSize={40} minSize={15}>
          <div className="flex h-full flex-col">
            <PaneHead title="Test input" />
            <div className="min-h-0 flex-1"><Suspense fallback={null}><CodeEditor value={sample} onChange={setSample} language={def.inputLanguage} lineNumbers={false} /></Suspense></div>
          </div>
        </Panel>
        <Handle vertical />
        <Panel minSize={15}><TestOutput result={result} busy={busy} language={def.outputLanguage} /></Panel>
      </PanelGroup>
    </Panel>
  </>);
}

/** How an HTTP tool's request travels, in one sentence for the current situation. */
export function transportNote(backendUp: boolean | null): string {
  if (HOSTED) return 'On the web app, requests go straight from your browser, so your service must allow requests from web pages (CORS). The desktop app and VS Code send them through the local Devvy backend instead.';
  if (backendUp === false) return 'The Devvy backend is not running, so requests go straight from the app and your service must allow requests from web pages (CORS). Start the backend to send them through its proxy, where CORS does not apply.';
  return 'Requests go through the Devvy backend running on this computer (its HTTP proxy), so your service does not need to allow requests from web pages (CORS). If the backend stops, they go straight from the app and CORS applies.';
}

function HttpPanes({ def, patchHttp, readOnly }: { def: UserToolDef; patchHttp: (p: Partial<HttpToolSpec>) => void; readOnly: boolean }) {
  const h = def.http ?? newUserTool('http').http!;
  const backendUp = useStore((s) => s.backendUp);
  const vars = useStore(activeVars);
  const optValues = useOptValues(def);
  const [sample, setSample] = useState('hello world');
  const [result, setResult] = useState<SandboxResult | null>(null);
  const [meta, setMeta] = useState('');
  const [busy, setBusy] = useState(false);
  const sends = !['GET', 'HEAD'].includes(h.method);
  // The request this input would send, with secret values hidden.
  const preview = useMemo(() => {
    const shown = Object.fromEntries(vars.filter((v) => v.key && (def.allowSecrets || !v.secret)).map((v) => [v.key, v.secret ? '••••••' : v.value]));
    try {
      const r = buildHttpRequest(h, { input: sample, options: optValues, vars: shown }, new Set(vars.filter((v) => v.secret).map((v) => v.key)));
      return [`${r.method} ${r.url}`, ...Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`), ...(r.body !== undefined ? ['', r.body] : [])].join('\n');
    } catch (e) { return `// ${(e as Error).message}`; }
  }, [h, sample, optValues, vars, def.allowSecrets]);
  const test = async () => {
    setBusy(true); setMeta('');
    try {
      const r = await runHttpTool(def, sample, optValues, new AbortController().signal);
      setResult({ ok: true, text: r.text, json: r.json, logs: r.logs });
      setMeta(`${r.status} · ${Math.round(r.ms)} ms · ${r.via === 'backend' ? 'through the backend' : 'direct from the app'}`);
    } catch (e) { setResult({ ok: false, error: (e as Error).message, logs: [] }); }
    setBusy(false);
  };
  const headers = h.headers;
  return (<>
    <Panel defaultSize={44} minSize={25}>
      <div className="flex h-full flex-col">
        <PaneHead title="Request"><span className="font-mono text-2xs text-fg-subtle">{'{{input}} · {{options.id}} · {{variable}}'}</span></PaneHead>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <div className="flex gap-1.5">
            <div className="w-28 shrink-0"><Select value={h.method} onChange={(v) => patchHttp({ method: v })} choices={HTTP_METHODS.map((m) => ({ value: m, label: m }))} /></div>
            <TextInput aria-label="URL" className="font-mono" value={h.url} readOnly={readOnly} placeholder="https://api.example.com/convert?q={{input | url}}" onChange={(e) => patchHttp({ url: e.target.value })} />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between"><span className="text-xs text-fg-muted">Headers</span>
              <Button variant="ghost" onClick={() => patchHttp({ headers: [...headers, { name: '', value: '' }] })}><Icon name="Plus" size={12} />Add</Button></div>
            <div className="space-y-1">
              {headers.map((x, i) => (
                <div key={i} className="flex gap-1">
                  <TextInput aria-label="Header name" className="w-[38%] font-mono" value={x.name} readOnly={readOnly} placeholder="Authorization" onChange={(e) => patchHttp({ headers: headers.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
                  <TextInput aria-label="Header value" className="font-mono" value={x.value} readOnly={readOnly} placeholder="Bearer {{apiToken}}" onChange={(e) => patchHttp({ headers: headers.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)) })} />
                  <IconButton label="Remove header" icon="X" onClick={() => patchHttp({ headers: headers.filter((_, j) => j !== i) })} />
                </div>
              ))}
            </div>
          </div>
          {sends && <div>
            <div className="mb-1 text-xs text-fg-muted">Body template</div>
            <div className="h-36 overflow-hidden rounded-md border border-line"><Suspense fallback={null}><CodeEditor value={h.body} onChange={(v) => patchHttp({ body: v })} language="json" lineNumbers={false} readOnly={readOnly} /></Suspense></div>
            <div className="mt-1 text-2xs text-fg-subtle">Use <code className="font-mono">{'{{input | json}}'}</code> inside JSON (it adds the quotes and escapes), <code className="font-mono">{'{{input | url}}'}</code> in a URL.</div>
          </div>}
          <div className="grid grid-cols-2 gap-2">
            <Lbl t="Timeout (seconds)"><TextInput type="number" min={1} max={300} value={h.timeoutSeconds} readOnly={readOnly} onChange={(e) => patchHttp({ timeoutSeconds: Math.min(300, Math.max(1, Number(e.target.value) || 30)) })} /></Lbl>
            <Lbl t="Response path (optional)"><TextInput className="font-mono" value={h.responsePath ?? ''} readOnly={readOnly} placeholder="data.result" onChange={(e) => patchHttp({ responsePath: e.target.value })} /></Lbl>
          </div>
          <div className="space-y-1.5">
            <Perm t="Post-process the reply" d="A short JavaScript step, in the same sandbox as script tools, gets response, input, options and vars and returns what to show." on={h.transform !== undefined} set={(v) => patchHttp({ transform: v ? TRANSFORM_TEMPLATE : undefined })} />
            {h.transform !== undefined && <div className="h-40 overflow-hidden rounded-md border border-line"><Suspense fallback={null}><CodeEditor value={h.transform} onChange={(v) => patchHttp({ transform: v })} language="javascript" lineNumbers={false} readOnly={readOnly} /></Suspense></div>}
          </div>
          <div role="note" className="flex gap-2 rounded-lg border border-line bg-raised/50 p-2.5 text-2xs leading-4 text-fg-muted">
            <Icon name={backendUp === false || HOSTED ? 'TriangleAlert' : 'Route'} size={14} className={cn('mt-0.5 shrink-0', backendUp === false || HOSTED ? 'text-warn' : 'text-accent')} />
            <span>{transportNote(backendUp)}</span>
          </div>
        </div>
      </div>
    </Panel>
    <Handle />
    <Panel defaultSize={30} minSize={18}>
      <PanelGroup direction="vertical" autoSaveId="builder-http-test">
        <Panel defaultSize={45} minSize={15}>
          <div className="flex h-full flex-col">
            <PaneHead title="Test input" right={<Button variant="primary" disabled={busy} onClick={() => void test()}><Icon name="Send" size={12} />Send test</Button>} />
            <div className="h-[45%] min-h-0"><Suspense fallback={null}><CodeEditor value={sample} onChange={setSample} language={def.inputLanguage} lineNumbers={false} /></Suspense></div>
            <PaneHead title="Request preview" />
            <pre aria-label="Request preview" className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all p-2 font-mono text-2xs text-fg-muted scroll-thin">{preview}</pre>
          </div>
        </Panel>
        <Handle vertical />
        <Panel minSize={15}><TestOutput result={result} busy={busy} language={def.outputLanguage} meta={meta} /></Panel>
      </PanelGroup>
    </Panel>
  </>);
}

const BRIDGE_SNIPPET = `// In your web app's page:
window.addEventListener('message', (e) => {
  if (e.data?.type !== 'devvy:init') return;
  const { input, options, vars, theme } = e.data;
  // … do the work, then send the result back:
  e.source.postMessage({ type: 'devvy:output', text: 'result' }, e.origin);
});
parent.postMessage({ type: 'devvy:ready' }, '*');`;

function WebAppPanes({ def, patch, readOnly }: { def: UserToolDef; patch: (p: Partial<UserToolDef>) => void; readOnly: boolean }) {
  const w = def.webapp ?? { url: 'https://', bridge: false };
  const blocked = webAppBlocker(def);
  const [reloads, setReloads] = useState(0);
  return (<>
    <Panel defaultSize={38} minSize={25}>
      <div className="flex h-full flex-col">
        <PaneHead title="Web app" />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <Lbl t="Address"><TextInput aria-label="Web app address" className="font-mono" value={w.url} readOnly={readOnly} placeholder="https://tools.example.com/app" onChange={(e) => patch({ webapp: { ...w, url: e.target.value.trim() } })} /></Lbl>
          <div className="text-2xs text-fg-subtle">An https:// address, or http://localhost or http://127.0.0.1 for an app running on this computer. The page runs in a sandboxed frame with its own origin: it cannot read Devvy's data, files or variables.</div>
          <Perm t="Bridge" d="Send the page the tool's input, options and non-secret variables, and take output back. Off: the page is simply shown." on={w.bridge} set={(v) => patch({ webapp: { ...w, bridge: v } })} />
          {w.bridge && <pre className="overflow-auto rounded-md border border-line bg-raised/50 p-2 font-mono text-2xs text-fg-muted">{BRIDGE_SNIPPET}</pre>}
          <div className="text-2xs text-fg-subtle">Some sites refuse to be shown inside another app (X-Frame-Options or frame-ancestors). Your own app needs to allow it.</div>
        </div>
      </div>
    </Panel>
    <Handle />
    <Panel defaultSize={36} minSize={18}>
      <div className="flex h-full flex-col">
        <PaneHead title="Preview" right={<IconButton label="Reload preview" icon="RotateCw" onClick={() => setReloads((n) => n + 1)} />} />
        <ThirdPartyNotice url={w.url} />
        <div className="min-h-0 flex-1">{blocked ? <Empty icon="AppWindow" title="Nothing to show yet" hint={blocked} /> : <WebAppFrame key={`${reloads}-${w.url}`} def={def} />}</div>
      </div>
    </Panel>
  </>);
}

const Lbl = ({ t, children }: { t: string; children: React.ReactNode }) => <label className="block"><div className="mb-1 text-xs text-fg-muted">{t}</div>{children}</label>;
const Perm = ({ t, d, on, set }: { t: string; d: string; on: boolean; set: (v: boolean) => void }) => (
  <div className="flex items-start justify-between gap-3"><div><div className="text-xs text-fg">{t}</div><div className="text-2xs text-fg-subtle">{d}</div></div><Switch checked={on} onChange={set} /></div>
);
