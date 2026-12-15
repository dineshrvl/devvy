/**
 * macOS: secrets an older version kept in the keychain (backend/connectors/secrets_store.py, key-file
 * mode). Devvy never asks the keychain on its own; this note is the only way it does, and only when the
 * person presses Unlock (macOS then asks for the Mac password, once per old item). Start fresh leaves
 * them where they are. Shown by Variables, Connections and Database Studio's connection dialog.
 */
import { useState } from 'react';
import { Button, Icon } from '~/components/ui';

export interface LegacyState { state: string; message: string }

const DEFAULT = 'Secrets saved by an older version are in the macOS keychain. Unlock them once (macOS asks for your Mac password), or start fresh.';

export function LegacySecretsNote({ legacy, onUnlock, onFresh, testId = 'secrets-legacy' }: {
  legacy: LegacyState;
  onUnlock: () => Promise<unknown>;
  onFresh: () => Promise<unknown>;
  testId?: string;
}) {
  const [busy, setBusy] = useState<'' | 'unlock' | 'fresh'>('');
  const [confirmFresh, setConfirmFresh] = useState(false);
  const run = async (what: 'unlock' | 'fresh', f: () => Promise<unknown>) => {
    setBusy(what);
    try { await f(); } catch { /* the status that follows says what is wrong */ }
    setBusy('');
    setConfirmFresh(false);
  };
  const waiting = busy === 'unlock' || legacy.state === 'waiting';
  return (
    <div className="mb-2 rounded-md border border-warn/40 bg-warn/[0.07] px-2.5 py-2 text-2xs text-fg-muted" role="status" data-testid={testId}>
      <div className="flex items-start gap-1.5">
        <Icon name="KeyRound" size={13} className="mt-px shrink-0 text-warn" />
        <span className="flex-1">
          {waiting
            ? 'Waiting for the macOS password prompt. Enter your Mac password there to unlock the secrets saved by an older version.'
            : legacy.message || DEFAULT}
          {confirmFresh && (
            <span className="mt-0.5 block">
              Devvy will not read the old secrets and you enter them again where needed. The old files are kept (renamed .old), and nothing is deleted from the keychain.
            </span>
          )}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
        {confirmFresh ? (
          <>
            <Button disabled={!!busy} onClick={() => setConfirmFresh(false)}>Cancel</Button>
            <Button disabled={!!busy} onClick={() => void run('fresh', onFresh)} data-testid={`${testId}-fresh-confirm`}>Start fresh</Button>
          </>
        ) : (
          <>
            <Button disabled={!!busy} onClick={() => setConfirmFresh(true)} data-testid={`${testId}-fresh`}>Start fresh</Button>
            <Button variant="primary" disabled={!!busy} onClick={() => void run('unlock', onUnlock)} data-testid={`${testId}-unlock`}>
              {waiting ? 'Waiting…' : legacy.state === 'denied' ? 'Unlock again' : 'Unlock'}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
