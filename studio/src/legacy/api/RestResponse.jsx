import React, { useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { Badge, Button, Empty, Icon, IconButton, Note, PaneHead, Segmented, TextInput, cn, copyText, download, formatBytes, readOnlyEditorOptions } from '@/kit';
import { jsonPathAll } from './rest-extract';
import { EXT_FOR, PRETTY_LIMIT, VIEW_LIMIT, bodyKind, decodeBody, fmtMs, getHeader, parseCookies, prettyBody, statusTone } from './rest-model';

const TONE = { ok: 'text-ok', info: 'text-info', warn: 'text-warn', danger: 'text-danger' };
const LANGUAGE = { json: 'json', xml: 'xml', html: 'html', text: 'plaintext' };

function Rows({ rows, empty }) {
  if (!rows.length) return <div className="p-4 text-xs text-fg-subtle">{empty}</div>;
  return (
    <div className="scroll-thin h-full overflow-auto">
      <table className="w-full border-collapse text-xs">
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={i} className="group border-b border-line align-top">
              <td className="w-[30%] whitespace-nowrap px-3 py-1.5 font-mono text-fg-muted">{k}</td>
              <td className="break-all px-3 py-1.5 font-mono text-fg">{v}</td>
              <td className="w-8 px-1 py-0.5"><IconButton label="Copy value" icon="Copy" size={12} className="opacity-0 group-hover:opacity-100" onClick={() => copyText(String(v))} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Timeline({ res }) {
  const t = res.timing;
  const phases = t ? [['DNS lookup', t.dns_ms], ['TCP connect', t.connect_ms], ['TLS handshake', t.tls_ms], ['Request sent', t.send_ms], ['Waiting (first byte)', t.wait_ms], ['Download', t.download_ms]].filter(([, v]) => v != null) : [];
  const max = Math.max(1, ...phases.map(([, v]) => v));
  return (
    <div className="scroll-thin h-full space-y-4 overflow-auto p-3 text-xs">
      <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-3 gap-y-1">
        <span className="text-fg-muted">Sent with</span><span className="text-fg">{res.via === 'proxy' ? 'Devvy backend (no browser limits)' : 'Browser (CORS rules apply; some headers are hidden)'}</span>
        <span className="text-fg-muted">Final URL</span><span className="break-all font-mono text-fg">{res.url}</span>
        {res.httpVersion && <><span className="text-fg-muted">Protocol</span><span className="text-fg">{res.httpVersion}</span></>}
        {res.remote && <><span className="text-fg-muted">Remote address</span><span className="font-mono text-fg">{res.remote}</span></>}
        <span className="text-fg-muted">Total time</span><span className="text-fg">{fmtMs(res.elapsed)}</span>
        {t?.first_byte_ms != null && <><span className="text-fg-muted">First byte after</span><span className="text-fg">{fmtMs(t.first_byte_ms)}</span></>}
      </div>
      {phases.length > 0 && (
        <div>
          <div className="eyebrow mb-1.5">Phases of the last hop</div>
          {phases.map(([label, ms]) => (
            <div key={label} className="mb-1 grid grid-cols-[140px_minmax(0,1fr)_64px] items-center gap-3">
              <span className="text-fg-muted">{label}</span>
              <div className="h-1.5 rounded-full bg-raised"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(1, (ms / max) * 100)}%` }} /></div>
              <span className="text-right font-mono text-fg">{fmtMs(ms)}</span>
            </div>
          ))}
        </div>
      )}
      {res.chain?.length > 0 && (
        <div>
          <div className="eyebrow mb-1.5">Redirects</div>
          {res.chain.map((h, i) => <div key={i} className="mb-1 font-mono"><span className="text-info">{h.status}</span> <span className="break-all text-fg-muted">{h.url}</span> <span className="text-fg-subtle">to</span> <span className="break-all text-fg">{h.location}</span></div>)}
        </div>
      )}
      {res.tls && (
        <div>
          <div className="eyebrow mb-1.5">TLS</div>
          <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-3 gap-y-1">
            {[['Version', res.tls.version], ['Cipher', res.tls.cipher], ['ALPN', res.tls.alpn], ['Subject', res.tls.subject], ['Issuer', res.tls.issuer], ['Valid from', res.tls.valid_from], ['Valid to', res.tls.valid_to]].filter(([, v]) => v).map(([k, v]) => (
              <React.Fragment key={k}><span className="text-fg-muted">{k}</span><span className="break-all font-mono text-fg">{v}</span></React.Fragment>
            ))}
          </div>
        </div>
      )}
      {res.sent && (
        <div>
          <div className="eyebrow mb-1.5">Request as sent</div>
          <div className="mb-1 break-all font-mono text-fg">{res.sent.method} {res.sent.url}</div>
          {res.sent.headers.map(([k, v], i) => <div key={i} className="break-all font-mono"><span className="text-fg-muted">{k}:</span> <span className="text-fg">{/^(authorization|cookie|proxy-authorization|x-api-key)$/i.test(k) ? `${String(v).slice(0, 12)}...` : v}</span></div>)}
        </div>
      )}
    </div>
  );
}

/** The response pane: status line, body (pretty, raw, preview), headers, cookies, test results and timeline. */
export default function RestResponse({ response: res, error, tests, loading, onCancel, editorTheme, logs }) {
  const [tab, setTab] = useState('body');
  const [view, setView] = useState('pretty');
  const [wrap, setWrap] = useState(true);
  const editorRef = useRef(null);

  const contentType = res ? getHeader(res.headers, 'content-type') ?? '' : '';
  const kind = useMemo(() => (res ? bodyKind(contentType, res.body) : 'empty'), [res, contentType]);
  const isText = kind === 'json' || kind === 'xml' || kind === 'html' || kind === 'text';
  const tooBig = !!res && res.size > VIEW_LIMIT;
  const raw = useMemo(() => (res && isText && !tooBig ? decodeBody(res.body, contentType) : ''), [res, isText, tooBig, contentType]);
  // A JSONPath filter for JSON bodies, as the HTTP Client had: $.items[*].id lists every id.
  const [filter, setFilter] = useState('');
  const filtered = useMemo(() => {
    if (kind !== 'json' || !filter.trim() || !raw) return null;
    try { return { text: JSON.stringify(jsonPathAll(JSON.parse(raw), filter), null, 2) }; }
    catch (e) { return { error: e instanceof SyntaxError ? 'The body is not valid JSON, so it cannot be filtered.' : e.message }; }
  }, [kind, filter, raw]);
  const shownText = useMemo(() => (filtered?.text !== undefined ? filtered.text : view === 'pretty' ? prettyBody(raw, kind) : raw), [filtered, raw, view, kind]);
  const imageUrl = useMemo(() => (res && kind === 'image' ? URL.createObjectURL(new Blob([res.body], { type: contentType.split(';')[0] })) : null), [res, kind, contentType]);
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);
  useEffect(() => { if (res && tests?.some((t) => !t.pass)) setTab('tests'); }, [res, tests]);

  const cookies = useMemo(() => (res ? parseCookies(res.headers) : []), [res]);
  const passed = tests?.filter((t) => t.pass).length ?? 0;
  const fileName = () => {
    const cd = getHeader(res.headers, 'content-disposition') ?? '';
    const named = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1];
    if (named) { try { return decodeURIComponent(named); } catch { return named; } }
    const ext = kind === 'image' ? (contentType.split('/')[1] ?? 'bin').split(/[;+]/)[0] : EXT_FOR[kind];
    return `response.${ext}`;
  };
  const save = () => download(new Blob([res.body], { type: contentType.split(';')[0] || 'application/octet-stream' }), fileName());

  if (loading) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-panel">
        <PaneHead title="Response" />
        <Empty icon="LoaderCircle" title="Waiting for the response" hint="The request is on its way."><Button onClick={onCancel}><Icon name="X" size={13} />Cancel</Button></Empty>
      </div>
    );
  }
  if (error && !res) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-panel">
        <PaneHead title="Response" />
        <div className="scroll-thin overflow-auto p-3"><Note tone="danger"><div className="font-medium">The request was not completed</div><div className="mt-0.5 whitespace-pre-wrap break-words">{error}</div></Note>
          {tests?.filter((t) => !t.pass).map((t) => <div key={t.id} className="mt-1.5 text-xs text-danger">{t.label}: {t.actual}</div>)}
          {logs?.length > 0 && <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-raised p-2 font-mono text-2xs text-fg-muted" data-testid="script-console">{logs.join('\n')}</pre>}
        </div>
      </div>
    );
  }
  if (!res) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-panel">
        <PaneHead title="Response" />
        <Empty icon="Send" title="No response yet" hint="Enter a URL and choose Send. Ctrl or Cmd + Enter also sends." />
      </div>
    );
  }

  const tabs = [
    { value: 'body', label: 'Body' }, { value: 'headers', label: `Headers ${res.headers.length}` },
    { value: 'cookies', label: `Cookies ${cookies.length}` },
    ...(tests?.length ? [{ value: 'tests', label: `Tests ${passed}/${tests.length}` }] : []),
    ...(logs?.length ? [{ value: 'console', label: `Console ${logs.length}` }] : []),
    { value: 'timeline', label: 'Timeline' },
  ];
  const jar = res.cookies;
  const canPreview = kind === 'html';
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <PaneHead title="Response" right={tab === 'body' && (
        <>
          {isText && !tooBig && <IconButton label="Find in body" icon="Search" onClick={() => editorRef.current?.getAction('actions.find')?.run()} disabled={view === 'preview'} />}
          {isText && !tooBig && <IconButton label={wrap ? 'Do not wrap lines' : 'Wrap lines'} icon="WrapText" active={wrap} onClick={() => setWrap((w) => !w)} />}
          {isText && !tooBig && <IconButton label="Copy body" icon="Copy" onClick={() => copyText(shownText)} />}
          <IconButton label="Download body" icon="Download" onClick={save} disabled={!res.body.length} />
        </>
      )}>
        <span className={cn('font-mono text-xs font-semibold', TONE[statusTone(res.status)])} data-testid="response-status">{res.status} {res.statusText}</span>
        <span className="text-2xs text-fg-muted">{fmtMs(res.elapsed)}</span>
        <span className="text-2xs text-fg-muted">{formatBytes(res.size)}</span>
        <Badge tone={res.via === 'proxy' ? 'muted' : 'warn'}>{res.via === 'proxy' ? 'Backend' : 'Browser'}</Badge>
        {res.redirects > 0 && <Badge tone="info">{res.redirects} redirect{res.redirects > 1 ? 's' : ''}</Badge>}
        {tests?.length > 0 && <Badge tone={passed === tests.length ? 'accent' : 'warn'}>{passed}/{tests.length} tests</Badge>}
      </PaneHead>
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3">
        <Segmented value={tab} onChange={setTab} items={tabs} />
        {tab === 'body' && isText && !tooBig && (
          <Segmented className="ml-auto" value={view} onChange={setView}
            items={[{ value: 'pretty', label: 'Pretty' }, { value: 'raw', label: 'Raw' }, ...(canPreview ? [{ value: 'preview', label: 'Preview' }] : [])]} />
        )}
      </div>
      {tab === 'body' && kind === 'json' && !tooBig && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1">
          <Icon name="Filter" size={12} className="shrink-0 text-fg-subtle" />
          <TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter with a JSON path, such as $.items[*].id" aria-label="Filter the body with a JSON path" className="h-6 flex-1 font-mono" data-testid="body-filter" />
          {filtered?.error && <span className="shrink-0 text-2xs text-danger">{filtered.error}</span>}
        </div>
      )}
      {error && <div className="px-3 pt-2"><Note tone="warn">{error}</Note></div>}
      {res.notes?.length > 0 && <div className="px-3 pt-2"><Note>{res.notes.join(' ')}</Note></div>}
      <div className="min-h-0 flex-1">
        {tab === 'body' && (
          res.truncated || (view === 'pretty' && raw.length > PRETTY_LIMIT) ? (
            <div className="flex h-full min-h-0 flex-col">
              <div className="px-3 pt-2"><Note>{res.truncated ? 'The body was cut off at 25 MB.' : `The body is ${formatBytes(res.size)}, so it is shown as received rather than re-formatted.`}</Note></div>
              <div className="min-h-0 flex-1"><BodyView {...{ kind, tooBig, isText, res, imageUrl, view, shownText: raw, wrap, editorTheme, editorRef, save, contentType }} /></div>
            </div>
          ) : <BodyView {...{ kind, tooBig, isText, res, imageUrl, view, shownText, wrap, editorTheme, editorRef, save, contentType }} />
        )}
        {tab === 'headers' && <Rows rows={res.headers} empty={res.via === 'browser' ? 'The browser shows only the headers the server allows pages to read.' : 'The response has no headers.'} />}
        {tab === 'console' && <pre className="scroll-thin h-full overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-xs text-fg" data-testid="script-console">{(logs ?? []).join('\n')}</pre>}
        {tab === 'cookies' && jar && (jar.sent.length > 0 || jar.stored.length > 0 || jar.rejected.length > 0) && (
          <div className="border-b border-line px-3 py-1.5 text-2xs text-fg-muted" data-testid="jar-report">
            Cookie jar: sent {jar.sent.length ? jar.sent.map((c) => c.name).join(', ') : 'none'}; stored {jar.stored.length ? jar.stored.map((c) => `${c.name} (${c.action})`).join(', ') : 'none'}
            {jar.rejected.length > 0 && <span className="text-warn">; refused {jar.rejected.map((c) => `${c.name}: ${c.reason}`).join(', ')}</span>}.
          </div>
        )}
        {tab === 'cookies' && (cookies.length ? (
          <div className="scroll-thin h-full overflow-auto">
            <table className="w-full border-collapse text-xs">
              <thead><tr className="border-b border-line text-left">{['Name', 'Value', 'Domain', 'Path', 'Expires', 'Flags'].map((h) => <th key={h} className="eyebrow px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>{cookies.map((c, i) => (
                <tr key={i} className="border-b border-line align-top font-mono">
                  <td className="px-3 py-1.5 text-fg">{c.name}</td><td className="break-all px-3 py-1.5 text-fg-muted">{c.value}</td>
                  <td className="px-3 py-1.5 text-fg-muted">{c.domain}</td><td className="px-3 py-1.5 text-fg-muted">{c.path}</td><td className="px-3 py-1.5 text-fg-muted">{c.expires}</td>
                  <td className="px-3 py-1.5 text-fg-muted">{[c.secure && 'Secure', c.httpOnly && 'HttpOnly', c.sameSite && `SameSite=${c.sameSite}`].filter(Boolean).join(', ')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <div className="p-4 text-xs text-fg-subtle">{res.via === 'browser' ? 'Browsers do not let pages read Set-Cookie headers. Send through the backend to see cookies.' : 'The response set no cookies.'}</div>)}
        {tab === 'tests' && (
          <div className="scroll-thin h-full overflow-auto p-3">
            {(tests ?? []).map((t) => (
              <div key={t.id} className="mb-1.5 flex items-start gap-2 rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs">
                <Icon name={t.pass ? 'CircleCheck' : 'CircleX'} size={14} className={cn('mt-0.5 shrink-0', t.pass ? 'text-ok' : 'text-danger')} />
                <div className="min-w-0 flex-1">
                  <div className="break-words text-fg">{t.label}{t.source === 'script' && <span className="ml-1.5 text-2xs text-fg-subtle">script</span>}</div>
                  <div className="break-all font-mono text-2xs text-fg-muted">{t.source === 'script' ? t.actual : `Actual: ${t.actual}`}</div>
                </div>
                <span className={cn('shrink-0 text-2xs font-medium uppercase', t.pass ? 'text-ok' : 'text-danger')}>{t.pass ? 'Pass' : 'Fail'}</span>
              </div>
            ))}
          </div>
        )}
        {tab === 'timeline' && <Timeline res={res} />}
      </div>
    </div>
  );
}

function BodyView({ kind, tooBig, isText, res, imageUrl, view, shownText, wrap, editorTheme, editorRef, save, contentType }) {
  if (kind === 'empty') return <Empty icon="FileX" title="The response has no body" />;
  if (kind === 'image') return <div className="checker scroll-thin flex h-full items-center justify-center overflow-auto p-4"><img src={imageUrl} alt="Response body" className="max-h-full max-w-full" /></div>;
  if (!isText || tooBig) {
    return (
      <Empty icon="FileDigit" title={tooBig ? 'The body is too large to show' : 'Binary body'} hint={`${formatBytes(res.size)}${contentType ? `, ${contentType.split(';')[0]}` : ''}. Download it to open it in another program.`}>
        <Button onClick={save}><Icon name="Download" size={13} />Download</Button>
      </Empty>
    );
  }
  if (view === 'preview') return <iframe title="Response preview" sandbox="" srcDoc={shownText} className="h-full w-full border-0 bg-white" />;
  return (
    <Editor value={shownText} language={LANGUAGE[kind] ?? 'plaintext'} theme={editorTheme} onMount={(ed) => { editorRef.current = ed; }}
      loading={<div className="h-full w-full bg-panel" />}
      options={{ ...readOnlyEditorOptions, wordWrap: wrap ? 'on' : 'off', largeFileOptimizations: true }} />
  );
}
