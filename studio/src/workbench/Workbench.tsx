import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from '~/components/panels';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import type { Mode, Tool } from '~/core/types';
import { listedModes } from '~/core/registry';
import { runMode, withDefaults, type RunResult } from '~/core/runner';
import { api } from '~/platform/api';
import { activeVars, stateKey, tabFiles, useStore, type Tab } from '~/state/store';
import { pendingSecretNote } from '~/core/secretValues';
import { Badge, Button, Empty, Icon, IconButton, Segmented } from '~/components/ui';
import { cn, copyText } from '~/lib/util';
import { ToolFrame, useNarrowHeader } from './ToolFrame';
import { FileDrop } from './FileDrop';
import { Fields } from './Fields';
import { OutputView, outputActions } from './OutputView';
import { LIVE_LIMIT } from './Help';
import { useNeedsAccount } from '~/platform/hosted';
import { HostedGate } from '~/shell/HostedGate';
import { ReportButton } from '~/components/ReportButton';
import { noteToolUse } from '~/platform/usage';
import { bulkKey, canBulk } from '~/core/bulk';
import { releaseTab, useHeld } from '~/platform/shareHold';
import { isMobile } from '~/platform/surface';
import { Sheet } from '~/mobile/Sheet';

const CodeEditor = lazy(() => import('./CodeEditor'));
// Bulk (core/bulk.ts): its screen, runner and exports load when it is opened.
const BulkView = lazy(() => import('./bulk/BulkView'));

/** A resize handle. It follows its group's direction (groups stack on narrow windows: components/panels). */
export function Handle(_: { vertical?: boolean }) {
  return <PanelResizeHandle className="group relative shrink-0 bg-line transition-colors data-[resize-handle-state=drag]:bg-accent hover:bg-accent/60 data-[panel-group-direction=horizontal]:w-px data-[panel-group-direction=vertical]:h-px">
    <div className="absolute z-10 group-data-[panel-group-direction=horizontal]:-inset-x-1 group-data-[panel-group-direction=horizontal]:inset-y-0 group-data-[panel-group-direction=vertical]:-inset-y-1 group-data-[panel-group-direction=vertical]:inset-x-0" />
  </PanelResizeHandle>;
}

export function PaneHead({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div data-ui="pane-head" className="flex h-8 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
      <span className={cn('eyebrow', title.length > 12 ? 'min-w-0 shrink-[100] truncate' : 'shrink-0')} title={title.length > 12 ? title : undefined}>{title}</span>
      {/* In a narrow pane a long title gives way first; then what does not fit scrolls sideways instead of spilling out or running under the actions. */}
      <div className="flex min-w-0 flex-auto items-center gap-2 self-stretch overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
        {children}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">{right}</div>
      </div>
    </div>
  );
}

export default function Workbench({ tool, tab, active }: { tool: Tool; tab: Tab; active: boolean }) {
  // A mode for another surface (a mobile-only one on the desktop) is left out of the list unless it is open.
  const modes = listedModes(tool, tab.modeId);
  const mode = modes.find((m) => m.id === tab.modeId) ?? modes[0];
  const store = useStore();
  const vars = useStore(activeVars);
  const saved = tab.values[mode.id];
  const fileKey = `${tab.id}:${mode.id}`;
  // A mode with its own interactive screen (Mode.view) shows it in place of the panes. The first mode keeps
  // the tab's own state key, so a screen that became a mode (Data Generator, Tone and noise) keeps its saved work.
  const ModeView = useMemo(() => (mode.view ? lazy(mode.view) : null), [mode]);
  const fullscreen = useStore((s) => s.fullscreen);
  const files = useSyncExternalStore(tabFiles.subscribe, () => tabFiles.get(fileKey));

  const input = saved?.input ?? {};
  const opt = useMemo(() => withDefaults(mode, saved?.opt), [mode, saved?.opt]);
  const codeInputs = (mode.inputs ?? []).filter((i) => i.kind === 'code');
  const fileInputs = (mode.inputs ?? []).filter((i) => i.kind === 'file');
  const hasInputs = (mode.inputs ?? []).length > 0;
  const hasOptions = (mode.options ?? []).length > 0;

  const bulkable = canBulk(mode);
  const bulk = bulkable && !!tab.values[bulkKey(mode.id)]?.opt?.on;
  const setBulk = (on: boolean) => store.patchValues(tab.id, bulkKey(mode.id), { opt: { on } });

  const textSize = codeInputs.reduce((n, i) => n + (input[i.id]?.length ?? 0), 0);
  const liveMode = mode.live ?? mode.runsOn !== 'backend';
  // Opened from a share link (platform/shareReceive.ts): nothing runs until the user presses Run.
  const held = useHeld(tab.id);
  const live = liveMode && !held && textSize <= LIVE_LIMIT && !bulk;

  const [result, setResult] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const seq = useRef(0);

  const lockedRef = useRef(false);
  const counted = useRef(false);
  const run = useCallback(async () => {
    if (lockedRef.current) return;
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    const my = ++seq.current;
    setBusy(true);
    releaseTab(tab.id);
    const r = await runMode(mode, { input, opt, files }, vars, api, ac.signal);
    if (my !== seq.current) return;
    setBusy(false);
    setResult(r);
    // The first run that gives a result counts as one use of the tool in this tab (opt-in usage counts, platform/usage.ts).
    if (!counted.current && !r.error && r.idle === undefined && r.output !== undefined) { counted.current = true; noteToolUse(tool.id); }
  }, [mode, input, opt, files, vars, tool.id, tab.id]);

  // Live modes re-run shortly after any change. Manual modes clear stale output on mode switch only.
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    if (!live) return;
    const t = setTimeout(() => runRef.current(), codeInputs.length ? 180 : 60);
    return () => clearTimeout(t);
  }, [live, mode, saved?.input, saved?.opt, files, vars]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setResult(null); seq.current++; setBusy(false); }, [mode.id]);
  useEffect(() => () => abort.current?.abort(), []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); runRef.current(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  const setInput = (id: string, v: string) => store.patchValues(tab.id, mode.id, { input: { [id]: v } });
  const setOpt = (id: string, v: any) => store.patchValues(tab.id, mode.id, { opt: { [id]: v } });
  const hasSample = codeInputs.some((i) => i.sample);
  const loadSample = () => store.patchValues(tab.id, mode.id, { input: Object.fromEntries(codeInputs.filter((i) => i.sample).map((i) => [i.id, i.sample!])) });
  const clear = () => { store.resetValues(tab.id, mode.id); tabFiles.clear(fileKey); setResult(null); };

  const gated = useNeedsAccount(tool, mode);
  const locked = gated;
  lockedRef.current = locked;
  const acts = outputActions(result?.output);
  const backendDown = mode.runsOn === 'backend' && store.backendUp === false;

  const inputPanel = hasInputs && (
    <div className="flex h-full min-h-0 flex-col">
      {mode.inputs!.length === 1 ? renderInput(mode.inputs![0]) : (
        <PanelGroup direction="vertical" autoSaveId={`wb-in-${mode.inputs!.length}`}>
          {mode.inputs!.map((spec, i) => (
            <FragmentPanel key={spec.id} first={i === 0}>{renderInput(spec)}</FragmentPanel>
          ))}
        </PanelGroup>
      )}
    </div>
  );

  function renderInput(spec: NonNullable<Mode['inputs']>[number]) {
    if (spec.kind === 'file') {
      return (
        <div className="flex h-full min-h-0 flex-col">
          <PaneHead title={spec.label ?? 'Input file'} />
          <FileDrop spec={spec} tool={tool} mode={mode} files={files[spec.id] ?? []} onFiles={(f) => tabFiles.set(fileKey, spec.id, f)} active={active && fileInputs[0]?.id === spec.id} />
        </div>
      );
    }
    const val = input[spec.id] ?? '';
    return (
      <div className="flex h-full min-h-0 flex-col">
        <PaneHead title={spec.label ?? 'Input'} right={<>
          <IconButton label="Paste from clipboard" icon="ClipboardPaste" onClick={async () => { try { setInput(spec.id, await navigator.clipboard.readText()); } catch { /* denied */ } }} />
          <OpenFile onText={(t) => setInput(spec.id, t)} />
          <IconButton label="Copy input" icon="Copy" disabled={!val} onClick={() => copyText(val)} />
        </>}>
          {spec.language && spec.language !== 'plaintext' && <span className="font-mono text-2xs text-fg-subtle">{spec.language}</span>}
        </PaneHead>
        <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()}
          onDrop={async (e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); setInput(spec.id, await f.text()); } }}>
          <Suspense fallback={null}>
            <CodeEditor value={val} onChange={(v) => setInput(spec.id, v)} language={spec.language}
              placeholder={spec.placeholder ?? 'Paste or type here, or drop a file'} />
          </Suspense>
        </div>
      </div>
    );
  }

  const optionsBody = hasOptions && <Fields specs={mode.options!} values={opt} onChange={setOpt} dense={hasInputs} />;
  const mobile = isMobile();
  const [optsOpen, setOptsOpen] = useState(false);

  /** The phone: one column that scrolls (input, options, output), options of a tool with an input in a sheet. */
  function renderMobileInput(spec: NonNullable<Mode['inputs']>[number]) {
    if (spec.kind === 'file') {
      return (
        <div className="flex min-h-[220px] flex-col">
          <FileDrop spec={spec} tool={tool} mode={mode} files={files[spec.id] ?? []} onFiles={(f) => tabFiles.set(fileKey, spec.id, f)} active={active && fileInputs[0]?.id === spec.id} />
        </div>
      );
    }
    const val = input[spec.id] ?? '';
    return (
      <div className="p-3">
        <div className="mb-1.5 flex items-center gap-1">
          <span className="eyebrow flex-1">{spec.label ?? 'Input'}</span>
          <IconButton label="Paste" icon="ClipboardPaste" onClick={async () => { try { setInput(spec.id, await navigator.clipboard.readText()); } catch { /* denied */ } }} />
          <OpenFile onText={(t) => setInput(spec.id, t)} />
        </div>
        <textarea value={val} onChange={(e) => setInput(spec.id, e.target.value)} rows={7} spellCheck
          placeholder={spec.placeholder ?? 'Type or paste here'} aria-label={spec.label ?? 'Input'}
          className="w-full resize-y rounded-xl border border-line-strong bg-raised p-3 text-base leading-6 text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none" />
      </div>
    );
  }
  const optCount = (mode.options ?? []).filter((o) => !o.showIf || o.showIf(opt)).length;
  const mobileBody = () => (
    <div className="h-full overflow-y-auto overscroll-contain" data-testid="mobile-workbench">
      {hasInputs && mode.inputs!.map((spec) => <div key={spec.id} className="border-b border-line">{renderMobileInput(spec)}</div>)}
      {hasOptions && !hasInputs && <div className="border-b border-line p-4">{optionsBody}</div>}
      {(hasOptions && hasInputs || !live) && (
        <div className="flex gap-2 p-3">
          {hasOptions && hasInputs && (
            <button type="button" onClick={() => setOptsOpen(true)} data-testid="options-button"
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-line-strong bg-raised text-sm font-medium text-fg active:bg-hover">
              <Icon name="SlidersHorizontal" size={18} />Options<span className="text-fg-subtle">{optCount}</span>
            </button>
          )}
          {!live && (
            <button type="button" onClick={run} disabled={busy || locked}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-accent-fg disabled:opacity-50">
              <Icon name={busy ? 'LoaderCircle' : 'Play'} size={18} className={busy ? 'animate-spin' : ''} />{busy ? 'Working' : 'Run'}
            </button>
          )}
        </div>
      )}
      <div className="flex h-[70dvh] min-h-[320px] flex-col border-t border-line">{outputPanel}</div>
      <Sheet open={optsOpen} onOpenChange={setOptsOpen} title="Options" full>{optionsBody}</Sheet>
    </div>
  );

  const outputPanel = (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="Output" right={<>
        {acts.copy && <IconButton label="Copy output" icon="Copy" onClick={acts.copy} />}
        {acts.save && <IconButton label={`Download${acts.saveLabel ? ` ${acts.saveLabel}` : ''}`} icon="Download" onClick={acts.save} />}
      </>}>
        {busy && <span className="flex items-center gap-1.5 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />Working</span>}
        {!busy && result?.output && <span className="font-mono text-2xs text-fg-subtle">{result.ms < 1 ? '<1' : Math.round(result.ms)} ms</span>}
        {!!result?.missing.length && <span className="truncate text-2xs text-warn" title={pendingSecretNote(result.missing, useStore.getState().envs) ?? 'Add these in Variables'}>{pendingSecretNote(result.missing, useStore.getState().envs) ? 'Secret not loaded' : 'Unknown variable'}: {result.missing.map((m) => `{{${m}}}`).join(', ')}</span>}
      </PaneHead>
      <div className="relative min-h-0 flex-1">
        {gated ? <HostedGate tool={tool} mode={mode} /> : result?.error ? (
          <div className="p-3">
            <div className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3">
              <Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-danger">Could not produce a result</div>
                <div className="mt-1 whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">{result.error}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {backendDown && <Button onClick={async () => { store.set({ backendUp: await api.health() }); run(); }}>Retry</Button>}
                  <ReportButton error={result.error} tool={{ id: mode.id, name: modes.length > 1 && mode.name !== tool.name ? `${tool.name}: ${mode.name}` : tool.name }} />
                </div>
              </div>
            </div>
          </div>
        ) : result?.output ? <OutputView output={result.output} />
          : <Empty icon={live ? 'Sparkles' : 'Play'} title={result?.idle || (live ? 'Output appears here' : 'Ready to run')}
              hint={live ? (hasInputs ? 'Results update as you type.' : 'Adjust the values to see results.') : <>{liveMode && <>Over {LIVE_LIMIT.toLocaleString('en-GB')} characters, results no longer update as you type. </>}Press <b>Run</b> or ⌘↵.</>} />}
      </div>
    </div>
  );

  return (
    <ToolFrame tool={tool} favSlug={modes.length > 1 ? mode.id : tool.id} mode={mode} active={active} onPickMode={(id) => store.setMode(tab.id, id)}
      shareResult={() => ({
        slug: mode.id, output: result?.output, hasFiles: fileInputs.length > 0,
        input: Object.fromEntries(codeInputs.map((i) => [i.id, input[i.id] ?? '']).filter(([, v]) => v)),
        // Only options the user set, never secret ones (keys, passwords, tokens).
        opt: Object.fromEntries(Object.entries(saved?.opt ?? {}).filter(([k, v]) => {
          const spec = mode.options?.find((o) => o.id === k);
          return spec && !(spec.kind === 'text' && spec.secret) && ['string', 'number', 'boolean'].includes(typeof v);
        })),
      })}
      middle={modes.length > 1 && <ModePicker modes={modes} value={mode.id} onChange={(id) => store.setMode(tab.id, id)} />}
      actions={<>
        {tool.badge && <span className="flex items-center gap-1.5" title={tool.badge.by ? `${tool.badge.label} by ${tool.badge.by}` : tool.badge.label} data-testid="tool-badge"><Badge tone="info">{tool.badge.label}</Badge>{tool.badge.by && <span className="max-w-[140px] truncate text-2xs text-fg-subtle">{tool.badge.by}</span>}</span>}
        {mode.runsOn === 'backend' && (gated ? <Badge tone="accent">Desktop app</Badge> : <Badge tone={backendDown ? 'warn' : 'info'}>{backendDown ? 'Backend offline' : 'Backend'}</Badge>)}
        {bulkable && <BulkSwitch on={bulk} onChange={setBulk} />}
        {!bulk && <SampleAndClear onSample={hasSample ? loadSample : undefined} onClear={clear} />}
        {!live && !bulk && !mobile && <Button variant="primary" onClick={run} disabled={busy || locked}><Icon name={busy ? 'LoaderCircle' : 'Play'} size={13} className={busy ? 'animate-spin' : ''} />Run</Button>}
      </>}>
      <div className="flex h-full min-h-0 flex-col">
      {held && <div role="status" className="shrink-0 border-b border-line bg-info/[0.08] px-3 py-1.5 text-xs text-fg">Opened from a share link. Check the input, then press <b>Run</b>: nothing runs until you do.</div>}
      {mode.description && <div className="shrink-0 border-b border-line bg-panel px-3 py-1.5 text-xs text-fg-muted">{mode.description}</div>}
      <div className="min-h-0 flex-1">
        {ModeView ? (
          gated ? <HostedGate tool={tool} mode={mode} />
            : <Suspense fallback={<Empty icon="Loader" title="Opening…" />}><ModeView tabId={mode === tool.modes?.[0] ? stateKey(tab) : `${stateKey(tab)}:${mode.id}`} entry={tab.entry} fullscreen={fullscreen} /></Suspense>
        ) : bulk ? (
          gated ? <HostedGate tool={tool} mode={mode} />
            : <Suspense fallback={<Empty icon="Layers" title="Opening Bulk…" />}><BulkView tool={tool} mode={mode} tab={tab} locked={locked} /></Suspense>
        ) : mobile ? mobileBody() : (
        <PanelGroup direction="horizontal" autoSaveId={hasInputs ? (hasOptions ? 'wb-3' : 'wb-2') : 'wb-form'}>
          {hasInputs ? (
            <>
              <Panel id="in" order={1} defaultSize={hasOptions ? 38 : 50} minSize={18}>{inputPanel}</Panel>
              <Handle />
              <Panel id="out" order={2} defaultSize={hasOptions ? 40 : 50} minSize={18}>{outputPanel}</Panel>
              {hasOptions && (<>
                <Handle />
                <Panel id="opt" order={3} defaultSize={22} minSize={14} maxSize={40}>
                  <div className="flex h-full min-h-0 flex-col bg-canvas/40">
                    <PaneHead title="Options" />
                    <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin">{optionsBody}</div>
                  </div>
                </Panel>
              </>)}
            </>
          ) : (
            <>
              <Panel id="form" order={1} defaultSize={40} minSize={24}>
                <div className="flex h-full min-h-0 flex-col">
                  <PaneHead title="Values" />
                  <div className="min-h-0 flex-1 overflow-auto p-4 scroll-thin">{optionsBody || <Empty icon="MousePointerClick" title="Nothing to set" hint="Press Run to generate." />}</div>
                </div>
              </Panel>
              <Handle />
              <Panel id="out" order={2} defaultSize={60} minSize={24}>{outputPanel}</Panel>
            </>
          )}
        </PanelGroup>
        )}
      </div>
      </div>
    </ToolFrame>
  );
}

function FragmentPanel({ children, first }: { children: React.ReactNode; first: boolean }) {
  return <>{!first && <Handle vertical />}<Panel minSize={15}>{children}</Panel></>;
}

function OpenFile({ onText }: { onText: (t: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return <>
    <input ref={ref} type="file" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) onText(await f.text()); e.target.value = ''; }} />
    <IconButton label="Open a file" icon="FolderOpen" onClick={() => ref.current?.click()} />
  </>;
}

/** One run or Bulk (a row per run from a sheet, or a file per run): the Bulk tab of a mode that can run in bulk. */
function BulkSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  if (useNarrowHeader()) return <IconButton label={on ? 'Back to one at a time' : 'Run in bulk: a sheet of rows or many files'} icon="Layers" active={on} onClick={() => onChange(!on)} />;
  return (
    <span title="Run in bulk: once per row of a sheet or list, or once per file" className="inline-flex">
      <Segmented value={on ? 'bulk' : 'one'} onChange={(v) => onChange(v === 'bulk')} aria-label="Run once or in bulk"
        items={[{ value: 'one', label: 'One' }, { value: 'bulk', label: 'Run in bulk' }]} />
    </span>
  );
}

/** Sample and Clear, as icons when the header is narrow. */
function SampleAndClear({ onSample, onClear }: { onSample?: () => void; onClear: () => void }) {
  if (useNarrowHeader()) return <>
    {onSample && <IconButton label="Sample" icon="FlaskConical" onClick={onSample} />}
    <IconButton label="Clear" icon="Eraser" onClick={onClear} />
  </>;
  return <>
    {onSample && <Button variant="ghost" onClick={onSample}><Icon name="FlaskConical" size={13} />Sample</Button>}
    <Button variant="ghost" onClick={onClear}><Icon name="Eraser" size={13} />Clear</Button>
  </>;
}

function ModePicker({ modes, value, onChange }: { modes: Mode[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const cur = modes.find((m) => m.id === value) ?? modes[0];
  const few = modes.length <= 4 && modes.reduce((n, m) => n + m.name.length, 0) <= 44;
  // Few modes show as tabs, unless the header has no room for them (a narrow editor tab): then the list.
  const tabs = useRef<HTMLSpanElement>(null);
  const [need, setNeed] = useState(0);
  const [room, setRoom] = useState(Infinity);
  const compact = few && (!need || room >= need);
  useLayoutEffect(() => {
    if (compact && tabs.current) setNeed(tabs.current.offsetWidth);
  }, [compact, modes]);
  const host = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = (tabs.current ?? host.current)?.parentElement;
    if (!few || !el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [few, compact]);
  if (compact) return <span ref={tabs} className="inline-flex shrink-0"><Segmented value={cur.id} onChange={onChange} items={modes.map((m) => ({ value: m.id, label: m.name }))} /></span>;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button ref={host} type="button" data-ui="mode-picker" className="flex h-7 min-w-0 max-w-[320px] items-center gap-2 rounded-md border border-line bg-raised pl-2.5 pr-2 text-xs hover:border-line-strong data-[state=open]:border-accent/60">
          <span className="truncate font-medium text-fg">{cur.name}</span>
          <span className="shrink-0 rounded bg-panel px-1 font-mono text-[10px] text-fg-subtle">{modes.findIndex((m) => m.id === cur.id) + 1}/{modes.length}</span>
          <Icon name="ChevronsUpDown" size={12} className="shrink-0 text-fg-subtle" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-[80] w-[min(340px,calc(100vw-24px))] overflow-hidden rounded-xl bg-raised shadow-pop animate-in fade-in-0 zoom-in-95">
          <Command loop>
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Icon name="Search" size={13} className="text-fg-subtle" />
              <Command.Input autoFocus placeholder={`Search ${modes.length} tools in this screen`} data-ui="input" className="h-9 min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fg-subtle focus:outline-none" />
            </div>
            <Command.List className="max-h-[min(340px,60dvh)] overflow-auto p-1 scroll-thin">
              <Command.Empty className="p-4 text-center text-xs text-fg-subtle">Nothing matches</Command.Empty>
              {modes.map((m) => (
                <Command.Item key={m.id} value={`${m.name} ${m.id} ${(m.keywords ?? []).join(' ')}`} onSelect={() => { onChange(m.id); setOpen(false); }}
                  className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-xs text-fg data-[selected=true]:bg-hover">
                  <Icon name="Check" size={13} className={cn('shrink-0 text-accent', m.id !== cur.id && 'invisible')} />
                  <span className="truncate">{m.name}</span>
                  {m.runsOn === 'backend' && <span className="ml-auto text-[10px] uppercase text-info">backend</span>}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
