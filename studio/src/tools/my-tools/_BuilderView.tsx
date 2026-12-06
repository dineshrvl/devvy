import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup } from 'react-resizable-panels';
import type { ToolViewProps } from '~/core/types';
import { activeVars, useStore, type UserToolDef } from '~/state/store';
import { Badge, Button, Empty, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { toast } from 'sonner';
import { copyText, downloadText } from '~/lib/util';
import { newUserTool } from '~/usertools/convert';
import { runUserCode, type SandboxResult } from '~/usertools/sandbox';
import { exportFromBuilder, importIntoBuilder } from './_share';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));
const LANGS = ['plaintext', 'json', 'yaml', 'xml', 'html', 'css', 'javascript', 'typescript', 'sql', 'markdown', 'csv', 'shell'].map((v) => ({ value: v, label: v }));

export default function BuilderView(_: ToolViewProps) {
  const s = useStore();
  const def = s.userTools.find((t) => t.id === s.editingUserTool) ?? s.userTools[0];
  const [sample, setSample] = useState('  hello  \n\n  world  ');
  const [result, setResult] = useState<SandboxResult | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const vars = useStore(activeVars);

  const patch = (p: Partial<UserToolDef>) => s.saveUserTools(s.userTools.map((t) => (t.id === def.id ? { ...t, ...p } : t)));
  const create = () => { const t = newUserTool(); s.saveUserTools([...s.userTools, t]); s.set({ editingUserTool: t.id }); };

  // Import and export. Imported tools are added beside the existing ones with no permissions,
  // and the first one is opened here so its code can be read before it is run or trusted.
  const fileRef = useRef<HTMLInputElement>(null);
  const [toReview, setToReview] = useState<string[]>([]);
  const onImport = async (f?: File) => {
    if (!f) return;
    try {
      const r = importIntoBuilder(await f.text(), s.userTools);
      s.saveUserTools(r.tools);
      setToReview((ids) => [...ids, ...r.added.map((t) => t.id)]);
      s.set({ editingUserTool: r.reviewId });
      toast.success(`Imported ${r.added.length} tool${r.added.length === 1 ? '' : 's'} with no permissions. Review the code before running.`);
    } catch (e) { toast.error((e as Error).message); }
  };
  const exportDefs = (defs: UserToolDef[]) => { const x = exportFromBuilder(defs); downloadText(x.text, x.filename, 'application/json'); };
  const fileInput = <input ref={fileRef} type="file" accept=".json,application/json" hidden aria-label="Tools file to import" onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ''; }} />;

  const optValues = useMemo(() => Object.fromEntries((def?.options ?? []).map((o) => [o.id, o.kind === 'toggle' ? o.default === 'true' : o.kind === 'number' ? Number(o.default ?? 0) : o.default ?? ''])), [def?.options]);

  // Live test run, shortly after the code or sample changes.
  useEffect(() => {
    if (!def) return;
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      const r = await runUserCode(def.code, { input: sample, options: optValues, vars: Object.fromEntries(vars.filter((v) => v.key && (def.allowSecrets || !v.secret)).map((v) => [v.key, v.value])) }, { allowNetwork: def.allowNetwork });
      if (my === seq.current) { setResult(r); setBusy(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [def?.code, def?.allowNetwork, def?.allowSecrets, sample, optValues, vars]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!def) {
    return (
      <Empty icon="Hammer" title="Build your first tool" hint="Write a small JavaScript function. It gets the input text, your options and your variables, and returns the output. It then shows up in search and the sidebar like any other tool.">
        <div className="mt-2 flex gap-2">
          <Button variant="primary" onClick={create}><Icon name="Plus" size={13} />New tool</Button>
          <Button onClick={() => fileRef.current?.click()}><Icon name="Upload" size={13} />Import</Button>
        </div>
        {fileInput}
      </Empty>
    );
  }

  return (
    <PanelGroup direction="horizontal" autoSaveId="builder">
      <Panel defaultSize={26} minSize={18} maxSize={40}>
        <div className="flex h-full flex-col">
          <PaneHead title="Details" right={<IconButton label="New tool" icon="Plus" onClick={create} />}>
            {s.userTools.length > 1 && <div className="w-40"><Select value={def.id} onChange={(v) => s.set({ editingUserTool: v })} choices={s.userTools.map((t) => ({ value: t.id, label: t.name || 'Untitled tool' }))} /></div>}
          </PaneHead>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line p-2">
            <Button onClick={() => fileRef.current?.click()} title="Add the tools from a file made by Export. They get no permissions."><Icon name="Upload" size={13} />Import</Button>
            <Button onClick={() => exportDefs([def])} title="Download this tool as a JSON file, without its permissions"><Icon name="Download" size={13} />Export</Button>
            {s.userTools.length > 1 && <Button variant="ghost" onClick={() => exportDefs(s.userTools)} title="Download every tool in one JSON file, without permissions">Export all ({s.userTools.length})</Button>}
            {fileInput}
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
            {toReview.includes(def.id) && (
              <div role="status" className="rounded-lg border border-warn/40 bg-warn/10 p-2.5 text-xs text-fg">
                <div className="font-medium">Imported tool: review before use</div>
                <div className="mt-1 text-2xs text-fg-muted">This tool came from a file. It was added with no permissions: it cannot read secret variables or use the network. Read its code in the middle pane before you run it on real input or turn a permission on.{toReview.length > 1 ? ` ${toReview.length} imported tools are waiting for review; pick each one in the list above.` : ''}</div>
                <Button variant="ghost" className="mt-1.5" onClick={() => setToReview((ids) => ids.filter((id) => id !== def.id))}>I have read the code</Button>
              </div>
            )}
            <Lbl t="Name"><TextInput value={def.name} onChange={(e) => patch({ name: e.target.value })} /></Lbl>
            <Lbl t="Description"><TextInput value={def.description} placeholder="What it does, in a sentence" onChange={(e) => patch({ description: e.target.value })} /></Lbl>
            <div className="grid grid-cols-2 gap-2">
              <Lbl t="Input language"><Select value={def.inputLanguage} onChange={(v) => patch({ inputLanguage: v })} choices={LANGS} /></Lbl>
              <Lbl t="Output language"><Select value={def.outputLanguage} onChange={(v) => patch({ outputLanguage: v })} choices={LANGS} /></Lbl>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between"><span className="text-xs text-fg-muted">Options</span>
                <Button variant="ghost" onClick={() => patch({ options: [...def.options, { id: `opt${def.options.length + 1}`, label: 'Option', kind: 'text', default: '' }] })}><Icon name="Plus" size={12} />Add</Button></div>
              {!def.options.length && <div className="text-2xs text-fg-subtle">Options appear in the tool's side panel and reach your code as <code className="font-mono">options.id</code>.</div>}
              <div className="space-y-1.5">
                {def.options.map((o, i) => {
                  const set = (p: Partial<typeof o>) => patch({ options: def.options.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  return (
                    <div key={i} className="rounded-lg border border-line bg-raised/50 p-1.5">
                      <div className="flex gap-1">
                        <TextInput value={o.id} aria-label="Option id" className="w-[38%] font-mono" onChange={(e) => set({ id: e.target.value.replace(/[^\w-]/g, '') })} />
                        <TextInput value={o.label} aria-label="Option label" onChange={(e) => set({ label: e.target.value })} />
                        <IconButton label="Remove option" icon="X" onClick={() => patch({ options: def.options.filter((_, j) => j !== i) })} />
                      </div>
                      <div className="mt-1 flex gap-1">
                        <div className="w-[38%]"><Select value={o.kind} onChange={(v) => set({ kind: v as typeof o.kind })} choices={[{ value: 'text', label: 'Text' }, { value: 'number', label: 'Number' }, { value: 'toggle', label: 'Toggle' }]} /></div>
                        <TextInput value={o.default ?? ''} placeholder={o.kind === 'toggle' ? 'true or false' : 'Default'} aria-label="Default value" onChange={(e) => set({ default: e.target.value })} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="space-y-2 rounded-lg border border-line p-2.5">
              <div className="eyebrow">Permissions on this device</div>
              <Perm t="Use secret variables" d="Pass variables marked secret to this tool." on={!!def.allowSecrets} set={(v) => patch({ allowSecrets: v })} />
              <Perm t="Network access" d="Let this tool call web addresses with fetch." on={!!def.allowNetwork} set={(v) => patch({ allowNetwork: v })} />
              <div className="text-2xs text-fg-subtle">Off by default. Not included when you export the tool.</div>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => s.openEntry(def.id, { newTab: true })}><Icon name="Play" size={13} />Open tool</Button>
              <Button variant="danger" onClick={() => { if (confirm(`Delete "${def.name}"? This cannot be undone.`)) { s.saveUserTools(s.userTools.filter((t) => t.id !== def.id)); s.set({ editingUserTool: null }); } }}>Delete</Button>
            </div>
          </div>
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={44} minSize={25}>
        <div className="flex h-full flex-col">
          <PaneHead title="Code" right={<IconButton label="Copy code" icon="Copy" onClick={() => copyText(def.code)} />}><span className="font-mono text-2xs text-fg-subtle">javascript · (input, options, vars) → output</span></PaneHead>
          <div className="min-h-0 flex-1"><Suspense fallback={null}><CodeEditor value={def.code} onChange={(v) => patch({ code: v })} language="javascript" /></Suspense></div>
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
          <Panel minSize={15}>
            <div className="flex h-full flex-col">
              <PaneHead title="Test output" right={result?.ok && <IconButton label="Copy output" icon="Copy" onClick={() => copyText(result.text ?? '')} />}>
                {busy ? <span className="text-2xs text-fg-subtle">Running</span> : result && <Badge tone={result.ok ? 'accent' : 'warn'}>{result.ok ? 'OK' : 'Error'}</Badge>}
              </PaneHead>
              <div className="min-h-0 flex-1">
                {result && !result.ok
                  ? <div className="whitespace-pre-wrap p-3 font-mono text-xs text-danger">{result.error}{result.logs.length ? `\n\n${result.logs.join('\n')}` : ''}</div>
                  : <Suspense fallback={null}><CodeEditor value={(result?.text ?? '') + (result?.logs.length ? `\n\n// console\n${result.logs.join('\n')}` : '')} language={result?.json ? 'json' : def.outputLanguage} readOnly lineNumbers={false} /></Suspense>}
              </div>
            </div>
          </Panel>
        </PanelGroup>
      </Panel>
    </PanelGroup>
  );
}

const Lbl = ({ t, children }: { t: string; children: React.ReactNode }) => <label className="block"><div className="mb-1 text-xs text-fg-muted">{t}</div>{children}</label>;
const Perm = ({ t, d, on, set }: { t: string; d: string; on: boolean; set: (v: boolean) => void }) => (
  <div className="flex items-start justify-between gap-3"><div><div className="text-xs text-fg">{t}</div><div className="text-2xs text-fg-subtle">{d}</div></div><Switch checked={on} onChange={set} /></div>
);
