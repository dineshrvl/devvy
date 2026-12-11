import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  Badge, Button, CopyButton, DownloadButton, Empty, Handle, Icon, IconButton, Note, Pane, Panel, PanelGroup, Select, TextInput, Toolbar,
  cn, copyText, inputCls, readOnlyEditorOptions,
} from '@/kit';
import { RECORDER_TARGETS, agentSnippet, foldSteps, generateRecording, recorderAgent, stepLabel } from '@/apitools/recorder';
import { parsePlaywrightScript } from '@/apitools/codegenImport';
import {
  checkRecordUrl, cleanStep, closeRecorderWindow, codegenCheck, codegenStart, codegenStatus, codegenStop, listenRecorderWindows,
  openPageOutside, openRecorderWindow, parsePastedSteps, recorderHost,
} from '@/apitools/recorderHost';
import { useTabData } from '@/observe/ui';

// Two small practice pages bundled with the app, served from the app's own origin.
import demoPage from '@/assets/demo-page.html?url';
import demoPage2 from '@/assets/demo-page2.html?url';

const abs = (p) => { try { return new URL(p, window.location.href).href; } catch { return p; } };
const demoUrl = () => `${abs(demoPage)}?next=${encodeURIComponent(abs(demoPage2))}`;
const sameOrigin = (url) => { try { return new URL(url, window.location.href).origin === window.location.origin; } catch { return false; } };
const RAW_TARGET = { id: 'playwright-raw', label: 'Playwright script (as recorded)', file: 'recording.js', language: 'javascript' };
const locatorKind = (l) => (l.raw ? 'playwright' : l.testId ? 'test id' : l.id ? 'id' : l.role && l.name ? 'role' : l.label ? 'label' : l.placeholder ? 'placeholder' : l.text ? 'text' : 'css');

/**
 * UI Recorder. Watches a page and writes what the user did as Playwright, Cypress or Selenium code.
 * Pages of the app's own origin are watched in the frame. Other sites: in the desktop app, a recorder
 * window of their own (any site, across page loads and sign-ins); Playwright's own recorder started by
 * the local engine; or, in a browser, a window with a snippet pasted into its console.
 */
export default function UiRecorder({ tab, setTabs, editorTheme }) {
  const host = useMemo(() => recorderHost(), []);
  const [data, patch] = useTabData(tab, setTabs);
  const [address, setAddress] = useState(data.url ?? demoUrl());
  const [loaded, setLoaded] = useState(data.url ?? demoUrl());
  const [recording, setRecording] = useState(false);
  const [raw, setRaw] = useState(() => (Array.isArray(data.steps) ? data.steps : []));
  const [frameState, setFrameState] = useState('loading'); // loading | ready | blocked
  const [popup, setPopup] = useState(false);          // web: a browser window this app opened
  const [inBrowser, setInBrowser] = useState(false);  // editors: the page was opened in the user's browser
  const [session, setSession] = useState(null);       // { kind: 'window', label } | { kind: 'codegen', id }
  const [paused, setPaused] = useState(false);
  const [problem, setProblem] = useState(null);       // { text, hint }
  const [codegen, setCodegen] = useState(null);       // null: no engine; { node, hint }
  const [paste, setPaste] = useState(null);           // text being pasted back, or null when closed
  const frameRef = useRef(null);
  const recordingRef = useRef(false);
  const sessionRef = useRef(null);
  const detachRef = useRef(null);
  const popupRef = useRef(null);
  recordingRef.current = recording;
  sessionRef.current = session;

  const targets = data.script ? [...RECORDER_TARGETS, RAW_TARGET] : RECORDER_TARGETS;
  const target = targets.find((t) => t.id === data.target) ?? RECORDER_TARGETS[0];
  const steps = useMemo(() => foldSteps(raw), [raw]);
  const code = useMemo(() => (target.id === RAW_TARGET.id ? data.script : generateRecording(steps, target.id)), [steps, target.id, data.script]);
  const external = !sameOrigin(loaded);
  const web = /^https?:/i.test(loaded);

  const push = useCallback((step) => { if (recordingRef.current) setRaw((prev) => prev.concat(step)); }, []);
  const ended = useCallback(() => { setRecording(false); recordingRef.current = false; setSession(null); setPaused(false); }, []);

  // Watch the framed page. Runs again after every page load inside the frame.
  const attach = useCallback(() => {
    detachRef.current?.(); detachRef.current = null;
    const frame = frameRef.current;
    if (!frame) return;
    try {
      const win = frame.contentWindow;
      if (!win || !win.document || win.location.href === 'about:blank') throw new Error('not readable');
      detachRef.current = recorderAgent(win, push);
      setFrameState('ready');
    } catch { setFrameState('blocked'); }
  }, [push]);
  useEffect(() => () => {
    detachRef.current?.();
    try { popupRef.current?.close(); } catch { /* already closed */ }
    const s = sessionRef.current;
    if (s?.kind === 'window') closeRecorderWindow(s.label).catch(() => {});
    if (s?.kind === 'codegen') codegenStop(s.id).catch(() => {});
  }, []);

  // Web: steps from a page opened in its own window, sent by the pasted snippet.
  useEffect(() => {
    const onMessage = (ev) => {
      if (!ev.data || ev.data.devvyRecorder !== 1 || !ev.data.step) return;
      if (popupRef.current && ev.source !== popupRef.current) return;
      const step = cleanStep(ev.data.step);
      if (step) push(step);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [push]);

  // Desktop: steps, Pause and Stop from this tab's recorder window, and its closing.
  useEffect(() => {
    if (host !== 'desktop') return undefined;
    let off = null; let gone = false;
    listenRecorderWindows((m) => {
      const s = sessionRef.current;
      if (s?.kind !== 'window' || s.label !== m.label) return;
      if (m.kind === 'step') push(m.step);
      else if (m.kind === 'pause') setPaused(m.paused);
      else ended();
    }).then((f) => { if (gone) f(); else off = f; }).catch(() => {});
    return () => { gone = true; off?.(); };
  }, [host, push, ended]);

  // Is Playwright's recorder available through the engine?
  useEffect(() => {
    const ac = new AbortController();
    codegenCheck(ac.signal).then((r) => { if (!ac.signal.aborted) setCodegen(r); });
    return () => ac.abort();
  }, [host]);

  // Playwright's recorder: wait for its browser to close, then import what it wrote.
  useEffect(() => {
    if (session?.kind !== 'codegen') return undefined;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const r = await codegenStatus(session.id);
        if (stop) return;
        if (r.state === 'running') { setTimeout(tick, 1000); return; }
        finishCodegen(r);
      } catch (e) { if (!stop) { setProblem({ text: String(e?.message ?? e) }); ended(); } }
    };
    const t = setTimeout(tick, 1000);
    return () => { stop = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // Keep the steps with the tab once recording stops.
  useEffect(() => { if (!recording) patch({ steps: steps.slice(0, 500) }); /* eslint-disable-next-line */ }, [recording, steps.length]);

  const go = () => {
    let url = address.trim();
    if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('/')) url = `https://${url}`;
    setProblem(null); setFrameState('loading'); setLoaded(url); setAddress(url); patch({ url });
  };
  const begin = (s = null) => { setRaw([]); setProblem(null); setPaused(false); setSession(s); setRecording(true); recordingRef.current = true; };
  const startHere = () => {
    begin();
    let url = loaded;
    try { url = frameRef.current?.contentWindow?.location?.href ?? loaded; } catch { /* another origin */ }
    if (!popup) push({ type: 'url', url, at: Date.now() });
  };
  const pageUrl = () => {
    const r = checkRecordUrl(loaded);
    if ('error' in r) { setProblem({ text: r.error }); return null; }
    return r.url;
  };
  const startWindow = async () => {
    const url = pageUrl(); if (!url) return;
    try { const label = await openRecorderWindow(url); begin({ kind: 'window', label }); }
    catch (e) { setProblem({ text: `The recorder window did not open: ${String(e?.message ?? e)}` }); }
  };
  const startCodegen = async () => {
    const url = pageUrl(); if (!url) return;
    if (codegen && !codegen.node) { setProblem({ text: 'Playwright needs Node.js.', hint: codegen.hint }); return; }
    try { const id = await codegenStart(url); begin({ kind: 'codegen', id }); }
    catch (e) { setProblem({ text: String(e?.message ?? e) }); }
  };
  function finishCodegen(r) {
    ended();
    if (r.state !== 'done') { setProblem({ text: r.error || 'Playwright did not write a script.', hint: r.hint }); return; }
    const { steps: imported, skipped } = parsePlaywrightScript(r.script);
    setRaw(imported);
    patch({ script: r.script, steps: imported.slice(0, 500) });
    if (skipped.length) setProblem({ tone: 'info', text: `${skipped.length} line${skipped.length > 1 ? 's' : ''} of Playwright's script ${skipped.length > 1 ? 'were' : 'was'} not turned into steps. Choose "Playwright script (as recorded)" to see the script as written.` });
  }
  const stop = () => {
    const s = sessionRef.current;
    if (s?.kind === 'window') { closeRecorderWindow(s.label).catch(() => {}); ended(); return; }
    if (s?.kind === 'codegen') { codegenStop(s.id).then(finishCodegen).catch(() => ended()); return; }
    ended();
  };
  const openOutside = async () => {
    setProblem(null);
    if (host !== 'web' && /^http:/i.test(loaded)) {
      // The editors open only https links: hand over the address instead.
      copyText(loaded, 'Address copied');
      setInBrowser(true);
      setProblem({ tone: 'info', text: 'Your editor opens only https links, so the address was copied: paste it into your browser.' });
      return;
    }
    try {
      const w = await openPageOutside(loaded);
      if (w) { popupRef.current = w; setPopup(true); } else setInBrowser(true);
    } catch (e) { setProblem({ text: String(e?.message ?? e) }); }
  };
  const importPasted = () => {
    try { const s = parsePastedSteps(paste ?? ''); setRaw(s); patch({ steps: s.slice(0, 500) }); setPaste(null); setProblem(null); }
    catch (e) { setProblem({ text: String(e?.message ?? e) }); }
  };

  const canFrame = frameState === 'ready';
  const onRecord = canFrame ? startHere : host === 'desktop' && web ? startWindow : popup ? startHere : null;
  const codegenButton = codegen && web && (
    <Button onClick={startCodegen} disabled={recording}><Icon name="Clapperboard" size={12} />Record with Playwright</Button>
  );
  const status = session?.kind === 'codegen' ? 'Recording in the Playwright window… close it when done.'
    : session?.kind === 'window' ? (paused ? 'Paused in the recorder window.' : 'Recording in the recorder window. Close it or choose Stop when done.') : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        <Select className="w-56" value={target.id} onChange={(v) => patch({ target: v })} choices={targets.map((t) => ({ value: t.id, label: t.label }))} />
        {recording ? <Button variant="danger" onClick={stop}><Icon name="Square" size={12} />Stop</Button>
          : <Button variant="primary" onClick={onRecord ?? undefined} disabled={!onRecord}><Icon name="Circle" size={12} />{!canFrame && host === 'desktop' ? 'Record in a window' : 'Record'}</Button>}
      </>}>
        <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <TextInput className="font-mono" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address of the page to record" aria-label="Page address" />
          <Button type="submit">Load</Button>
          <Button variant="ghost" onClick={() => { const u = demoUrl(); setAddress(u); setLoaded(u); setFrameState('loading'); patch({ url: undefined }); }}>Practice page</Button>
        </form>
        {recording && <span className="flex items-center gap-1 text-2xs text-danger"><span className={cn('h-1.5 w-1.5 rounded-full bg-danger', !paused && 'animate-pulse')} />{paused ? 'paused' : 'recording'}</span>}
      </Toolbar>
      <PanelGroup direction="horizontal" className="min-h-0 flex-1">
        <Panel defaultSize={56} minSize={25}>
          <Pane title="Page" head={<span className="truncate font-mono text-2xs text-fg-subtle">{loaded}</span>}
            right={<IconButton label="Reload the page" icon="RefreshCw" onClick={() => { setFrameState('loading'); if (frameRef.current) frameRef.current.src = loaded; }} />}>
            <div className="flex h-full min-h-0 flex-col">
              {(status || problem) && (
                <div className="space-y-1.5 border-b border-line p-2">
                  {status && <Note tone="info" icon="Circle">{status}</Note>}
                  {problem && <Note tone={problem.tone ?? 'danger'}>{problem.text}{problem.hint && <div className="mt-1 font-mono">{problem.hint}</div>}</Note>}
                </div>
              )}
              <div className="relative min-h-0 flex-1 bg-canvas">
                {/* The frame keeps the page's own colours: it is the page under test, not part of the app. */}
                <iframe ref={frameRef} title="Page being recorded" src={loaded} onLoad={attach} className={cn('h-full w-full border-0 bg-white', frameState === 'blocked' && 'hidden')} />
                {frameState === 'blocked' && (
                  <div className="scroll-thin absolute inset-0 overflow-auto p-4">
                    <div className="mx-auto max-w-lg space-y-3">
                      <Note tone="warn">
                        {external ? 'This page is on another site, so it cannot be watched inside this frame.' : 'The page did not load in the frame.'}
                      </Note>
                      {host === 'desktop' && web && (
                        <Card title="Record in a recorder window">
                          <p>The page opens in a window of its own with a recording bar: Pause, Assert text, Assert visible and Stop. Recording carries on across page loads and sign-ins. Passwords are never recorded. Close the window when you are done.</p>
                          <div className="mt-2"><Button variant="primary" onClick={startWindow} disabled={recording}><Icon name="AppWindow" size={12} />Record in a recorder window</Button></div>
                        </Card>
                      )}
                      {codegenButton && (
                        <Card title={host === 'desktop' ? 'Or use Playwright\'s recorder' : 'Record with Playwright'}>
                          <p>Opens the page in Playwright's own browser. Close that browser when you are done, and the script it wrote comes back here as steps.</p>
                          <div className="mt-2">{codegenButton}</div>
                        </Card>
                      )}
                      {host !== 'desktop' && (
                        <Card title={host === 'web' ? 'Record it in a browser window' : 'Record it in your browser'}>
                          <ol className="list-decimal space-y-1.5 pl-4 marker:text-fg-subtle">
                            <li>{host === 'web' ? 'Open the page in a window from here.' : 'Open the page in your browser.'} <Button className="ml-1" onClick={openOutside}><Icon name="ExternalLink" size={12} />{host === 'web' ? 'Open window' : 'Open in browser'}</Button> {(popup || inBrowser) && <Badge tone="accent">opened</Badge>}</li>
                            <li>In that page open the developer console and paste the recorder snippet. <Button className="ml-1" onClick={() => copyText(agentSnippet(), 'Snippet copied')}><Icon name="Copy" size={12} />Copy snippet</Button></li>
                            {host === 'web'
                              ? <li>Choose Record here, then use the page. Paste the snippet again after each full page load.</li>
                              : <li>Use the page, then run <code className="font-mono">copy(JSON.stringify(__devvySteps))</code> in its console and paste the steps here. <Button className="ml-1" onClick={() => setPaste('')}><Icon name="ClipboardPaste" size={12} />Paste steps</Button></li>}
                          </ol>
                          {paste !== null && (
                            <div className="mt-2 space-y-1.5">
                              <textarea className={cn(inputCls, 'h-24 w-full font-mono text-2xs')} value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="Recorded steps" placeholder="[{&quot;type&quot;:&quot;click&quot;, …}]" />
                              <div className="flex gap-2"><Button onClick={importPasted} disabled={!paste.trim()}>Import steps</Button><Button variant="ghost" onClick={() => setPaste(null)}>Cancel</Button></div>
                            </div>
                          )}
                          <div className="mt-2 text-2xs text-fg-subtle">Some sites block pasted scripts. The desktop app records any site in a recorder window, across page loads and sign-ins, with no snippet.</div>
                        </Card>
                      )}
                      {!codegenButton && web && (
                        <Card title="Or run Playwright's recorder yourself">
                          <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-md border border-line bg-raised px-2 py-1 font-mono text-2xs text-fg">npx playwright codegen {loaded}</code><CopyButton text={`npx playwright codegen ${loaded}`} /></div>
                        </Card>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Pane>
        </Panel>
        <Handle />
        <Panel minSize={25}>
          <PanelGroup direction="vertical">
            <Panel defaultSize={40} minSize={15}>
              <Pane title="Steps" head={<span className="text-2xs text-fg-subtle">{steps.length}</span>}
                right={<><CopyButton text={() => JSON.stringify(steps, null, 2)} disabled={!steps.length} label="Copy steps as JSON" /><IconButton label="Clear the steps" icon="Trash2" disabled={!steps.length} onClick={() => { setRaw([]); patch({ steps: [], script: undefined, target: target.id === RAW_TARGET.id ? undefined : data.target }); }} /></>}>
                <div className="scroll-thin h-full overflow-auto">
                  {!steps.length ? <Empty icon="MousePointerClick" title={recording ? 'Use the page: steps appear here' : 'No steps recorded'} hint={recording ? undefined : 'Choose Record, then click and type in the page.'} />
                    : steps.map((s, i) => (
                      <div key={i} className="group flex items-start gap-2 border-b border-line px-3 py-1 text-xs">
                        <span className="w-5 shrink-0 text-right font-mono text-2xs text-fg-subtle">{i + 1}</span>
                        <span className="min-w-0 flex-1 break-words text-fg">{stepLabel(s)}</span>
                        {s.locator && <Badge>{locatorKind(s.locator)}</Badge>}
                        <button type="button" aria-label="Remove step" className="text-fg-subtle opacity-0 hover:text-danger group-hover:opacity-100" onClick={() => setRaw(steps.filter((_, j) => j !== i))}><Icon name="X" size={12} /></button>
                      </div>
                    ))}
                </div>
              </Pane>
            </Panel>
            <Handle vertical />
            <Panel minSize={20}>
              <Pane title={target.file} right={<><CopyButton text={code} disabled={!steps.length && !data.script} /><DownloadButton text={code} filename={target.file} disabled={!steps.length && !data.script} /></>}>
                <Editor height="100%" language={target.language} theme={editorTheme} value={code} options={{ ...readOnlyEditorOptions, wordWrap: 'off' }} />
              </Pane>
            </Panel>
          </PanelGroup>
        </Panel>
      </PanelGroup>
    </div>
  );
}

function Card({ title, children }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-3 text-xs text-fg-muted">
      <div className="mb-1.5 text-[13px] font-medium text-fg">{title}</div>
      {children}
    </div>
  );
}
