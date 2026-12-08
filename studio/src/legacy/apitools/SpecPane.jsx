import React, { useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import { Badge, Button, CopyButton, DownloadButton, IconButton, Note, Pane, TextInput, editorOptions } from '@/kit';
import { listOperations, parseSpec } from './openapi';
import { SAMPLE_SPEC } from './sample';
import { send, TRUNCATED_NOTE } from '@/observe/transport';

/** Parse the specification a moment after the last edit, so typing in a large document stays smooth. */
export function useSpec(text) {
  const [state, setState] = useState({ parsed: null, ops: [], error: null });
  useEffect(() => {
    if (!text?.trim()) { setState({ parsed: null, ops: [], error: null }); return undefined; }
    const t = setTimeout(() => {
      try { const parsed = parseSpec(text); setState({ parsed, ops: listOperations(parsed.spec), error: null }); }
      catch (e) { setState({ parsed: null, ops: [], error: e.message }); }
    }, text.length > 200_000 ? 600 : 200);
    return () => clearTimeout(t);
  }, [text]);
  return state;
}

/** The specification editor: paste, open or drop a file, or load from a URL. */
export function SpecPane({ value, onChange, state, editorTheme }) {
  const fileRef = useRef(null);
  const [url, setUrl] = useState('');
  const [urlOpen, setUrlOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const language = useMemo(() => (value?.trim().startsWith('{') ? 'json' : 'yaml'), [value]);

  const readFile = async (file) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { toast.error('The file is larger than 20 MB.'); return; }
    onChange(await file.text());
  };
  const loadUrl = async () => {
    if (!url.trim()) return;
    setBusy(true);
    try {
      const res = await send({ url: url.trim(), headers: { Accept: 'application/json, application/yaml, text/yaml, */*' } });
      if (res.status < 200 || res.status >= 300) throw new Error(`The server answered HTTP ${res.status}.`);
      if (res.truncated) throw new Error(`${TRUNCATED_NOTE} Download the file and open it instead.`);
      onChange(res.text);
      setUrlOpen(false);
    } catch (e) { toast.error(e.kind === 'blocked' ? 'The browser could not read that address (not reachable, or it sends no CORS headers). Start the Devvy backend to load it through the local proxy, or download the file and open it.' : e.message); }
    finally { setBusy(false); }
  };

  return (
    <Pane title="Specification"
      head={state.parsed ? <span className="flex min-w-0 items-center gap-2 overflow-hidden" data-testid="spec-version"><span className="shrink-0 whitespace-nowrap"><Badge tone="accent">{state.parsed.version === '2.0' ? 'Swagger 2.0' : `OpenAPI ${state.parsed.version}`}</Badge></span><span className="truncate text-2xs text-fg-subtle">{state.parsed.title} {state.parsed.apiVersion}, {state.ops.length} operation{state.ops.length === 1 ? '' : 's'}</span></span>
        : state.error ? <Badge tone="warn">not valid</Badge> : null}
      right={<>
        <IconButton label="Open a file" icon="FolderOpen" onClick={() => fileRef.current?.click()} />
        <IconButton label="Load from a URL" icon="Link" active={urlOpen} onClick={() => setUrlOpen((o) => !o)} />
        <IconButton label="Load the sample" icon="FlaskConical" onClick={() => onChange(SAMPLE_SPEC)} />
        <CopyButton text={value ?? ''} disabled={!value} />
        <DownloadButton text={value ?? ''} filename={`openapi.${language === 'json' ? 'json' : 'yaml'}`} disabled={!value} />
      </>}>
      <div className="relative flex h-full min-h-0 flex-col"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); readFile(e.dataTransfer.files?.[0]); }}>
        <input ref={fileRef} type="file" accept=".json,.yaml,.yml,application/json,text/yaml" className="hidden" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
        {urlOpen && (
          <form className="flex items-center gap-2 border-b border-line p-2" onSubmit={(e) => { e.preventDefault(); loadUrl(); }}>
            <TextInput autoFocus className="font-mono" placeholder="https://example.com/openapi.json" value={url} onChange={(e) => setUrl(e.target.value)} />
            <Button variant="primary" type="submit" disabled={busy || !url.trim()}>{busy ? 'Loading...' : 'Load'}</Button>
          </form>
        )}
        {state.error && <div className="border-b border-line p-2"><Note tone="danger">{state.error}</Note></div>}
        <div className="min-h-0 flex-1">
          <Editor height="100%" language={language} theme={editorTheme} value={value ?? ''} onChange={(v) => onChange(v ?? '')}
            options={{ ...editorOptions, wordWrap: 'off', placeholder: 'Paste an OpenAPI 3.x or Swagger 2.0 document (JSON or YAML), drop a file here, or load the sample.' }} />
        </div>
        {over && <div className="pointer-events-none absolute inset-0 flex items-center justify-center border-2 border-dashed border-accent bg-accent/10 text-xs text-accent">Drop the specification file</div>}
      </div>
    </Pane>
  );
}

export const METHOD_CLASS = {
  GET: 'text-ok', POST: 'text-info', PUT: 'text-warn', PATCH: 'text-warn', DELETE: 'text-danger', HEAD: 'text-fg-muted', OPTIONS: 'text-fg-muted', TRACE: 'text-fg-muted',
};
