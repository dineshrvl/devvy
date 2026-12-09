import { useEffect, useMemo, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { Badge, Button, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText, downloadText, toCsv } from '~/lib/util';
import {
  convertFlavour, deviceZone, posixProblem, explainCron, fieldBounds, fieldShape, FIELD_LABEL, FLAVOUR_NAME, formatIn, LAYOUT, parseCron, setField, shapeToField, sundayIsOne, untilText,
  type CronInfo, type FieldKey, type FieldShape, type Flavour,
} from './_cron';

const KEY = 'devvy:cron:state';
const PRESETS: Record<'unix' | 'quartz' | 'aws', [string, string][]> = {
  unix: [['* * * * *', 'Every minute'], ['*/5 * * * *', 'Every 5 minutes'], ['0 * * * *', 'Hourly'], ['0 */6 * * *', 'Every 6 hours'], ['0 0 * * *', 'Daily at midnight'],
    ['30 8 * * 1-5', 'Weekdays 08:30'], ['0 9 * * 1', 'Mondays 09:00'], ['0 0 1 * *', 'First of the month'], ['0 0 L * *', 'Last day of the month'],
    ['0 0 1 */3 *', 'Quarterly'], ['0 9 * * 1#1', 'First Monday 09:00'], ['0 0 1 1 *', 'Yearly']],
  quartz: [['0 * * * * ?', 'Every minute'], ['0 0/5 * * * ?', 'Every 5 minutes'], ['0 0 * * * ?', 'Hourly'], ['0 0 0 * * ?', 'Daily at midnight'],
    ['0 30 8 ? * MON-FRI', 'Weekdays 08:30'], ['0 0 0 L * ?', 'Last day of the month'], ['0 0 9 LW * ?', 'Last weekday 09:00'], ['0 0 9 15W * ?', 'Weekday nearest the 15th'],
    ['0 0 9 ? * 2#1', 'First Monday 09:00'], ['0 0 18 ? * 6L', 'Last Friday 18:00']],
  aws: [['* * * * ? *', 'Every minute'], ['0/15 * * * ? *', 'Every 15 minutes'], ['0 * * * ? *', 'Hourly'], ['0 12 * * ? *', 'Daily 12:00 UTC'],
    ['0 8 ? * MON-FRI *', 'Weekdays 08:00'], ['0 0 1 * ? *', 'First of the month'], ['0 0 L * ? *', 'Last day of the month'], ['0 9 ? * 2#1 *', 'First Monday 09:00']],
};
const SYNTAX: [string, string, string][] = [
  ['*', 'Every value', '* in hour: every hour'],
  [',', 'A list', '1,15 in day of month: the 1st and 15th'],
  ['-', 'A range', '9-17 in hour: 09:00 to 17:59'],
  ['/', 'A step', '*/15 in minute: every 15 minutes'],
  ['?', 'No specific value (Quartz, AWS)', 'Put it in whichever day field you are not using'],
  ['L', 'Last day of the month', 'L-3: three days before the last day'],
  ['W', 'Nearest weekday', '15W: the weekday closest to the 15th. LW: last weekday'],
  ['nL', 'Last given weekday of the month', '5L (Unix) or 6L (Quartz): last Friday'],
  ['n#k', 'The k-th given weekday', '1#2 (Unix) or 2#2 (Quartz): second Monday'],
  ['@daily', 'Shortcut for 0 0 * * *', 'Also @hourly, @weekly, @monthly, @yearly'],
];

type CronState = { expr: string; flavour: Flavour | 'auto'; tz: string; count: number };
const FLAVOURS = ['auto', 'unix', 'seconds', 'quartz', 'aws'];

/** The fields of a stored or saved state that have the right type. */
function cleanCronState(raw: unknown): Partial<CronState> {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const out: Partial<CronState> = {};
  if (typeof r.expr === 'string') out.expr = r.expr;
  if (typeof r.flavour === 'string' && FLAVOURS.includes(r.flavour)) out.flavour = r.flavour as CronState['flavour'];
  if (typeof r.tz === 'string') out.tz = r.tz;
  if (typeof r.count === 'number' && Number.isFinite(r.count)) out.count = r.count;
  return out;
}

/** A tab opened from a saved item starts from it; otherwise from what was last used on this device. */
function load(tabId: string): CronState {
  const base: CronState = { expr: '*/15 9-17 * * 1-5', flavour: 'auto', tz: '', count: 10 };
  const start = screenStart(tabId);
  if (start) return { ...base, ...cleanCronState(start) };
  try { return { ...base, ...cleanCronState(JSON.parse(localStorage.getItem(KEY) ?? '{}')) }; } catch { return base; }
}

function NumberBox({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  return <TextInput type="number" aria-label={label} className="!w-16 font-mono" min={min} max={max} value={value}
    onChange={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))); }} />;
}

function FieldBuilder({ fieldKey, value, flavour, onChange }: { fieldKey: FieldKey; value: string; flavour: Flavour; onChange: (v: string) => void }) {
  const shape = fieldShape(value, fieldKey, flavour);
  const { min, max, names } = fieldBounds(fieldKey, flavour);
  const emit = (s: FieldShape) => onChange(shapeToField(s, fieldKey, flavour));
  const label = FIELD_LABEL[fieldKey];
  const nameOf = (n: number) => (names ? names[n - min] ?? String(n) : String(n));
  const pick = (kind: FieldShape['kind']) => {
    if (kind === 'every') emit({ kind: 'every' });
    else if (kind === 'step') emit({ kind: 'step', start: null, step: fieldKey === 'hour' ? 2 : fieldKey === 'month' ? 3 : fieldKey === 'dom' ? 2 : 5 });
    else if (kind === 'range') emit({ kind: 'range', from: fieldKey === 'hour' ? 9 : fieldKey === 'dow' ? min + 1 : min, to: fieldKey === 'hour' ? 17 : fieldKey === 'dow' ? min + 5 : Math.min(max, min + 4) });
    else if (kind === 'list') emit({ kind: 'list', values: [fieldKey === 'dow' ? min + 1 : fieldKey === 'year' ? new Date().getFullYear() : min] });
  };
  const items: { value: FieldShape['kind']; label: string }[] = [
    { value: 'every', label: 'Every' }, { value: 'step', label: 'Every N' }, { value: 'list', label: 'Specific' }, { value: 'range', label: 'Range' },
    ...(shape.kind === 'custom' ? [{ value: 'custom' as const, label: 'Custom' }] : []),
  ];
  const chips = fieldKey === 'year' ? Array.from({ length: 12 }, (_, i) => new Date().getFullYear() + i) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div className="border-t border-line px-3 py-2.5 first:border-t-0" data-field={fieldKey}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-24 shrink-0 text-xs font-medium text-fg">{label}</div>
        <Segmented value={shape.kind} onChange={pick} items={items} />
        <code className="ml-auto rounded bg-raised px-1.5 py-0.5 font-mono text-xs text-accent">{value}</code>
      </div>
      {shape.kind === 'step' && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          every <NumberBox label={`${label} step`} value={shape.step} min={1} max={Math.max(1, max - min)} onChange={(n) => emit({ ...shape, step: n })} />
          {label.toLowerCase()}{shape.step === 1 ? '' : 's'}, starting at
          <NumberBox label={`${label} start`} value={shape.start ?? min} min={min} max={max} onChange={(n) => emit({ ...shape, start: n === min ? null : n })} />
        </div>
      )}
      {shape.kind === 'range' && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          from
          {names ? <Select className="!w-24" value={String(shape.from)} onChange={(v) => emit({ ...shape, from: Number(v), to: Math.max(shape.to, Number(v)) })} choices={chips.map((n) => ({ value: String(n), label: nameOf(n) }))} />
            : <NumberBox label={`${label} from`} value={shape.from} min={min} max={max} onChange={(n) => emit({ ...shape, from: n, to: Math.max(shape.to, n) })} />}
          to
          {names ? <Select className="!w-24" value={String(Math.min(shape.to, max))} onChange={(v) => emit({ ...shape, to: Number(v), from: Math.min(shape.from, Number(v)) })} choices={chips.map((n) => ({ value: String(n), label: nameOf(n) }))} />
            : <NumberBox label={`${label} to`} value={shape.to} min={min} max={max} onChange={(n) => emit({ ...shape, to: n, from: Math.min(shape.from, n) })} />}
        </div>
      )}
      {shape.kind === 'list' && (
        <div className={cn('mt-2 grid gap-1', names ? 'grid-cols-6' : fieldKey === 'year' ? 'grid-cols-6' : 'grid-cols-10')}>
          {chips.map((n) => {
            const on = shape.values.includes(n);
            return (
              <button key={n} type="button" aria-pressed={on}
                onClick={() => emit({ kind: 'list', values: on ? shape.values.filter((v) => v !== n) : [...shape.values, n] })}
                className={cn('h-6 rounded border text-2xs font-mono transition-colors', on ? 'border-accent/50 bg-accent/15 text-accent' : 'border-line text-fg-muted hover:border-line-strong hover:text-fg')}>
                {nameOf(n)}
              </button>
            );
          })}
        </div>
      )}
      {shape.kind === 'custom' && <div className="mt-1.5 text-2xs text-fg-subtle">This field uses syntax the builder does not edit. Change it in the expression box, or pick an option here to replace it.</div>}
    </div>
  );
}

export default function CronView({ tabId }: ToolViewProps) {
  const [state, setState] = useState(() => load(tabId));
  useScreenState(tabId, state);
  const [info, setInfo] = useState<CronInfo | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const { expr, flavour, tz, count } = state;
  const set = (patch: Partial<typeof state>) => setState((s) => ({ ...s, ...patch }));

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage unavailable */ } }, [state]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);

  const zones = useMemo(() => {
    try { return ['UTC', ...((Intl as any).supportedValuesOf?.('timeZone') as string[] ?? [])]; } catch { return ['UTC']; }
  }, []);
  const zone = tz.trim() || deviceZone();

  useEffect(() => {
    let live = true;
    explainCron(expr, { tz: zone, count, flavour, from: new Date(now) })
      .then((r) => { if (live) { setInfo(r); setError(''); } })
      .catch((e) => { if (live) { setInfo(null); setError((e as Error).message); } });
    return () => { live = false; };
  }, [expr, zone, count, flavour, now]);

  // The builder works on whichever flavour the expression is read as; with a broken expression it falls back to the chosen one.
  const active: Flavour = useMemo(() => {
    if (info) return info.flavour;
    try { return parseCron(expr, flavour).flavour; } catch { return flavour === 'auto' ? 'unix' : flavour; }
  }, [info, expr, flavour]);
  const fields = expr.trim().replace(/^cron\((.*)\)$/i, '$1').split(/\s+/).filter(Boolean);
  const builderKeys = LAYOUT[active];
  const usable = !expr.trim().startsWith('@');
  const valueOf = (k: FieldKey) => fields[builderKeys.indexOf(k)] ?? (k === 'year' ? '*' : k === 'second' ? '0' : '*');

  const changeFlavour = (to: Flavour | 'auto') => {
    if (to === 'auto') return set({ flavour: 'auto' });
    try { set({ flavour: to, expr: convertFlavour(expr, to) }); }
    catch (e) {
      // Not convertible (or not valid): switch anyway and start from that flavour's simplest schedule.
      const start: Record<Flavour, string> = { unix: '0 * * * *', seconds: '0 0 * * * *', quartz: '0 0 * * * ?', aws: '0 * * * ? *' };
      let ok = false; try { parseCron(expr); ok = true; } catch { /* invalid already */ }
      set({ flavour: to, expr: start[to] });
      if (ok) setError((e as Error).message);
    }
  };

  const presets = PRESETS[active === 'seconds' ? 'unix' : active];
  const applyPreset = (p: string) => set({ expr: active === 'seconds' ? `0 ${p}` : p });
  const gap = info && info.next.length > 1 ? info.next[1].getTime() - info.next[0].getTime() : 0;
  const snippets = info ? [
    ...(info.flavour === 'unix' && !posixProblem(info.expression) ? [['crontab', `${info.expression} /path/to/command`], ['GitHub Actions', `on:\n  schedule:\n    - cron: '${info.expression}'`], ['Kubernetes CronJob', `spec:\n  schedule: "${info.expression}"${zone !== 'UTC' ? `\n  timeZone: "${zone}"` : ''}`]] : []),
    ...(info.flavour === 'seconds' ? [['Spring @Scheduled', `@Scheduled(cron = "${info.expression}"${zone ? `, zone = "${zone}"` : ''})`], ['node-cron', `cron.schedule('${info.expression}', task${zone ? `, { timezone: '${zone}' }` : ''});`]] : []),
    ...(info.flavour === 'quartz' ? [['Quartz', `CronScheduleBuilder.cronSchedule("${info.expression}").inTimeZone(TimeZone.getTimeZone("${zone}"))`], ['Spring @Scheduled', `@Scheduled(cron = "${info.expression}", zone = "${zone}")`]] : []),
    ...(info.flavour === 'aws' ? [['EventBridge', `cron(${info.expression})`], ['AWS CLI', `aws events put-rule --name my-rule --schedule-expression "cron(${info.expression})"`]] : []),
  ] as [string, string][] : [];

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="flex min-h-0 w-full shrink-0 flex-col border-b border-line lg:w-[470px] lg:border-b-0 lg:border-r">
        <PaneHead title="Schedule" right={<IconButton label="Copy expression" icon="Copy" onClick={() => copyText(expr.trim())} />} />
        <div className="min-h-0 flex-1 overflow-auto scroll-thin">
          <div className="space-y-3 p-3">
            <label className="block">
              <div className="mb-1 text-xs text-fg-muted">Cron expression</div>
              <TextInput value={expr} onChange={(e) => set({ expr: e.target.value })} aria-label="Cron expression" placeholder="*/15 9-17 * * 1-5"
                className={cn('!h-10 font-mono !text-base tracking-wide', error && '!border-danger/60')} autoComplete="off" />
            </label>
            <div className="flex gap-1 font-mono text-2xs text-fg-subtle" aria-hidden>
              {builderKeys.slice(0, Math.max(fields.length, active === 'quartz' ? 6 : builderKeys.length)).map((k, i) => (
                <span key={k} className="rounded bg-raised px-1.5 py-0.5"><span className="text-fg">{fields[i] ?? '·'}</span> {FIELD_LABEL[k].toLowerCase()}</span>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0">
                <div className="mb-1 text-xs text-fg-muted">Syntax</div>
                <Select value={flavour} onChange={(v) => changeFlavour(v as Flavour | 'auto')} choices={[{ value: 'auto', label: `Detect (${FLAVOUR_NAME[active].replace(/ \(.*/, '')})` },
                  ...(Object.keys(FLAVOUR_NAME) as Flavour[]).map((f) => ({ value: f, label: FLAVOUR_NAME[f] }))]} />
              </label>
              <label className="block min-w-0">
                <div className="mb-1 text-xs text-fg-muted">Time zone</div>
                <TextInput list="devvy-cron-zones" value={tz} onChange={(e) => set({ tz: e.target.value })} placeholder={`${deviceZone()} (this device)`} aria-label="Time zone" />
                <datalist id="devvy-cron-zones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
              </label>
            </div>
            <div>
              <div className="eyebrow mb-1.5">Common schedules</div>
              <div className="flex flex-wrap gap-1">
                {presets.map(([p, name]) => <button key={p} type="button" title={p} onClick={() => applyPreset(p)}
                  className="h-6 rounded-md border border-line px-2 text-2xs text-fg-muted hover:border-accent/40 hover:text-fg">{name}</button>)}
              </div>
            </div>
          </div>
          <div className="border-t border-line">
            <div className="flex h-8 items-center px-3"><span className="eyebrow">Builder</span>
              {sundayIsOne(active) && <span className="ml-2 text-2xs text-fg-subtle">Setting one day field puts ? in the other.</span>}</div>
            {usable ? builderKeys.map((k) => (
              <FieldBuilder key={`${active}-${k}`} fieldKey={k} flavour={active} value={valueOf(k)} onChange={(v) => set({ expr: setField(expr.replace(/^\s*cron\((.*)\)\s*$/i, '$1'), active, k, v) })} />
            )) : <div className="px-3 pb-3 text-xs text-fg-muted">Shortcuts such as @daily have no fields to edit. {info && <button type="button" className="text-accent hover:underline" onClick={() => set({ expr: info.expression })}>Expand it to {info.expression}</button>}</div>}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title="Result">{info && <Badge tone="accent">{FLAVOUR_NAME[info.flavour].replace(/ \(.*/, '')}</Badge>}</PaneHead>
        <div className="min-h-0 flex-1 overflow-auto p-4 scroll-thin">
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {error && <div role="alert" className="rounded-lg border border-danger/30 bg-danger/[0.07] p-3 text-xs text-danger">{error}</div>}
            {info && (
              <>
                <div className="rounded-xl border border-accent/25 bg-accent/[0.07] p-4">
                  <div className="eyebrow !text-accent">Runs</div>
                  <div className="mt-1 flex items-start gap-2">
                    <div className="min-w-0 flex-1 text-lg font-semibold leading-snug text-fg" data-testid="cron-description">{info.description}</div>
                    <IconButton label="Copy description" icon="Copy" onClick={() => copyText(info.description)} />
                  </div>
                  {info.next[0] && <div className="mt-2 text-xs text-fg-muted">Next run: <span className="font-mono text-fg">{formatIn(info.next[0], zone)}</span> ({untilText(info.next[0].getTime() - now)})
                    {gap > 0 && <> · then every {untilText(gap).replace(/^in /, '')} at first</>}</div>}
                </div>
                {info.notes.map((n) => <div key={n} className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/[0.07] px-3 py-2 text-xs text-fg"><Icon name="Info" size={13} className="mt-0.5 shrink-0 text-warn" />{n}</div>)}

                <div className="overflow-hidden rounded-lg border border-line">
                  <div className="flex h-8 items-center gap-2 border-b border-line bg-panel px-3">
                    <span className="eyebrow">Next runs</span>
                    <span className="text-2xs text-fg-subtle">{zone}</span>
                    <div className="ml-auto flex items-center gap-1">
                      <Segmented value={String(count)} onChange={(v) => set({ count: Number(v) })} items={[{ value: '10', label: '10' }, { value: '25', label: '25' }, { value: '100', label: '100' }]} />
                      <IconButton label="Copy as text" icon="Copy" onClick={() => copyText(info.next.map((d) => formatIn(d, zone)).join('\n'))} />
                      <IconButton label="Download CSV" icon="Download" onClick={() => downloadText(toCsv(['#', zone, 'UTC', 'Unix seconds'], info.next.map((d, i) => [i + 1, formatIn(d, zone), d.toISOString().replace('.000Z', 'Z'), Math.floor(d.getTime() / 1000)])), 'cron-runs.csv', 'text/csv')} />
                    </div>
                  </div>
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-fg-subtle"><th className="w-10 px-3 py-1.5 font-normal">#</th><th className="px-3 py-1.5 font-normal">{zone}</th><th className="px-3 py-1.5 font-normal">UTC</th><th className="px-3 py-1.5 font-normal">From now</th></tr></thead>
                    <tbody>
                      {info.next.map((d, i) => (
                        <tr key={d.getTime()} className="border-t border-line">
                          <td className="px-3 py-1.5 text-fg-subtle">{i + 1}</td>
                          <td className="px-3 py-1.5 font-mono text-fg">{formatIn(d, zone)}</td>
                          <td className="px-3 py-1.5 font-mono text-fg-muted">{d.toISOString().replace('.000Z', 'Z')}</td>
                          <td className="px-3 py-1.5 text-fg-muted">{untilText(d.getTime() - now)}</td>
                        </tr>
                      ))}
                      {!info.next.length && <tr className="border-t border-line"><td colSpan={4} className="px-3 py-3 text-fg-muted">No future run times.</td></tr>}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-hidden rounded-lg border border-line">
                  <div className="flex h-8 items-center border-b border-line bg-panel px-3"><span className="eyebrow">Fields</span></div>
                  {info.fields.map((f) => (
                    <div key={f.key} className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-xs first:border-t-0">
                      <div className="w-28 shrink-0 text-fg-muted">{f.name}</div>
                      <code className="w-28 shrink-0 font-mono text-fg">{f.value}</code>
                      <div className="min-w-0 flex-1 text-2xs text-fg-subtle">Allowed: {f.allowed}</div>
                    </div>
                  ))}
                </div>

                {info.flavour === 'unix' && posixProblem(info.expression) && (
                  <div role="note" data-testid="cron-posix-note" className="rounded-lg border border-line px-3 py-2 text-xs text-fg-muted">No GitHub Actions, crontab or Kubernetes snippet: {posixProblem(info.expression)}</div>
                )}
                {snippets.length > 0 && (
                  <div className="overflow-hidden rounded-lg border border-line">
                    <div className="flex h-8 items-center border-b border-line bg-panel px-3"><span className="eyebrow">Use it in</span></div>
                    {snippets.map(([name, code]) => (
                      <div key={name} className="flex items-start gap-3 border-t border-line px-3 py-2 text-xs first:border-t-0">
                        <div className="w-28 shrink-0 text-fg-muted">{name}</div>
                        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-fg">{code}</pre>
                        <IconButton label={`Copy ${name}`} icon="Copy" size={13} className="-my-1 h-6 w-6" onClick={() => copyText(code)} />
                      </div>
                    ))}
                    {info.flavour === 'unix' && <div className="border-t border-line px-3 py-1.5 text-2xs text-fg-subtle">GitHub Actions always runs schedules in UTC. A crontab uses the server's own time zone unless CRON_TZ is set.</div>}
                    {info.flavour === 'aws' && <div className="border-t border-line px-3 py-1.5 text-2xs text-fg-subtle">EventBridge rules run in UTC. EventBridge Scheduler lets you choose a time zone.</div>}
                  </div>
                )}
              </>
            )}

            <details className="rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2 text-xs text-fg-muted hover:text-fg">Syntax reference</summary>
              <table className="w-full border-t border-line text-xs">
                <tbody>{SYNTAX.map(([s, m, ex]) => <tr key={s} className="border-t border-line first:border-t-0"><td className="w-20 px-3 py-1.5 font-mono text-accent">{s}</td><td className="px-3 py-1.5 text-fg">{m}</td><td className="px-3 py-1.5 text-fg-muted">{ex}</td></tr>)}</tbody>
              </table>
              <div className="border-t border-line px-3 py-2 text-2xs text-fg-subtle">
                Unix cron: minute hour day-of-month month day-of-week, Sunday is 0 or 7; when both day fields are set, either one triggers a run.
                Quartz: second minute hour day-of-month month day-of-week [year], Sunday is 1, and one day field must be ?.
                AWS EventBridge: minute hour day-of-month month day-of-week year, Sunday is 1, one day field must be ?.
                When clocks go forward, fixed-time jobs in the skipped hour run right after the change; when they go back, fixed-time jobs run once.
              </div>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
}
