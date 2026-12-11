import { useEffect, useMemo, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState, SCREEN_SECRET_KEY } from '~/state/screenState';
import { oneOf, seedObj, seedOver } from '~/state/screenSeed';
import { Badge, Button, Icon, IconButton, Select, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { cn, copyText, download } from '~/lib/util';
import { checkCode, cleanSecret, DEFAULT_TOTP, groupCode, newSecret, parseUri, secretError, totpAt, totpUri, type TotpConfig } from './_totp';

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="block min-w-0"><div className="mb-1 text-xs text-fg-muted">{label}</div>{children}{hint && <div className="mt-1 text-2xs text-fg-subtle">{hint}</div>}</label>;
}
function Row({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="group flex items-start gap-3 border-t border-line px-3 py-2 first:border-t-0">
      <div className="w-32 shrink-0 text-xs text-fg-muted">{label}</div>
      <div className={cn('min-w-0 flex-1 break-all text-xs text-fg', mono && 'font-mono')}>{value}</div>
      <IconButton label={`Copy ${label.toLowerCase()}`} icon="Copy" size={13} className="-my-1 h-6 w-6" onClick={() => copyText(value)} />
    </div>
  );
}

const ALGORITHMS = ['SHA1', 'SHA256', 'SHA512'] as const;
/** The settings a saved item (or the tab this one is a copy of) holds. The secret only comes back in a copy of a tab. */
function startConfig(tabId: string): TotpConfig {
  const start = screenStart(tabId);
  const secret = seedObj(start?.[SCREEN_SECRET_KEY]).secret;
  const cfg = seedOver({ ...DEFAULT_TOTP, secret: '' }, start, { algorithm: oneOf(ALGORITHMS), digits: (v) => v === 6 || v === 7 || v === 8, period: (v) => Number.isInteger(v) && (v as number) > 0 });
  return { ...cfg, secret: typeof secret === 'string' && secret ? secret : newSecret() };
}

export default function TotpView({ tabId }: ToolViewProps) {
  // The secret is kept in memory only. It is never written to storage, and saving the tab leaves it out.
  const [cfg, setCfg] = useState<TotpConfig>(() => startConfig(tabId));
  const { secret, ...settings } = cfg;
  useScreenState(tabId, { ...settings, [SCREEN_SECRET_KEY]: { secret } });
  const [now, setNow] = useState(() => Date.now());
  const [qr, setQr] = useState('');
  const [check, setCheck] = useState('');
  const [uriIn, setUriIn] = useState('');
  const [uriErr, setUriErr] = useState('');
  const [show, setShow] = useState(true);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);

  const err = secretError(cfg.secret);
  const state = useMemo(() => {
    if (err) return null;
    try { return { ...totpAt(cfg, now), uri: totpUri(cfg) }; } catch (e) { return { error: (e as Error).message } as any; }
  }, [cfg, err, Math.floor(now / 1000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const uri: string = state?.uri ?? '';

  useEffect(() => {
    let live = true;
    if (!uri) { setQr(''); return; }
    import('qrcode').then((Q) => Q.toDataURL(uri, { margin: 2, width: 440, errorCorrectionLevel: 'M' })).then((d) => { if (live) setQr(d); }).catch(() => { if (live) setQr(''); });
    return () => { live = false; };
  }, [uri]);

  const set = (patch: Partial<TotpConfig>) => setCfg((c) => ({ ...c, ...patch }));
  const verdict = useMemo(() => {
    const t = check.replace(/\s+/g, '');
    if (!t || err) return null;
    if (!/^\d+$/.test(t) || t.length !== cfg.digits) return { ok: false, text: `A code has ${cfg.digits} digits.` };
    const d = checkCode(cfg, t, now);
    return d === null ? { ok: false, text: 'Not valid right now.' } : { ok: true, text: d === 0 ? 'Valid: this is the current code.' : d < 0 ? 'Valid: this is the previous code (still inside the usual tolerance).' : 'Valid: this is the next code.' };
  }, [check, cfg, err, Math.floor(now / 1000)]); // eslint-disable-line react-hooks/exhaustive-deps

  const importUri = () => {
    try { setCfg(parseUri(uriIn)); setUriIn(''); setUriErr(''); } catch (e) { setUriErr((e as Error).message); }
  };
  const remaining = state?.remaining ?? cfg.period, frac = remaining / cfg.period, low = remaining <= 5;
  const R = 52, C = 2 * Math.PI * R;

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="flex min-h-0 w-full shrink-0 flex-col border-b border-line lg:w-[380px] lg:border-b-0 lg:border-r">
        <PaneHead title="Account" right={<Button variant="ghost" onClick={() => set({ secret: newSecret() })}><Icon name="RefreshCw" size={13} />New secret</Button>} />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <Field label="Secret (Base32)" hint={err ?? 'Kept in memory only. It is gone when this tab closes.'}>
            <div className="flex gap-1.5">
              <TextInput type={show ? 'text' : 'password'} value={cfg.secret} onChange={(e) => set({ secret: e.target.value })} onBlur={() => set({ secret: cleanSecret(cfg.secret) })}
                className={cn('font-mono', err && '!border-danger/60')} placeholder="JBSWY3DPEHPK3PXP" autoComplete="off" />
              <IconButton label={show ? 'Hide secret' : 'Show secret'} icon={show ? 'EyeOff' : 'Eye'} onClick={() => setShow(!show)} />
              <IconButton label="Copy secret" icon="Copy" disabled={!!err} onClick={() => copyText(cleanSecret(cfg.secret))} />
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Issuer (service name)"><TextInput value={cfg.issuer} onChange={(e) => set({ issuer: e.target.value })} placeholder="Example Inc" /></Field>
            <Field label="Account"><TextInput value={cfg.account} onChange={(e) => set({ account: e.target.value })} placeholder="you@example.com" /></Field>
            <Field label="Digits"><Select value={String(cfg.digits)} onChange={(v) => set({ digits: Number(v) })} choices={[{ value: '6', label: '6 (standard)' }, { value: '7', label: '7' }, { value: '8', label: '8' }]} /></Field>
            <Field label="Period"><Select value={String(cfg.period)} onChange={(v) => set({ period: Number(v) })} choices={[{ value: '30', label: '30 seconds (standard)' }, { value: '60', label: '60 seconds' }, { value: '15', label: '15 seconds' }]} /></Field>
            <Field label="Algorithm" hint="Many authenticator apps only support SHA-1."><Select value={cfg.algorithm} onChange={(v) => set({ algorithm: v as TotpConfig['algorithm'] })} choices={[{ value: 'SHA1', label: 'SHA-1 (standard)' }, { value: 'SHA256', label: 'SHA-256' }, { value: 'SHA512', label: 'SHA-512' }]} /></Field>
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="eyebrow mb-2">Load from an otpauth:// address</div>
            <div className="flex gap-1.5">
              <TextInput value={uriIn} onChange={(e) => { setUriIn(e.target.value); setUriErr(''); }} onKeyDown={(e) => e.key === 'Enter' && importUri()} placeholder="otpauth://totp/Example:you?secret=..." className="font-mono" />
              <Button onClick={importUri} disabled={!uriIn.trim()}>Load</Button>
            </div>
            {uriErr && <div className="mt-1.5 text-2xs text-danger">{uriErr}</div>}
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="eyebrow mb-2">Check a code</div>
            <TextInput value={check} onChange={(e) => setCheck(e.target.value)} inputMode="numeric" placeholder={`${cfg.digits} digits from your app`} className="font-mono" />
            {verdict && <div className={cn('mt-1.5 flex items-center gap-1.5 text-2xs', verdict.ok ? 'text-accent' : 'text-danger')}><Icon name={verdict.ok ? 'CircleCheck' : 'CircleX'} size={12} />{verdict.text}</div>}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHead title="Current code">{state?.code && <Badge tone={low ? 'warn' : 'accent'}>{remaining}s left</Badge>}</PaneHead>
        <div className="min-h-0 flex-1 overflow-auto p-4 scroll-thin">
          {!state?.code ? (
            <div className="rounded-lg border border-danger/30 bg-danger/[0.07] p-3 text-xs text-danger">{err ?? state?.error ?? 'The code could not be calculated.'}</div>
          ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-4">
              <div className="flex flex-wrap items-center gap-6 rounded-xl border border-accent/25 bg-accent/[0.07] p-5">
                <svg width="124" height="124" viewBox="0 0 124 124" className="shrink-0" role="img" aria-label={`${remaining} seconds left`}>
                  <circle cx="62" cy="62" r={R} fill="none" strokeWidth="8" className="stroke-line" />
                  <circle cx="62" cy="62" r={R} fill="none" strokeWidth="8" strokeLinecap="round" transform="rotate(-90 62 62)" strokeDasharray={C} strokeDashoffset={C * (1 - frac)}
                    className={cn('transition-[stroke-dashoffset] duration-300 ease-linear', low ? 'stroke-warn' : 'stroke-accent')} />
                  <text x="62" y="60" textAnchor="middle" dominantBaseline="central" className={cn('font-mono text-[26px] font-semibold', low ? 'fill-warn' : 'fill-fg')}>{remaining}</text>
                  <text x="62" y="84" textAnchor="middle" className="fill-fg-subtle text-[10px]">seconds</text>
                </svg>
                <div className="min-w-0 flex-1">
                  <div className="eyebrow !text-accent">{cfg.issuer || 'Code'}{cfg.account ? ` · ${cfg.account}` : ''}</div>
                  <button type="button" onClick={() => copyText(state.code)} title="Click to copy" className="mt-1 block font-mono text-5xl font-semibold tracking-wider text-fg hover:text-accent">{groupCode(state.code)}</button>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button variant="primary" onClick={() => copyText(state.code)}><Icon name="Copy" size={13} />Copy code</Button>
                    <span className="text-xs text-fg-muted">Next: <button type="button" className="font-mono text-fg hover:text-accent" onClick={() => copyText(state.next)}>{groupCode(state.next)}</button></span>
                    <span className="text-xs text-fg-subtle">Previous: <span className="font-mono">{groupCode(state.previous)}</span></span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-4 md:flex-row">
                <div className="flex shrink-0 flex-col items-center gap-2 rounded-lg border border-line p-3 md:w-[236px]">
                  <div className="eyebrow self-start">Scan with an authenticator app</div>
                  {qr ? <img src={qr} alt="QR code for the otpauth address" className="h-[204px] w-[204px] rounded bg-white" /> : <div className="h-[204px] w-[204px] rounded bg-raised" />}
                  <Button className="w-full" disabled={!qr} onClick={async () => download(await (await fetch(qr)).blob(), 'totp-qr.png')}><Icon name="Download" size={13} />Download QR</Button>
                </div>
                <div className="min-w-0 flex-1 overflow-hidden rounded-lg border border-line self-start">
                  <Row label="otpauth address" value={uri} />
                  <Row label="Secret" value={cleanSecret(cfg.secret)} />
                  <Row label="Secret, grouped" value={cleanSecret(cfg.secret).match(/.{1,4}/g)?.join(' ') ?? ''} />
                  <Row label="Settings" value={`${cfg.digits} digits, ${cfg.period} s, ${cfg.algorithm.replace('SHA', 'SHA-')}`} mono={false} />
                  <Row label="Time step" value={String(state.counter)} />
                </div>
              </div>
              <p className="text-2xs text-fg-subtle">Codes depend on the clock of this device. If they are rejected, check that the date and time are set automatically.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
