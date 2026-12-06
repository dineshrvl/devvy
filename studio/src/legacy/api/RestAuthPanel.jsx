import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Field, Icon, Note, SecretInput, SecretNotice, Select, Switch, TextInput, copyText } from '@/kit';
import {
  GRANTS, defaultRedirectUri, discover, expiryText, pollDevice, readCallback, readTokens, startAuthorization, startDevice, tokenRequestFor,
  tokenStatus, tokensToSecrets, waitForCallback,
} from './rest-auth';

export const AUTH_TYPES = [
  { value: 'none', label: 'No auth' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic auth' }, { value: 'digest', label: 'Digest auth' },
  { value: 'apikey', label: 'API key' }, { value: 'oauth2', label: 'OAuth 2.0' }, { value: 'awsv4', label: 'AWS Signature v4' }, { value: 'ntlm', label: 'NTLM (not supported)' },
];
const STATUS_TONE = { none: 'muted', unknown: 'info', valid: 'accent', expiring: 'warn', expired: 'warn' };

/**
 * The Auth tab of the REST API Tester. Secret fields are read from and written to the tab's
 * in-memory secrets through `setSecret`; nothing here touches storage.
 * `sendToken(built)` sends a request with the tab's engine and TLS setting.
 */
export default function RestAuthPanel({ authType, meta: m, secrets, onType, setMeta, setSecret, resolve, sendToken, keep, onKeep }) {
  const [busy, setBusy] = useState('');
  const [device, setDevice] = useState(null);
  const [pending, setPending] = useState(null); // an authorization-code sign-in that is waiting for its redirect
  const [pasted, setPasted] = useState('');
  const [, tick] = useState(0);
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  // The expiry line counts down.
  useEffect(() => { if (authType !== 'oauth2' || !secrets.tokenExpiresAt) return undefined; const t = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(t); }, [authType, secrets.tokenExpiresAt]);

  const r = (s) => resolve(s ?? '');
  const redirectUri = m.redirectUri?.trim() || defaultRedirectUri();
  const base = () => ({ tokenUrl: r(m.tokenUrl), clientId: r(m.clientId), clientSecret: r(secrets.clientSecret), scope: r(m.scope), audience: r(m.audience), clientAuth: m.clientAuth });
  const keepTokens = (t) => {
    setSecret(tokensToSecrets(t, secrets));
    toast.success(`Token received${t.expiresAt ? `, valid for ${Math.max(1, Math.round((t.expiresAt - Date.now()) / 60000))} min` : ''}${t.refreshToken ? ', with a refresh token' : ''}`);
  };
  const guard = async (label, fn) => {
    setBusy(label);
    try { await fn(); } catch (e) { if (e.message !== 'Sign-in cancelled.') toast.error(e.message, { duration: 7000 }); }
    finally { setBusy(''); }
  };
  const cancel = () => { abortRef.current?.abort(); setDevice(null); setPending(null); setBusy(''); };

  const runDiscover = () => guard('discover', async () => {
    const d = await discover(r(m.issuer), sendToken);
    setMeta({ tokenUrl: d.tokenUrl || m.tokenUrl, authUrl: d.authUrl || m.authUrl, deviceUrl: d.deviceUrl || m.deviceUrl });
    toast.success(`Endpoints read from ${d.source.replace(/^https?:\/\//, '')}${d.deviceUrl ? '' : '. This issuer names no device endpoint.'}`, { duration: 5000 });
  });
  const exchange = async (code, start) => keepTokens(readTokens(await sendToken(tokenRequestFor({ ...base(), grant: 'authorization_code', code, redirectUri: start.redirectUri, codeVerifier: start.codeVerifier }))));
  const signIn = () => guard('signin', async () => {
    const start = await startAuthorization({ authUrl: r(m.authUrl), clientId: r(m.clientId), scope: r(m.scope), audience: r(m.audience), redirectUri, usePkce: m.usePkce !== false });
    const ctrl = new AbortController(); abortRef.current = ctrl;
    setPending(start); setPasted('');
    try { await exchange(await waitForCallback(start, ctrl.signal), start); setPending(null); }
    catch (e) { if (ctrl.signal.aborted) throw new Error('Sign-in cancelled.'); throw e; } // the paste box stays so the user can finish by hand
  });
  const finishPasted = () => guard('signin', async () => { const start = pending; const code = readCallback(pasted, start.state); abortRef.current?.abort(); await exchange(code, start); setPending(null); setPasted(''); });
  const getToken = () => guard('token', async () => {
    if (m.grant === 'password') return keepTokens(readTokens(await sendToken(tokenRequestFor({ ...base(), grant: 'password', username: r(m.username), password: r(secrets.oauthPassword) }))));
    if (m.grant === 'refresh_token') return keepTokens(readTokens(await sendToken(tokenRequestFor({ ...base(), grant: 'refresh_token', refreshToken: r(secrets.refreshToken) }))));
    return keepTokens(readTokens(await sendToken(tokenRequestFor({ ...base(), grant: 'client_credentials' }))));
  });
  const startDeviceFlow = () => guard('device', async () => {
    const ctrl = new AbortController(); abortRef.current = ctrl;
    const start = await startDevice({ deviceUrl: r(m.deviceUrl), clientId: r(m.clientId), clientSecret: r(secrets.clientSecret), scope: r(m.scope), audience: r(m.audience), clientAuth: m.clientAuth }, sendToken);
    setDevice(start);
    try { keepTokens(await pollDevice(start, base(), sendToken, { signal: ctrl.signal })); } finally { setDevice(null); }
  });
  const refreshNow = () => guard('refresh', async () => keepTokens(readTokens(await sendToken(tokenRequestFor({ ...base(), grant: 'refresh_token', refreshToken: r(secrets.refreshToken) })))));

  const grant = m.grant || 'client_credentials';
  const status = tokenStatus(secrets);
  return (
    <div className="scroll-thin h-full space-y-3 overflow-auto p-3" data-testid="auth-panel">
      <div className="grid max-w-2xl grid-cols-2 gap-3">
        <Field label="Type"><Select value={authType} onChange={onType} choices={AUTH_TYPES} /></Field>
        {authType === 'oauth2' && <Field label="Grant"><Select value={grant} onChange={(v) => setMeta({ grant: v })} choices={GRANTS} /></Field>}
      </div>
      {authType === 'none' && <div className="text-xs text-fg-subtle">No credentials are added. You can still set an Authorization header yourself in Headers.</div>}
      {authType === 'ntlm' && (
        <Note tone="warn" className="max-w-2xl">NTLM (Windows integrated sign-in) is not supported. It needs a handshake kept on one connection with an MD4-based hash, which neither the backend's HTTP library nor a browser offers here. If the server also accepts Basic, Digest, Kerberos through a gateway, or a bearer token, use that; otherwise run the request with <code className="font-mono">curl --ntlm -u user:password</code>. No request is changed while this type is selected.</Note>
      )}
      {authType === 'bearer' && (
        <div className="max-w-2xl"><Field label="Token" hint="Sent as Authorization: Bearer <token>."><SecretInput value={secrets.token} onChange={(v) => setSecret({ token: v })} placeholder="Token or {{token}}" /></Field></div>
      )}
      {(authType === 'basic' || authType === 'digest') && (
        <div className="max-w-2xl space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Username"><TextInput value={m.username} onChange={(e) => setMeta({ username: e.target.value })} autoComplete="off" /></Field>
            <Field label="Password"><SecretInput value={secrets.password} onChange={(v) => setSecret({ password: v })} placeholder="Password or {{password}}" /></Field>
          </div>
          {authType === 'digest' && <div className="text-2xs text-fg-subtle">Digest sends the request twice: the first answer (401) carries the server's challenge, the second request answers it. MD5, MD5-sess, SHA-256 and SHA-256-sess with qop auth or auth-int are handled. It needs the Devvy backend, because browsers hide the challenge header. A file or multipart body is uploaded twice.</div>}
        </div>
      )}
      {authType === 'apikey' && (
        <div className="grid max-w-2xl grid-cols-[1fr_1fr_140px] gap-3">
          <Field label="Name"><TextInput value={m.keyName} onChange={(e) => setMeta({ keyName: e.target.value })} className="font-mono" /></Field>
          <Field label="Value"><SecretInput value={secrets.apiKey} onChange={(v) => setSecret({ apiKey: v })} placeholder="Key or {{api_key}}" /></Field>
          <Field label="Add to"><Select value={m.keyIn} onChange={(v) => setMeta({ keyIn: v })} choices={[{ value: 'header', label: 'Header' }, { value: 'query', label: 'Query' }]} /></Field>
        </div>
      )}
      {authType === 'oauth2' && (
        <div className="max-w-2xl space-y-3">
          <div className="flex items-end gap-2">
            <Field label="Issuer URL (optional)" className="flex-1" hint="Discover reads the endpoints from the issuer's /.well-known/openid-configuration document.">
              <TextInput value={m.issuer ?? ''} onChange={(e) => setMeta({ issuer: e.target.value })} placeholder="https://id.example.com/realms/main" className="font-mono" />
            </Field>
            <Button onClick={runDiscover} disabled={!!busy || !(m.issuer ?? '').trim()} className="mb-5"><Icon name="Radar" size={13} />{busy === 'discover' ? 'Reading' : 'Discover'}</Button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {grant === 'authorization_code' && <Field label="Authorization URL" className="col-span-2"><TextInput value={m.authUrl ?? ''} onChange={(e) => setMeta({ authUrl: e.target.value })} placeholder="https://id.example.com/oauth/authorize" className="font-mono" /></Field>}
            {grant === 'device_code' && <Field label="Device authorization URL" className="col-span-2"><TextInput value={m.deviceUrl ?? ''} onChange={(e) => setMeta({ deviceUrl: e.target.value })} placeholder="https://id.example.com/oauth/device/code" className="font-mono" /></Field>}
            <Field label="Token URL" className="col-span-2"><TextInput value={m.tokenUrl} onChange={(e) => setMeta({ tokenUrl: e.target.value })} placeholder="https://id.example.com/oauth/token" className="font-mono" /></Field>
            <Field label="Client ID"><TextInput value={m.clientId} onChange={(e) => setMeta({ clientId: e.target.value })} className="font-mono" autoComplete="off" /></Field>
            <Field label="Client secret" hint={grant === 'authorization_code' || grant === 'device_code' ? 'Leave empty for a public client.' : undefined}><SecretInput value={secrets.clientSecret} onChange={(v) => setSecret({ clientSecret: v })} placeholder="Secret or {{client_secret}}" /></Field>
            {grant === 'password' && <Field label="Username"><TextInput value={m.username} onChange={(e) => setMeta({ username: e.target.value })} autoComplete="off" /></Field>}
            {grant === 'password' && <Field label="Password"><SecretInput value={secrets.oauthPassword} onChange={(v) => setSecret({ oauthPassword: v })} placeholder="Password or {{password}}" /></Field>}
            <Field label="Scope" hint="Optional, separated by spaces."><TextInput value={m.scope} onChange={(e) => setMeta({ scope: e.target.value })} className="font-mono" /></Field>
            <Field label="Audience" hint="Optional; some providers (Auth0) need it."><TextInput value={m.audience ?? ''} onChange={(e) => setMeta({ audience: e.target.value })} className="font-mono" /></Field>
            <Field label="Send client credentials"><Select value={m.clientAuth} onChange={(v) => setMeta({ clientAuth: v })} choices={[{ value: 'body', label: 'In the request body' }, { value: 'basic', label: 'As a Basic auth header' }]} /></Field>
            {grant === 'authorization_code' && <label className="flex items-center justify-between gap-3 self-center text-xs text-fg"><span>Use PKCE (S256)</span><Switch checked={m.usePkce !== false} onChange={(v) => setMeta({ usePkce: v })} /></label>}
          </div>
          {grant === 'authorization_code' && (
            <div className="rounded-md border border-line bg-raised p-2.5 text-xs text-fg-muted">
              <Field label="Redirect URI" hint="Register exactly this address as an allowed redirect (callback) URI for the client at your OAuth provider. It is a page of this app that hands the one-time code back and stores nothing. In the desktop app the address may not be accepted by a provider: register the address of the web version, or a loopback address you control, type it here, and paste the address the sign-in ends on below.">
                <div className="flex gap-1.5">
                  <TextInput value={m.redirectUri ?? ''} onChange={(e) => setMeta({ redirectUri: e.target.value })} placeholder={defaultRedirectUri()} className="font-mono" />
                  <Button onClick={() => copyText(redirectUri)}><Icon name="Copy" size={12} />Copy</Button>
                </div>
              </Field>
            </div>
          )}
          {grant === 'password' && <Note tone="warn">The password grant sends the user's password to the token endpoint. OAuth 2.1 removes it; use it only with servers that still need it.</Note>}

          <div className="flex flex-wrap items-center gap-2">
            {grant === 'authorization_code' && <Button variant="primary" onClick={signIn} disabled={!!busy}><Icon name="LogIn" size={13} />{busy === 'signin' ? 'Waiting for sign-in' : 'Sign in and get token'}</Button>}
            {grant === 'device_code' && <Button variant="primary" onClick={startDeviceFlow} disabled={!!busy}><Icon name="MonitorSmartphone" size={13} />{busy === 'device' ? 'Waiting for approval' : 'Get a device code'}</Button>}
            {['client_credentials', 'password', 'refresh_token'].includes(grant) && <Button variant="primary" onClick={getToken} disabled={!!busy} data-testid="get-token"><Icon name="KeyRound" size={13} />{busy === 'token' ? 'Requesting' : 'Get token'}</Button>}
            {secrets.refreshToken && grant !== 'refresh_token' && <Button onClick={refreshNow} disabled={!!busy}><Icon name="RefreshCw" size={13} />{busy === 'refresh' ? 'Refreshing' : 'Refresh now'}</Button>}
            {(busy === 'signin' || busy === 'device') && <Button onClick={cancel}><Icon name="X" size={13} />Cancel</Button>}
            {secrets.accessToken && <Button variant="ghost" onClick={() => setSecret({ accessToken: '', refreshToken: '', tokenExpiresAt: 0 })}>Forget tokens</Button>}
            <Badge tone={STATUS_TONE[status]} data-testid="token-status">{expiryText(secrets)}</Badge>
          </div>
          {pending && (
            <div className="rounded-md border border-line bg-raised p-2.5 text-xs text-fg-muted">
              <div className="mb-1.5">A sign-in window was opened. If it did not open, or sign-in happened in another browser, <button type="button" className="underline" onClick={() => copyText(pending.url)}>copy the sign-in address</button>, finish there, then paste the address it ended on:</div>
              <div className="flex gap-1.5">
                <TextInput value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={`${pending.redirectUri}?code=...&state=...`} className="font-mono" aria-label="Paste the redirect address" />
                <Button onClick={finishPasted} disabled={!pasted.trim()}>Use this address</Button>
                <Button variant="ghost" onClick={cancel}>Cancel</Button>
              </div>
            </div>
          )}
          {device && (
            <div className="rounded-md border border-accent/40 bg-raised p-3 text-xs text-fg" data-testid="device-code">
              <div>Open <a className="font-mono text-accent underline" href={device.verificationUriComplete || device.verificationUri} target="_blank" rel="noreferrer">{device.verificationUri}</a> on any device and enter this code:</div>
              <div className="mt-1.5 flex items-center gap-2"><span className="font-mono text-lg font-semibold tracking-widest">{device.userCode}</span><Button onClick={() => copyText(device.userCode)}><Icon name="Copy" size={12} />Copy</Button></div>
              <div className="mt-1 text-2xs text-fg-subtle">Waiting for approval; checking every {device.interval} seconds. The code expires at {new Date(device.expiresAt).toLocaleTimeString()}.</div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Access token" hint="Filled in by the buttons above, or paste one. Sent as Authorization: Bearer."><SecretInput value={secrets.accessToken} onChange={(v) => setSecret({ accessToken: v, tokenExpiresAt: 0 })} placeholder="No token yet" /></Field>
            <Field label="Refresh token" hint="When present, an expiring access token is renewed before a request is sent."><SecretInput value={secrets.refreshToken} onChange={(v) => setSecret({ refreshToken: v })} placeholder="None" /></Field>
          </div>
          <div className="text-2xs text-fg-subtle">Tokens are held in memory with their expiry. A token within 30 seconds of expiring is renewed before sending: with the refresh token, or by asking again for the client-credentials and password grants. The implicit grant is not offered (it is removed in OAuth 2.1).</div>
        </div>
      )}
      {authType === 'awsv4' && (
        <div className="grid max-w-2xl grid-cols-2 gap-3">
          <Field label="Access key ID"><SecretInput value={secrets.awsAccessKey} onChange={(v) => setSecret({ awsAccessKey: v })} placeholder="AKIA... or {{aws_access_key}}" /></Field>
          <Field label="Secret access key"><SecretInput value={secrets.awsSecretKey} onChange={(v) => setSecret({ awsSecretKey: v })} placeholder="Secret or {{aws_secret_key}}" /></Field>
          <Field label="Region"><TextInput value={m.awsRegion} onChange={(e) => setMeta({ awsRegion: e.target.value })} className="font-mono" /></Field>
          <Field label="Service" hint="For example execute-api, s3, lambda, iam."><TextInput value={m.awsService} onChange={(e) => setMeta({ awsService: e.target.value })} className="font-mono" /></Field>
          <Field label="Session token" className="col-span-2" hint="Only for temporary credentials."><SecretInput value={secrets.awsSessionToken} onChange={(v) => setSecret({ awsSessionToken: v })} placeholder="Optional" /></Field>
        </div>
      )}
      {authType !== 'none' && authType !== 'ntlm' && <SecretNotice keep={keep} onKeep={onKeep} what="Tokens, passwords and keys on this tab" className="max-w-2xl" />}
    </div>
  );
}
