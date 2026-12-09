/** Mock API: the Routes section of an open mock. Routes on the left, the chosen route with its responses and rules on the right. */
import { useEffect, useState } from 'react';
import { Button, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import {
  BODY_KINDS, LIMITS, METHODS, MODES, RULE_OPS, RULE_TARGETS, TEMPLATES,
  bodyWarning, cloneRoute, headersToText, newReply, newRoute, newRule, pathError, regexError, shadowedBy, textToHeaders,
  type BodyKind, type MockDoc, type MockMethod, type MockReply, type MockRoute, type MockRule, type Problem, type RouteMode, type RuleOp, type RuleTarget, type Where,
} from './_mockModel';
import { ConfirmRow, Field, MethodTag, Note, areaCls } from './_mockParts';

type Edit = (fn: (d: MockDoc) => MockDoc) => void;

const move = <T,>(list: T[], from: number, to: number) => {
  if (to < 0 || to >= list.length) return list;
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
};

export function RoutesSection({ doc, where, edit, routeId, onRoute, problems, wide }: {
  doc: MockDoc; where: Where; edit: Edit; routeId: string | null; onRoute: (id: string | null) => void; problems: Problem[]; wide: boolean;
}) {
  const [filter, setFilter] = useState('');
  const route = doc.routes.find((r) => r.id === routeId) ?? doc.routes[0] ?? null;
  const idx = route ? doc.routes.indexOf(route) : -1;
  const lim = LIMITS[where];
  const q = filter.trim().toLowerCase();
  const shown = doc.routes.map((r, i) => ({ r, i })).filter(({ r }) => !q || `${r.method} ${r.path} ${r.note}`.toLowerCase().includes(q));

  const patchRoute = (id: string, fn: (r: MockRoute) => MockRoute) => edit((d) => ({ ...d, routes: d.routes.map((r) => (r.id === id ? fn(r) : r)) }));
  const addRoute = () => {
    const r = newRoute({ path: doc.routes.some((x) => x.path === '/hello') ? `/new-${doc.routes.length + 1}` : '/hello' });
    edit((d) => ({ ...d, routes: [...d.routes, r] }));
    onRoute(r.id);
  };

  const list = (
    <div className={cn('flex min-h-0 flex-col', wide ? 'w-[min(260px,38%)] shrink-0 border-r border-line' : 'max-h-[38%] shrink-0 border-b border-line')} data-testid="mock-route-list">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2">
        <span className="eyebrow min-w-0 flex-1 truncate">Routes {doc.routes.length}/{lim.routes}</span>
        <Button variant="ghost" onClick={addRoute} disabled={doc.routes.length >= lim.routes}><Icon name="Plus" size={13} />Add route</Button>
      </div>
      {doc.routes.length > 8 && <div className="shrink-0 border-b border-line p-1.5"><TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter routes" aria-label="Filter routes" /></div>}
      <div className="min-h-0 flex-1 overflow-auto p-1 scroll-thin">
        {!doc.routes.length && <div className="p-2 text-xs text-fg-subtle">No routes: every call answers 404. Choose Add route.</div>}
        {shown.map(({ r, i }) => {
          const bad = problems.some((p) => p.routeId === r.id);
          const shadow = shadowedBy(doc.routes, i) >= 0;
          return (
            <button key={r.id} type="button" onClick={() => onRoute(r.id)} data-testid="mock-route" title={r.note || `${r.method} ${r.path}`}
              className={cn('flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs hover:bg-hover', route?.id === r.id && 'bg-accent/10', !r.enabled && 'opacity-50')}>
              <MethodTag m={r.method} />
              <span className={cn('min-w-0 flex-1 truncate font-mono text-2xs', route?.id === r.id ? 'text-accent' : 'text-fg')}>{r.path}</span>
              {(bad || shadow) && <Icon name="TriangleAlert" size={12} className="shrink-0 text-warn" aria-label={bad ? 'Has a problem' : 'Never answers'} />}
              {r.responses.length > 1 && <span className="shrink-0 text-2xs text-fg-subtle" title={`${r.responses.length} responses`}>{r.responses.length}</span>}
              {!r.enabled && <span className="shrink-0 text-2xs text-fg-subtle">off</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className={cn('flex h-full min-h-0', wide ? 'flex-row' : 'flex-col')}>
      {list}
      <div className="min-h-0 min-w-0 flex-1 overflow-auto scroll-thin">
        {route ? (
          <RouteEditor key={route.id} route={route} index={idx} doc={doc} where={where} problems={problems.filter((p) => p.routeId === route.id)}
            patch={(fn) => patchRoute(route.id, fn)}
            onMove={(to) => edit((d) => ({ ...d, routes: move(d.routes, idx, to) }))}
            onDuplicate={() => { const c = cloneRoute(route); edit((d) => { const routes = [...d.routes]; routes.splice(idx + 1, 0, c); return { ...d, routes }; }); onRoute(c.id); }}
            onDelete={() => { const next = doc.routes[idx + 1] ?? doc.routes[idx - 1] ?? null; edit((d) => ({ ...d, routes: d.routes.filter((r) => r.id !== route.id) })); onRoute(next?.id ?? null); }}
            canAdd={doc.routes.length < lim.routes} />
        ) : (
          <div className="p-4 text-xs text-fg-subtle">Add a route: a method and a path such as /users/:id, and what it answers.</div>
        )}
      </div>
    </div>
  );
}

function RouteEditor({ route, index, doc, where, problems, patch, onMove, onDuplicate, onDelete, canAdd }: {
  route: MockRoute; index: number; doc: MockDoc; where: Where; problems: Problem[]; patch: (fn: (r: MockRoute) => MockRoute) => void;
  onMove: (to: number) => void; onDuplicate: () => void; onDelete: () => void; canAdd: boolean;
}) {
  const [replyId, setReplyId] = useState<string>(() => (route.responses.find((r) => r.default) ?? route.responses[0])?.id ?? '');
  const [asking, setAsking] = useState(false);
  const reply = route.responses.find((r) => r.id === replyId) ?? route.responses[0];
  const ri = reply ? route.responses.indexOf(reply) : -1;
  const pe = pathError(route.path);
  const shadow = shadowedBy(doc.routes, index);
  const lim = LIMITS[where];
  const set = (p: Partial<MockRoute>) => patch((r) => ({ ...r, ...p }));
  const setReplies = (fn: (list: MockReply[]) => MockReply[]) => patch((r) => ({ ...r, responses: fn(r.responses) }));
  const patchReply = (id: string, p: Partial<MockReply>) => setReplies((list) => list.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const makeDefault = (id: string) => setReplies((list) => list.map((x) => ({ ...x, default: x.id === id })));
  const addReply = () => {
    const rep = newReply({ name: `Response ${route.responses.length + 1}` });
    setReplies((list) => [...list, rep]);
    setReplyId(rep.id);
  };

  return (
    <div className="flex flex-col gap-3 p-3" data-testid="mock-route-editor">
      <div className="flex flex-wrap items-center gap-1.5">
        <Select value={route.method} onChange={(v) => set({ method: v as MockMethod })} choices={METHODS.map((m) => ({ value: m, label: m }))} className="w-[92px] font-mono font-semibold" />
        <TextInput value={route.path} onChange={(e) => set({ path: e.target.value })} placeholder="/users/:id" aria-label="Path" className={cn('min-w-[140px] flex-1 basis-40 font-mono', pe && '!border-warn/60')} />
        <label className="flex h-7 items-center gap-1.5 text-xs text-fg-muted" title="A route that is off never answers"><Switch checked={route.enabled} onChange={(v) => set({ enabled: v })} />On</label>
        <div className="flex items-center">
          <IconButton label="Move route up" icon="ArrowUp" onClick={() => onMove(index - 1)} disabled={index === 0} />
          <IconButton label="Move route down" icon="ArrowDown" onClick={() => onMove(index + 1)} disabled={index === doc.routes.length - 1} />
          <IconButton label="Duplicate route" icon="CopyPlus" onClick={onDuplicate} disabled={!canAdd} />
          <IconButton label="Delete route" icon="Trash2" onClick={() => setAsking(true)} />
        </div>
      </div>
      {asking && <ConfirmRow text={`Delete the route ${route.method} ${route.path} and its ${route.responses.length} response${route.responses.length === 1 ? '' : 's'}?`} confirmLabel="Delete route" onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); onDelete(); }} />}
      {pe && <Note tone="warn">{pe}</Note>}
      {!pe && shadow >= 0 && <Note tone="warn">Route {shadow + 1} ({doc.routes[shadow].method} {doc.routes[shadow].path}) comes first and answers every call this one would get, so this one never answers. Move this route up, above it.</Note>}
      <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
        <Field label="Choose the response by">
          <Segmented as="radio" aria-label="Choose the response by" value={route.mode} onChange={(v) => set({ mode: v as RouteMode })} items={MODES.map((m) => ({ ...m }))} />
        </Field>
        <Field label="Note"><TextInput value={route.note} maxLength={200} onChange={(e) => set({ note: e.target.value })} placeholder="What this route is for" aria-label="Route note" /></Field>
      </div>
      <div className="text-2xs text-fg-subtle">
        {route.mode === 'rules' ? 'The first response whose rules match answers; when none does, the default response answers.'
          : route.mode === 'sequential' ? 'Each call gets the next response, in order, then round again from the first.' : 'Each call gets one of the responses at random.'}
      </div>

      <div className="rounded-lg border border-line">
        <div className="flex flex-wrap items-center gap-1 border-b border-line p-1.5" role="tablist" aria-label="Responses">
          {route.responses.map((r, i) => (
            <button key={r.id} type="button" role="tab" aria-selected={r.id === reply?.id} onClick={() => setReplyId(r.id)} data-testid="mock-reply-tab"
              className={cn('flex h-6 max-w-[200px] items-center gap-1 rounded-md border px-2 text-xs', r.id === reply?.id ? 'border-accent/40 bg-accent/10 text-fg' : 'border-line text-fg-muted hover:bg-hover')}>
              <span className={cn('font-mono text-2xs font-semibold', r.status >= 400 ? 'text-danger' : r.status >= 300 ? 'text-warn' : 'text-ok')}>{r.status}</span>
              <span className="truncate">{r.name || `Response ${i + 1}`}</span>
              {r.default && route.mode === 'rules' && <Icon name="Star" size={11} className="shrink-0 text-accent" aria-label="Default" />}
              {problems.some((p) => p.replyId === r.id) && <Icon name="TriangleAlert" size={11} className="shrink-0 text-warn" />}
            </button>
          ))}
          <Button variant="ghost" onClick={addReply} disabled={route.responses.length >= lim.responses}><Icon name="Plus" size={13} />Add response</Button>
        </div>
        {reply && (
          <ReplyEditor key={reply.id} reply={reply} index={ri} count={route.responses.length} mode={route.mode} where={where}
            patch={(p) => patchReply(reply.id, p)} makeDefault={() => makeDefault(reply.id)}
            onMove={(to) => setReplies((list) => move(list, ri, to))}
            onDuplicate={() => { const c = { ...structuredClone(reply), id: newReply().id, default: false, name: `${reply.name || `Response ${ri + 1}`} copy` }; setReplies((list) => { const out = [...list]; out.splice(ri + 1, 0, c); return out; }); setReplyId(c.id); }}
            onDelete={() => {
              const rest = route.responses.filter((x) => x.id !== reply.id);
              if (reply.default && rest.length) rest[0] = { ...rest[0], default: true };
              setReplies(() => rest);
              setReplyId(rest[Math.max(0, ri - 1)]?.id ?? '');
            }}
            canAdd={route.responses.length < lim.responses} />
        )}
      </div>
      {problems.length > 0 && <Note tone="warn"><ul className="list-disc pl-4">{problems.slice(0, 6).map((p) => <li key={p.text}>{p.text}</li>)}</ul></Note>}
    </div>
  );
}

function ReplyEditor({ reply, index, count, mode, where, patch, makeDefault, onMove, onDuplicate, onDelete, canAdd }: {
  reply: MockReply; index: number; count: number; mode: RouteMode; where: Where; patch: (p: Partial<MockReply>) => void; makeDefault: () => void;
  onMove: (to: number) => void; onDuplicate: () => void; onDelete: () => void; canAdd: boolean;
}) {
  const [headersText, setHeadersText] = useState(() => headersToText(reply.headers));
  const [showTemplates, setShowTemplates] = useState(false);
  useEffect(() => { setHeadersText(headersToText(reply.headers)); }, [reply.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const warn = bodyWarning(reply);
  const lim = LIMITS[where];
  const setRules = (rules: MockRule[]) => patch({ rules });
  const formatJson = () => { try { patch({ body: JSON.stringify(JSON.parse(reply.body), null, 2) }); } catch { /* has templates or is not JSON */ } };

  return (
    <div className="flex flex-col gap-3 p-2.5" data-testid="mock-reply">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Name" className="min-w-[120px] flex-1 basis-32"><TextInput value={reply.name} maxLength={120} onChange={(e) => patch({ name: e.target.value })} placeholder={`Response ${index + 1}`} aria-label="Response name" /></Field>
        <Field label="Status" className="w-20"><TextInput value={String(reply.status || '')} inputMode="numeric" aria-label="Status" className="font-mono"
          onChange={(e) => patch({ status: Number(e.target.value.replace(/\D/g, '').slice(0, 3)) || 0 })} /></Field>
        <Field label="Delay (ms)" className="w-24"><TextInput value={String(reply.delay_ms)} inputMode="numeric" aria-label="Delay in milliseconds"
          onChange={(e) => patch({ delay_ms: Math.min(Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0, 99_999) })} /></Field>
        <div className="flex items-center pb-px">
          <IconButton label="Move response left" icon="ArrowLeft" onClick={() => onMove(index - 1)} disabled={index === 0} />
          <IconButton label="Move response right" icon="ArrowRight" onClick={() => onMove(index + 1)} disabled={index === count - 1} />
          <IconButton label="Duplicate response" icon="CopyPlus" onClick={onDuplicate} disabled={!canAdd} />
          <IconButton label="Delete response" icon="Trash2" onClick={onDelete} disabled={count <= 1} />
        </div>
      </div>
      {reply.delay_ms > lim.delay && <div className="text-2xs text-warn">The delay can be at most {lim.delay} ms here.</div>}

      {mode === 'rules' && (
        <div className="rounded-md border border-line bg-panel p-2" data-testid="mock-rules">
          <div className="flex flex-wrap items-center gap-2">
            {reply.default ? <span className="flex items-center gap-1 text-xs text-accent"><Icon name="Star" size={12} />Default response</span>
              : <Button variant="ghost" onClick={makeDefault}><Icon name="Star" size={13} />Make default</Button>}
            {reply.rules.length > 1 && (
              <Segmented as="radio" aria-label="Combine rules" value={reply.logic} onChange={(v) => patch({ logic: v as 'and' | 'or' })}
                items={[{ value: 'and', label: 'All rules (AND)' }, { value: 'or', label: 'Any rule (OR)' }]} />
            )}
            <Button variant="ghost" className="ml-auto" onClick={() => setRules([...reply.rules, newRule()])} disabled={reply.rules.length >= 20}><Icon name="Plus" size={13} />Add rule</Button>
          </div>
          <div className="mt-1 text-2xs text-fg-subtle">
            {reply.rules.length ? `Answers when ${reply.logic === 'or' ? 'any' : 'all'} of these match${reply.default ? ', and when no other response matches' : ''}.`
              : reply.default ? 'Answers when no other response\'s rules match.' : 'No rules: this response only answers if it is the default. Add a rule.'}
          </div>
          {reply.rules.map((rule, i) => (
            <RuleRow key={i} rule={rule} where={where} onChange={(p) => setRules(reply.rules.map((x, j) => (j === i ? { ...x, ...p } : x)))} onRemove={() => setRules(reply.rules.filter((_, j) => j !== i))} />
          ))}
        </div>
      )}

      <Field label="Headers" hint={where === 'hosted' ? 'One "Name: value" per line. Cookies and redirects are not allowed on a shareable mock.' : 'One "Name: value" per line. Templates work here too.'}>
        <textarea value={headersText} spellCheck={false} rows={2} className={areaCls} aria-label="Headers" placeholder="X-Total-Count: 2"
          onChange={(e) => { setHeadersText(e.target.value); patch({ headers: textToHeaders(e.target.value) }); }} />
      </Field>

      <div>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="text-xs text-fg-muted">Body</span>
          <Segmented as="radio" aria-label="Body type" value={reply.content_type} onChange={(v) => patch({ content_type: v as BodyKind })} items={BODY_KINDS.map((k) => ({ ...k }))} />
          {reply.content_type === 'json' && <Button variant="ghost" onClick={formatJson} disabled={!!warn || !reply.body.trim()}>Format</Button>}
          <Button variant="ghost" className="ml-auto" onClick={() => setShowTemplates((s) => !s)} aria-expanded={showTemplates}><Icon name="Braces" size={13} />Templates</Button>
        </div>
        {showTemplates && (
          <div className="mb-1.5 rounded-md border border-line bg-panel p-2 text-2xs" data-testid="mock-templates">
            {TEMPLATES.map((t) => (
              <div key={t.token} className="flex flex-wrap gap-x-2 py-0.5">
                <button type="button" className="font-mono text-accent hover:underline" title="Add at the end of the body" onClick={() => patch({ body: reply.body + t.token })}>{t.token}</button>
                <span className="text-fg-subtle">{t.about}</span>
              </div>
            ))}
          </div>
        )}
        {reply.content_type === 'empty' ? <div className="text-xs text-fg-subtle">No body and no Content-Type.</div> : (
          <>
            <textarea value={reply.body} onChange={(e) => patch({ body: e.target.value })} spellCheck={false} rows={Math.min(18, Math.max(5, reply.body.split('\n').length + 1))}
              className={cn(areaCls, warn && '!border-warn/60')} aria-label="Body" />
            <div className={cn('mt-1 text-2xs', warn ? 'text-warn' : 'text-fg-subtle')}>{warn || 'Templates such as {{request.params.id}} or {{env.NAME}} are filled in from the request.'}</div>
          </>
        )}
      </div>
    </div>
  );
}

const KEY_HINT: Record<RuleTarget, string> = {
  query: 'Parameter name', header: 'Header name', cookie: 'Cookie name', param: 'Path parameter (id)', body: 'JSON path (user.name); empty: whole body', method: '',
};

function RuleRow({ rule, where, onChange, onRemove }: { rule: MockRule; where: Where; onChange: (p: Partial<MockRule>) => void; onRemove: () => void }) {
  const needsValue = rule.op !== 'exists' && rule.op !== 'missing';
  const err = rule.op === 'regex' ? regexHint(rule.value, where) : '';
  return (
    <div className="mt-1.5" data-testid="mock-rule">
      <div className="flex flex-wrap items-center gap-1">
        <Select value={rule.target} onChange={(v) => onChange({ target: v as RuleTarget })} choices={RULE_TARGETS.map((t) => ({ ...t }))} className="w-[104px]" />
        {rule.target !== 'method' && <TextInput value={rule.key} onChange={(e) => onChange({ key: e.target.value })} placeholder={KEY_HINT[rule.target]} aria-label="Rule name" className="min-w-[100px] flex-1 basis-28 font-mono" />}
        <Select value={rule.op} onChange={(v) => onChange({ op: v as RuleOp })} choices={RULE_OPS.map((o) => ({ ...o }))} className="w-[124px]" />
        {needsValue && <TextInput value={rule.value} onChange={(e) => onChange({ value: e.target.value })} placeholder={rule.target === 'method' ? 'POST' : rule.op === 'regex' ? '^\\d+$' : 'Value'} aria-label="Rule value" className={cn('min-w-[90px] flex-1 basis-24 font-mono', err && '!border-warn/60')} />}
        <IconButton label="Remove rule" icon="X" onClick={onRemove} />
      </div>
      {err && <div className="mt-0.5 text-2xs text-warn">{err}</div>}
    </div>
  );
}

const regexHint = (v: string, where: Where) => regexError(v, LIMITS[where].regexRepeats);
