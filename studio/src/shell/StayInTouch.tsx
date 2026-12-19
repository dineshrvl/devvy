/**
 * Settings: anonymous usage counts (opt-in, platform/usage.ts), "Get new-tool updates by email" and the
 * Discord. Loaded only when Settings opens. Nothing here sends anything until the user acts.
 */
import { useEffect, useRef, useState } from 'react';
import { Button, Icon, Switch, TextInput } from '~/components/ui';
import { USAGE_EXPLANATION } from '~/core/usageCounts';
import { inHost, openExternal, request } from '~/platform/host';
import { appSource, DISCORD_URL, FORMS_HERE, postForm } from '~/platform/forms';
import { setUsageCounts, USAGE_HERE, usageStatus, type UsageStatus } from '~/platform/usage';

export const UPDATES_CONSENT = 'We email you when new tools arrive, about once a month. Your address is used for nothing else, and every email has a one-click unsubscribe link.';

export function UsageCountsSection() {
  const [st, setSt] = useState<UsageStatus | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => { void usageStatus().then(setSt).catch(() => undefined); }, []);
  const blocked = !!st && (st.telemetryOff || !!st.privacySignal);
  const hint = !st ? '' : st.telemetryOff ? 'Off: VS Code telemetry is off, so nothing is sent whatever this says.'
    : st.privacySignal ? 'Off: your browser asks sites not to track (Do Not Track or GPC), so nothing is sent.'
      : st.enabled ? 'On. Once a day: which built-in tools you used and how many times. Nothing else.' : 'Off. Nothing is counted or sent.';
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0"><div className="text-xs font-medium text-fg">Share anonymous usage counts</div><div className="text-2xs text-fg-subtle">{hint}</div></div>
        <Switch checked={!!st?.setting} onChange={(v) => { void setUsageCounts(v).then(setSt).catch(() => undefined); }} />
      </div>
      <button type="button" className="mt-1 text-2xs font-medium text-accent hover:underline"
        onClick={() => { if (inHost()) void request('usage', { op: 'show' }).catch(() => undefined); else { setShow(!show); void usageStatus().then(setSt).catch(() => undefined); } }}>
        {show ? 'Hide what is sent' : 'Show what is sent'}
      </button>
      {show && st && (
        <div className="mt-2 space-y-2 rounded-lg border border-line bg-raised/40 p-3 text-2xs leading-4 text-fg-muted">
          {USAGE_EXPLANATION.map((p) => <p key={p}>{p}</p>)}
          <p>Sent to <span className="font-mono">{st.url}</span> at most once a day, for the days that have ended (UTC).</p>
          <div className="font-medium text-fg">The next message, exactly as it would be sent</div>
          <pre className="max-h-48 overflow-auto rounded bg-canvas p-2 font-mono text-2xs text-fg scroll-thin">{st.pending ? JSON.stringify(st.pending, null, 2) : blocked || !st.enabled ? '(nothing: counts are off)' : '(nothing to send yet)'}</pre>
          <div className="font-medium text-fg">Today so far (sent after the day ends)</div>
          <pre className="max-h-32 overflow-auto rounded bg-canvas p-2 font-mono text-2xs text-fg scroll-thin">{JSON.stringify(st.today, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}

/** "Get new-tool updates by email": the address goes to the licence server only when Subscribe is pressed. */
export function UpdatesBox({ compact = false }: { compact?: boolean }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const opened = useRef(Date.now());
  const submit = async () => {
    setState('sending'); setError('');
    try {
      await postForm('updates/subscribe', { email: email.trim(), source: appSource(), elapsed_ms: Date.now() - opened.current });
      setState('sent');
    } catch (e) { setState('error'); setError((e as Error).message); }
  };
  if (state === 'sent') {
    return <p className="flex items-center gap-1.5 text-xs text-fg-muted" role="status"><Icon name="CircleCheck" size={14} className="text-ok" />Thanks. We'll email {email.trim()} when new tools arrive.</p>;
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (email.trim() && state !== 'sending') void submit(); }}>
      {!compact && <div className="text-xs font-medium text-fg">Get new-tool updates by email</div>}
      <div className="mt-1.5 flex gap-1.5">
        <TextInput type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Your email" maxLength={200} className="min-w-0 flex-1" />
        <Button type="submit" variant="primary" disabled={!email.trim() || state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Subscribe'}</Button>
      </div>
      <p className="mt-1 text-2xs leading-4 text-fg-subtle">{UPDATES_CONSENT} Nothing is sent until you press Subscribe.</p>
      {state === 'error' && <p className="mt-1 text-2xs text-danger" role="alert">{error}</p>}
    </form>
  );
}

export function DiscordLink() {
  return (
    <button type="button" onClick={() => void openExternal(DISCORD_URL)} className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline">
      <Icon name="MessageCircle" size={13} />Join the Devvy Discord
    </button>
  );
}

/** Settings' "Privacy and updates" section. */
export default function StayInTouch() {
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <div className="eyebrow">{USAGE_HERE || FORMS_HERE ? 'Privacy and updates' : 'Community'}</div>
      {/* The open-source line has no usage counter and no mailing list (platform/publicServers.ts). */}
      {USAGE_HERE && <UsageCountsSection />}
      {FORMS_HERE && <UpdatesBox />}
      <DiscordLink />
    </div>
  );
}
