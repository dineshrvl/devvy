import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Badge, Button, CopyButton, DownloadButton, Empty, Handle, Icon, IconButton, MissingVars, Note, PaneHead, Panel, PanelGroup, SecretInput, SecretNotice,
  Segmented, Select, Switch, TextInput, Toolbar, cn, editorOptions, errorText, inputCls, isUnreachable, useBackend, useSecrets, useVars, backendBase,
} from '@/kit';
import { isReference, isSecretField } from '@/lib/connections';
import { ConfirmProvider, LogView, Modal, Spinner, useConfirm } from '@/devops/ui';
import { INTERPRETERS, buildScript, envObject, formatDuration, mergeEnvSecrets, parseDotEnv, riskyReasons, splitEnvSecrets, splitOutput, stripAnsi } from '@/devops/core';

/** Run history per tab. Kept in memory only: output can hold anything the script printed. */
const HISTORY = new Map();
const HISTORY_LIMIT = 30;
const BACKEND_TIMEOUT_S = 300;
const newRunId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function ShellExecutorInner({ tab, setTabs, editorTheme }) {
  const confirm = useConfirm();
  const backend = useBackend();
  const { resolveAll } = useVars();
  const { secrets, setSecrets, keep, setKeep } = useSecrets(tab, setTabs);
  const saved = tab.data ?? {};
  const [script, setScript] = useState(saved.script ?? INTERPRETERS[0].sample);
  const [interpreter, setInterpreter] = useState(INTERPRETERS.some((i) => i.value === saved.interpreter) ? saved.interpreter : 'bash');
  const [workingDir, setWorkingDir] = useState(saved.workingDir ?? '');
  const [stdin, setStdin] = useState(saved.stdin ?? '');
  const [envRows, setEnvRows] = useState(() => mergeEnvSecrets((saved.envVars ?? []).map((r) => ({ enabled: true, ...r })), saved.__secret?.env));
  const [savedScripts, setSavedScripts] = useState(Array.isArray(saved.savedScripts) ? saved.savedScripts : []);
  const [side, setSide] = useState('env'); // env | stdin | saved | history
  const [running, setRunning] = useState(null); // { since }
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState(null); // run record
  const [outView, setOutView] = useState('stdout');
  const [history, setHistory] = useState(() => HISTORY.get(tab.tabId) ?? []);
  const [missing, setMissing] = useState([]);
  const [saveName, setSaveName] = useState(null); // string while the save dialog is open
  const [importText, setImportText] = useState(null);
  const abortRef = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Persist the form. Values typed into secret-looking env names go to the tab's in-memory secrets.
  useEffect(() => {
    const t = setTimeout(() => {
      const { stored, secret } = splitEnvSecrets(envRows);
      setTabs((prev) => prev.map((x) => (x.tabId === tab.tabId ? { ...x, data: { ...x.data, script, interpreter, workingDir, stdin, envVars: stored, savedScripts } } : x)));
      setSecrets((prevSecrets) => ({ ...prevSecrets, env: secret }));
    }, 300);
    return () => clearTimeout(t);
  }, [script, interpreter, workingDir, stdin, envRows, savedScripts, tab.tabId, setTabs, setSecrets]);

  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setElapsed((Date.now() - running.since) / 1000), 200);
    return () => clearInterval(t);
  }, [running]);

  const lang = INTERPRETERS.find((i) => i.value === interpreter) ?? INTERPRETERS[0];
  const risks = useMemo(() => (lang.language === 'shell' ? riskyReasons(script) : []), [script, lang.language]);
  const envCheck = useMemo(() => envObject(envRows), [envRows]);
  const hasSecretRows = envRows.some((r) => r.key && isSecretField(r.key) && r.value && !isReference(r.value));

  const record = (r) => {
    setResult(r); setOutView(r.stdout || !r.stderr ? 'stdout' : 'stderr');
    setHistory((h) => { const next = [r, ...h].slice(0, HISTORY_LIMIT); HISTORY.set(tab.tabId, next); return next; });
  };

  const run = async () => {
    if (!script.trim() || running) return;
    if (envCheck.invalid.length) { toast.error(`Not valid variable names: ${envCheck.invalid.join(', ')}`); return; }
    if (risks.length) {
      const ok = await confirm({ title: 'Run this script?', danger: true, confirmLabel: 'Run anyway', body: <>It runs on this machine with the backend's permissions, and it looks like it: <ul className="mt-1 list-disc pl-4">{risks.map((r) => <li key={r}>{r}</li>)}</ul></> });
      if (!ok) return;
    }
    const resolved = resolveAll({ script, workingDir: workingDir.trim(), env: envCheck.env, stdin });
    setMissing(resolved.missing);
    if (resolved.missing.length) { toast.error('Some {{variables}} are not defined'); return; }
    const v = resolved.value;
    const since = Date.now();
    const controller = new AbortController();
    const runId = newRunId();
    abortRef.current = { controller, runId };
    setRunning({ since }); setElapsed(0);
    const base = { id: since, startedAt: new Date(since).toISOString(), interpreter, script, workingDir: v.workingDir };
    try {
      const r = await axios.post('/api/execute-script', {
        script: buildScript(v.script, interpreter, v.stdin),
        workingDir: v.workingDir || null,
        env: Object.keys(v.env).length ? v.env : null,
        runId,
      }, { signal: controller.signal, timeout: (BACKEND_TIMEOUT_S + 15) * 1000 });
      if (!alive.current) return;
      const d = r?.data ?? {};
      const { stdout, stderr } = splitOutput(typeof d.output === 'string' ? d.output : '');
      record({ ...base, stdout, stderr, exitCode: d.stopped ? null : typeof d.exitCode === 'number' ? d.exitCode : null, seconds: typeof d.executionTime === 'number' ? d.executionTime : (Date.now() - since) / 1000,
        ...(d.stopped ? { note: 'Stopped. The script and the processes it started were ended.' } : {}) });
    } catch (e) {
      if (!alive.current) return;
      const seconds = (Date.now() - since) / 1000;
      if (axios.isCancel?.(e) || e?.code === 'ERR_CANCELED' || e?.name === 'CanceledError') {
        record({ ...base, stdout: '', stderr: '', exitCode: null, seconds, note: 'Stopped waiting. This backend could not stop the script, so it may still be running on this machine until it ends or reaches the 5 minute limit. Update Devvy to get a working Stop.' });
      } else if (isUnreachable(e)) {
        void backend.check();
        record({ ...base, stdout: '', stderr: '', exitCode: null, seconds, error: `The Devvy backend at ${backendBase()} did not answer.` });
      } else {
        const status = e?.response?.status;
        const msg = errorText(e);
        record({ ...base, stdout: '', stderr: '', exitCode: null, seconds,
          error: status === 408 ? 'The script was stopped by the backend after 5 minutes.' : /No such file or directory|NotADirectoryError/.test(msg) && v.workingDir ? `The working directory does not exist: ${v.workingDir}` : msg });
      }
    } finally {
      abortRef.current = null;
      if (alive.current) setRunning(null);
    }
  };
  // Stop ends the script on the backend (and what it started); the run's own request then answers with
  // what it printed so far. A backend without the stop route only lets us stop waiting.
  const stop = async () => {
    const cur = abortRef.current;
    if (!cur || cur.stopping) return;
    cur.stopping = true;
    try {
      const r = await axios.post('/api/execute-script/stop', { runId: cur.runId }, { timeout: 10000 });
      if (r?.data?.stopped) return;
    } catch { /* older backend: fall through */ }
    cur.controller.abort();
  };

  // Ctrl/Cmd+Enter runs, from anywhere in the screen including the editor.
  const runRef = useRef(run);
  runRef.current = run;
  const onKeyDown = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void runRef.current(); } };
  const onEditorMount = (editor, monaco) => {
    try { editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => { void runRef.current(); }); } catch { /* editor stub in tests */ }
  };

  const setRow = (i, patch) => setEnvRows((rows) => rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const changeInterpreter = (next) => {
    const cur = INTERPRETERS.find((i) => i.value === interpreter);
    const target = INTERPRETERS.find((i) => i.value === next);
    if (!script.trim() || script === cur?.sample) setScript(target.sample);
    setInterpreter(next);
  };

  const saveScript = () => {
    const name = (saveName ?? '').trim();
    if (!name) return;
    const { stored } = splitEnvSecrets(envRows);
    const entry = { id: Date.now().toString(), name, script, interpreter, workingDir, envVars: stored, stdin, createdAt: new Date().toISOString() };
    setSavedScripts((list) => [...list.filter((s) => s.name !== name), entry]);
    setSaveName(null); setSide('saved');
    toast.success('Script saved in this tab');
  };
  const loadScript = (s) => {
    setScript(s.script ?? ''); setWorkingDir(s.workingDir ?? ''); setStdin(s.stdin ?? '');
    setInterpreter(INTERPRETERS.some((i) => i.value === s.interpreter) ? s.interpreter : 'bash');
    setEnvRows(mergeEnvSecrets((s.envVars ?? []).map((r) => ({ enabled: true, ...r })), secrets?.env));
    toast.success(`Loaded ${s.name}`);
  };
  const deleteScript = async (s) => {
    if (await confirm({ title: 'Delete this saved script?', danger: true, confirmLabel: 'Delete', subject: s.name })) setSavedScripts((list) => list.filter((x) => x !== s));
  };
  const openFile = async (file) => {
    if (!file) return;
    if (file.size > 2_000_000) { toast.error('That file is larger than 2 MB.'); return; }
    setScript(await file.text());
    const ext = file.name.split('.').pop()?.toLowerCase();
    const match = INTERPRETERS.find((i) => i.ext === ext);
    if (match && match.value !== 'sh') setInterpreter(match.value);
  };

  const combined = result ? [result.stdout, result.stderr && `--- stderr ---\n${result.stderr}`].filter(Boolean).join('\n') : '';
  const outText = !result ? '' : outView === 'stdout' ? result.stdout : outView === 'stderr' ? result.stderr : combined;
  const offline = backend.up === false;

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
      <Toolbar right={<>
        <label className="cursor-pointer">
          <input type="file" className="hidden" accept=".sh,.bash,.zsh,.py,.js,.mjs,.txt,text/*" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
          <span className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-fg-muted hover:bg-hover hover:text-fg"><Icon name="FolderOpen" size={13} />Open file</span>
        </label>
        <Button variant="ghost" onClick={() => setSaveName('')} disabled={!script.trim()}><Icon name="Bookmark" size={13} />Save</Button>
      </>}>
        {running
          ? <Button variant="danger" onClick={stop}><Icon name="Square" size={12} />Stop</Button>
          : <Button variant="primary" onClick={run} disabled={!script.trim() || offline}><Icon name="Play" size={12} />Run</Button>}
        <Select className="w-32" value={interpreter} onChange={changeInterpreter} choices={INTERPRETERS.map((i) => ({ value: i.value, label: i.label }))} />
        <div className="flex min-w-[180px] max-w-md flex-1 items-center gap-1.5">
          <span className="whitespace-nowrap text-2xs text-fg-muted">Working directory</span>
          <TextInput value={workingDir} onChange={(e) => setWorkingDir(e.target.value)} placeholder="Backend's own directory. Absolute path or {{variable}}" aria-label="Working directory" className="font-mono" />
        </div>
        {running && <span className="flex items-center gap-1.5 text-2xs text-fg-muted"><Spinner />Running {formatDuration(elapsed)}</span>}
      </Toolbar>

      <div className="flex shrink-0 flex-col gap-1.5 border-b border-line bg-panel px-3 py-1.5 empty:hidden">
        {offline
          ? <Note tone="warn">The Devvy backend at <code className="font-mono">{backendBase()}</code> is not running, so scripts cannot be run. You can still edit. <button type="button" className="underline" onClick={() => backend.check()}>Try again</button></Note>
          : <Note tone="warn" icon="ShieldExclamationPoint">Scripts run on this machine, as the user that started the Devvy backend, with no sandbox. They are stopped after 5 minutes. Only run scripts you understand.</Note>}
        {risks.length > 0 && <Note tone="danger">This script {risks.join('; ')}. You will be asked to confirm before it runs.</Note>}
        <MissingVars names={missing} />
      </div>

      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="devvy:shell:main">
          <Panel defaultSize={55} minSize={30}>
            <PanelGroup direction="vertical" autoSaveId="devvy:shell:left">
              <Panel defaultSize={62} minSize={25}>
                <div className="flex h-full min-h-0 flex-col bg-panel">
                  <PaneHead title="Script" right={<>
                    <CopyButton text={script} disabled={!script} />
                    <DownloadButton text={script} filename={`script.${lang.ext}`} disabled={!script} />
                    <IconButton label="Clear" icon="Eraser" onClick={() => setScript('')} />
                  </>}>
                    <span className="text-2xs text-fg-subtle">{script.split('\n').length} lines · Ctrl/Cmd+Enter runs · {'{{variables}}'} are filled in before running</span>
                  </PaneHead>
                  <div className="min-h-0 flex-1">
                    <Editor value={script} onChange={(v) => setScript(v ?? '')} language={lang.language} theme={editorTheme} onMount={onEditorMount} options={{ ...editorOptions, wordWrap: 'off' }} />
                  </div>
                </div>
              </Panel>
              <Handle vertical />
              <Panel defaultSize={38} minSize={15}>
                <div className="flex h-full min-h-0 flex-col bg-panel">
                  <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-2">
                    <Segmented value={side} onChange={setSide} items={[
                      { value: 'env', label: `Environment${envRows.filter((r) => r.key).length ? ` ${envRows.filter((r) => r.key).length}` : ''}` },
                      { value: 'stdin', label: stdin ? 'Stdin •' : 'Stdin' },
                      { value: 'saved', label: `Saved ${savedScripts.length}` },
                      { value: 'history', label: `History ${history.length}` },
                    ]} />
                    <div className="flex-1" />
                    {side === 'env' && <>
                      <Button variant="ghost" className="h-6" onClick={() => setImportText('')}><Icon name="FileUp" size={12} />Paste .env</Button>
                      <Button className="h-6" onClick={() => setEnvRows((r) => [...r, { key: '', value: '', enabled: true }])}><Icon name="Plus" size={12} />Add</Button>
                    </>}
                    {side === 'history' && history.length > 0 && <Button variant="ghost" className="h-6" onClick={() => { HISTORY.delete(tab.tabId); setHistory([]); }}>Clear</Button>}
                  </div>
                  <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                    {side === 'env' && (
                      <div className="flex flex-col gap-1.5 p-2">
                        {envRows.length === 0 && <div className="px-1 py-2 text-xs text-fg-subtle">No extra variables. The script inherits the backend's environment; variables added here are set on top of it. Values can use {'{{variables}}'}.</div>}
                        {envRows.map((r, i) => {
                          const secret = r.key && isSecretField(r.key);
                          return (
                            <div key={i} className="flex items-center gap-1.5">
                              <Switch checked={r.enabled !== false} onChange={(v) => setRow(i, { enabled: v })} />
                              <TextInput value={r.key} onChange={(e) => setRow(i, { key: e.target.value })} placeholder="NAME" aria-label="Variable name"
                                className={cn('w-2/5 font-mono', r.key && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(r.key.trim()) && 'border-danger/60')} />
                              {secret
                                ? <SecretInput className="flex-1" value={r.value} onChange={(v) => setRow(i, { value: v })} placeholder="value or {{variable}}" />
                                : <TextInput value={r.value} onChange={(e) => setRow(i, { value: e.target.value })} placeholder="value or {{variable}}" aria-label="Variable value" className="flex-1 font-mono" />}
                              <IconButton label="Remove variable" icon="X" onClick={() => setEnvRows((rows) => rows.filter((_, n) => n !== i))} />
                            </div>
                          );
                        })}
                        {hasSecretRows && <SecretNotice keep={keep} onKeep={setKeep} what="Values of variables named like a secret (TOKEN, PASSWORD, KEY)" />}
                      </div>
                    )}
                    {side === 'stdin' && (
                      <div className="flex h-full flex-col p-2">
                        <textarea value={stdin} onChange={(e) => setStdin(e.target.value)} spellCheck={false} placeholder="Text the script reads from standard input. Empty means no input (stdin is /dev/null)."
                          className={cn(inputCls, 'h-full min-h-[60px] flex-1 resize-none py-1.5 font-mono leading-5')} />
                      </div>
                    )}
                    {side === 'saved' && (savedScripts.length === 0
                      ? <div className="p-3 text-xs text-fg-subtle">No saved scripts. Choose Save in the toolbar to keep the current script, its interpreter, working directory and variables in this tab.</div>
                      : savedScripts.map((s) => (
                        <div key={s.id ?? s.name} className="group flex items-center gap-2 border-b border-line px-3 py-1.5 hover:bg-hover/60">
                          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => loadScript(s)}>
                            <div className="truncate text-xs font-medium text-fg">{s.name}</div>
                            <div className="truncate font-mono text-2xs text-fg-subtle">{s.interpreter ?? 'bash'} · {(s.script ?? '').split('\n').find((l) => l.trim() && !l.startsWith('#')) ?? ''}</div>
                          </button>
                          <IconButton label="Load" icon="CornerLeftUp" onClick={() => loadScript(s)} />
                          <IconButton label="Delete" icon="Trash2" className="hover:text-danger" onClick={() => deleteScript(s)} />
                        </div>
                      )))}
                    {side === 'history' && (history.length === 0
                      ? <div className="p-3 text-xs text-fg-subtle">Runs from this session appear here. History is kept in memory only and is gone when the app closes.</div>
                      : history.map((h) => (
                        <button key={h.id} type="button" onClick={() => { setResult(h); setOutView(h.stdout || !h.stderr ? 'stdout' : 'stderr'); }}
                          className={cn('flex w-full items-center gap-2 border-b border-line px-3 py-1.5 text-left hover:bg-hover/60', result?.id === h.id && 'bg-accent/10')}>
                          <ExitBadge r={h} />
                          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-muted">{(h.script ?? '').split('\n').find((l) => l.trim() && !l.startsWith('#')) ?? ''}</span>
                          <span className="whitespace-nowrap text-2xs text-fg-subtle">{formatDuration(h.seconds)} · {new Date(h.startedAt).toLocaleTimeString()}</span>
                          <span role="button" tabIndex={0} title="Put this script back in the editor" className="text-fg-subtle hover:text-fg"
                            onClick={(e) => { e.stopPropagation(); setScript(h.script); setInterpreter(h.interpreter); }}><Icon name="CornerLeftUp" size={13} /></span>
                        </button>
                      )))}
                  </div>
                </div>
              </Panel>
            </PanelGroup>
          </Panel>
          <Handle />
          <Panel defaultSize={45} minSize={25}>
            <div className="flex h-full min-h-0 flex-col bg-panel">
              <PaneHead title="Output" right={result && <>
                <CopyButton label="Copy all output" text={() => stripAnsi(combined)} disabled={!combined} />
                <DownloadButton label="Download all output" text={() => stripAnsi(combined)} filename="script-output.log" disabled={!combined} />
              </>}>
                {result && <>
                  <ExitBadge r={result} />
                  <span className="text-2xs text-fg-subtle">{formatDuration(result.seconds)}</span>
                </>}
              </PaneHead>
              {!result ? (
                <Empty icon="Terminal" title={running ? 'Running' : 'No run yet'} hint={running ? 'Output appears when the script has finished: the backend does not stream it.' : 'Choose Run or press Ctrl/Cmd+Enter. Standard output and standard error are shown separately, with the exit code and duration.'} />
              ) : (
                <div className="flex min-h-0 flex-1 flex-col">
                  {(result.error || result.note) && <div className="shrink-0 border-b border-line p-2"><Note tone={result.error ? 'danger' : 'warn'}>{result.error ?? result.note}</Note></div>}
                  <div className="min-h-0 flex-1">
                    <LogView text={outText} filename={`script-${outView}.log`} tone={outView === 'stderr' ? 'danger' : 'default'}
                      controls={<Segmented value={outView} onChange={setOutView} items={[
                        { value: 'stdout', label: `stdout${result.stdout ? '' : ' (empty)'}` }, { value: 'stderr', label: `stderr${result.stderr ? ' •' : ' (empty)'}` }, { value: 'all', label: 'Both' },
                      ]} />}
                      empty={<div className="p-2 font-sans text-xs text-fg-subtle">{outView === 'stderr' ? 'Nothing was written to standard error.' : 'The script printed nothing.'}</div>} />
                  </div>
                </div>
              )}
            </div>
          </Panel>
        </PanelGroup>
      </div>

      <Modal open={saveName !== null} onClose={() => setSaveName(null)} title="Save script"
        footer={<><Button variant="ghost" onClick={() => setSaveName(null)}>Cancel</Button><Button variant="primary" onClick={saveScript} disabled={!(saveName ?? '').trim()}>Save</Button></>}>
        <div className="flex flex-col gap-2">
          <TextInput autoFocus value={saveName ?? ''} onChange={(e) => setSaveName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveScript(); }} placeholder="Name" aria-label="Script name" />
          <span className="text-2xs text-fg-subtle">Saved with its interpreter, working directory, stdin and variables. Secret values are not saved. A script with the same name is replaced.</span>
        </div>
      </Modal>
      <Modal open={importText !== null} onClose={() => setImportText(null)} title="Paste .env lines"
        footer={<><Button variant="ghost" onClick={() => setImportText(null)}>Cancel</Button>
          <Button variant="primary" disabled={!parseDotEnv(importText ?? '').length} onClick={() => {
            const add = parseDotEnv(importText ?? '');
            setEnvRows((rows) => [...rows.filter((r) => r.key && !add.some((a) => a.key === r.key)), ...add]);
            setImportText(null);
          }}>Add {parseDotEnv(importText ?? '').length} variables</Button></>}>
        <textarea autoFocus value={importText ?? ''} onChange={(e) => setImportText(e.target.value)} rows={8} spellCheck={false} placeholder={'API_URL=https://example.test\nexport TOKEN="{{token}}"'}
          className={cn(inputCls, 'h-auto w-full resize-y py-1.5 font-mono leading-5')} />
      </Modal>
    </div>
  );
}

function ExitBadge({ r }) {
  if (r.error) return <Badge tone="warn">failed</Badge>;
  if (r.exitCode === null || r.exitCode === undefined) return <Badge tone="muted">stopped</Badge>;
  return r.exitCode === 0
    ? <span className="inline-flex h-[18px] items-center rounded border border-ok/25 bg-ok/10 px-1.5 text-[10px] font-medium uppercase tracking-wide text-ok">exit 0</span>
    : <span className="inline-flex h-[18px] items-center rounded border border-danger/25 bg-danger/10 px-1.5 text-[10px] font-medium uppercase tracking-wide text-danger">exit {r.exitCode}</span>;
}

export default function ShellExecutor(props) {
  return <ConfirmProvider><ShellExecutorInner {...props} /></ConfirmProvider>;
}
