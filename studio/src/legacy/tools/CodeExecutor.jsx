import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  backendBase, Badge, Button, CopyButton, DownloadButton, Empty, Field, Handle, Icon, Note, Pane, Panel, PanelGroup,
  Segmented, Select, TextInput, Toolbar, cn, editorOptions, useBackend, ConnectionsButton,
} from '@/kit';
import { CONNECTION_KEYS, resolveConnection } from '@/lib/connections';
import { BROWSER_LANGUAGES, LANGUAGES, detectHost, languageById, localCommand, parseAnsi, probeLocal, runInBrowser, runLocal, runRemote, stripAnsi } from '@/apitools/runner';
import { explain } from '@/observe/transport';
import { useWebOnly } from '~/platform/localEngine';
import { engineDownHint } from '~/platform/host';
import { MissingConnVars, useConnection, useTabData } from '@/observe/ui';

async function postBackend(path, body, signal) {
  const res = await fetch(`${backendBase()}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (typeof j?.detail === 'string') detail = j.detail; } catch { /* not json */ }
    throw new Error(detail);
  }
  return res.json();
}

const parseEnv = (text) => Object.fromEntries((text ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1)]));
/** Split an argument line the way a shell would for simple cases: spaces separate, quotes group. */
const parseArgs = (line) => ((line ?? '').match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((a) => (/^(".*"|'.*')$/.test(a) ? a.slice(1, -1) : a));

function Ansi({ text, className }) {
  const spans = useMemo(() => parseAnsi(text), [text]);
  return <pre className={cn('whitespace-pre-wrap break-words font-mono text-xs', className)}>{spans.map((s, i) => (s.cls ? <span key={i} className={s.cls}>{s.text}</span> : s.text))}</pre>;
}

/**
 * Code Executor. Runs code in the app (JavaScript), on this computer through the backend's
 * shell route, or on a Piston or Judge0 host from Connections.
 */
function CodeExecutor({ tab, setTabs, editorTheme }) {
  const [data, patch] = useTabData(tab, setTabs);
  const backend = useBackend();
  const { list, missing } = useConnection(CONNECTION_KEYS.execution, undefined);
  const [local, setLocal] = useState(null); // commands found on this computer
  const [hosts, setHosts] = useState({}); // id -> HostInfo | { error }
  const [result, setResult] = useState(null);
  const [runError, setRunError] = useState(null);
  const [running, setRunning] = useState(false);
  const [stream, setStream] = useState('all');
  const [input, setInput] = useState('stdin');
  const abortRef = useRef(null);
  const runRef = useRef(null);
  // The web app, unless it is connected to Devvy on this computer (platform/localEngine.ts).
  const HOSTED = useWebOnly();

  const language = languageById(data.language ?? 'javascript');
  const code = data.codes?.[language.id] ?? language.template;
  // The web app has no backend of its own: a saved "This computer" choice falls back to the app.
  const engine = HOSTED && data.engine === 'local' ? 'browser' : (data.engine ?? 'browser');
  const timeoutSec = Number(data.timeoutSec ?? 10);
  const host = engine.startsWith('host:') ? list.find((c) => `host:${c.id}` === engine) : null;
  const hostInfo = host ? hosts[host.id] : null;

  // Find out what this computer can run, once the backend answers.
  useEffect(() => {
    if (engine === 'local' && backend.up && local === null) probeLocal(postBackend).then(setLocal).catch(() => setLocal([]));
  }, [engine, backend.up, local]);
  // Ask a selected host which API it speaks and which runtimes it has.
  useEffect(() => {
    if (!host?.apiUrl || hosts[host.id]) return;
    let cancelled = false;
    const { value: c } = resolveConnection(host);
    detectHost(c.apiUrl, c.token).then((info) => { if (!cancelled) setHosts((h) => ({ ...h, [host.id]: info })); })
      .catch((e) => { if (!cancelled) setHosts((h) => ({ ...h, [host.id]: { error: e } })); });
    return () => { cancelled = true; };
  }, [host, hosts]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const engines = useMemo(() => [
    { value: 'browser', label: 'This app (in the browser)' },
    ...(HOSTED ? [] : [{ value: 'local', label: 'This computer' }]),
    ...list.filter((c) => c.apiUrl).map((c) => ({ value: `host:${c.id}`, label: c.name || c.apiUrl })),
  ], [list]);

  const canRun = (lang) => {
    if (engine === 'browser') return BROWSER_LANGUAGES.includes(lang.id);
    if (engine === 'local') return !!local && !!localCommand(lang, local);
    return !!hostInfo?.languages?.[lang.id];
  };
  const langChoices = LANGUAGES.map((l) => ({ value: l.id, label: canRun(l) ? l.name : `${l.name} (not available here)` }));

  const why = (() => {
    if (engine === 'browser') return BROWSER_LANGUAGES.includes(language.id) ? null
      : HOSTED ? `JavaScript, TypeScript, Python, Ruby, Lua and R run here in the browser. ${language.name} runs in the free desktop app or VS Code, or on a Piston or Judge0 host you add in Connections.`
      : `JavaScript, TypeScript, Python, Ruby, Lua and R run inside the app. Choose "This computer" or a host to run ${language.name}.`;
    if (engine === 'local') {
      if (backend.up === false) return `${engineDownHint()} Until then, nothing can be started on this computer.`;
      if (local === null) return 'Checking which interpreters are installed...';
      if (!localCommand(language, local)) return language.local?.length ? `${language.name} needs ${language.local.map((c) => c.needs).join(' or ')} on this computer's PATH, and none was found.${language.id === 'bash' && /Win/i.test(navigator.platform || navigator.userAgent) ? ' On Windows, install Git for Windows (it includes Git Bash), or pick PowerShell.' : ''}` : `${language.name} has no local command set up. Use a Piston or Judge0 host.`;
      return null;
    }
    if (!host) return 'This execution host is no longer in Connections.';
    if (!hostInfo) return 'Asking the host which runtimes it has...';
    if (hostInfo.error) return null;
    if (!hostInfo.languages[language.id]) return `This host has no ${language.name} runtime.`;
    return null;
  })();

  const run = useCallback(async () => {
    if (running || why || (hostInfo && hostInfo.error)) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true); setRunError(null); setResult(null);
    const req = { language: language.id, code, stdin: data.stdin ?? '', args: parseArgs(data.args), env: parseEnv(data.env), timeoutSec, signal: ac.signal };
    try {
      let r;
      if (engine === 'browser') r = await runInBrowser(req);
      else if (engine === 'local') r = await runLocal(postBackend, local ?? [], req);
      else {
        r = await runRemote(hostInfo, resolveConnection(host).value.token, req);
      }
      setResult({ ...r, language: language.name });
    } catch (e) {
      if (e?.name === 'AbortError') setResult({ stdout: '', stderr: engine === 'local' ? 'Stopped waiting. A program already started on this computer runs on until it ends or reaches its time limit.\n' : 'Stopped.\n', exitCode: null, ms: 0, language: language.name });
      else setRunError(e);
    } finally { abortRef.current = null; setRunning(false); }
  }, [running, why, hostInfo, language, code, data.stdin, data.args, data.env, timeoutSec, engine, local, host]);
  runRef.current = run;

  const text = !result ? '' : stream === 'stdout' ? result.stdout : stream === 'stderr' ? result.stderr : `${result.stdout}${result.stderr ? `${result.stdout && !result.stdout.endsWith('\n') ? '\n' : ''}${result.stderr}` : ''}`;
  const hostProblem = hostInfo?.error ? explain(hostInfo.error, 'The execution host') : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        <Button variant="ghost" onClick={() => patch({ codes: { ...(data.codes ?? {}), [language.id]: language.template } })} title="Replace the code with the starter for this language"><Icon name="RotateCcw" size={13} />Starter</Button>
        {running ? <Button variant="danger" onClick={() => abortRef.current?.abort()}><Icon name="Square" size={12} />Stop</Button>
          : <Button variant="primary" onClick={run} disabled={!!why || !!hostProblem} title="Ctrl/Cmd + Enter"><Icon name="Play" size={13} />Run</Button>}
      </>}>
        <Select className="w-52" value={engines.some((e) => e.value === engine) ? engine : 'browser'} onChange={(v) => patch({ engine: v })} choices={engines} />
        <Select className="w-52" value={language.id} onChange={(v) => patch({ language: v })} choices={langChoices} />
        <span className="flex items-center gap-1 text-2xs text-fg-subtle">Time limit<Select className="w-20" value={String(timeoutSec)} onChange={(v) => patch({ timeoutSec: Number(v) })} choices={[5, 10, 30, 60, 120].map((n) => ({ value: String(n), label: `${n} s` }))} /></span>
        {engine === 'local' && local && <span className="truncate text-2xs text-fg-subtle" title={local.join(', ')}>{local.length} of the known commands found</span>}
        {hostInfo && !hostInfo.error && <Badge>{hostInfo.kind === 'piston' ? 'Piston' : 'Judge0'}</Badge>}
      </Toolbar>
      <MissingConnVars names={engine.startsWith('host:') ? missing : []} />
      <div className="border-b border-line bg-panel px-3 py-1.5">
        {engine === 'browser' ? <Note>{language.id === 'javascript' || language.id === 'typescript'
          ? <>Runs in a Web Worker inside this app, with the browser's JavaScript and network access but no files and no Node.js modules. Input is read with <code className="font-mono">readline()</code>.{language.id === 'typescript' ? ' Types are removed, not checked.' : ''}</>
          : <>Runs inside this app: the language is compiled to WebAssembly and downloaded the first time (the browser keeps it). Nothing is uploaded. Input and arguments work as usual; there is no access to your files.{language.id === 'python' ? ' Packages such as numpy and pandas install themselves when imported.' : ''}</>}</Note>
          : engine === 'local' ? <Note tone="warn">Runs on this computer as your user through the Devvy backend, with full access to your files and network. Only run code you trust. Stop does not end a program that has started; the time limit does.</Note>
          : <Note tone="warn">The code, input and arguments are sent to <code className="font-mono">{host?.apiUrl}</code> and run there with that host's permissions.</Note>}
        {why && <Note tone="danger" className="mt-1.5">{why}</Note>}
        {hostProblem && <Note tone="danger" className="mt-1.5"><div className="font-medium">{hostProblem.title}</div><div className="whitespace-pre-wrap font-mono text-2xs">{hostProblem.detail}</div>{hostProblem.steps.map((s, i) => <div key={i}>{s}</div>)}
          <div className="mt-1 flex gap-2"><Button onClick={() => setHosts((h) => { const n = { ...h }; delete n[host.id]; return n; })}>Try again</Button><ConnectionsButton label="Connections" /></div></Note>}
      </div>
      <PanelGroup direction="horizontal" className="min-h-0 flex-1">
        <Panel defaultSize={55} minSize={25}>
          <PanelGroup direction="vertical">
            <Panel minSize={30}>
              <Pane title={language.file} right={<><CopyButton text={code} /><DownloadButton text={code} filename={language.file} /></>}>
                <Editor height="100%" language={language.monaco} theme={editorTheme} value={code} options={editorOptions}
                  onChange={(v) => patch({ codes: { ...(data.codes ?? {}), [language.id]: v ?? '' } })}
                  onMount={(editor, monaco) => { try { editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current?.()); } catch { /* editor stub in tests */ } }} />
              </Pane>
            </Panel>
            <Handle vertical />
            <Panel defaultSize={28} minSize={12}>
              <Pane title="Input" head={<Segmented value={input} onChange={setInput} items={[{ value: 'stdin', label: 'Stdin' }, { value: 'args', label: 'Arguments' }, { value: 'env', label: 'Environment' }]} />}>
                {input === 'stdin' ? <textarea className="scroll-thin h-full w-full resize-none bg-panel p-3 font-mono text-xs text-fg outline-none placeholder:text-fg-subtle" spellCheck={false} placeholder="Text the program reads from standard input" value={data.stdin ?? ''} onChange={(e) => patch({ stdin: e.target.value })} />
                  : input === 'args' ? <div className="p-3"><Field label="Command line arguments" hint='Separated by spaces. Use quotes to keep spaces: --name "Ada Lovelace"'><TextInput className="font-mono" value={data.args ?? ''} onChange={(e) => patch({ args: e.target.value })} /></Field>{engine === 'browser' && <div className="mt-2 text-2xs text-fg-subtle">Available to the code as the array <code className="font-mono">args</code>.</div>}</div>
                  : <div className="flex h-full flex-col"><textarea className="scroll-thin min-h-0 w-full flex-1 resize-none bg-panel p-3 font-mono text-xs text-fg outline-none placeholder:text-fg-subtle" spellCheck={false} placeholder={'NAME=value, one per line'} value={data.env ?? ''} onChange={(e) => patch({ env: e.target.value })} />
                    {engine !== 'local' && <div className="border-t border-line px-3 py-1 text-2xs text-fg-subtle">Environment variables apply to "This computer" only. Values are saved with the tab, so do not put secrets here.</div>}</div>}
              </Pane>
            </Panel>
          </PanelGroup>
        </Panel>
        <Handle />
        <Panel minSize={25}>
          <Pane title="Output" right={<><CopyButton text={() => stripAnsi(text)} disabled={!result} /><DownloadButton text={() => stripAnsi(text)} filename="output.txt" disabled={!result} /></>}
            head={<>
              <Segmented value={stream} onChange={setStream} items={[{ value: 'all', label: 'All' }, { value: 'stdout', label: 'Stdout' }, { value: 'stderr', label: 'Stderr' }]} />
              {result && <>
                <Badge tone={result.exitCode === 0 ? 'accent' : 'warn'}>{result.timedOut ? 'timed out' : result.exitCode === null ? 'stopped' : `exit ${result.exitCode}`}</Badge>
                <span className="truncate text-2xs text-fg-subtle">{result.ms} ms{result.note ? `. ${result.note}` : ''}</span>
              </>}
            </>}>
            <div className="scroll-thin h-full overflow-auto p-3">
              {running ? <div className="flex items-center gap-2 text-xs text-fg-muted"><Icon name="LoaderCircle" size={13} className="animate-spin" />Running {language.name}...</div>
                : runError ? <Note tone="danger"><div className="whitespace-pre-wrap">{runError.message}</div></Note>
                : !result ? <Empty icon="SquareTerminal" title="Nothing has run yet" hint="Run starts the code with the input on the left. Ctrl/Cmd + Enter in the editor does the same." />
                : stream === 'all' ? <>
                  {result.stdout && <Ansi text={result.stdout} className="text-fg" />}
                  {result.stderr && <Ansi text={result.stderr} className="text-danger" />}
                  {!result.stdout && !result.stderr && <div className="text-xs text-fg-subtle">The program printed nothing.</div>}
                </> : text ? <Ansi text={text} className={stream === 'stderr' ? 'text-danger' : 'text-fg'} /> : <div className="text-xs text-fg-subtle">Nothing on {stream}.</div>}
            </div>
          </Pane>
        </Panel>
      </PanelGroup>
    </div>
  );
}

export default CodeExecutor;
