import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  Badge, Button, CopyButton, DownloadButton, Empty, Handle, Icon, IconButton, Note, Pane, Panel, PanelGroup, Select, TextInput, Toolbar,
  cn, copyText, readOnlyEditorOptions,
} from '@/kit';
import { RECORDER_TARGETS, agentSnippet, foldSteps, generateRecording, recorderAgent, stepLabel } from '@/apitools/recorder';
import { useTabData } from '@/observe/ui';

// Two small practice pages bundled with the app, served from the app's own origin.
import demoPage from '@/assets/demo-page.html?url';
import demoPage2 from '@/assets/demo-page2.html?url';

const abs = (p) => { try { return new URL(p, window.location.href).href; } catch { return p; } };
const demoUrl = () => `${abs(demoPage)}?next=${encodeURIComponent(abs(demoPage2))}`;
const sameOrigin = (url) => { try { return new URL(url, window.location.href).origin === window.location.origin; } catch { return false; } };

/**
 * UI Recorder. Shows a page in a frame, watches clicks, typing, choices and page changes, and
 * writes them as Playwright, Cypress or Selenium code. A browser only lets this app look inside
 * pages of its own origin; other pages are recorded through a snippet pasted into their console.
 */
export default function UiRecorder({ tab, setTabs, editorTheme }) {
  const [data, patch] = useTabData(tab, setTabs);
  const [address, setAddress] = useState(data.url ?? demoUrl());
  const [loaded, setLoaded] = useState(data.url ?? demoUrl());
  const [recording, setRecording] = useState(false);
  const [raw, setRaw] = useState(() => (Array.isArray(data.steps) ? data.steps : []));
  const [frameState, setFrameState] = useState('loading'); // loading | ready | blocked
  const [popup, setPopup] = useState(false);
  const frameRef = useRef(null);
  const recordingRef = useRef(false);
  const detachRef = useRef(null);
  const popupRef = useRef(null);
  recordingRef.current = recording;

  const target = RECORDER_TARGETS.find((t) => t.id === data.target) ?? RECORDER_TARGETS[0];
  const steps = useMemo(() => foldSteps(raw), [raw]);
  const code = useMemo(() => generateRecording(steps, target.id), [steps, target.id]);
  const external = !sameOrigin(loaded);

  const push = useCallback((step) => { if (recordingRef.current) setRaw((prev) => prev.concat(step)); }, []);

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
  useEffect(() => () => { detachRef.current?.(); try { popupRef.current?.close(); } catch { /* already closed */ } }, []);

  // Steps from a page opened in its own window, sent by the pasted snippet.
  useEffect(() => {
    const onMessage = (ev) => {
      if (!ev.data || ev.data.devvyRecorder !== 1 || !ev.data.step) return;
      if (popupRef.current && ev.source !== popupRef.current) return;
      push(ev.data.step);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [push]);

  // Keep the steps with the tab once recording stops.
  useEffect(() => { if (!recording) patch({ steps: steps.slice(0, 500) }); /* eslint-disable-next-line */ }, [recording, steps.length]);

  const go = () => {
    let url = address.trim();
    if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('/')) url = `https://${url}`;
    setFrameState('loading'); setLoaded(url); setAddress(url); patch({ url });
  };
  const start = () => {
    setRaw([]);
    setRecording(true);
    recordingRef.current = true;
    let url = loaded;
    try { url = frameRef.current?.contentWindow?.location?.href ?? loaded; } catch { /* another origin */ }
    if (!popup) push({ type: 'url', url, at: Date.now() });
  };
  const openWindow = () => {
    const w = window.open(loaded, 'devvy-recorder', 'width=1200,height=800');
    if (!w) return;
    popupRef.current = w;
    setPopup(true);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<>
        <Select className="w-56" value={target.id} onChange={(v) => patch({ target: v })} choices={RECORDER_TARGETS.map((t) => ({ value: t.id, label: t.label }))} />
        {recording ? <Button variant="danger" onClick={() => setRecording(false)}><Icon name="Square" size={12} />Stop</Button>
          : <Button variant="primary" onClick={start} disabled={!popup && frameState !== 'ready'}><Icon name="Circle" size={12} />Record</Button>}
      </>}>
        <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <TextInput className="font-mono" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address of the page to record" aria-label="Page address" />
          <Button type="submit">Load</Button>
          <Button variant="ghost" onClick={() => { const u = demoUrl(); setAddress(u); setLoaded(u); setFrameState('loading'); patch({ url: undefined }); }}>Practice page</Button>
        </form>
        {recording && <span className="flex items-center gap-1 text-2xs text-danger"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-danger" />recording</span>}
      </Toolbar>
      <PanelGroup direction="horizontal" className="min-h-0 flex-1">
        <Panel defaultSize={56} minSize={25}>
          <Pane title="Page" head={<span className="truncate font-mono text-2xs text-fg-subtle">{loaded}</span>}
            right={<IconButton label="Reload the page" icon="RefreshCw" onClick={() => { setFrameState('loading'); if (frameRef.current) frameRef.current.src = loaded; }} />}>
            <div className="relative h-full bg-canvas">
              {/* The frame keeps the page's own colours: it is the page under test, not part of the app. */}
              <iframe ref={frameRef} title="Page being recorded" src={loaded} onLoad={attach} className={cn('h-full w-full border-0 bg-white', frameState === 'blocked' && 'hidden')} />
              {frameState === 'blocked' && (
                <div className="scroll-thin absolute inset-0 overflow-auto p-4">
                  <div className="mx-auto max-w-lg space-y-3">
                    <Note tone="warn">
                      <div className="font-medium">This page cannot be watched from inside the app</div>
                      {external ? 'It is served from another origin. A browser never lets one site read or listen to another site\'s page, and many sites also refuse to be shown in a frame.' : 'The page did not load in the frame.'}
                    </Note>
                    <div className="rounded-lg border border-line bg-panel p-3 text-xs text-fg-muted">
                      <div className="mb-1.5 text-[13px] font-medium text-fg">Record it in its own window</div>
                      <ol className="list-decimal space-y-1.5 pl-4 marker:text-fg-subtle">
                        <li>Open the page in a window from here. <Button className="ml-1" onClick={openWindow}><Icon name="ExternalLink" size={12} />Open window</Button> {popup && <Badge tone="accent">opened</Badge>}</li>
                        <li>In that window open the developer console and paste the recorder snippet. <Button className="ml-1" onClick={() => copyText(agentSnippet(), 'Snippet copied')}><Icon name="Copy" size={12} />Copy snippet</Button></li>
                        <li>Choose Record here, then use the page. Paste the snippet again after each full page load, because a new page starts without it.</li>
                      </ol>
                      <div className="mt-2 text-2xs text-fg-subtle">The snippet only listens for clicks, typing and choices and sends them to this app's window. Passwords are never recorded. Some sites block pasted scripts with a content security policy or cut the link to the window that opened them; those need a driven browser.</div>
                    </div>
                    <div className="rounded-lg border border-line bg-panel p-3 text-xs text-fg-muted">
                      <div className="mb-1.5 text-[13px] font-medium text-fg">Or use Playwright's own recorder</div>
                      It drives a real browser, so it works on any site, across page loads and logins.
                      <div className="mt-1.5 flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-md border border-line bg-raised px-2 py-1 font-mono text-2xs text-fg">npx playwright codegen {loaded}</code><CopyButton text={`npx playwright codegen ${loaded}`} /></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Pane>
        </Panel>
        <Handle />
        <Panel minSize={25}>
          <PanelGroup direction="vertical">
            <Panel defaultSize={40} minSize={15}>
              <Pane title="Steps" head={<span className="text-2xs text-fg-subtle">{steps.length}</span>}
                right={<><CopyButton text={() => JSON.stringify(steps, null, 2)} disabled={!steps.length} label="Copy steps as JSON" /><IconButton label="Clear the steps" icon="Trash2" disabled={!steps.length} onClick={() => { setRaw([]); patch({ steps: [] }); }} /></>}>
                <div className="scroll-thin h-full overflow-auto">
                  {!steps.length ? <Empty icon="MousePointerClick" title={recording ? 'Use the page: steps appear here' : 'No steps recorded'} hint={recording ? undefined : 'Choose Record, then click and type in the page on the left.'} />
                    : steps.map((s, i) => (
                      <div key={i} className="group flex items-start gap-2 border-b border-line px-3 py-1 text-xs">
                        <span className="w-5 shrink-0 text-right font-mono text-2xs text-fg-subtle">{i + 1}</span>
                        <span className="min-w-0 flex-1 break-words text-fg">{stepLabel(s)}</span>
                        {s.locator && <Badge>{s.locator.testId ? 'test id' : s.locator.role && s.locator.name ? 'role' : s.locator.label ? 'label' : s.locator.placeholder ? 'placeholder' : s.locator.text ? 'text' : 'css'}</Badge>}
                        <button type="button" aria-label="Remove step" className="text-fg-subtle opacity-0 hover:text-danger group-hover:opacity-100" onClick={() => setRaw(steps.filter((_, j) => j !== i))}><Icon name="X" size={12} /></button>
                      </div>
                    ))}
                </div>
              </Pane>
            </Panel>
            <Handle vertical />
            <Panel minSize={20}>
              <Pane title={target.file} right={<><CopyButton text={code} disabled={!steps.length} /><DownloadButton text={code} filename={target.file} disabled={!steps.length} /></>}>
                <Editor height="100%" language={target.language} theme={editorTheme} value={code} options={{ ...readOnlyEditorOptions, wordWrap: 'off' }} />
              </Pane>
            </Panel>
          </PanelGroup>
        </Panel>
      </PanelGroup>
    </div>
  );
}
