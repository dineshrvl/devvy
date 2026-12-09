/**
 * An onboarded tool with its own web app (frontend type "webapp"): the tool's files rendered in a
 * locked-down frame (bridge.ts), talking to Devvy through window.devvy. Its inputs and options come
 * from the panel on the right (devvy.getInputs); devvy.run runs the tool's backend wherever it runs
 * (run.ts, with the same trust and limits as a form tool); devvy.output shows results under it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Output, ToolViewProps } from '~/core/types';
import { useStore, type UserToolDef } from '~/state/store';
import { Button, Empty, Icon, IconButton, Switch, TextInput } from '~/components/ui';
import { setFrameHtml } from '~/lib/frameHtml';
import { OutputView } from '~/workbench/OutputView';
import { buildWebAppDoc, PACKAGE_SANDBOX, themeTokens, validateBridgeMessage } from './bridge';
import { callPackage, cannotRunHere, replyToOutput } from './run';

function defaults(def: UserToolDef) {
  const m = def.pkg!.manifest;
  return {
    inputs: Object.fromEntries(m.inputs.filter((i) => i.kind !== 'file').map((i) => [i.id, i.sample ?? ''])),
    options: Object.fromEntries(m.options.map((o) => [o.id, o.default ?? (o.kind === 'toggle' ? false : '')])),
  };
}

export function PackageFrame({ def, inputs, options, onOutput, className }: {
  def: UserToolDef; inputs: Record<string, unknown>; options: Record<string, unknown>;
  onOutput: (o: Output | null, error?: string) => void; className?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const theme = useStore((s) => s.theme);
  const m = def.pkg!.manifest;
  const state = useRef({ inputs, options });
  state.current = { inputs, options };
  const doc = useMemo(() => {
    try { return { html: buildWebAppDoc(def.pkg!.bundle ?? {}, m.frontend.entry!, themeTokens(theme)) }; } catch (e) { return { error: (e as Error).message }; }
    // The frame is rebuilt only when the tool itself changes, not on a theme switch (sent as an event).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.pkg, m.frontend.entry]);
  useEffect(() => { if (frame.current && doc.html) setFrameHtml(frame.current, doc.html); }, [doc]);
  const post = (msg: unknown) => frame.current?.contentWindow?.postMessage(msg, '*');
  useEffect(() => { post({ devvy: 2, event: 'theme', data: themeTokens(theme) }); }, [theme]);
  useEffect(() => { post({ devvy: 2, event: 'inputs', data: { inputs, options } }); }, [inputs, options]);
  useEffect(() => {
    const on = async (e: MessageEvent) => {
      // Only this frame's own window; its origin is opaque ("null"), so the source is what identifies it.
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const v = validateBridgeMessage(e.data);
      if (!v.ok) {
        if (v.reason !== 'not-bridge' && e.data && typeof e.data === 'object' && 'id' in e.data) post({ devvy: 2, id: (e.data as { id: unknown }).id, error: `Refused: ${v.reason}` });
        return;
      }
      const { id, method, params } = v.msg;
      const reply = (result: unknown) => post({ devvy: 2, id, result });
      if (method === 'ready') return;
      if (method === 'getInputs') return reply(state.current);
      if (method === 'theme') return reply(themeTokens(useStore.getState().theme));
      if (method === 'output') {
        try { onOutput(replyToOutput({ outputs: params.outputs as Record<string, unknown> }, m)); } catch (err) { onOutput(null, (err as Error).message); }
        return;
      }
      if (method === 'run') {
        try {
          const r = await callPackage(def, {
            inputs: { ...state.current.inputs, ...(params.inputs as Record<string, unknown> ?? {}) },
            options: { ...state.current.options, ...(params.options as Record<string, unknown> ?? {}) },
            ...(Array.isArray(params.items) ? { items: params.items as { inputs: Record<string, unknown> }[] } : {}),
          });
          reply(r);
        } catch (err) { reply({ error: (err as Error).message }); }
      }
    };
    const handler = (e: MessageEvent) => { void on(e); };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [def, m, onOutput]);
  if (doc.error) return <Empty icon="FileWarning" title="The web app cannot be shown" hint={doc.error} />;
  return <iframe ref={frame} title={m.name} sandbox={PACKAGE_SANDBOX} referrerPolicy="no-referrer" className={className ?? 'h-full w-full border-0 bg-white'} data-devvy-package={m.id} />;
}

export default function PackageWebAppView({ tabId }: ToolViewProps) {
  const toolId = useStore((s) => s.tabs.find((t) => t.id === tabId)?.toolId ?? s.tabs.find((t) => t.id === s.activeTabId)?.toolId);
  const def = useStore((s) => s.userTools.find((t) => t.id === toolId));
  const init = useMemo(() => (def?.pkg ? defaults(def) : { inputs: {}, options: {} }), [def]);
  const [inputs, setInputs] = useState<Record<string, unknown>>(init.inputs);
  const [options, setOptions] = useState<Record<string, unknown>>(init.options);
  const [output, setOutput] = useState<{ o: Output | null; error?: string } | null>(null);
  const [panel, setPanel] = useState(false);
  const [key, setKey] = useState(0);
  const onOutput = useMemo(() => (o: Output | null, error?: string) => setOutput({ o, error }), []);
  if (!def?.pkg) return <Empty icon="PackageX" title="This tool is no longer available" />;
  const m = def.pkg.manifest;
  const blocked = cannotRunHere(m);
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
        <Icon name="ShieldCheck" size={13} className="shrink-0 text-ok" />
        <span className="min-w-0 flex-1 truncate text-2xs text-fg-subtle">{m.name} {m.version}{m.owner?.name ? ` · ${m.owner.name}` : ''} · sandboxed, no network: it reaches its backend only through Devvy</span>
        <Button variant="ghost" onClick={() => setPanel((v) => !v)} aria-expanded={panel}><Icon name="SlidersHorizontal" size={13} />Inputs</Button>
        <IconButton label="Reload the app" icon="RotateCw" onClick={() => setKey((k) => k + 1)} />
      </div>
      {blocked && <div role="note" className="border-b border-warn/30 bg-warn/10 px-3 py-1.5 text-2xs text-fg">{blocked}</div>}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1"><PackageFrame key={key} def={def} inputs={inputs} options={options} onOutput={onOutput} /></div>
          {output && (
            <div className="flex h-[38%] min-h-[120px] flex-col border-t border-line">
              <div className="flex h-8 items-center justify-between border-b border-line px-2"><span className="eyebrow">Output</span>
                <IconButton label="Close the output" icon="X" onClick={() => setOutput(null)} /></div>
              <div className="min-h-0 flex-1 overflow-auto">{output.o ? <OutputView output={output.o} /> : <div className="p-3 text-xs text-danger">{output.error}</div>}</div>
            </div>
          )}
        </div>
        {panel && (
          <aside aria-label="Inputs" className="w-[280px] shrink-0 space-y-2 overflow-auto border-l border-line p-2">
            {m.inputs.filter((i) => i.kind !== 'file').map((i) => (
              <label key={i.id} className="block text-xs text-fg-muted">{i.label ?? i.id}
                <TextInput className="mt-1 w-full" value={String(inputs[i.id] ?? '')} onChange={(e) => setInputs((x) => ({ ...x, [i.id]: e.target.value }))} />
              </label>
            ))}
            {m.options.map((o) => (
              <label key={o.id} className="flex items-center justify-between gap-2 text-xs text-fg-muted">{o.label}
                {o.kind === 'toggle' ? <Switch checked={!!options[o.id]} onChange={(v) => setOptions((x) => ({ ...x, [o.id]: v }))} />
                  : <TextInput className="w-32" type={o.kind === 'number' || o.kind === 'range' ? 'number' : 'text'} value={String(options[o.id] ?? '')}
                    onChange={(e) => setOptions((x) => ({ ...x, [o.id]: o.kind === 'number' || o.kind === 'range' ? Number(e.target.value) : e.target.value }))} />}
              </label>
            ))}
            {!m.inputs.length && !m.options.length && <p className="text-2xs text-fg-subtle">This tool has no inputs of its own.</p>}
          </aside>
        )}
      </div>
    </div>
  );
}
