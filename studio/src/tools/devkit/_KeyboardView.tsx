import { useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { seedOver } from '~/state/screenSeed';
import { Badge, Button, Icon, IconButton, Kbd, Switch } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText, downloadText, toCsv } from '~/lib/util';
import { jsCondition, keyInfo, keyLabel, LOCATIONS, shortcutLabel, type KeyInfo } from './_keys';

interface Entry extends KeyInfo { id: number; at: number }
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function Cell({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <button type="button" onClick={() => copyText(value)} title="Click to copy"
      className="group min-w-0 rounded-lg border border-line bg-raised/50 p-3 text-left transition-colors hover:border-line-strong">
      <div className="flex items-center justify-between"><span className="eyebrow">{label}</span><Icon name="Copy" size={12} className="text-fg-subtle opacity-0 group-hover:opacity-100" /></div>
      <div className="mt-1 truncate font-mono text-lg font-semibold text-fg">{value === ' ' ? '" "' : value || '(empty)'}</div>
      {hint && <div className="mt-0.5 truncate text-2xs text-fg-subtle">{hint}</div>}
    </button>
  );
}
function Mod({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <span className={cn('inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors', on ? 'border-accent/50 bg-accent/15 text-accent' : 'border-line bg-raised text-fg-subtle')}>{children}</span>;
}

export default function KeyboardView({ tabId }: ToolViewProps) {
  // Only the two settings are saved; the keys pressed belong to the moment.
  const [seed] = useState(() => seedOver({ showUp: false, showRepeat: false }, screenStart(tabId)));
  const [last, setLast] = useState<Entry | null>(null);
  const [history, setHistory] = useState<Entry[]>([]);
  const [down, setDown] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [showUp, setShowUp] = useState(seed.showUp);
  const [showRepeat, setShowRepeat] = useState(seed.showRepeat);
  useScreenState(tabId, { showUp, showRepeat });
  const area = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const opts = useRef({ showUp, showRepeat }); opts.current = { showUp, showRepeat };

  useEffect(() => { area.current?.focus(); }, []);

  const onKey = (e: React.KeyboardEvent) => {
    // While the capture area has focus every key is kept here, so Tab, Space and shortcuts can be inspected.
    e.preventDefault(); e.stopPropagation();
    const k = keyInfo(e.nativeEvent);
    setDown((d) => (k.type === 'keydown' ? (d.includes(k.code) ? d : [...d, k.code]) : d.filter((c) => c !== k.code)));
    if (k.type === 'keyup' && k.key === 'Meta') setDown([]); // macOS does not send keyup for keys held with Command
    if (k.type === 'keyup' && !opts.current.showUp) return;
    const entry: Entry = { ...k, id: ++seq.current, at: performance.now() };
    if (k.type === 'keydown') setLast(entry);
    if (k.repeat && !opts.current.showRepeat) return;
    setHistory((h) => [entry, ...h].slice(0, 200));
  };
  const clear = () => { setHistory([]); setLast(null); setDown([]); area.current?.focus(); };
  const exportCsv = () => downloadText(toCsv(['#', 'event', 'key', 'code', 'keyCode', 'location', 'ctrl', 'shift', 'alt', 'meta', 'repeat'],
    [...history].reverse().map((h) => [h.id, h.type, h.key, h.code, h.keyCode, LOCATIONS[h.location] ?? h.location, String(h.ctrl), String(h.shift), String(h.alt), String(h.meta), String(h.repeat)])), 'key-events.csv', 'text/csv');

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title="Key">{focused ? <Badge tone="accent">Listening</Badge> : <Badge tone="warn">Click the panel to listen</Badge>}</PaneHead>
        <div ref={area} tabIndex={0} role="application" aria-label="Key capture area. Press any key." onKeyDown={onKey} onKeyUp={onKey}
          onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setDown([]); }}
          className={cn('min-h-0 flex-1 overflow-auto p-4 outline-none scroll-thin', focused ? 'bg-accent/[0.03]' : 'cursor-pointer')}>
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            <div className={cn('flex min-h-[150px] flex-col items-center justify-center rounded-xl border p-6 text-center transition-colors', focused ? 'border-accent/40 bg-accent/[0.07]' : 'border-dashed border-line-strong')}>
              {last ? (<>
                <div className="font-mono text-6xl font-semibold tracking-tight text-fg">{keyLabel(last.key)}</div>
                <div className="mt-3 text-sm text-fg-muted">{shortcutLabel(last, isMac)}</div>
              </>) : (<>
                <Icon name="Keyboard" size={30} strokeWidth={1.4} className="text-fg-subtle" />
                <div className="mt-2 text-[13px] font-medium text-fg-muted">{focused ? 'Press any key' : 'Click here, then press any key'}</div>
                <div className="mt-1 text-xs text-fg-subtle">Keys are kept inside this panel while it is listening. Click anywhere else to release the keyboard.</div>
              </>)}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Mod on={down.some((c) => c.startsWith('Control'))}>{isMac ? '⌃ Control' : 'Ctrl'}</Mod>
              <Mod on={down.some((c) => c.startsWith('Shift'))}>⇧ Shift</Mod>
              <Mod on={down.some((c) => c.startsWith('Alt'))}>{isMac ? '⌥ Option' : 'Alt'}</Mod>
              <Mod on={down.some((c) => c.startsWith('Meta') || c.startsWith('OS'))}>{isMac ? '⌘ Command' : 'Win / Meta'}</Mod>
              <span className="ml-auto flex flex-wrap items-center gap-1 text-xs text-fg-subtle">{down.length > 0 ? <>Held: {down.map((c) => <Kbd key={c}>{c}</Kbd>)}</> : 'No keys held'}</span>
            </div>

            {last && (<>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Cell label="event.key" value={last.key} hint="The character or key name" />
                <Cell label="event.code" value={last.code} hint="The physical key, any layout" />
                <Cell label="event.keyCode" value={String(last.keyCode)} hint="Deprecated number" />
                <Cell label="event.location" value={`${last.location} ${LOCATIONS[last.location] ?? ''}`.trim()} hint="Left, right or numpad" />
              </div>
              <div className="overflow-hidden rounded-lg border border-line">
                {[['Match by character', jsCondition(last, 'key')], ['Match by physical key', jsCondition(last, 'code')],
                  ['Listener', `document.addEventListener('keydown', (e) => {\n  if (${jsCondition(last, 'key')}) {\n    e.preventDefault();\n    // your action\n  }\n});`]].map(([label, value], i) => (
                  <div key={label} className={cn('group flex items-start gap-3 px-3 py-2', i > 0 && 'border-t border-line')}>
                    <div className="w-40 shrink-0 text-xs text-fg-muted">{label}</div>
                    <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-xs text-fg">{value}</pre>
                    <IconButton label={`Copy: ${label.toLowerCase()}`} icon="Copy" size={13} className="-my-1 h-6 w-6" onClick={(e) => { e.stopPropagation(); copyText(value); area.current?.focus(); }} />
                  </div>
                ))}
              </div>
            </>)}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 w-full shrink-0 flex-col border-t border-line lg:h-full lg:w-[400px] lg:border-l lg:border-t-0" style={{ maxHeight: '100%' }}>
        <PaneHead title="History" right={<>
          <IconButton label="Download as CSV" icon="Download" disabled={!history.length} onClick={exportCsv} />
          <IconButton label="Clear" icon="Trash2" disabled={!history.length && !last} onClick={clear} />
        </>}>
          <span className="font-mono text-2xs text-fg-subtle">{history.length} event{history.length === 1 ? '' : 's'}</span>
        </PaneHead>
        <div className="flex shrink-0 items-center gap-4 border-b border-line px-3 py-1.5 text-xs text-fg-muted">
          <label className="flex cursor-pointer items-center gap-1.5"><Switch checked={showUp} onChange={setShowUp} />Key releases</label>
          <label className="flex cursor-pointer items-center gap-1.5"><Switch checked={showRepeat} onChange={setShowRepeat} />Auto-repeat</label>
        </div>
        <div className="min-h-[120px] flex-1 overflow-auto scroll-thin">
          {!history.length ? <div className="p-6 text-center text-xs text-fg-subtle">Key presses are listed here, newest first.</div> : (
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead><tr>{['', 'key', 'code', 'keyCode', 'Modifiers'].map((c) => <th key={c} className="sticky top-0 border-b border-line bg-raised px-2.5 py-1.5 text-left text-2xs font-medium uppercase tracking-wider text-fg-muted">{c}</th>)}</tr></thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-raised/60">
                    <td className="border-b border-line px-2.5 py-1 text-fg-subtle" title={h.type}><Icon name={h.type === 'keyup' ? 'ArrowUp' : h.repeat ? 'Repeat' : 'ArrowDown'} size={11} /></td>
                    <td className="border-b border-line px-2.5 py-1 font-mono text-fg">{h.key === ' ' ? 'Space' : h.key}</td>
                    <td className="border-b border-line px-2.5 py-1 font-mono text-fg-muted">{h.code}</td>
                    <td className="border-b border-line px-2.5 py-1 font-mono tabular-nums text-fg-muted">{h.keyCode}</td>
                    <td className="border-b border-line px-2.5 py-1 font-mono text-2xs text-fg-muted">{[h.ctrl && 'Ctrl', h.shift && 'Shift', h.alt && 'Alt', h.meta && 'Meta'].filter(Boolean).join('+')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="shrink-0 border-t border-line p-2"><Button className="w-full" variant="ghost" onClick={() => area.current?.focus()}><Icon name="Keyboard" size={13} />Listen again</Button></div>
      </div>
    </div>
  );
}
