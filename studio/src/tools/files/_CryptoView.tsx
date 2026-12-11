import { useEffect, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState, SCREEN_SECRET_KEY } from '~/state/screenState';
import { chooseAgain, oneOf, seedOver } from '~/state/screenSeed';
import { Button, Icon, IconButton, Segmented, Select, TextInput } from '~/components/ui';
import { cn, copyText, download, formatBytes } from '~/lib/util';
import { createHasher } from './_hash';
import { CHUNK_SIZE, decryptBlob, encryptBlob, estimatePassphrase, FORMAT_ROWS, FORMAT_ROWS_V2, guessRate, isEncrypted, timeToCrack } from './_crypto';
import { DEFAULT_KDF_PRESET, KDF_PRESETS, kdfLabel, presetKdf } from './_kdf';

type Mode = 'encrypt' | 'decrypt';
interface Done { mode: Mode; blob: Blob; filename: string; rows: [string, string][] }

const ROUNDS = KDF_PRESETS.map(({ value, label }) => ({ value, label }));
const sha256Of = async (b: Blob) => { const h = createHasher(); try { return (await h.hash(b, ['sha256'])).hashes.sha256!; } finally { h.close(); } };

function Secret({ label, value, onChange, show, onEnter, autoFocus }: { label: string; value: string; onChange: (v: string) => void; show: boolean; onEnter: () => void; autoFocus?: boolean }) {
  return (
    <label className="block">
      <div className="mb-1 text-xs text-fg-muted">{label}</div>
      <TextInput type={show ? 'text' : 'password'} value={value} autoFocus={autoFocus} autoComplete="off" className="h-8 font-mono"
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onEnter()} />
    </label>
  );
}

export default function CryptoView({ entry, tabId }: ToolViewProps) {
  // Saved: the direction, key derivation and the file's name (to choose again). The passphrase only goes to a copy of the tab.
  const [seed] = useState(() => {
    const st = screenStart(tabId);
    if (!st) return undefined;
    const secret = seedOver({ pass: '', confirm: '' }, st[SCREEN_SECRET_KEY]);
    return { ...seedOver({ mode: 'encrypt' as Mode, rounds: DEFAULT_KDF_PRESET, file: '' }, st, { mode: oneOf(['encrypt', 'decrypt']), rounds: oneOf(ROUNDS.map((r) => r.value)) }), ...secret };
  });
  const [mode, setMode] = useState<Mode>(seed?.mode ?? (entry === 'decrypt-file' ? 'decrypt' : 'encrypt'));
  const [file, setFile] = useState<File | null>(null);
  // The passphrase lives only in this component's memory. It is never written to storage.
  const [pass, setPass] = useState(seed?.pass ?? '');
  const [confirm, setConfirm] = useState(seed?.confirm ?? '');
  const [show, setShow] = useState(false);
  const [rounds, setRounds] = useState(seed?.rounds ?? DEFAULT_KDF_PRESET);
  const [again, setAgain] = useState(seed?.file ?? '');
  useScreenState(tabId, { mode, rounds, file: file?.name ?? again, [SCREEN_SECRET_KEY]: { pass, confirm } });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // The mode chosen at mount already follows the entry (or the saved state); later entries switch it.
  const lastEntry = useRef(entry);
  useEffect(() => { if (entry === lastEntry.current) return; lastEntry.current = entry; setMode(entry === 'decrypt-file' ? 'decrypt' : 'encrypt'); }, [entry]);
  useEffect(() => { setDone(null); setError(''); }, [mode, file]);

  const take = (f: File | null | undefined) => {
    if (!f) return;
    setFile(f); setAgain('');
    // A dropped .enc file is almost certainly meant to be decrypted, and anything else encrypted.
    f.slice(0, 64).arrayBuffer().then((b) => { const enc = isEncrypted(new Uint8Array(b)); setMode((m) => (enc ? 'decrypt' : m === 'decrypt' && !/\.enc$/i.test(f.name) ? 'encrypt' : m)); }).catch(() => {});
  };

  const est = estimatePassphrase(pass);
  const bits = est.bits, level = est.level;
  const kdf = presetKdf(rounds);
  const crack = timeToCrack(bits, guessRate(kdf));
  const mismatch = mode === 'encrypt' && !!confirm && pass !== confirm;
  const ready = !!file && !!pass && !busy && (mode === 'decrypt' || pass === confirm);

  async function go() {
    if (!file || !pass || busy) return;
    if (mode === 'encrypt' && pass !== confirm) { setError('The two passphrases do not match.'); return; }
    setBusy(true); setError(''); setDone(null); setProgress(0);
    const onProgress = (d: number, t: number) => setProgress(t ? d / t : 1);
    try {
      // Files are processed one chunk at a time, so size is limited by free disk space, not memory.
      if (mode === 'encrypt') {
        const out = await encryptBlob(file, file.name, file.type, pass, kdf.kind === 'pbkdf2' ? kdf.iterations : kdf, onProgress);
        setDone({ mode, blob: out, filename: `${file.name}.enc`, rows: [
          ['Cipher', `AES-256-GCM in ${formatBytes(CHUNK_SIZE)} chunks`], ['Key', `${kdfLabel(kdf)}, 16-byte random salt`], ['Format', kdf.kind === 'argon2id' ? 'DVYENC03' : 'DVYENC02 (PBKDF2)'],
          ['Original size', formatBytes(file.size)], ['Encrypted size', formatBytes(out.size)], ['File name', 'Hidden inside the encrypted file'],
          ['SHA-256 of the original', await sha256Of(file)],
        ] });
      } else {
        const r = await decryptBlob(file, pass, onProgress);
        setDone({ mode, blob: r.blob, filename: r.name, rows: [
          ['Original name', r.name], ['Type', r.type || 'Not recorded'], ['Size', formatBytes(r.blob.size)],
          ['Integrity', 'Verified: the passphrase is right and no byte has changed'], ['Key', `${kdfLabel(r.kdf)} (read from the file header)`], ['Format', `DVYENC0${r.version}${r.version === 1 ? ' (older single-block format)' : r.version === 2 ? ' (PBKDF2 format)' : ''}`],
          ['SHA-256', await sha256Of(r.blob)],
        ] });
      }
    } catch (e) { setError((e as Error).message || 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-3 py-1.5">
        <Segmented value={mode} onChange={setMode} items={[{ value: 'encrypt', label: 'Encrypt' }, { value: 'decrypt', label: 'Decrypt' }]} />
        <span className="flex items-center gap-1.5 truncate text-2xs text-fg-subtle"><Icon name="Lock" size={11} />Runs on this device. The file and passphrase are not uploaded or saved.</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        <div className="mx-auto grid max-w-5xl gap-3 p-3 lg:grid-cols-2">
          <div className="space-y-3">
            <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
              onClick={() => !file && inputRef.current?.click()} role={file ? undefined : 'button'}
              className={cn('flex items-center gap-3 rounded-xl border border-dashed p-4 transition-colors', !file && 'min-h-[120px] cursor-pointer justify-center',
                over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40', !file && 'hover:border-fg-subtle hover:bg-raised/70')}>
              <input ref={inputRef} type="file" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name={file ? 'File' : 'Upload'} size={17} strokeWidth={1.6} /></div>
              {file ? <>
                <div className="min-w-0 flex-1"><div className="truncate text-xs font-medium text-fg" title={file.name}>{file.name}</div><div className="text-2xs text-fg-subtle">{formatBytes(file.size)}{file.type ? ` · ${file.type}` : ''}</div></div>
                <Button onClick={() => inputRef.current?.click()}>Replace</Button>
                <IconButton label="Remove" icon="X" onClick={() => setFile(null)} />
              </> : <div><div className="text-[13px] font-medium text-fg">{mode === 'encrypt' ? 'Drop the file to encrypt' : 'Drop the encrypted .enc file'}</div><div className="mt-0.5 text-xs text-fg-subtle">{again ? chooseAgain(again) : 'or click to choose one'}</div></div>}
            </div>

            <div className="space-y-3 rounded-lg border border-line bg-raised/40 p-3">
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1"><Secret label="Passphrase" value={pass} onChange={setPass} show={show} onEnter={go} /></div>
                <IconButton label={show ? 'Hide passphrase' : 'Show passphrase'} icon={show ? 'EyeOff' : 'Eye'} className="h-8 w-8" onClick={() => setShow(!show)} />
              </div>
              {mode === 'encrypt' && <>
                <div>
                  <div className="flex gap-1">{[1, 2, 3, 4].map((i) => <div key={i} className={cn('h-1 flex-1 rounded-full', level >= i ? (level === 1 ? 'bg-danger' : level === 2 ? 'bg-warn' : 'bg-accent') : 'bg-line')} />)}</div>
                  <div className="mt-1 text-2xs text-fg-subtle">{!pass ? 'A long phrase of several unrelated words works well.' : `${est.label}: about ${bits} bits. Guessing it would take ${crack} on average with ten high-end graphics cards at this key stretching.`}</div>
                  {est.warnings.map((w) => <div key={w} className="mt-0.5 text-2xs text-warn">{w}</div>)}
                </div>
                <Secret label="Repeat passphrase" value={confirm} onChange={setConfirm} show={show} onEnter={go} />
                {mismatch && <div className="text-2xs text-warn">The two passphrases do not match yet.</div>}
                <label className="block"><div className="mb-1 text-xs text-fg-muted">Key derivation</div><Select value={rounds} onChange={setRounds} choices={ROUNDS} />
                  <div className="mt-1 text-2xs text-fg-subtle">How the passphrase becomes a key. Argon2id makes every guess need that much memory, which blunts graphics-card attacks. More memory and passes are slower to guess and a little slower to unlock. The choice is written into the file, so decrypting needs no setting.</div></label>
              </>}
              <Button variant="primary" size="md" className="w-full" disabled={!ready} onClick={go}>
                <Icon name={busy ? 'LoaderCircle' : mode === 'encrypt' ? 'Lock' : 'LockOpen'} size={14} className={busy ? 'animate-spin' : ''} />
                {busy ? `Working ${Math.round(progress * 100)}%` : mode === 'encrypt' ? 'Encrypt file' : 'Decrypt file'}
              </Button>
              {busy && <div className="h-1 overflow-hidden rounded-full bg-line"><div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
              {mode === 'encrypt' && <p className="text-2xs text-fg-subtle">There is no way to recover a forgotten passphrase. Keep it in a password manager.</p>}
            </div>
          </div>

          <div className="space-y-3">
            {error && (
              <div className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3">
                <Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" />
                <div><div className="text-xs font-medium text-danger">{mode === 'encrypt' ? 'Could not encrypt' : 'Could not decrypt'}</div><div className="mt-1 text-xs text-fg-muted">{error}</div></div>
              </div>
            )}
            {done ? (
              <div className="rounded-lg border border-line">
                <div className="flex items-center gap-3 border-b border-line bg-accent/[0.06] p-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"><Icon name={done.mode === 'encrypt' ? 'FileLock2' : 'FileCheck2'} size={17} /></div>
                  <div className="min-w-0 flex-1"><div className="truncate font-mono text-xs font-medium text-fg" title={done.filename}>{done.filename}</div><div className="text-2xs text-fg-subtle">{formatBytes(done.blob.size)} · {done.mode === 'encrypt' ? 'encrypted' : 'decrypted and verified'}</div></div>
                  <Button variant="primary" onClick={() => download(done.blob, done.filename)}><Icon name="Download" size={13} />Save</Button>
                </div>
                {done.rows.map(([k, v]) => (
                  <div key={k} className="group flex items-start gap-3 border-t border-line px-3 py-2 first:border-t-0 hover:bg-raised/60">
                    <div className="w-[38%] min-w-[110px] shrink-0 text-xs text-fg-muted">{k}</div>
                    <div className="min-w-0 flex-1 break-all font-mono text-xs text-fg">{v}</div>
                    <button type="button" aria-label={`Copy ${k}`} onClick={() => copyText(v)} className="rounded p-1 text-fg-subtle opacity-0 hover:bg-hover hover:text-fg focus:opacity-100 group-hover:opacity-100"><Icon name="Copy" size={12} /></button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="rounded-lg border border-line p-4 text-xs text-fg-muted">
              <div className="eyebrow mb-2">How it works</div>
              <ul className="list-disc space-y-1.5 pl-4">
                <li>The passphrase (normalised to Unicode NFKC, UTF-8) is stretched into a 256-bit key with Argon2id and a random 16-byte salt. The default, 19 MiB of memory and 2 passes with 1 lane, is the OWASP recommendation. PBKDF2-HMAC-SHA-256 at 600,000 rounds can be chosen for files that older versions of this tool or other software must read.</li>
                <li>The key derivation function and its parameters are recorded in the file header, and the whole header is authenticated, so they cannot be weakened without the file failing to decrypt.</li>
                <li>The file is sealed with AES-256-GCM in 1 MiB chunks, so files of any size work without loading them into memory. A wrong passphrase, a changed byte, reordered chunks or a cut-off file are all detected.</li>
                <li>The original file name and type are stored inside the encrypted data and restored on decryption.</li>
                <li>The result is a <span className="font-mono">.enc</span> file in the format below. Older <span className="font-mono">DVYENC02</span> and <span className="font-mono">DVYENC01</span> files (PBKDF2) still decrypt.</li>
              </ul>
              <details className="mt-3">
                <summary className="cursor-pointer text-fg">File format (DVYENC03, Argon2id)</summary>
                <table className="mt-2 w-full border-collapse font-mono text-2xs">
                  <thead><tr className="text-left text-fg-subtle"><th className="py-1 pr-3 font-medium">Offset</th><th className="py-1 pr-3 font-medium">Bytes</th><th className="py-1 font-medium">Content</th></tr></thead>
                  <tbody>{FORMAT_ROWS.map(([o, n, what]) => <tr key={o} className="border-t border-line"><td className="py-1 pr-3">{o}</td><td className="py-1 pr-3">{n}</td><td className="py-1 font-sans">{what}</td></tr>)}</tbody>
                </table>
                <p className="mt-2 text-2xs text-fg-subtle">Integers are big-endian. Key = Argon2id version 1.3 (RFC 9106) over the passphrase as NFKC UTF-8 with the salt, passes, memory and lanes from the header, 32 bytes out, no secret or associated data. Chunk nonce = nonce prefix (7 bytes), chunk counter (4), last-chunk flag (1). The 48 header bytes are the additional authenticated data of every chunk. Plaintext stream: name length (2), UTF-8 name, type length (2), media type, file bytes.</p>
              </details>
              <details className="mt-2">
                <summary className="cursor-pointer text-fg">Older file format (DVYENC02, PBKDF2)</summary>
                <table className="mt-2 w-full border-collapse font-mono text-2xs">
                  <thead><tr className="text-left text-fg-subtle"><th className="py-1 pr-3 font-medium">Offset</th><th className="py-1 pr-3 font-medium">Bytes</th><th className="py-1 font-medium">Content</th></tr></thead>
                  <tbody>{FORMAT_ROWS_V2.map(([o, n, what]) => <tr key={o} className="border-t border-line"><td className="py-1 pr-3">{o}</td><td className="py-1 pr-3">{n}</td><td className="py-1 font-sans">{what}</td></tr>)}</tbody>
                </table>
                <p className="mt-2 text-2xs text-fg-subtle">Key = PBKDF2-HMAC-SHA-256 over the passphrase as NFKC UTF-8, 32 bytes out. Nonces, chunks and the plaintext stream are as above, with the 40 header bytes as additional authenticated data. DVYENC01 is the same header with a 12-byte nonce at offset 28 and one unchunked ciphertext.</p>
              </details>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
