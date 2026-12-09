/**
 * Speech to text settings shared by Auto captions and Auto clips: the speech engine and the model, each
 * downloaded once with the user's go-ahead (sizes shown, progress, Cancel), and the language.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, Select } from '~/components/ui';
import { api } from '~/platform/api';
import { cn, formatBytes } from '~/lib/util';
import { LANGUAGE_CHOICES, MODELS, type ModelId } from './_captions';
import { installAddon, ready, removeAddon, speechState, type Addon, type SpeechState } from './_speech';

export function useSpeechState() {
  const [state, setState] = useState<SpeechState | null>(null);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const refresh = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    try {
      const s = await speechState(api);
      if (!alive.current) return;
      setState(s); setError('');
      const busy = [s.engine, ...Object.values(s.models)].some((a) => a?.state === 'downloading');
      if (busy) timer.current = setTimeout(() => { void refresh(); }, 600);
    } catch (e) {
      if (!alive.current) return;
      setState(null);
      const msg = (e as Error).message;
      setError(/^(404\b|Not Found)/.test(msg) ? 'The Devvy engine that is running is older than this app and has no speech-to-text engine. Restart the engine to update it.'
        : /Backend not connected/.test(msg) ? 'Speech to text runs in the Devvy engine on this computer, which is not running. The desktop app and the VS Code extension start it.' : msg);
    }
  }, []);
  useEffect(() => { alive.current = true; void refresh(); return () => { alive.current = false; if (timer.current) clearTimeout(timer.current); }; }, [refresh]);
  return { state, error, refresh };
}

function Download({ a, label, onChange }: { a: Addon | null; label: string; onChange: () => void }) {
  const [err, setErr] = useState('');
  if (!a) return null;
  const act = (p: Promise<unknown>) => { setErr(''); p.then(onChange).catch((e) => setErr((e as Error).message)); };
  if (a.state === 'downloading') {
    const pct = a.total ? Math.floor((a.done / a.total) * 100) : 0;
    return (
      <div className="space-y-1" role="status" aria-live="polite">
        <div className="flex items-center gap-2 text-2xs text-fg-muted">
          <Icon name="LoaderCircle" size={12} className="animate-spin text-accent" />
          <span className="min-w-0 flex-1 truncate">Downloading {label}: {formatBytes(a.done)} of {formatBytes(a.total)}</span>
          <Button variant="ghost" className="h-6 px-2" onClick={() => act(removeAddon(api, a.name))}>Cancel</Button>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={`Downloading ${label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
      </div>
    );
  }
  if (ready(a)) return null;
  if (a.state === 'unavailable') return <div className="text-2xs text-warn">{a.error || `${a.title} is not available for this computer.`}</div>;
  return (
    <div className="space-y-1">
      <Button className="w-full" onClick={() => act(installAddon(api, a.name))}>
        <Icon name="Download" size={13} />Download {label}{a.size ? ` (${formatBytes(a.size)})` : ''}
      </Button>
      {(a.state === 'failed' || err) && <div className="text-2xs text-danger">{err || a.error}</div>}
    </div>
  );
}

export function SpeechSetup({ model, onModel, language, onLanguage, speech }: {
  model: ModelId; onModel: (m: ModelId) => void; language: string; onLanguage: (l: string) => void;
  speech: ReturnType<typeof useSpeechState>;
}) {
  const { state, error, refresh } = speech;
  const engine = state?.engine ?? null;
  return (
    <div className="space-y-2.5">
      <div>
        <div className="mb-1 flex items-center justify-between text-xs text-fg-muted">
          <span>Speech engine</span>
          {ready(engine) && <span className="flex items-center gap-1 text-2xs text-fg-subtle"><Icon name="Check" size={12} className="text-accent" />whisper.cpp, on this computer</span>}
        </div>
        {error ? <div className="rounded-md border border-warn/30 bg-warn/[0.07] p-2 text-2xs text-fg-muted">{error}
          <button type="button" className="ml-1 underline" onClick={() => void refresh()}>Try again</button></div>
          : !state ? <div className="text-2xs text-fg-subtle">Checking the engine...</div>
          : !ready(engine) && <div className="space-y-1.5">
              <div className="text-2xs text-fg-subtle">whisper.cpp (MIT licence) turns speech into text on this computer; nothing is uploaded. It is downloaded once and kept.</div>
              <Download a={engine} label="the speech engine" onChange={refresh} />
            </div>}
      </div>
      <div>
        <div className="mb-1 text-xs text-fg-muted">Model</div>
        <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Model">
          {MODELS.map((m) => {
            const a = state?.models[m.id];
            return (
              <button key={m.id} type="button" role="radio" aria-checked={model === m.id} onClick={() => onModel(m.id)} title={m.about}
                className={cn('rounded-md border px-1.5 py-1 text-left transition-colors', model === m.id ? 'border-accent/70 bg-accent/10' : 'border-line bg-raised/60 hover:bg-raised')}>
                <div className="flex items-center justify-between text-xs text-fg">{m.name}{ready(a) && <Icon name="HardDriveDownload" size={11} className="text-accent" aria-label="downloaded" />}</div>
                <div className="font-mono text-2xs text-fg-subtle">{a?.size ? formatBytes(a.size) : `${m.mb} MB`}</div>
              </button>
            );
          })}
        </div>
        <div className="mt-1 text-2xs text-fg-subtle">{MODELS.find((m) => m.id === model)?.about}
          {ready(state?.models[model] ?? null) && <button type="button" className="ml-1 underline hover:text-fg" onClick={() => { void removeAddon(api, state!.models[model]!.name).then(refresh, refresh); }}>Delete this model</button>}
        </div>
        {state && <div className="mt-1.5"><Download a={state.models[model]} label={`the ${MODELS.find((m) => m.id === model)?.name} model`} onChange={refresh} /></div>}
      </div>
      <div>
        <div className="mb-1 text-xs text-fg-muted">Language</div>
        <Select value={language} onChange={onLanguage} choices={LANGUAGE_CHOICES} />
      </div>
    </div>
  );
}

export const speechReady = (s: SpeechState | null, model: ModelId) => !!s && ready(s.engine) && ready(s.models[model]);
