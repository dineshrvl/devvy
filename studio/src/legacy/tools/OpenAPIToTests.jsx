import React, { useMemo } from 'react';
import Editor from '@monaco-editor/react';
import { Badge, CopyButton, DownloadButton, Empty, Field, Handle, Note, Pane, Panel, PanelGroup, Select, Switch, TextInput, Toolbar, readOnlyEditorOptions } from '@/kit';
import { serverUrl } from '@/apitools/openapi';
import { TARGETS, generateTests } from '@/apitools/testgen';
import { SpecPane, useSpec } from '@/apitools/SpecPane';
import { SAMPLE_SPEC } from '@/apitools/sample';
import { useTabData } from '@/observe/ui';

const KIND_LABEL = { happy: 'success', 'missing-required': 'missing required', 'wrong-type': 'wrong type', boundary: 'out of range', 'no-auth': 'no credentials' };

/**
 * OpenAPI to Test Cases. Derives test cases from each operation's schema (success, missing
 * required fields, wrong types, out-of-range values, missing credentials) and writes them for
 * the chosen framework. Everything is generated on the device.
 */
function OpenAPIToTests({ tab, setTabs, editorTheme }) {
  const [data, patch] = useTabData(tab, setTabs);
  const text = data.spec ?? SAMPLE_SPEC;
  const state = useSpec(text);
  const target = TARGETS.find((t) => t.id === data.target) ?? TARGETS[0];
  const negative = data.negative !== false;
  const auth = data.auth !== false;
  const checkBody = data.checkBody !== false;
  const useExamples = data.useExamples !== false;
  const tag = data.tag ?? '';
  const spec = state.parsed?.spec;

  const tags = useMemo(() => [...new Set(state.ops.flatMap((o) => o.tags))].sort(), [state.ops]);
  const out = useMemo(() => {
    if (!spec) return { result: null, error: null };
    try { return { result: generateTests(spec, { target: target.id, baseUrl: data.baseUrl, negative, auth, checkBody, useExamples, only: tag ? [tag] : [] }), error: null }; }
    catch (e) { return { result: null, error: e.message }; }
  }, [spec, target.id, data.baseUrl, negative, auth, checkBody, useExamples, tag]);
  const r = out.result;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar right={<Badge>generated on this device</Badge>}>
        <Field label="Output"><Select className="w-64" value={target.id} onChange={(v) => patch({ target: v })} choices={TARGETS.map((t) => ({ value: t.id, label: t.label }))} /></Field>
        <Field label="Base URL"><TextInput className="w-60 font-mono" value={data.baseUrl ?? ''} onChange={(e) => patch({ baseUrl: e.target.value })} placeholder={(spec && serverUrl(spec)) || 'http://localhost:8000'} /></Field>
        {tags.length > 0 && <Field label="Tag"><Select className="w-36" value={tag || '__all'} onChange={(v) => patch({ tag: v === '__all' ? '' : v })} choices={[{ value: '__all', label: 'All operations' }, ...tags.map((t) => ({ value: t, label: t }))]} /></Field>}
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Invalid input cases<Switch checked={negative} onChange={(v) => patch({ negative: v })} /></label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Missing credentials cases<Switch checked={auth} onChange={(v) => patch({ auth: v })} /></label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Check response fields<Switch checked={checkBody} onChange={(v) => patch({ checkBody: v })} /></label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted">Use examples from the spec<Switch checked={useExamples} onChange={(v) => patch({ useExamples: v })} /></label>
      </Toolbar>
      <PanelGroup direction="horizontal" className="min-h-0 flex-1">
        <Panel defaultSize={42} minSize={20}>
          <SpecPane value={text} onChange={(v) => patch({ spec: v })} state={state} editorTheme={editorTheme} />
        </Panel>
        <Handle />
        <Panel minSize={25}>
          <Pane title={r ? r.filename : 'Tests'} right={<><CopyButton text={r?.code ?? ''} disabled={!r} /><DownloadButton text={r?.code ?? ''} filename={r?.filename ?? 'tests.txt'} disabled={!r} /></>}
            head={r && <span className="truncate text-2xs text-fg-subtle">{r.cases} cases for {r.operations} operation{r.operations === 1 ? '' : 's'}: {Object.entries(r.byKind).filter(([, n]) => n).map(([k, n]) => `${n} ${KIND_LABEL[k]}`).join(', ')}</span>}>
            {out.error ? <div className="p-3"><Note tone="danger">{out.error}</Note></div>
              : !r ? <Empty icon="FlaskConical" title="No tests yet" hint={state.error ? 'Fix the specification on the left.' : 'Paste an OpenAPI or Swagger document on the left.'} />
              : (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="border-b border-line px-3 py-1 text-2xs text-fg-subtle">
                    Invalid-input cases expect the 4xx statuses the specification declares for the operation; where it declares none they accept any 4xx, and a comment starting with FALLBACK marks each such test. Missing-credentials cases expect 401 or 403. Credentials are read from the environment (API_TOKEN, API_KEY, API_USER / API_PASSWORD){target.id === 'postman' ? ' or, in Postman, from the collection variables' : ''}, never written into the file.
                  </div>
                  <div className="min-h-0 flex-1"><Editor height="100%" language={r.language} theme={editorTheme} value={r.code} options={{ ...readOnlyEditorOptions, wordWrap: 'off' }} /></div>
                </div>
              )}
          </Pane>
        </Panel>
      </PanelGroup>
    </div>
  );
}

export default OpenAPIToTests;
