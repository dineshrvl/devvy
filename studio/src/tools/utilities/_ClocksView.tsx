import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { Button, Icon, IconButton, Segmented, Select, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText, downloadText, toCsv } from '~/lib/util';
import { alarm, audio, beep } from './_audio';
import { cdAdd, cdLeft, cdNew, cdToggle, clock, lapRows, nextPhase, plannerRow, plannerScores, plannerSlots, spanParts, swElapsed, swLap, swNew, swToggle, tapTempo, tempoName, type Countdown, type Phase, type Stopwatch } from './_clocks';
import { localZone, nowText, offsetText, parseLocal, zonedToInstant, zoneList, zoneOffset } from './_dates';
import { placeKey, placeOf, searchPlaces } from './_cities';
import { announce, askNotify, notifyHelp, notifyState, wakeAt, type NotifyState } from './_notify';

type View = 'stopwatch' | 'timer' | 'countdown' | 'pomodoro' | 'world' | 'metronome';
const ENTRY: Record<string, View> = { stopwatch: 'stopwatch', timer: 'timer', 'countdown-timer': 'countdown', 'pomodoro-timer': 'pomodoro', 'world-clock': 'world', metronome: 'metronome' };
const VIEWS: { value: View; label: string }[] = [{ value: 'stopwatch', label: 'Stopwatch' }, { value: 'timer', label: 'Timer' }, { value: 'countdown', label: 'Countdown' }, { value: 'pomodoro', label: 'Pomodoro' }, { value: 'world', label: 'World clock' }, { value: 'metronome', label: 'Metronome' }];

const KEY = 'devvy:clocks:';
/** A value of the same kind as `initial` (an object is filled in from it), else undefined. */
function sameKind<T>(initial: T, v: unknown): T | undefined {
  if (v === null || v === undefined || typeof v !== typeof initial || Array.isArray(v) !== Array.isArray(initial)) return undefined;
  return initial && typeof initial === 'object' && !Array.isArray(initial) ? { ...initial, ...(v as object) } : v as T;
}
/**
 * A setting kept on this device. `start` (a saved tab's value, see `saved` in ClocksView) is used instead
 * of the stored value when it has the right kind; `adapt` turns it into the value to use.
 */
function usePersisted<T>(key: string, initial: T, start?: unknown, adapt: (saved: T, stored: T) => T = (v) => v): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    let stored = initial;
    try {
      const raw = localStorage.getItem(KEY + key);
      if (raw !== null) stored = sameKind(initial, JSON.parse(raw)) ?? initial;
    } catch { /* keep the default */ }
    const saved = sameKind(initial, start);
    return saved === undefined ? stored : adapt(saved, stored);
  });
  useEffect(() => { try { localStorage.setItem(KEY + key, JSON.stringify(value)); } catch { /* storage blocked */ } }, [key, value]);
  return [value, setValue];
}
/** Re-render on an interval and return the current time. All displays are computed from this, never from a tick count. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

interface Pomodoro { phase: Phase; done: number; cd: Countdown; work: number; short: number; long: number; every: number; auto: boolean }
const PHASE_LABEL: Record<Phase, string> = { work: 'Focus', short: 'Short break', long: 'Long break' };
const phaseMs = (p: Pomodoro, phase: Phase) => Math.max(1, phase === 'work' ? p.work : phase === 'short' ? p.short : p.long) * 60000;
const nextNewYear = () => `${new Date().getFullYear() + 1}-01-01T00:00`;
const BIG = 'font-mono font-semibold tabular-nums tracking-tight text-fg leading-none text-[clamp(44px,11vmin,132px)]';

function Num({ label, value, onChange, min = 0, max, unit, className }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; unit?: string; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-xs text-fg-muted">{label}</span>
      <span className="relative block">
        <TextInput type="number" inputMode="numeric" value={Number.isFinite(value) ? value : ''} min={min} max={max}
          onChange={(e) => { const n = Number(e.target.value); onChange(Math.max(min, max !== undefined ? Math.min(max, n) : n) || 0); }} className={cn('font-mono', unit && 'pr-9')} />
        {unit && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-2xs text-fg-subtle">{unit}</span>}
      </span>
    </label>
  );
}
function Bar({ value }: { value: number }) {
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}
const Stage = ({ children }: { children: React.ReactNode }) => <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-6 p-6">{children}</div>;

export default function ClocksView({ entry, tabId }: ToolViewProps) {
  // A tab opened from a saved item (or a copy of a tab) starts from its settings. A timer or pomodoro that
  // is running on this device keeps running: only its length and settings are taken.
  const [saved] = useState(() => screenStart(tabId) ?? {});
  const [view, setView] = usePersisted<View>('view', 'stopwatch', VIEWS.some((v) => v.value === saved.view) ? saved.view : undefined);
  const [sound, setSound] = usePersisted<boolean>('sound', true, saved.sound);
  const [sw, setSw] = usePersisted<Stopwatch>('stopwatch', swNew());
  const [timer, setTimer] = usePersisted<Countdown>('timer', cdNew(300000), saved.timer,
    (s, cur) => (cur.running || !(Number(s.total) > 0) ? cur : cdNew(Math.min(Number(s.total), 100 * 3600000 - 1000))));
  const [timerDone, setTimerDone] = useState(false);
  const [target, setTarget] = usePersisted<{ title: string; when: string }>('target', { title: 'New Year', when: nextNewYear() }, saved.target);
  const [pomo, setPomo] = usePersisted<Pomodoro>('pomodoro', { phase: 'work', done: 0, cd: cdNew(25 * 60000), work: 25, short: 5, long: 15, every: 4, auto: false }, saved.pomodoro,
    (s, cur) => {
      const next = { ...cur, work: Number(s.work) || cur.work, short: Number(s.short) || cur.short, long: Number(s.long) || cur.long, every: Number(s.every) || cur.every, auto: s.auto === true };
      return cur.cd.running ? next : { ...next, phase: 'work', done: 0, cd: cdNew(next.work * 60000) };
    });
  const [zones, setZones] = usePersisted<string[]>('zones', [...new Set([localZone(), 'UTC', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo'])],
    Array.isArray(saved.zones) ? saved.zones.filter((z): z is string => typeof z === 'string') : undefined);
  const [h12, setH12] = usePersisted<boolean>('h12', false, saved.h12);
  const [worldTab, setWorldTab] = usePersisted<'clocks' | 'planner'>('worldTab', 'clocks', saved.worldTab === 'clocks' || saved.worldTab === 'planner' ? saved.worldTab : undefined);
  const [plan, setPlan] = usePersisted<{ date: string; start: number; end: number; weekend: boolean; minutes: number }>('plan', { date: '', start: 9, end: 17, weekend: true, minutes: 60 }, saved.plan);
  const [pick, setPick] = useState<number | null>(null);
  useEffect(() => { if (entry && ENTRY[entry]) setView(ENTRY[entry]); }, [entry]); // eslint-disable-line react-hooks/exhaustive-deps
  const [query, setQuery] = useState('');
  const [notifyOn, setNotifyOn] = usePersisted<boolean>('notify', false);
  const [perm, setPerm] = useState<NotifyState>(() => notifyState());
  const [timerLabel, setTimerLabel] = usePersisted<string>('timerLabel', '', saved.timerLabel);
  const [bpm, setBpm] = usePersisted<number>('bpm', 100, saved.bpm, (n) => Math.max(20, Math.min(300, n)));
  const [beats, setBeats] = usePersisted<number>('beats', 4, saved.beats, (n) => Math.max(1, Math.min(12, Math.round(n))));
  const [accent, setAccent] = usePersisted<boolean>('accent', true, saved.accent);
  // What a tab saves to a collection: the settings of each clock, not a running stopwatch or the time left.
  useScreenState(tabId, {
    view, sound, timer: { total: timer.total }, timerLabel, target,
    pomodoro: { work: pomo.work, short: pomo.short, long: pomo.long, every: pomo.every, auto: pomo.auto },
    zones, h12, worldTab, plan, bpm, beats, accent,
  });
  const [ticking, setTicking] = useState(false);
  const [beat, setBeat] = useState(-1);
  const taps = useRef<number[]>([]);

  const now = useNow(view === 'stopwatch' && sw.running ? 31 : 200);
  const [, poke] = useState(0);
  const tell = (title: string, body: string) => announce(title, body, notifyOn);

  // Background tabs slow ordinary timers down. Ask a worker to wake the page at the next moment something ends,
  // and re-check as soon as the tab is shown again.
  // The countdown to a date counts too, so its alarm sounds on time in a background tab.
  const targetTs = useMemo(() => { try { return parseLocal(target.when || nowText()).getTime(); } catch { return NaN; } }, [target.when]);
  const targetAhead = Number.isFinite(targetTs) && targetTs > Date.now() ? targetTs : Infinity;
  const nextEnd = Math.min(timer.running ? timer.endsAt : Infinity, pomo.cd.running ? pomo.cd.endsAt : Infinity, targetAhead);
  useEffect(() => {
    if (!Number.isFinite(nextEnd)) return;
    return wakeAt(nextEnd, () => poke((n) => n + 1));
  }, [nextEnd]);
  useEffect(() => {
    const seen = () => { if (!document.hidden) { poke((n) => n + 1); setPerm(notifyState()); } };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  const due = Date.now();
  const unlock = () => { if (sound) { try { audio(); } catch { /* no audio on this device */ } } };

  // Timer end. Runs whichever sub-view is showing.
  useEffect(() => {
    if (timer.running && cdLeft(timer, due) <= 0) {
      setTimer({ ...timer, running: false, left: 0 }); setTimerDone(true); if (sound) alarm();
      const late = due - timer.endsAt;
      tell(timerLabel.trim() ? `${timerLabel.trim()}: time is up` : 'Timer: time is up', `${clock(timer.total)} timer finished${late > 90000 ? ` at ${new Date(timer.endsAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''}.`);
    }
  }, [now, due]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pomodoro phase end.
  useEffect(() => {
    if (!pomo.cd.running || cdLeft(pomo.cd, due) > 0) return;
    const done = pomo.done + (pomo.phase === 'work' ? 1 : 0), phase = nextPhase(pomo.phase, done, pomo.every), len = phaseMs(pomo, phase);
    // With auto-start the next phase begins at the moment the last one ended, so a sleeping tab does not stretch the cycle.
    const from = due - pomo.cd.endsAt < len ? pomo.cd.endsAt : due;
    setPomo({ ...pomo, done, phase, cd: pomo.auto ? { running: true, endsAt: from + len, left: len, total: len } : cdNew(len) });
    if (sound) alarm();
    tell(pomo.phase === 'work' ? 'Focus session finished' : 'Break finished', `Next: ${PHASE_LABEL[phase].toLowerCase()}, ${Math.round(len / 60000)} min${pomo.auto ? ' (started)' : ''}.`);
  }, [now, due]); // eslint-disable-line react-hooks/exhaustive-deps

  // Countdown to a date: sound once when it is reached, also when the tab was in the background and is woken late.
  // It does not sound for a date that had already passed when the screen was opened.
  const lastNow = useRef(due);
  useEffect(() => {
    if (lastNow.current < targetTs && due >= targetTs) {
      if (sound) alarm();
      const late = due - targetTs > 90000;
      tell(`${target.title || 'Countdown'}: it is time`, `${new Date(targetTs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}${late ? ` (reached while this tab was in the background)` : ''}`);
    }
    lastNow.current = due;
  }, [now, due]); // eslint-disable-line react-hooks/exhaustive-deps

  // Metronome: clicks are scheduled ahead on the audio clock, so timing does not depend on timer accuracy.
  const cfg = useRef({ bpm, beats, accent });
  cfg.current = { bpm, beats, accent };
  useEffect(() => {
    if (!ticking) { setBeat(-1); return; }
    let ctx: AudioContext;
    try { ctx = audio(); } catch { setTicking(false); return; }
    let next = ctx.currentTime + 0.08, i = 0, raf = 0;
    const queue: { t: number; b: number }[] = [];
    const schedule = () => {
      if (next < ctx.currentTime) next = ctx.currentTime + 0.05;
      const ahead = document.hidden ? 1.6 : 0.15;
      while (next < ctx.currentTime + ahead) {
        const c = cfg.current, b = i % c.beats, strong = b === 0 && c.accent;
        beep(strong ? 1600 : 1050, 0.045, strong ? 0.5 : 0.3, next, 'triangle');
        queue.push({ t: next, b });
        next += 60 / Math.max(20, Math.min(300, c.bpm)); i++;
      }
    };
    schedule();
    const id = setInterval(schedule, 25);
    const draw = () => { let b = -1; while (queue.length && queue[0].t <= ctx.currentTime) b = queue.shift()!.b; if (b >= 0) setBeat(b); raf = requestAnimationFrame(draw); };
    raf = requestAnimationFrame(draw);
    return () => { clearInterval(id); cancelAnimationFrame(raf); };
  }, [ticking]);

  // ---- Stopwatch ----
  const elapsed = swElapsed(sw, now), laps = lapRows(sw.laps);
  const lapText = () => toCsv(['Lap', 'Lap time', 'Total'], laps.map((l) => [l.n, clock(l.split, true), clock(l.total, true)]));
  const stopwatch = (
    <Stage>
      <div className={BIG}>{clock(elapsed, true)}</div>
      {sw.laps.length > 0 && <div className="font-mono text-sm tabular-nums text-fg-muted">Lap {sw.laps.length + 1}: {clock(elapsed - sw.laps[sw.laps.length - 1], true)}</div>}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="md" variant="primary" className="min-w-24" onClick={() => setSw(swToggle(sw, Date.now()))}><Icon name={sw.running ? 'Pause' : 'Play'} size={14} />{sw.running ? 'Stop' : elapsed ? 'Resume' : 'Start'}</Button>
        <Button size="md" disabled={!sw.running} onClick={() => setSw(swLap(sw, Date.now()))}><Icon name="Flag" size={14} />Lap</Button>
        <Button size="md" variant="ghost" disabled={!elapsed} onClick={() => setSw(swNew())}><Icon name="RotateCcw" size={14} />Reset</Button>
        <IconButton label="Copy time" icon="Copy" disabled={!elapsed} onClick={() => copyText(clock(elapsed, true))} />
      </div>
      {laps.length > 0 && (
        <div className="w-full max-w-md overflow-hidden rounded-lg border border-line">
          <div className="flex h-8 items-center justify-between border-b border-line bg-raised px-3">
            <span className="eyebrow">Laps</span>
            <span className="flex"><IconButton label="Copy laps" icon="Copy" size={13} onClick={() => copyText(lapText(), 'Laps copied as CSV')} /><IconButton label="Download laps as CSV" icon="Download" size={13} onClick={() => downloadText(lapText(), 'laps.csv', 'text/csv')} /></span>
          </div>
          <div className="max-h-64 overflow-auto scroll-thin">
            {[...laps].reverse().map((l) => (
              <div key={l.n} className="flex items-center gap-3 border-b border-line px-3 py-1.5 font-mono text-xs tabular-nums last:border-b-0">
                <span className="w-12 text-fg-muted">Lap {l.n}</span>
                <span className={cn('flex-1', l.best ? 'text-ok' : l.worst ? 'text-danger' : 'text-fg')}>{clock(l.split, true)}{l.best ? '  fastest' : l.worst ? '  slowest' : ''}</span>
                <span className="text-fg-subtle">{clock(l.total, true)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Stage>
  );

  // ---- Timer ----
  const tLeft = cdLeft(timer, now), tIdle = !timer.running && timer.left === timer.total && !timerDone;
  const setLength = (ms: number) => { setTimer(cdNew(Math.max(0, Math.min(ms, 100 * 3600000 - 1000)))); setTimerDone(false); };
  const tp = spanParts(timer.total), tHours = tp.days * 24 + tp.hours;
  const timerPane = (
    <Stage>
      <div className={cn(BIG, timerDone && 'animate-pulse text-accent')}>{clock(tLeft, false, true)}</div>
      <div className="w-full max-w-md"><Bar value={timer.total ? 1 - tLeft / timer.total : 0} /></div>
      {timerLabel.trim() && <div className="text-sm text-fg-muted">{timerLabel.trim()}</div>}
      {timerDone && <div className="text-sm font-medium text-accent">Time is up</div>}
      {timer.running && <div className="text-xs text-fg-subtle">Ends at {new Date(timer.endsAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="md" variant="primary" className="min-w-24" disabled={!timer.running && tLeft <= 0}
          onClick={() => { unlock(); setTimerDone(false); setTimer(cdToggle(timer, Date.now())); }}><Icon name={timer.running ? 'Pause' : 'Play'} size={14} />{timer.running ? 'Pause' : tIdle ? 'Start' : 'Resume'}</Button>
        <Button size="md" disabled={timerDone} onClick={() => setTimer(cdAdd(timer, 60000, Date.now()))}>+1 min</Button>
        <Button size="md" variant="ghost" onClick={() => setLength(timer.total)}><Icon name="RotateCcw" size={14} />Reset</Button>
      </div>
      {!timer.running && (
        <div className="w-full max-w-md rounded-lg border border-line p-3">
          <label className="mb-2 block"><span className="mb-1 block text-xs text-fg-muted">Label (shown in the notification)</span><TextInput value={timerLabel} placeholder="Tea, laundry, stand-up" onChange={(e) => setTimerLabel(e.target.value)} /></label>
          <div className="grid grid-cols-3 gap-2">
            <Num label="Hours" unit="h" max={99} value={tHours} onChange={(n) => setLength(n * 3600000 + tp.minutes * 60000 + tp.seconds * 1000)} />
            <Num label="Minutes" unit="min" max={59} value={tp.minutes} onChange={(n) => setLength(tHours * 3600000 + n * 60000 + tp.seconds * 1000)} />
            <Num label="Seconds" unit="s" max={59} value={tp.seconds} onChange={(n) => setLength(tHours * 3600000 + tp.minutes * 60000 + n * 1000)} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[1, 3, 5, 10, 15, 20, 30, 45, 60].map((m) => <Button key={m} variant={timer.total === m * 60000 ? 'outline' : 'soft'} onClick={() => setLength(m * 60000)}>{m} min</Button>)}
          </div>
        </div>
      )}
    </Stage>
  );

  // ---- Countdown to a date ----
  const gap = targetTs - now, parts = spanParts(isNaN(gap) ? 0 : gap), past = gap < 0;
  const countdownText = `${parts.days} days, ${parts.hours} hours, ${parts.minutes} minutes, ${parts.seconds} seconds ${past ? 'since' : 'until'} ${target.title || 'the date'}`;
  const countdown = (
    <Stage>
      <div className="text-center">
        <div className="eyebrow">{isNaN(gap) ? 'Choose a date' : past ? 'Time since' : 'Time until'}</div>
        <div className="mt-1 text-lg font-semibold text-fg">{target.title || 'Your date'}</div>
      </div>
      <div className="grid w-full max-w-2xl grid-cols-4 gap-2">
        {([['days', parts.days], ['hours', parts.hours], ['minutes', parts.minutes], ['seconds', parts.seconds]] as [string, number][]).map(([label, v]) => (
          <div key={label} className="rounded-xl border border-line bg-raised/50 px-2 py-5 text-center">
            <div className="font-mono text-[clamp(28px,7vmin,84px)] font-semibold tabular-nums leading-none text-fg">{label === 'days' ? v.toLocaleString() : String(v).padStart(2, '0')}</div>
            <div className="eyebrow mt-2">{label}</div>
          </div>
        ))}
      </div>
      {!isNaN(gap) && <div className="flex items-center gap-1 text-xs text-fg-muted">
        {new Date(targetTs).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}
        <IconButton label="Copy as text" icon="Copy" size={13} onClick={() => copyText(countdownText)} />
      </div>}
      <div className="grid w-full max-w-md grid-cols-1 gap-2 rounded-lg border border-line p-3 sm:grid-cols-2">
        <label className="block"><span className="mb-1 block text-xs text-fg-muted">Name</span><TextInput value={target.title} placeholder="Launch day" onChange={(e) => setTarget({ ...target, title: e.target.value })} /></label>
        <label className="block"><span className="mb-1 block text-xs text-fg-muted">Date and time</span><TextInput type="datetime-local" value={target.when} onChange={(e) => setTarget({ ...target, when: e.target.value })} className="font-mono [color-scheme:dark]" /></label>
      </div>
    </Stage>
  );

  // ---- Pomodoro ----
  const pLeft = cdLeft(pomo.cd, now);
  const setting = (patch: Partial<Pomodoro>) => { const p = { ...pomo, ...patch }; setPomo(pomo.cd.running ? p : { ...p, cd: cdNew(phaseMs(p, p.phase)) }); };
  const goPhase = (phase: Phase) => setPomo({ ...pomo, phase, cd: cdNew(phaseMs(pomo, phase)) });
  const pomodoro = (
    <Stage>
      <Segmented value={pomo.phase} onChange={goPhase} items={(['work', 'short', 'long'] as Phase[]).map((p) => ({ value: p, label: PHASE_LABEL[p] }))} />
      <div className={cn(BIG, pomo.phase !== 'work' && 'text-ok')}>{clock(pLeft, false, true)}</div>
      <div className="w-full max-w-md"><Bar value={pomo.cd.total ? 1 - pLeft / pomo.cd.total : 0} /></div>
      <div className="flex items-center gap-1.5" title={`${pomo.done} focus session${pomo.done === 1 ? '' : 's'} finished`}>
        {Array.from({ length: Math.max(1, pomo.every) }, (_, i) => <span key={i} className={cn('h-2.5 w-2.5 rounded-full border', i < pomo.done % Math.max(1, pomo.every) || (pomo.phase === 'long' && pomo.done > 0) ? 'border-accent bg-accent' : 'border-line-strong')} />)}
        <span className="ml-2 text-xs text-fg-muted">{pomo.done} finished</span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="md" variant="primary" className="min-w-24" onClick={() => { unlock(); setPomo({ ...pomo, cd: cdToggle(pomo.cd, Date.now()) }); }}><Icon name={pomo.cd.running ? 'Pause' : 'Play'} size={14} />{pomo.cd.running ? 'Pause' : pomo.cd.left === pomo.cd.total ? 'Start' : 'Resume'}</Button>
        <Button size="md" onClick={() => { const done = pomo.done + (pomo.phase === 'work' ? 1 : 0), phase = nextPhase(pomo.phase, done, pomo.every); setPomo({ ...pomo, done, phase, cd: cdNew(phaseMs(pomo, phase)) }); }}><Icon name="SkipForward" size={14} />Skip</Button>
        <Button size="md" variant="ghost" onClick={() => setPomo({ ...pomo, phase: 'work', done: 0, cd: cdNew(phaseMs(pomo, 'work')) })}><Icon name="RotateCcw" size={14} />Reset</Button>
      </div>
      <div className="w-full max-w-md rounded-lg border border-line p-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Num label="Focus" unit="min" min={1} max={180} value={pomo.work} onChange={(n) => setting({ work: n })} />
          <Num label="Short break" unit="min" min={1} max={60} value={pomo.short} onChange={(n) => setting({ short: n })} />
          <Num label="Long break" unit="min" min={1} max={120} value={pomo.long} onChange={(n) => setting({ long: n })} />
          <Num label="Long break after" unit="x" min={1} max={12} value={pomo.every} onChange={(n) => setting({ every: n })} />
        </div>
        <label className="mt-3 flex items-center justify-between gap-3 text-xs text-fg"><span>Start the next session automatically</span><Switch checked={pomo.auto} onChange={(v) => setPomo({ ...pomo, auto: v })} /></label>
      </div>
    </Stage>
  );

  // ---- World clock ----
  const allZones = useMemo(() => zoneList(), []);
  const localOff = -new Date(now).getTimezoneOffset() * 60000;
  const second = Math.floor(now / 1000) * 1000;
  const places = useMemo(() => zones.map((key) => ({ key, ...placeOf(key) })).filter((p) => { try { zoneOffset(p.zone, 0); return true; } catch { return false; } }), [zones]);
  const found = useMemo(() => searchPlaces(query, allZones, 10), [query, allZones]);
  const addPlace = (key: string) => { if (!zones.includes(key)) setZones([...zones, key]); setQuery(''); };
  const search = (
    <div className="relative w-72 max-w-full">
      <TextInput value={query} aria-label="Search for a city or time zone" placeholder="Add a city, country or zone (Mumbai, Japan, PST)" onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) addPlace(placeKey(found[0])); if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
      {query.trim() && (
        <div className="absolute left-0 right-0 top-8 z-20 max-h-72 overflow-auto rounded-lg border border-line bg-raised shadow-pop scroll-thin">
          {found.length ? found.map((p) => {
            const key = placeKey(p), have = zones.includes(key);
            let off = 0; try { off = zoneOffset(p.zone, second); } catch { /* unknown zone on this device */ }
            return (
              <button key={key} type="button" disabled={have} onClick={() => addPlace(key)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-hover disabled:opacity-50">
                <span className="min-w-0 flex-1 truncate"><span className="font-medium text-fg">{p.city}</span><span className="text-fg-subtle"> · {p.country}</span></span>
                <span className="shrink-0 font-mono text-2xs text-fg-muted">{new Date(second).toLocaleTimeString(undefined, { timeZone: p.zone, hour: '2-digit', minute: '2-digit', hour12: h12 })} · UTC{offsetText(off)}</span>
              </button>
            );
          }) : <div className="px-2.5 py-2 text-xs text-fg-subtle">No city or zone matches "{query.trim()}". Try a larger city nearby or a zone name such as Europe/Paris.</div>}
        </div>
      )}
    </div>
  );
  const clockList = (
    <div className="overflow-hidden rounded-lg border border-line">
      {places.map((p, idx) => {
        const z = p.zone, off = zoneOffset(z, second);
        const d = new Date(second), diff = (off - localOff) / 3600000;
        const time = d.toLocaleTimeString(undefined, { timeZone: z, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: h12 });
        const dayShift = Math.floor((second + off) / 86400000) - Math.floor((second + localOff) / 86400000);
        const hour = Math.floor((((second + off) % 86400000) + 86400000) % 86400000 / 3600000);
        return (
          <div key={p.key} className="group flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-raised/60">
            <Icon name={hour >= 6 && hour < 18 ? 'Sun' : 'Moon'} size={14} className="shrink-0 text-fg-subtle" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-fg">{p.label}{z === localZone() && <span className="ml-2 text-2xs font-normal text-accent">This device</span>}</div>
              <div className="truncate text-2xs text-fg-subtle">{z.replace(/_/g, ' ')} · UTC{offsetText(off)} · {diff === 0 ? 'same time' : `${Math.abs(diff)} h ${diff > 0 ? 'ahead' : 'behind'}`}</div>
            </div>
            <div className="text-right">
              <div className="font-mono text-2xl font-semibold tabular-nums text-fg">{time}</div>
              <div className="text-2xs text-fg-muted">{d.toLocaleDateString(undefined, { timeZone: z, weekday: 'short', day: 'numeric', month: 'short' })}{dayShift ? ` · ${dayShift > 0 ? 'tomorrow' : 'yesterday'}` : ''}</div>
            </div>
            <div className="flex opacity-0 focus-within:opacity-100 group-hover:opacity-100">
              <IconButton label="Move to the top" icon="ArrowUpToLine" size={13} disabled={idx === 0} onClick={() => setZones([p.key, ...zones.filter((x) => x !== p.key)])} />
              <IconButton label="Copy time" icon="Copy" size={13} onClick={() => copyText(`${time} ${p.label} (UTC${offsetText(off)})`)} />
              <IconButton label="Remove" icon="X" size={13} onClick={() => setZones(zones.filter((x) => x !== p.key))} />
            </div>
          </div>
        );
      })}
      {!places.length && <div className="p-6 text-center text-xs text-fg-subtle">No clocks. Search for a city or zone above.</div>}
    </div>
  );

  // Meeting planner: the first clock is "home"; its calendar day is laid out hour by hour against every other clock.
  const home = places[0];
  const planner = (() => {
    if (!home) return <div className="rounded-lg border border-line p-6 text-center text-xs text-fg-subtle">Add at least one city to plan a meeting.</div>;
    const homeNow = new Date(now + zoneOffset(home.zone, now));
    const today = `${homeNow.getUTCFullYear()}-${String(homeNow.getUTCMonth() + 1).padStart(2, '0')}-${String(homeNow.getUTCDate()).padStart(2, '0')}`;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(plan.date) ? plan.date : today;
    const [y, mo, d] = date.split('-').map(Number);
    const dayStart = zonedToInstant(y, mo, d, 0, 0, home.zone), homeOff = zoneOffset(home.zone, dayStart);
    const rows = places.map((p) => plannerRow(dayStart, homeOff, (ts) => zoneOffset(p.zone, ts), plan.start, plan.end, plan.weekend));
    const scores = plannerScores(rows), slots = plannerSlots(scores, 2), okSlots = slots.length ? [] : plannerSlots(scores, 1);
    const sel = pick !== null && pick >= 0 && pick < 24 ? pick : slots[0]?.[0] ?? okSlots[0]?.[0] ?? null;
    const hh = (h: number, m: number) => (h12 ? `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'a' : 'p'}` : `${String(h).padStart(2, '0')}${m ? `:${String(m).padStart(2, '0')}` : ''}`);
    const fmt = (ts: number, zone: string, withDay = true) => new Date(ts).toLocaleString(undefined, { timeZone: zone, ...(withDay ? { weekday: 'short', day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit', hour12: h12 });
    const summary = sel === null ? '' : places.map((p) => `${p.label}: ${fmt(dayStart + sel * 3600000, p.zone)} to ${fmt(dayStart + sel * 3600000 + plan.minutes * 60000, p.zone, false)} (UTC${offsetText(zoneOffset(p.zone, dayStart + sel * 3600000))})`).join('\n');
    const nowCol = now >= dayStart && now < dayStart + 86400000 ? Math.floor((now - dayStart) / 3600000) : -1;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line p-3">
          <label className="block"><span className="mb-1 block text-xs text-fg-muted">Date in {home.label}</span><TextInput type="date" value={date} onChange={(e) => { setPlan({ ...plan, date: e.target.value }); setPick(null); }} className="font-mono [color-scheme:dark]" /></label>
          <Num label="Working day starts" unit="h" min={0} max={23} value={plan.start} onChange={(n) => setPlan({ ...plan, start: Math.round(n) })} className="w-32" />
          <Num label="and ends" unit="h" min={1} max={24} value={plan.end} onChange={(n) => setPlan({ ...plan, end: Math.round(n) })} className="w-24" />
          <label className="block w-28"><span className="mb-1 block text-xs text-fg-muted">Length</span><Select value={String(plan.minutes)} onChange={(v) => setPlan({ ...plan, minutes: Number(v) })} choices={[15, 30, 45, 60, 90, 120].map((m) => ({ value: String(m), label: `${m} min` }))} /></label>
          <label className="flex h-7 items-center gap-2 text-xs text-fg-muted">Skip weekends<Switch checked={plan.weekend} onChange={(v) => setPlan({ ...plan, weekend: v })} /></label>
        </div>
        <div className="overflow-x-auto rounded-lg border border-line scroll-thin">
          <div className="min-w-[720px]">
            {places.map((p, r) => (
              <div key={p.key} className="flex items-stretch border-b border-line last:border-b-0">
                <div className="w-36 shrink-0 border-r border-line px-2 py-1.5">
                  <div className="truncate text-xs font-medium text-fg">{p.label}{r === 0 && <span className="ml-1 text-2xs font-normal text-accent">home</span>}</div>
                  <div className="truncate text-2xs text-fg-subtle">UTC{offsetText(zoneOffset(p.zone, dayStart + 12 * 3600000))}</div>
                </div>
                <div className="grid flex-1 grid-cols-[repeat(24,minmax(0,1fr))]">
                  {rows[r].map((c, i) => (
                    <button key={i} type="button" onClick={() => setPick(i)} title={`${fmt(c.ts, p.zone)} in ${p.label}`}
                      className={cn('relative flex h-10 flex-col items-center justify-center border-r border-line/60 font-mono text-2xs tabular-nums last:border-r-0',
                        c.kind === 'work' ? 'bg-ok/15 text-fg' : c.kind === 'edge' ? 'bg-warn/10 text-fg-muted' : 'bg-canvas text-fg-subtle',
                        sel === i && 'z-10 ring-2 ring-inset ring-accent', i === nowCol && 'underline decoration-accent decoration-2 underline-offset-2')}>
                      {hh(c.hour, c.minute)}
                      {c.dayShift !== 0 && (c.hour === 0 || i === 0) && <span className="absolute top-0 text-[8px] leading-3 text-fg-subtle">{c.dayShift > 0 ? '+1 day' : '-1 day'}</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex items-stretch bg-raised/40">
              <div className="w-36 shrink-0 border-r border-line px-2 py-1 text-2xs text-fg-subtle">Everyone</div>
              <div className="grid flex-1 grid-cols-[repeat(24,minmax(0,1fr))]">
                {scores.map((sc, i) => <div key={i} className={cn('h-2.5 border-r border-line/60 last:border-r-0', sc === 2 ? 'bg-ok' : sc === 1 ? 'bg-warn/60' : '')} title={sc === 2 ? 'Working hours for everyone' : sc === 1 ? 'Nobody is asleep, but outside working hours for some' : 'Night for at least one place'} />)}
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-fg-subtle">
          <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-ok/40" />working hours</span><span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-warn/40" />awake, outside working hours</span><span><span className="mr-1 inline-block h-2 w-2 rounded-sm border border-line bg-canvas" />night (22:00 to 07:00)</span>
          <span className="ml-auto">Columns are hours of the day in {home.label}. Move another city to the top to plan from there.</span>
        </div>
        <div className="rounded-lg border border-line p-3">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="eyebrow mr-1">{slots.length ? 'Hours that suit everyone' : okSlots.length ? 'No shared working hours. Nobody is asleep at' : 'No hour avoids the night for everyone'}</span>
            {(slots.length ? slots : okSlots).map(([i, n]) => <Button key={i} variant={sel !== null && sel >= i && sel < i + n ? 'outline' : 'soft'} onClick={() => setPick(i)}>{hh(rows[0][i].hour, rows[0][i].minute)} to {hh((rows[0][i].hour + n) % 24, rows[0][i].minute)}</Button>)}
          </div>
          {sel !== null && <>
            <div className="mb-1 flex items-center justify-between"><span className="text-xs font-medium text-fg">Selected time</span><IconButton label="Copy the meeting time in every zone" icon="Copy" size={13} onClick={() => copyText(summary)} /></div>
            <pre className="whitespace-pre-wrap font-mono text-xs leading-5 text-fg-muted">{summary}</pre>
          </>}
        </div>
      </div>
    );
  })();
  const world = (
    <div className="mx-auto w-full max-w-4xl p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented value={worldTab} onChange={setWorldTab} items={[{ value: 'clocks', label: 'Clocks' }, { value: 'planner', label: 'Meeting planner' }]} />
        {search}
        <label className="ml-auto flex items-center gap-2 text-xs text-fg-muted">12-hour clock<Switch checked={h12} onChange={setH12} /></label>
      </div>
      {worldTab === 'clocks' ? clockList : planner}
    </div>
  );

  // ---- Metronome ----
  const tap = () => { const t = performance.now(); taps.current = [...taps.current.filter((x) => t - x < 3000), t]; const v = tapTempo(taps.current); if (v) setBpm(Math.max(20, Math.min(300, v))); };
  const metronome = (
    <Stage>
      <div className="text-center">
        <div className={BIG}>{bpm}</div>
        <div className="eyebrow mt-2">beats per minute · {tempoName(bpm)}</div>
      </div>
      <div className="flex items-center gap-2">
        {Array.from({ length: beats }, (_, i) => <span key={i} className={cn('h-4 w-4 rounded-full border transition-colors duration-75', beat === i ? (i === 0 && accent ? 'border-accent bg-accent' : 'border-fg bg-fg') : 'border-line-strong')} />)}
      </div>
      <div className="flex w-full max-w-md items-center gap-2">
        <Button onClick={() => setBpm(Math.max(20, bpm - 1))} aria-label="Slower by one">-1</Button>
        <input type="range" min={20} max={300} value={bpm} aria-label="Tempo" onChange={(e) => setBpm(Number(e.target.value))} className="h-7 flex-1 accent-[rgb(var(--accent))]" />
        <Button onClick={() => setBpm(Math.min(300, bpm + 1))} aria-label="Faster by one">+1</Button>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="md" variant="primary" className="min-w-24" onClick={() => setTicking(!ticking)}><Icon name={ticking ? 'Square' : 'Play'} size={14} />{ticking ? 'Stop' : 'Start'}</Button>
        <Button size="md" onClick={tap}><Icon name="Hand" size={14} />Tap tempo</Button>
      </div>
      <div className="grid w-full max-w-md grid-cols-2 items-end gap-3 rounded-lg border border-line p-3">
        <Num label="Beats in a bar" min={1} max={12} value={beats} onChange={(n) => setBeats(Math.max(1, Math.min(12, Math.round(n))))} />
        <label className="flex h-7 items-center justify-between gap-3 text-xs text-fg"><span>Accent the first beat</span><Switch checked={accent} onChange={setAccent} /></label>
        <div className="col-span-2 flex flex-wrap gap-1.5">{[60, 72, 90, 100, 120, 140, 160, 180].map((b) => <Button key={b} variant={bpm === b ? 'outline' : 'soft'} onClick={() => setBpm(b)}>{b}</Button>)}</div>
      </div>
    </Stage>
  );

  const running: Partial<Record<View, boolean>> = { stopwatch: sw.running, timer: timer.running, pomodoro: pomo.cd.running, metronome: ticking };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title="" right={<><label className="mr-3 flex items-center gap-2 text-2xs text-fg-muted" title="Show a system notification when a timer, pomodoro phase or countdown ends, even when this tab is in the background">Notify<Switch checked={notifyOn && perm === 'granted'} onChange={async (v) => {
        if (!v) { setNotifyOn(false); return; }
        const state = await askNotify(); setPerm(state); setNotifyOn(true);
        if (state === 'granted') announce('Notifications are on', 'You will be told here when a timer ends.', true);
      }} /></label><label className="flex items-center gap-2 text-2xs text-fg-muted" title="Play a sound when a timer ends">Sound<Switch checked={sound} onChange={(v) => { setSound(v); if (v) { try { audio(); beep(880, 0.1, 0.2); } catch { /* no audio */ } } }} /></label></>}>
        <Segmented value={view} onChange={setView} items={VIEWS.map((v) => ({ value: v.value, label: `${v.label}${running[v.value] && v.value !== view ? ' •' : ''}` }))} />
      </PaneHead>
      {notifyOn && perm !== 'granted' && notifyHelp(perm) && <div className="shrink-0 border-b border-line bg-warn/10 px-3 py-1.5 text-2xs text-fg-muted">{notifyHelp(perm)}</div>}
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {view === 'stopwatch' ? stopwatch : view === 'timer' ? timerPane : view === 'countdown' ? countdown : view === 'pomodoro' ? pomodoro : view === 'world' ? world : metronome}
      </div>
    </div>
  );
}
