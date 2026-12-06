import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Empty, Field, Handle, Icon, IconButton, Note, PaneHead, Panel, PanelGroup, SecretInput, Segmented, Select, Switch, TextInput, Toolbar, cn, copyText, download, downloadText, inputCls } from '@/kit';
import { usePersist } from '@/json/ui';
import {
  EXT_KEY_USAGES, KEY_USAGES, decodeDer, decodeText, describe, ed25519Supported, encryptedKeyPem, fingerprint, generate, parseSans, pem, pkcs12, traditionalKeyPem,
} from '@/misc/x509';

const MODES = [
  { value: 'self', label: 'Self-signed certificate' }, { value: 'ca', label: 'Local CA + certificate signed by it' },
  { value: 'sign', label: 'Sign with an existing CA' }, { value: 'csr', label: 'Signing request (CSR) only' },
];
const KEY_ALGS = [
  { value: 'EC-P256', label: 'ECDSA P-256' }, { value: 'EC-P384', label: 'ECDSA P-384' }, { value: 'RSA-2048', label: 'RSA 2048' },
  { value: 'RSA-3072', label: 'RSA 3072' }, { value: 'RSA-4096', label: 'RSA 4096' }, { value: 'Ed25519', label: 'Ed25519' },
];
const HASHES = ['SHA-256', 'SHA-384', 'SHA-512'].map((h) => ({ value: h, label: h }));
const PRESETS = {
  server: { label: 'TLS server', keyUsage: ['digitalSignature', 'keyEncipherment'], extKeyUsage: ['serverAuth'] },
  both: { label: 'TLS server and client', keyUsage: ['digitalSignature', 'keyEncipherment'], extKeyUsage: ['serverAuth', 'clientAuth'] },
  client: { label: 'TLS client', keyUsage: ['digitalSignature'], extKeyUsage: ['clientAuth'] },
  code: { label: 'Code signing', keyUsage: ['digitalSignature'], extKeyUsage: ['codeSigning'] },
  email: { label: 'E-mail (S/MIME)', keyUsage: ['digitalSignature', 'keyEncipherment', 'nonRepudiation'], extKeyUsage: ['emailProtection'] },
  ca: { label: 'Certificate authority', keyUsage: ['keyCertSign', 'cRLSign', 'digitalSignature'], extKeyUsage: [], isCA: true },
  custom: { label: 'Custom' },
};
const USAGE_LABEL = {
  digitalSignature: 'Digital signature', nonRepudiation: 'Non-repudiation', keyEncipherment: 'Key encipherment', dataEncipherment: 'Data encipherment', keyAgreement: 'Key agreement',
  keyCertSign: 'Certificate signing', cRLSign: 'CRL signing', serverAuth: 'Server authentication', clientAuth: 'Client authentication', codeSigning: 'Code signing',
  emailProtection: 'E-mail protection', timeStamping: 'Time stamping',
};
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (iso, days) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + Number(days || 0)); return d.toISOString().slice(0, 10); };
const DEFAULTS = {
  mode: 'self', keyAlg: 'EC-P256', hash: 'SHA-256', CN: 'localhost', O: '', OU: '', C: '', ST: '', L: '', E: '', sans: 'localhost\n127.0.0.1\n::1', autoSan: true,
  from: '', days: 397, preset: 'server', keyUsage: PRESETS.server.keyUsage, extKeyUsage: PRESETS.server.extKeyUsage, isCA: false, pathLen: '', serial: '',
  caCN: 'Devvy Local CA', caO: '', caDays: 3650, caKeyAlg: 'EC-P384', copyCsr: true,
};
const safeName = (s) => (s || 'certificate').replace(/^\*\./, 'wildcard.').replace(/[^\w.-]+/g, '_').slice(0, 60);
const areaCls = cn(inputCls, 'scroll-thin h-28 resize-y py-1.5 font-mono leading-4');

function Checks({ all, value, onChange }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
      {all.map((k) => (
        <label key={k} className="flex items-center gap-1.5 text-xs text-fg-muted">
          <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} />{USAGE_LABEL[k]}
        </label>
      ))}
    </div>
  );
}

function validity(d) {
  if (!d.notBefore || !d.notAfter) return null;
  const now = Date.now(); const left = Math.ceil((d.notAfter.getTime() - now) / 86_400_000);
  if (now < d.notBefore.getTime()) return { tone: 'warn', text: 'Not valid yet' };
  if (left < 0) return { tone: 'warn', text: `Expired ${-left} days ago` };
  return { tone: left < 30 ? 'warn' : 'accent', text: `Valid, ${left} days left` };
}

/* ------------------------------------------------------------------------------------------ */

function Generator({ tab, setTabs }) {
  const persist = usePersist(tab, setTabs);
  const [f, setF] = useState(() => ({ ...DEFAULTS, from: today(), ...(tab.data?.form ?? {}) }));
  // Never stored: private keys, passphrases, and everything that was generated.
  const [secret, setSecret] = useState({ caCert: '', caKey: '', caPass: '', csr: '', keyPass: '', p12Pass: '' });
  const [out, setOut] = useState(null);
  const [active, setActive] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hasEd, setHasEd] = useState(true);
  const fileRefs = { caCert: useRef(null), caKey: useRef(null), csr: useRef(null) };
  const up = (p) => setF((cur) => ({ ...cur, ...p }));
  const sec = (p) => setSecret((cur) => ({ ...cur, ...p }));

  useEffect(() => { persist({ form: f }); }, [f, persist]);
  useEffect(() => { ed25519Supported().then(setHasEd, () => setHasEd(false)); }, []);

  const sans = useMemo(() => {
    const list = parseSans(f.sans);
    const cn_ = f.CN.trim();
    if (f.autoSan && cn_ && !/\s/.test(cn_) && !f.isCA && !list.some((s) => s.value.toLowerCase() === cn_.toLowerCase())) list.unshift(parseSans(cn_)[0]);
    return list;
  }, [f.sans, f.CN, f.autoSan, f.isCA]);
  const isEd = f.keyAlg === 'Ed25519';
  const longLived = f.mode !== 'csr' && !f.isCA && f.extKeyUsage.includes('serverAuth') && Number(f.days) > 398;

  const setPreset = (preset) => {
    const p = PRESETS[preset];
    up(preset === 'custom' ? { preset } : { preset, keyUsage: p.keyUsage, extKeyUsage: p.extKeyUsage, isCA: !!p.isCA });
  };

  const run = async () => {
    setBusy(true); setError('');
    try {
      const notBefore = new Date(`${f.from || today()}T00:00:00Z`);
      const spec = {
        subject: { CN: f.CN, O: f.O, OU: f.OU, C: f.C.toUpperCase(), ST: f.ST, L: f.L, E: f.E }, sans,
        keyUsage: f.keyUsage, extKeyUsage: f.extKeyUsage, isCA: f.mode === 'self' || f.mode === 'csr' ? f.isCA : false, pathLen: f.pathLen === '' ? null : Number(f.pathLen),
        notBefore, notAfter: new Date(notBefore.getTime() + Number(f.days || 0) * 86_400_000), serialHex: f.serial, hash: f.hash,
      };
      if (spec.subject.C && !/^[A-Z]{2}$/.test(spec.subject.C)) throw new Error('Country must be a two-letter code such as US, DE or IN.');
      const g = await generate({
        mode: f.mode, keyAlg: f.keyAlg, spec,
        ca: { subject: { CN: f.caCN, O: f.caO }, days: Number(f.caDays) || 3650, keyAlg: f.caKeyAlg, pathLen: 0 },
        caCertPem: secret.caCert, caKeyPem: secret.caKey, caKeyPassphrase: secret.caPass, csrPem: secret.csr, copyCsrExtensions: f.copyCsr,
      });
      const items = [];
      const base = safeName(f.CN || sans[0]?.value);
      let details = '';
      if (g.certDer) {
        const d = await decodeDer(g.certDer, 'certificate');
        details = describe(d, { sha1: await fingerprint(g.certDer, 'SHA-1'), sha256: await fingerprint(g.certDer, 'SHA-256') });
        items.push({ id: 'cert', label: 'Certificate', filename: `${base}.crt`, text: pem('CERTIFICATE', g.certDer), der: g.certDer, derName: `${base}.der` });
      }
      if (g.csrDer) {
        const d = await decodeDer(g.csrDer, 'csr');
        details = describe(d);
        items.push({ id: 'csr', label: 'CSR', filename: `${base}.csr`, text: pem('CERTIFICATE REQUEST', g.csrDer), der: g.csrDer, derName: `${base}.csr.der` });
      }
      if (g.key) {
        items.push({ id: 'key', label: 'Private key', filename: `${base}.key`, text: pem('PRIVATE KEY', g.key.pkcs8), secret: true, note: 'PKCS#8, not encrypted' });
        const trad = traditionalKeyPem(g.key);
        if (trad) items.push({ id: 'keyTrad', label: g.key.kind === 'rsa' ? 'Key (PKCS#1)' : 'Key (SEC1)', filename: `${base}.traditional.key`, text: trad, secret: true, note: 'Traditional format, for older software' });
        items.push({ id: 'pub', label: 'Public key', filename: `${base}.pub.pem`, text: pem('PUBLIC KEY', g.key.spki) });
      }
      if (g.caCertDer && g.caKey) {
        items.push({ id: 'caCert', label: 'CA certificate', filename: 'ca.crt', text: pem('CERTIFICATE', g.caCertDer), der: g.caCertDer, derName: 'ca.der', note: 'Install this one in the trust store of your system or browser' });
        items.push({ id: 'caKey', label: 'CA private key', filename: 'ca.key', text: pem('PRIVATE KEY', g.caKey.pkcs8), secret: true, note: 'Whoever has this key can issue certificates your machine trusts. Keep it safe.' });
      }
      if (g.chainDer.length > 1) items.push({ id: 'chain', label: 'Full chain', filename: `${base}.fullchain.pem`, text: g.chainDer.map((d) => pem('CERTIFICATE', d)).join(''), note: 'Certificate followed by the CA certificate' });
      if (details) items.push({ id: 'details', label: 'Details', filename: `${base}.txt`, text: details });
      setOut({ g, items, base });
      setActive(items[0].id);
    } catch (e) { setOut(null); setError(String(e.message ?? e)); }
    finally { setBusy(false); }
  };

  const items = useMemo(() => {
    if (!out) return [];
    const list = [...out.items];
    if (secret.keyPass && out.g.key) {
      try { list.splice(list.findIndex((i) => i.id === 'key') + 1, 0, { id: 'keyEnc', label: 'Encrypted key', filename: `${out.base}.encrypted.key`, text: encryptedKeyPem(out.g.key.pkcs8, secret.keyPass), note: 'PKCS#8 encrypted with your passphrase (AES-256, PBKDF2)' }); }
      catch { /* shown when used */ }
    }
    return list;
  }, [out, secret.keyPass]);
  const current = items.find((i) => i.id === active) ?? items[0];
  const canP12 = !!out?.g.key && !!out?.g.certDer;

  const p12Bytes = () => pkcs12(out.g.key.pkcs8, out.g.chainDer, secret.p12Pass, out.base);
  const saveP12 = () => {
    if (!secret.p12Pass) { toast.error('Set a password for the .pfx file first.'); return; }
    try { download(new Blob([p12Bytes()], { type: 'application/x-pkcs12' }), `${out.base}.pfx`); } catch (e) { toast.error(`PKCS#12 failed: ${e.message ?? e}`); }
  };
  const saveAll = async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const files = {};
    for (const it of items) {
      if (secret.keyPass && (it.id === 'key' || it.id === 'keyTrad')) continue; // with a passphrase set, only the encrypted key goes in the archive
      files[it.filename] = strToU8(it.text);
    }
    if (canP12 && secret.p12Pass) files[`${out.base}.pfx`] = p12Bytes();
    download(new Blob([zipSync(files)], { type: 'application/zip' }), `${out.base}-certificates.zip`);
  };
  const loadInto = (key) => async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; sec({ [key]: await file.text() }); };

  const subjectRow = (k, label, ph, extra = {}) => (
    <Field label={label} key={k}><TextInput value={f[k]} onChange={(e) => up({ [k]: e.target.value })} placeholder={ph} {...extra} /></Field>
  );
  const pasteField = (key, label, ph, isSecret) => (
    <Field label={label} hint={isSecret ? 'Used in memory for this signing only. Never stored.' : undefined}>
      <div className="relative">
        <textarea value={secret[key]} onChange={(e) => sec({ [key]: e.target.value })} placeholder={ph} spellCheck={false} className={areaCls} />
        <button type="button" className="absolute right-1.5 top-1.5 rounded bg-raised px-1.5 text-2xs text-fg-muted hover:text-fg" onClick={() => fileRefs[key].current?.click()}>Open file</button>
        <input ref={fileRefs[key]} type="file" className="hidden" accept=".pem,.crt,.cer,.key,.csr,.txt" onChange={loadInto(key)} />
      </div>
    </Field>
  );

  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:ssl-cert" className="h-full">
      <Panel defaultSize={42} minSize={28}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Certificate" right={<Button variant="ghost" onClick={() => setF({ ...DEFAULTS, from: today() })}>Reset</Button>} />
          <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-auto p-3">
            <Field label="What to create"><Select value={f.mode} onChange={(mode) => up({ mode })} choices={MODES} /></Field>
            {f.mode === 'ca' && (
              <div className="space-y-2 rounded-lg border border-line bg-raised p-2.5">
                <div className="eyebrow">The local CA</div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="CA name (CN)"><TextInput value={f.caCN} onChange={(e) => up({ caCN: e.target.value })} /></Field>
                  <Field label="Organisation"><TextInput value={f.caO} onChange={(e) => up({ caO: e.target.value })} placeholder="optional" /></Field>
                  <Field label="CA key"><Select value={f.caKeyAlg} onChange={(caKeyAlg) => up({ caKeyAlg })} choices={KEY_ALGS.filter((k) => hasEd || k.value !== 'Ed25519')} /></Field>
                  <Field label="CA valid for (days)"><TextInput type="number" min={1} value={f.caDays} onChange={(e) => up({ caDays: e.target.value })} /></Field>
                </div>
                <p className="text-2xs text-fg-subtle">Trust the CA certificate once on your machine; every certificate signed by it is then accepted without warnings (the way mkcert works).</p>
              </div>
            )}
            {f.mode === 'sign' && (
              <div className="space-y-2 rounded-lg border border-line bg-raised p-2.5">
                <div className="eyebrow">The existing CA</div>
                {pasteField('caCert', 'CA certificate (PEM)', '-----BEGIN CERTIFICATE-----')}
                {pasteField('caKey', 'CA private key (PEM)', '-----BEGIN PRIVATE KEY-----', true)}
                <Field label="Passphrase of the CA key"><SecretInput value={secret.caPass} onChange={(v) => sec({ caPass: v })} placeholder="only if the key is encrypted" /></Field>
                {pasteField('csr', 'CSR to sign (optional)', '-----BEGIN CERTIFICATE REQUEST-----  (leave empty to create a new key here)')}
                {secret.csr.trim() && <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={f.copyCsr} onChange={(copyCsr) => up({ copyCsr })} />Use the names requested in the CSR</label>}
                {secret.csr.trim() && <p className="text-2xs text-fg-subtle">The subject and public key come from the CSR. Usage, validity and (unless requested by the CSR) alternative names come from this form.</p>}
              </div>
            )}

            {!(f.mode === 'sign' && secret.csr.trim()) && <>
              <div className="eyebrow pt-1">Subject</div>
              <div className="grid grid-cols-2 gap-2">
                {subjectRow('CN', 'Common name (CN)', 'app.example.test')}
                {subjectRow('O', 'Organisation (O)', 'optional')}
                {subjectRow('OU', 'Unit (OU)', 'optional')}
                {subjectRow('C', 'Country (C)', 'US', { maxLength: 2 })}
                {subjectRow('ST', 'State or province (ST)', 'optional')}
                {subjectRow('L', 'City (L)', 'optional')}
                {subjectRow('E', 'E-mail', 'optional')}
              </div>
            </>}
            <Field label="Subject alternative names" hint={<>One per line or comma separated: host names, wildcards, IP addresses, e-mail addresses, URIs. Browsers ignore the common name and only match these.
              {' '}{sans.length ? `Will contain: ${sans.map((s) => `${s.type.toUpperCase()}:${s.value}`).join(', ')}` : 'None set.'}</>}>
              <textarea value={f.sans} onChange={(e) => up({ sans: e.target.value })} spellCheck={false} className={cn(areaCls, 'h-20')} placeholder={'app.example.test\n*.example.test\n10.0.0.5'} />
            </Field>
            <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={f.autoSan} onChange={(autoSan) => up({ autoSan })} />Add the common name to the alternative names</label>

            <div className="eyebrow pt-1">Key and signature</div>
            <div className="grid grid-cols-2 gap-2">
              {!(f.mode === 'sign' && secret.csr.trim()) && <Field label="Key type"><Select value={f.keyAlg} onChange={(keyAlg) => up({ keyAlg })} choices={KEY_ALGS.filter((k) => hasEd || k.value !== 'Ed25519')} /></Field>}
              <Field label="Signature hash" hint={isEd && f.mode !== 'sign' && f.mode !== 'ca' ? 'Ed25519 has its own built-in hash.' : undefined}><Select value={f.hash} onChange={(hash) => up({ hash })} choices={HASHES} /></Field>
            </div>
            {isEd && <Note tone="warn">Browsers do not accept Ed25519 certificates for HTTPS yet. Use ECDSA P-256 for web servers; Ed25519 is fine for SSH-like or internal tooling that supports it.</Note>}

            {f.mode !== 'csr' && <>
              <div className="eyebrow pt-1">Validity</div>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Valid from"><TextInput type="date" value={f.from} onChange={(e) => up({ from: e.target.value })} /></Field>
                <Field label="Days"><TextInput type="number" min={1} value={f.days} onChange={(e) => up({ days: e.target.value })} /></Field>
                <Field label="Valid until"><TextInput type="date" value={addDays(f.from || today(), f.days)} onChange={(e) => { const d = Math.round((new Date(e.target.value) - new Date(f.from || today())) / 86_400_000); if (d > 0) up({ days: d }); }} /></Field>
              </div>
              {longLived && <Note tone="warn">Browsers reject TLS server certificates valid for more than 398 days, including ones from a private CA on Apple platforms.</Note>}
              <Field label="Serial number (hex)" hint="Leave empty for a random 127-bit serial."><TextInput value={f.serial} onChange={(e) => up({ serial: e.target.value })} placeholder="random" className="font-mono" /></Field>
            </>}

            <div className="eyebrow pt-1">Usage</div>
            <Field label="Purpose"><Select value={f.preset} onChange={setPreset} choices={Object.entries(PRESETS).filter(([k]) => k !== 'ca' || f.mode === 'self' || f.mode === 'csr').map(([value, p]) => ({ value, label: p.label }))} /></Field>
            {f.preset === 'custom' && <>
              <Field label="Key usage (critical)"><Checks all={KEY_USAGES} value={f.keyUsage} onChange={(keyUsage) => up({ keyUsage })} /></Field>
              <Field label="Extended key usage"><Checks all={EXT_KEY_USAGES} value={f.extKeyUsage} onChange={(extKeyUsage) => up({ extKeyUsage })} /></Field>
            </>}
            {(f.mode === 'self' || f.mode === 'csr') && (
              <div className="flex items-end gap-3">
                <label className="flex h-7 items-center gap-1.5 text-xs text-fg-muted"><Switch checked={f.isCA} onChange={(isCA) => up({ isCA, preset: isCA ? f.preset : f.preset === 'ca' ? 'custom' : f.preset })} />This is a CA (basic constraints)</label>
                {f.isCA && <Field label="Path length" className="w-28"><TextInput type="number" min={0} value={f.pathLen} onChange={(e) => up({ pathLen: e.target.value })} placeholder="no limit" /></Field>}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 border-t border-line bg-panel p-2.5">
            <Button variant="primary" size="md" onClick={run} disabled={busy}>
              <Icon name={busy ? 'LoaderCircle' : 'ShieldCheck'} size={14} className={busy ? 'animate-spin' : ''} />{busy ? 'Generating' : f.mode === 'csr' ? 'Generate key and CSR' : 'Generate'}
            </Button>
            <span className="min-w-0 flex-1 truncate text-2xs text-fg-subtle">Keys are made in this browser with WebCrypto. Nothing is sent anywhere or stored.</span>
          </div>
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={58} minSize={30}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Output" right={current && <>
            {current.der && <Button variant="ghost" onClick={() => download(new Blob([current.der], { type: 'application/pkix-cert' }), current.derName)}><Icon name="Download" size={13} />DER</Button>}
            <IconButton label="Copy" icon="Copy" onClick={() => copyText(current.text)} />
            <IconButton label={`Download ${current.filename}`} icon="Download" onClick={() => downloadText(current.text, current.filename, 'application/x-pem-file')} />
          </>}>
            {current && <span className="truncate font-mono text-2xs text-fg-muted">{current.filename}</span>}
          </PaneHead>
          {error && <div className="p-3"><Note tone="danger">{error}</Note></div>}
          {!out && !error && <Empty icon="ShieldCheck" title="Nothing generated yet" hint="Fill in the form and choose Generate. The certificate, keys and a decoded view appear here, each with Copy and Download." />}
          {out && <>
            <div className="scroll-thin flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2 py-1.5">
              {items.map((it) => (
                <button key={it.id} type="button" onClick={() => setActive(it.id)}
                  className={cn('flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-xs', it.id === current?.id ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line text-fg-muted hover:text-fg')}>
                  {it.secret && <Icon name="KeyRound" size={11} />}{it.label}
                </button>
              ))}
            </div>
            {current?.note && <div className={cn('shrink-0 border-b border-line px-3 py-1 text-2xs', current.secret ? 'text-warn' : 'text-fg-subtle')}>{current.note}</div>}
            <pre className="scroll-thin m-0 min-h-0 flex-1 select-text overflow-auto whitespace-pre-wrap break-all p-3 font-mono text-xs leading-[18px] text-fg">{current?.text}</pre>
            <div className="shrink-0 space-y-2 border-t border-line bg-panel p-2.5">
              <div className="flex flex-wrap items-end gap-2">
                {out.g.key && <Field label="Passphrase for the private key" className="min-w-[180px] flex-1"><SecretInput value={secret.keyPass} onChange={(v) => sec({ keyPass: v })} placeholder="adds an encrypted key" /></Field>}
                {canP12 && <Field label="Password for .pfx (PKCS#12)" className="min-w-[180px] flex-1"><SecretInput value={secret.p12Pass} onChange={(v) => sec({ p12Pass: v })} placeholder="required for .pfx" /></Field>}
                {canP12 && <Button onClick={saveP12} disabled={!secret.p12Pass}><Icon name="Download" size={13} />.pfx</Button>}
                <Button variant="primary" onClick={saveAll}><Icon name="Archive" size={13} />Download all (.zip)</Button>
              </div>
              <p className="text-2xs text-fg-subtle">
                Private keys and passphrases exist only on this screen: they are not saved with the tab, not written to disk and not kept after you close it. Download what you need now.
                {canP12 ? ' The .pfx holds the key and the certificate chain (3DES, opens in Windows, macOS, Java and OpenSSL).' : ''}
              </p>
            </div>
          </>}
        </div>
      </Panel>
    </PanelGroup>
  );
}

/* ------------------------------------------------------------------------------------------ */

function Decoder() {
  const [text, setText] = useState('');
  const [found, setFound] = useState([]);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  const decodeBytes = async (bytes, name) => {
    try {
      const d = await decodeDer(bytes);
      setText(pem(d.type === 'csr' ? 'CERTIFICATE REQUEST' : 'CERTIFICATE', bytes));
    } catch (e) { setError(`${name}: ${e.message ?? e}`); }
  };
  const open = async (file) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0x30) await decodeBytes(bytes, file.name); else setText(new TextDecoder().decode(bytes));
  };

  useEffect(() => {
    let live = true;
    if (!text.trim()) { setFound([]); setError(''); return; }
    (async () => {
      try {
        const list = await decodeText(text);
        const rows = await Promise.all(list.map(async (d) => ({ d, text: describe(d, { sha1: await fingerprint(d.der, 'SHA-1'), sha256: await fingerprint(d.der, 'SHA-256') }) })));
        if (live) { setFound(rows); setError(''); }
      } catch (e) { if (live) { setFound([]); setError(String(e.message ?? e)); } }
    })();
    return () => { live = false; };
  }, [text]);

  const all = found.map((r) => r.text).join('\n\n----------------------------------------\n\n');
  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:ssl-decode" className="h-full">
      <Panel defaultSize={42} minSize={20}>
        <div className="flex h-full min-h-0 flex-col bg-panel" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files?.[0]); }}>
          <PaneHead title="Certificate or CSR" right={<>
            <IconButton label="Open a file (.pem, .crt, .cer, .der, .csr)" icon="FolderOpen" onClick={() => fileRef.current?.click()} />
            <IconButton label="Clear" icon="Eraser" disabled={!text} onClick={() => setText('')} />
          </>} />
          <input ref={fileRef} type="file" className="hidden" accept=".pem,.crt,.cer,.der,.csr,.req,.txt" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
          <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
            placeholder={'Paste one or more PEM blocks, or drop a .pem / .crt / .der / .csr file\n\n-----BEGIN CERTIFICATE-----\n...'}
            className="scroll-thin min-h-0 flex-1 resize-none bg-panel p-3 font-mono text-xs leading-[18px] text-fg outline-none placeholder:text-fg-subtle" />
        </div>
      </Panel>
      <Handle />
      <Panel defaultSize={58} minSize={25}>
        <div className="flex h-full min-h-0 flex-col bg-panel">
          <PaneHead title="Decoded" right={<>
            <IconButton label="Copy" icon="Copy" disabled={!all} onClick={() => copyText(all)} />
            <IconButton label="Download certificate-details.txt" icon="Download" disabled={!all} onClick={() => downloadText(all, 'certificate-details.txt')} />
          </>}>
            {found.length > 1 && <span className="text-2xs text-fg-subtle">{found.length} items</span>}
          </PaneHead>
          <div className="scroll-thin min-h-0 flex-1 overflow-auto">
            {error ? <div className="p-3"><Note tone="danger">{error}</Note></div>
              : !found.length ? <Empty icon="FileKey" title="Nothing decoded yet" hint="Paste a certificate or a signing request to see its subject, validity, key, extensions and fingerprints. Private keys are not needed here." />
              : found.map(({ d, text: t }, i) => {
                const v = validity(d);
                return (
                  <div key={i} className="border-b border-line p-3 last:border-0">
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-medium text-fg">{d.subject.parts.find((p) => p.key === 'CN')?.value || d.sans[0]?.value || '(no name)'}</span>
                      <Badge>{d.type === 'csr' ? 'CSR' : d.isCA ? 'CA certificate' : 'Certificate'}</Badge>
                      {v && <Badge tone={v.tone}>{v.text}</Badge>}
                      {d.type === 'certificate' && d.selfIssued && <Badge tone="info">Self-signed</Badge>}
                      {d.signatureValid === false && <Badge tone="warn">Signature not valid</Badge>}
                      {d.publicKey.kind === 'rsa' && d.publicKey.bits < 2048 && <Badge tone="warn">Weak key</Badge>}
                      {d.type === 'certificate' && !d.isCA && !d.sans.length && <Badge tone="warn">No alternative names</Badge>}
                    </div>
                    <pre className="m-0 select-text whitespace-pre-wrap break-all font-mono text-xs leading-[18px] text-fg-muted">{t}</pre>
                  </div>
                );
              })}
          </div>
        </div>
      </Panel>
    </PanelGroup>
  );
}

/**
 * SSL Certificate Generator: self-signed certificates, signing requests, a local CA with
 * certificates signed by it, signing with an existing CA, and a decoder. RSA, ECDSA and
 * Ed25519 keys, made in the browser with WebCrypto.
 */
function SSLCertGenerator({ tab, setTabs }) {
  const [view, setView] = useState(tab.data?.view === 'decode' ? 'decode' : 'generate');
  const persist = usePersist(tab, setTabs);
  useEffect(() => { persist({ view }); }, [view, persist]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar>
        <Segmented value={view} onChange={setView} items={[{ value: 'generate', label: 'Generate' }, { value: 'decode', label: 'Decode' }]} />
        <span className="truncate text-2xs text-fg-subtle">{view === 'generate' ? 'For development and internal use. Public sites need a certificate from a public CA such as Let\'s Encrypt.' : 'Reads certificates and signing requests: subject, validity, key, extensions, fingerprints.'}</span>
      </Toolbar>
      <div className="min-h-0 flex-1">
        <div className={cn('h-full', view !== 'generate' && 'hidden')}><Generator tab={tab} setTabs={setTabs} /></div>
        {view === 'decode' && <Decoder />}
      </div>
    </div>
  );
}

export default SSLCertGenerator;
