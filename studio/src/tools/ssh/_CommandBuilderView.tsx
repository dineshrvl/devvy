/**
 * SSH Command Builder: paste any ssh-family command to have it explained and loaded into its form, or
 * pick a task from the catalogue and fill in the form. The command is built live for Linux, macOS or
 * Windows (PowerShell), with every flag explained, warnings, a tunnel diagram and conversions.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { fitText, oneOf, seedOver } from '~/state/screenSeed';
import { Badge, Button, Empty, Icon, IconButton, Segmented, Select, Switch, TextInput, inputCls } from '~/components/ui';
import { cn, copyText } from '~/lib/util';
import { useDebounced, usePersisted } from '~/tools/text/_kit';
import { askText } from '~/components/ask';
import { buildTask, conversionsFor, GROUPS, parseCommand, TASK_BY_ID, TASKS, type Built, type Field, type Os, type ParseResult, type V, type Warn } from './_commands';
import type { Fwd } from './_cmdCore';
import { tunnelSvg } from './_diagram';

/** Search entries (tool aliases) that open the builder on a task, or on the paste box with an example. */
export const ENTRY_TASK: Record<string, string> = {
  'ssh-command-builder': 'ssh-connect', 'ssh-command-generator': 'ssh-connect', 'ssh-jump-host-command': 'ssh-connect',
  'ssh-tunnel-builder': 'ssh-tunnel', 'ssh-port-forwarding': 'ssh-tunnel', 'ssh-socks-proxy': 'ssh-tunnel', 'autossh-command': 'ssh-tunnel',
  'scp-command-generator': 'scp', 'rsync-command-generator': 'rsync', 'sftp-batch-script': 'sftp', 'sshfs-mount-command': 'sshfs',
  'ssh-keygen-command': 'ssh-keygen', 'ssh-certificate-signing': 'ssh-cert', 'ssh-copy-id-command': 'ssh-copy-id', 'ssh-agent-command': 'ssh-agent',
  'ssh-keyscan-command': 'ssh-keyscan', 'ssh-keygen-remove-host': 'known-hosts-cmd', 'ssh-controlmaster': 'ssh-multiplex', 'ssh-escape-sequences': 'ssh-escapes',
};
export const ENTRY_PASTE: Record<string, string> = {
  'explain-ssh-command': 'ssh -J admin@bastion.example.com -L 8080:localhost:80 -L 5433:db.internal:5432 -o ServerAliveInterval=30 -fN deploy@app.internal',
  'ssh-command-parser': 'ssh -p 2222 -i ~/.ssh/id_ed25519 -o StrictHostKeyChecking=no -A deploy@server.example.com "sudo systemctl restart nginx"',
  'rsync-command-explainer': 'rsync -avz --delete --exclude node_modules -e "ssh -p 2222" ./site deploy@web.example.com:/var/www/site/',
};

const SNIPPETS = 'devvy:ssh-commands:snippets';
interface Snippet { id: string; name: string; task: string; v: V; os: Os; command: string }

const OSES: { value: Os; label: string }[] = [{ value: 'linux', label: 'Linux' }, { value: 'macos', label: 'macOS' }, { value: 'windows', label: 'Windows' }];
const tone: Record<Warn['level'], string> = { danger: 'border-danger/40 bg-danger/10 text-danger', warn: 'border-warn/40 bg-warn/10 text-warn', info: 'border-line bg-raised text-fg-muted' };
const defaultOs = (): Os => (typeof navigator !== 'undefined' && /Win/i.test(navigator.platform) ? 'windows' : typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? 'macos' : 'linux');

function Warnings({ items }: { items: Warn[] }) {
  if (!items.length) return null;
  return (
    <div className="space-y-1.5" role="list" aria-label="Warnings">
      {items.map((w, i) => (
        <div key={i} role="listitem" className={cn('flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs', tone[w.level])}>
          <Icon name={w.level === 'info' ? 'Info' : 'TriangleAlert'} size={14} className="mt-px shrink-0" />
          <span className={w.level === 'info' ? '' : 'text-fg'}>{w.text}</span>
        </div>
      ))}
    </div>
  );
}

function Explanation({ items }: { items: { token: string; text: string; unknown?: boolean }[] }) {
  if (!items.length) return null;
  return (
    <dl className="divide-y divide-line rounded-md border border-line text-xs">
      {items.map((e, i) => (
        <div key={i} className="grid grid-cols-[minmax(90px,max-content)_1fr] gap-3 px-2.5 py-1.5">
          <dt><code className={cn('break-all font-mono', e.unknown ? 'text-warn' : 'text-accent')}>{e.token}</code></dt>
          <dd className={e.unknown ? 'text-warn' : 'text-fg'}>{e.unknown ? `Unknown: ${e.text}` : e.text}</dd>
        </div>
      ))}
    </dl>
  );
}

function ForwardsEditor({ value, onChange }: { value: Fwd[]; onChange: (f: Fwd[]) => void }) {
  const list = Array.isArray(value) ? value : [];
  const set = (i: number, patch: Partial<Fwd>) => onChange(list.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="space-y-1.5">
      {list.map((f, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5 rounded-md border border-line p-1.5">
          <Select aria-label="Forward kind" className="w-[150px]" value={f.kind} onChange={(k) => set(i, { kind: k as Fwd['kind'] })}
            choices={[{ value: 'L', label: '-L local → remote' }, { value: 'R', label: '-R remote → local' }, { value: 'D', label: '-D SOCKS proxy' }]} />
          <TextInput aria-label="Listen address" className="w-[90px]" placeholder={f.kind === 'R' ? 'server addr' : 'localhost'} value={f.bind} onChange={(e) => set(i, { bind: e.target.value })} />
          <TextInput aria-label="Listen port" className="w-[70px]" placeholder="port" value={f.listen} onChange={(e) => set(i, { listen: e.target.value })} />
          {f.kind !== 'D' && <>
            <span className="text-xs text-fg-subtle">→</span>
            <TextInput aria-label="Destination host" className="w-[130px]" placeholder={f.kind === 'R' ? 'localhost' : 'db.internal'} value={f.host} onChange={(e) => set(i, { host: e.target.value })} />
            <TextInput aria-label="Destination port" className="w-[70px]" placeholder="port" value={f.port} onChange={(e) => set(i, { port: e.target.value })} />
          </>}
          <IconButton label="Remove this forward" icon="X" onClick={() => onChange(list.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div className="flex gap-1.5">
        <Button onClick={() => onChange([...list, { kind: 'L', bind: '', listen: '8080', host: 'localhost', port: '80' }])}><Icon name="Plus" size={13} />Local (-L)</Button>
        <Button onClick={() => onChange([...list, { kind: 'R', bind: '', listen: '9000', host: 'localhost', port: '3000' }])}><Icon name="Plus" size={13} />Remote (-R)</Button>
        <Button onClick={() => onChange([...list, { kind: 'D', bind: '', listen: '1080', host: '', port: '' }])}><Icon name="Plus" size={13} />SOCKS (-D)</Button>
      </div>
    </div>
  );
}

function FieldInput({ f, v, set }: { f: Field; v: V; set: (id: string, value: unknown) => void }) {
  const id = `ssh-f-${f.id}`;
  const val = v[f.id];
  let input: React.ReactNode;
  if (f.kind === 'toggle') return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-2 py-0.5 text-xs text-fg">
      <span title={f.help}>{f.label}</span><Switch id={id} checked={!!val} onChange={(x) => set(f.id, x)} />
    </label>
  );
  if (f.kind === 'forwards') input = <ForwardsEditor value={val} onChange={(x) => set(f.id, x)} />;
  else if (f.kind === 'select') input = <Select id={id} value={String(val ?? '')} onChange={(x) => set(f.id, x)} choices={f.choices ?? []} />;
  else if (f.kind === 'textarea') input = <textarea id={id} rows={3} spellCheck={false} className={cn(inputCls, 'h-auto py-1.5 font-mono')} placeholder={f.placeholder} value={String(val ?? '')} onChange={(e) => set(f.id, e.target.value)} />;
  else input = <TextInput id={id} placeholder={f.placeholder} value={String(val ?? '')} onChange={(e) => set(f.id, e.target.value)} />;
  return (
    <div className={cn(f.kind === 'forwards' || f.kind === 'textarea' ? 'sm:col-span-2' : '')}>
      <label htmlFor={id} className="mb-1 block text-xs text-fg-muted">{f.label}</label>
      {input}
      {f.help && <p className="mt-0.5 text-[11px] leading-snug text-fg-subtle">{f.help}</p>}
    </div>
  );
}

const isValues = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v as object).every((x) => x && typeof x === 'object' && !Array.isArray(x));

export default function CommandBuilderView({ entry, tabId }: ToolViewProps) {
  // Saved with the tab: the task, the form values, the system and the pasted command. Saved snippets stay in this browser.
  const [seed] = useState(() => {
    const st = screenStart(tabId);
    return st ? seedOver({ task: 'ssh-connect', values: {} as Record<string, V>, os: defaultOs(), paste: '', advanced: false }, st,
      { task: (v) => TASK_BY_ID.has(v as string), values: isValues, os: oneOf(OSES.map((o) => o.value)) }) : undefined;
  });
  const [task, setTask] = usePersisted('devvy:ssh-commands:task', 'ssh-connect', seed?.task);
  const [values, setValues] = usePersisted<Record<string, V>>('devvy:ssh-commands:values', {}, seed?.values);
  const [os, setOs] = usePersisted<Os>('devvy:ssh-commands:os', defaultOs(), seed?.os);
  const [snippets, setSnippets] = usePersisted<Snippet[]>(SNIPPETS, []);
  const [paste, setPaste] = useState(seed?.paste ?? '');
  const [query, setQuery] = useState('');
  const [advanced, setAdvanced] = useState(seed?.advanced ?? false);
  const [notes, setNotes] = useState<string[]>([]);
  const pasted = useDebounced(paste, 150);
  useScreenState(tabId, { task, values, os, paste: fitText(paste), advanced });

  // A tab started from a saved state keeps it; an entry chosen later still switches the task.
  const skipEntry = useRef(!!seed);
  useEffect(() => {
    if (skipEntry.current) { skipEntry.current = false; return; }
    if (!entry) return;
    if (ENTRY_TASK[entry]) setTask(ENTRY_TASK[entry]);
    if (ENTRY_PASTE[entry]) setPaste(ENTRY_PASTE[entry]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry]);

  const t = TASK_BY_ID.get(task) ?? TASKS[0];
  const v: V = useMemo(() => ({ ...t.defaults(), ...(values[t.id] ?? {}) }), [t, values]);
  const set = (id: string, value: unknown) => { setNotes([]); setValues({ ...values, [t.id]: { ...v, [id]: value } }); };

  const parsed: { ok: ParseResult } | { error: string } | null = useMemo(() => {
    if (!pasted.trim()) return null;
    try { return { ok: parseCommand(pasted) }; } catch (e) { return { error: (e as Error).message }; }
  }, [pasted]);
  // A pasted command fills its task's form.
  const skipParse = useRef(!!seed?.paste); // the saved form already holds what the saved command filled in
  useEffect(() => {
    if (skipParse.current) { skipParse.current = false; return; }
    if (!parsed || !('ok' in parsed)) return;
    const p = parsed.ok;
    setTask(p.task);
    setValues({ ...values, [p.task]: p.v });
    setNotes([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed]);

  const built: Built | { error: string } = useMemo(() => { try { return buildTask(t.id, v, os); } catch (e) { return { error: (e as Error).message }; } }, [t, v, os]);
  const ok = 'command' in built ? built : null;
  const svg = useMemo(() => (ok?.tunnel && ok.tunnel.forwards.length ? tunnelSvg(ok.tunnel) : ''), [ok]);
  const conversions = conversionsFor(t.id, v);

  const q = query.trim().toLowerCase();
  const shown = TASKS.filter((x) => !q || [x.name, x.summary, ...x.keywords].join(' ').toLowerCase().includes(q));
  const fields = t.fields.filter((f) => (advanced || !f.advanced) && (!f.showIf || f.showIf(v)));
  const hiddenAdvanced = t.fields.filter((f) => f.advanced && (!f.showIf || f.showIf(v))).length;

  const saveSnippet = async () => {
    if (!ok?.command) return;
    const name = await askText({ title: 'Name this snippet', value: `${t.name}: ${v.host || v.remote || ''}`.trim() });
    if (!name) return;
    setSnippets([{ id: String(Date.now()), name, task: t.id, v, os, command: ok.command }, ...snippets].slice(0, 100));
  };

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-3 p-3">
        {/* Paste a command */}
        <section aria-labelledby="ssh-paste-label" className="rounded-lg border border-line bg-panel p-3">
          <div className="mb-1.5 flex items-center gap-2">
            <Icon name="ClipboardPaste" size={15} className="text-accent" />
            <label id="ssh-paste-label" htmlFor="ssh-paste" className="text-sm font-medium text-fg">Paste a command</label>
            <span className="text-xs text-fg-subtle">ssh, scp, rsync, sftp, sshfs, ssh-keygen, ssh-copy-id, ssh-add, ssh-keyscan or autossh, in bash or PowerShell quoting</span>
            {paste && <Button variant="ghost" className="ml-auto" onClick={() => setPaste('')}>Clear</Button>}
          </div>
          <textarea id="ssh-paste" rows={2} spellCheck={false} value={paste} onChange={(e) => setPaste(e.target.value)}
            placeholder="ssh -J bastion -L 8080:db.internal:5432 -fN me@app.example.com"
            className={cn(inputCls, 'h-auto min-h-[44px] py-1.5 font-mono text-[12.5px]')} />
          {parsed && 'error' in parsed && <p className="mt-1.5 text-xs text-danger">{parsed.error}</p>}
          {parsed && 'ok' in parsed && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                <Badge tone="accent">{parsed.ok.program}</Badge>
                <span>Loaded into <strong className="text-fg">{TASK_BY_ID.get(parsed.ok.task)?.name}</strong> below. Each part:</span>
                {parsed.ok.explain.some((e) => e.unknown) && <Badge tone="warn">unknown flags kept</Badge>}
              </div>
              <Explanation items={parsed.ok.explain} />
              <Warnings items={parsed.ok.warnings} />
            </div>
          )}
        </section>

        <div className="grid gap-3 lg:grid-cols-[250px_minmax(0,1fr)]">
          {/* Catalogue */}
          <nav aria-label="SSH commands" className="rounded-lg border border-line bg-panel p-2 lg:max-h-[calc(100vh-180px)] lg:overflow-auto">
            <TextInput aria-label="Search commands" placeholder="Search: tunnel, rsync, fingerprint…" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-2" />
            {GROUPS.map((g) => {
              const items = shown.filter((x) => x.group === g);
              if (!items.length) return null;
              return (
                <div key={g} className="mb-2">
                  <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">{g}</div>
                  {items.map((x) => (
                    <button key={x.id} type="button" onClick={() => { setTask(x.id); setNotes([]); }} aria-current={x.id === t.id ? 'page' : undefined}
                      className={cn('flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs', x.id === t.id ? 'bg-accent/10 text-accent' : 'text-fg hover:bg-hover')}>
                      <Icon name={x.icon} size={14} className="shrink-0" /><span className="truncate">{x.name}</span>
                    </button>
                  ))}
                </div>
              );
            })}
            {!shown.length && <p className="p-2 text-xs text-fg-subtle">Nothing matches.</p>}
            {snippets.length > 0 && (
              <div className="mt-3 border-t border-line pt-2">
                <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">Snippets</div>
                {snippets.map((s) => (
                  <div key={s.id} className="group flex items-center gap-1">
                    <button type="button" className="min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-left text-xs text-fg hover:bg-hover" title={s.command}
                      onClick={() => { setTask(s.task); setOs(s.os); setValues({ ...values, [s.task]: s.v }); }}>{s.name}</button>
                    <IconButton label="Copy" icon="Copy" onClick={() => copyText(s.command)} />
                    <IconButton label="Delete snippet" icon="Trash2" onClick={() => setSnippets(snippets.filter((x) => x.id !== s.id))} />
                  </div>
                ))}
              </div>
            )}
          </nav>

          <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            {/* Form */}
            <section aria-label={`${t.name} options`} className="min-w-0 rounded-lg border border-line bg-panel p-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-fg"><Icon name={t.icon} size={15} className="text-accent" />{t.name}</h2>
              <p className="mb-3 mt-0.5 text-xs text-fg-muted">{t.summary}</p>
              {t.fields.length ? (
                <>
                  <div className="grid gap-x-3 gap-y-2.5 sm:grid-cols-2">
                    {fields.map((f) => <FieldInput key={f.id} f={f} v={v} set={set} />)}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    {hiddenAdvanced > 0 && <Button variant="ghost" onClick={() => setAdvanced(!advanced)}><Icon name={advanced ? 'ChevronUp' : 'ChevronDown'} size={13} />{advanced ? 'Fewer options' : `More options (${hiddenAdvanced})`}</Button>}
                    <Button variant="ghost" className="ml-auto" onClick={() => { const n = { ...values }; delete n[t.id]; setValues(n); setNotes([]); }}>Reset</Button>
                  </div>
                </>
              ) : <p className="text-xs text-fg-subtle">Nothing to fill in.</p>}
            </section>

            {/* Result */}
            <section aria-label="Command" className="min-w-0 space-y-3 rounded-lg border border-line bg-panel p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Segmented aria-label="Operating system" value={os} onChange={setOs} items={OSES} />
                {ok?.command && <>
                  <Button variant="primary" className="ml-auto" onClick={() => copyText(ok.command, 'Command copied')}><Icon name="Copy" size={13} />Copy</Button>
                  <Button onClick={() => void saveSnippet()}><Icon name="BookmarkPlus" size={13} />Save as snippet</Button>
                </>}
              </div>
              {'error' in built ? <p className="text-xs text-danger">{built.error}</p> : null}
              {ok?.command && (
                <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-line bg-canvas p-2.5 font-mono text-[12.5px] leading-relaxed text-fg" aria-label="Built command">{ok.command}</pre>
              )}
              {conversions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
                  <span>Convert:</span>
                  {conversions.map((c) => (
                    <Button key={c.id} onClick={() => { const r = c.apply(v); setValues({ ...values, [r.task]: r.v }); setTask(r.task); setNotes(r.notes); }}>{c.label}</Button>
                  ))}
                </div>
              )}
              {notes.length > 0 && <Warnings items={notes.map((text) => ({ level: 'info' as const, text }))} />}
              {ok && <Warnings items={ok.warnings} />}
              {ok && ok.plain.length > 0 && (
                <div className="rounded-md bg-accent/5 px-2.5 py-2 text-xs text-fg">
                  {ok.plain.map((p, i) => <p key={i} className={i ? 'mt-1' : ''}>{p}</p>)}
                </div>
              )}
              {svg && (
                <figure aria-label="Tunnel diagram" className="overflow-x-auto rounded-md border border-line bg-canvas p-2">
                  <div dangerouslySetInnerHTML={{ __html: svg }} />
                </figure>
              )}
              {ok && ok.explain.length > 0 && (
                <div>
                  <h3 className="mb-1 text-xs font-medium text-fg-muted">{t.id === 'ssh-escapes' ? 'Type these at the start of a line in a session' : 'What each part does'}</h3>
                  <Explanation items={ok.explain} />
                </div>
              )}
              {ok?.extras.map((x) => (
                <div key={x.title}>
                  <div className="mb-1 flex items-center gap-2">
                    <h3 className="text-xs font-medium text-fg-muted">{x.title}</h3>
                    <IconButton label={`Copy ${x.title}`} icon="Copy" className="ml-auto" onClick={() => copyText(x.code)} />
                  </div>
                  <pre className="overflow-x-auto rounded-md border border-line bg-canvas p-2 font-mono text-[12px] text-fg">{x.code}</pre>
                </div>
              ))}
              {!ok?.command && !('error' in built) && t.id !== 'ssh-escapes' && <Empty icon="Terminal" title="Fill in the form" hint="The command appears here as you type." />}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
