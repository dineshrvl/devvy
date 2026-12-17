/**
 * A web app tool: a standalone tool (its own frontend and backend) shown in a sandboxed frame in its
 * own tab. With the bridge on, the app sends the page { type: 'devvy:init', input, options, vars,
 * theme } (non-secret variables only) when it loads, when it says { type: 'devvy:ready' } and when
 * the user presses Send; the page may answer { type: 'devvy:output', text }. See
 * docs/guide/custom-tools.md.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { useStore, type UserToolDef } from '~/state/store';
import { Button, Empty, Icon, IconButton, Switch, TextInput } from '~/components/ui';
import { copyText, downloadText } from '~/lib/util';
import { openExternal } from '~/platform/host';
import { webAppUrlOk } from './format';
import { toolVars } from './convert';
import { externalDef } from './external';

const CodeEditor = lazy(() => import('~/workbench/CodeEditor'));

/** Sandbox flags for the frame. The page keeps its own origin (for its own login and storage), never the app's. */
export const WEBAPP_SANDBOX = 'allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads';

/** Why a web app tool's page cannot be shown here, or null when it can. */
export function webAppBlocker(def: UserToolDef, appOrigin = typeof location !== 'undefined' ? location.origin : ''): string | null {
  const url = def.webapp?.url ?? '';
  if (!webAppUrlOk(url)) return 'The address must be https://, or http://localhost or http://127.0.0.1 for an app on this computer.';
  // Same origin as the app would let the page out of its sandbox.
  if (new URL(url).origin === appOrigin) return 'This address is the Devvy app itself. Use the address of your own app.';
  if (!def.allowNetwork) return 'This tool was imported. Check its address, then turn on "Load the web page" for it in the Tool Builder.';
  return null;
}

/** The message the app sends a bridged page. */
export function initMessage(input: string, options: Record<string, unknown>, vars: Record<string, string>, theme: 'dark' | 'light') {
  return { type: 'devvy:init' as const, input, options, vars, theme };
}

export function WebAppFrame({ def, input = '', options = {}, onOutput, onReady, className, sendNonce = 0 }: {
  def: UserToolDef; input?: string; options?: Record<string, unknown>;
  onOutput?: (text: string) => void; onReady?: () => void; className?: string;
  /** Change it to send devvy:init again (the Send button). */
  sendNonce?: number;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const theme = useStore((s) => s.theme);
  const url = def.webapp?.url ?? '';
  const origin = useMemo(() => { try { return new URL(url).origin; } catch { return ''; } }, [url]);
  const bridge = !!def.webapp?.bridge;
  const send = () => {
    if (!bridge || !frame.current?.contentWindow || !origin) return;
    frame.current.contentWindow.postMessage(initMessage(input, options, toolVars(def, false), theme), origin);
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => { if (sendNonce) sendRef.current(); }, [sendNonce]);
  useEffect(() => {
    if (!bridge) return;
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== origin) return;
      const m = e.data as { type?: string; text?: unknown };
      if (m?.type === 'devvy:ready') { onReady?.(); sendRef.current(); }
      if (m?.type === 'devvy:output') onOutput?.(typeof m.text === 'string' ? m.text : JSON.stringify(m.text, null, 2));
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [bridge, origin, onOutput, onReady]);
  return (
    <iframe ref={frame} title={def.name || 'Web app'} src={url} sandbox={WEBAPP_SANDBOX} referrerPolicy="no-referrer"
      allow="clipboard-write" onLoad={() => sendRef.current()} className={className ?? 'h-full w-full border-0 bg-white'} data-bridge={bridge ? 'on' : 'off'} />
  );
}

/** The notice above every web app tool. */
export function ThirdPartyNotice({ url }: { url: string }) {
  let host = url;
  try { host = new URL(url).host; } catch { /* shown as typed */ }
  return (
    <div role="note" className="flex items-center gap-2 border-b border-warn/30 bg-warn/10 px-3 py-1.5 text-2xs text-fg">
      <Icon name="Globe" size={13} className="shrink-0 text-warn" />
      <span className="min-w-0 flex-1 truncate">Third-party page from <span className="font-mono">{host}</span>. It is not part of Devvy: what you type or upload in it goes to that site, under its own terms.</span>
    </div>
  );
}

export default function WebAppView({ tabId }: ToolViewProps) {
  const toolId = useStore((s) => s.tabs.find((t) => t.id === tabId)?.toolId ?? s.tabs.find((t) => t.id === s.activeTabId)?.toolId);
  const own = useStore((s) => s.userTools.find((t) => t.id === toolId));
  // A marketplace plugin's web app is not one of your own tools: it cannot be edited here.
  const def = own ?? externalDef(toolId);
  const [input, setInput] = useState('');
  const [opts, setOpts] = useState<Record<string, unknown>>({});
  const [output, setOutput] = useState('');
  const [key, setKey] = useState(0);
  const [panel, setPanel] = useState(true);
  const [nonce, setNonce] = useState(0);
  const optValues = useMemo(() => Object.fromEntries((def?.options ?? []).map((o) => [o.id, opts[o.id] ?? (o.kind === 'toggle' ? o.default === 'true' : o.kind === 'number' ? Number(o.default ?? 0) : o.default ?? '')])), [def?.options, opts]);
  if (!def) return <Empty icon="PackageX" title="This tool is no longer available" />;
  const blocked = webAppBlocker(def);
  const edit = () => { useStore.getState().set({ editingUserTool: def.id }); useStore.getState().openEntry('tool-builder'); };
  return (
    <div className="flex h-full flex-col">
      <ThirdPartyNotice url={def.webapp?.url ?? ''} />
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-subtle">{def.webapp?.url}</span>
        {def.webapp?.bridge && <Button variant="ghost" onClick={() => setPanel((v) => !v)} aria-expanded={panel}><Icon name="ArrowLeftRight" size={13} />Input and output</Button>}
        <IconButton label="Reload the page" icon="RotateCw" onClick={() => setKey((k) => k + 1)} disabled={!!blocked} />
        <IconButton label="Open in the browser" icon="ExternalLink" onClick={() => void openExternal(def.webapp!.url)} disabled={!def.webapp?.url.startsWith('https://')} />
        {own && <IconButton label="Edit in the Tool Builder" icon="Pencil" onClick={edit} />}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          {blocked ? <Empty icon="ShieldAlert" title="The page is not loaded" hint={blocked}>{own && <Button className="mt-2" onClick={edit}>Open the Tool Builder</Button>}</Empty>
            : <WebAppFrame key={key} def={def} input={input} options={optValues} onOutput={setOutput} sendNonce={nonce} />}
        </div>
        {def.webapp?.bridge && panel && (
          <aside aria-label="Input and output" className="flex w-[300px] shrink-0 flex-col border-l border-line">
            <div className="flex h-8 items-center justify-between border-b border-line px-2"><span className="eyebrow">Input</span>
              <Button variant="primary" disabled={!!blocked} onClick={() => setNonce((n) => n + 1)}><Icon name="Send" size={12} />Send to page</Button></div>
            <div className="h-[30%] min-h-[90px] border-b border-line"><Suspense fallback={null}><CodeEditor value={input} onChange={setInput} language={def.inputLanguage} lineNumbers={false} /></Suspense></div>
            {def.options.length > 0 && <div className="space-y-1.5 border-b border-line p-2">
              {def.options.map((o) => (
                <label key={o.id} className="flex items-center justify-between gap-2 text-xs text-fg-muted">{o.label}
                  {o.kind === 'toggle' ? <Switch checked={!!optValues[o.id]} onChange={(v) => setOpts((x) => ({ ...x, [o.id]: v }))} />
                    : <TextInput className="w-32" type={o.kind === 'number' ? 'number' : 'text'} value={String(optValues[o.id] ?? '')} onChange={(e) => setOpts((x) => ({ ...x, [o.id]: o.kind === 'number' ? Number(e.target.value) : e.target.value }))} />}
                </label>
              ))}
            </div>}
            <div className="flex h-8 items-center justify-between border-b border-line px-2"><span className="eyebrow">Output from the page</span>
              <span className="flex">
                <IconButton label="Copy output" icon="Copy" disabled={!output} onClick={() => copyText(output)} />
                <IconButton label="Download output" icon="Download" disabled={!output} onClick={() => downloadText(output, `${(def.name || 'output').replace(/\W+/g, '-').toLowerCase()}.txt`)} />
              </span></div>
            <div className="min-h-0 flex-1">{output
              ? <Suspense fallback={null}><CodeEditor value={output} language={def.outputLanguage} readOnly lineNumbers={false} /></Suspense>
              : <div className="p-3 text-2xs text-fg-subtle">When the page sends {'{ type: "devvy:output", text }'}, the text shows here.</div>}</div>
          </aside>
        )}
      </div>
    </div>
  );
}
