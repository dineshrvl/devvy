import { useState } from 'react';
import { useStore } from '~/state/store';
import type { Environment } from '~/core/variables';
import { Button, Empty, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { copyText } from '~/lib/util';
import { secretPending, type SecretStatus } from '~/core/secretValues';
import { useSecretStatus } from '~/state/useSecretStatus';
import { memoryOnly, resolveLegacySecrets, retryKeychain, setMemoryOnly } from '~/state/secrets';
import { LegacySecretsNote } from '~/components/LegacySecretsNote';

const uid = () => Math.random().toString(36).slice(2, 9);

/** Where secret values are kept, in words (the footer and the notes above it). */
export function secretPlace(st: SecretStatus): string {
  switch (st.where) {
    case 'keychain': return 'Secret values are kept in the system keychain';
    case 'encrypted-file': return 'Secret values are kept encrypted on this computer';
    case 'host': return "Secret values are kept in the editor's secret storage (the system keychain)";
    case 'browser': return "Secret values are kept in this browser's storage";
    case 'memory-only': return 'Secret values are kept in memory only';
    default: return 'Stored on this device';
  }
}

function SecretsNote({ st, hasSecrets }: { st: SecretStatus; hasSecrets: boolean }) {
  const [memOnly, setMemOnly] = useState(memoryOnly());
  if (st.where === 'browser' || st.where === 'memory-only') {
    return (
      <div className="mb-2 rounded-md border border-line bg-raised px-2.5 py-1.5 text-2xs text-fg-muted" data-testid="secrets-web-note">
        <div className="flex items-start gap-1.5">
          <Icon name="ShieldAlert" size={13} className="mt-px shrink-0 text-warn" />
          <span>
            {st.where === 'memory-only'
              ? 'On the web, secret values are kept in memory only on this site: they are not saved, and you enter them again after reloading.'
              : "On the web, secret values are kept in this browser's storage."}
            {' '}Use the desktop app or the VS Code extension to keep them in the system keychain.
          </span>
        </div>
        <label className="mt-1.5 flex items-center gap-2">
          <Switch checked={memOnly} onChange={(on) => { setMemoryOnly(on); setMemOnly(on); }} />
          <span>Keep secrets in memory only on this site</span>
        </label>
      </div>
    );
  }
  if (!hasSecrets) return null;
  if (st.phase === 'loading' || st.phase === 'starting') {
    return <div className="mb-2 flex items-center gap-1.5 text-2xs text-fg-subtle"><Icon name="LoaderCircle" size={12} className="animate-spin" />Loading secret values…</div>;
  }
  if (st.legacy) {
    // macOS: values an older version kept in the keychain. Devvy asks the keychain only if Unlock is pressed.
    return <LegacySecretsNote legacy={st.legacy} onUnlock={() => resolveLegacySecrets('unlock')} onFresh={() => resolveLegacySecrets('fresh')} />;
  }
  if (st.error) {
    return (
      <div className="mb-2 flex items-start gap-1.5 rounded-md border border-warn/40 bg-warn/[0.07] px-2.5 py-1.5 text-2xs text-fg-muted" data-testid="secrets-error">
        <Icon name="TriangleAlert" size={13} className="mt-px shrink-0 text-warn" />
        <span className="flex-1">{st.error}
          {st.keychain && <span className="mt-0.5 block">If the system asks for your password, choose Always Allow; one answer covers every secret.</span>}
        </span>
        {st.keychain && <Button onClick={() => void retryKeychain()} data-testid="secrets-keychain-retry">Try again</Button>}
      </div>
    );
  }
  return null;
}

export function VariablesPane() {
  const s = useStore();
  const st = useSecretStatus();
  const env = s.envs.find((e) => e.id === s.activeEnvId) ?? s.envs[0];
  const [reveal, setReveal] = useState<Record<number, boolean>>({});
  const [renaming, setRenaming] = useState(false);
  const save = (next: Environment) => s.saveEnvs(s.envs.map((e) => (e.id === next.id ? next : e)), next.id);
  const dup = new Set(env.vars.map((v) => v.key).filter((k, i, a) => k && a.indexOf(k) !== i));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-line p-2">
        {renaming ? <TextInput autoFocus defaultValue={env.name} onBlur={(e) => { save({ ...env, name: e.target.value.trim() || env.name }); setRenaming(false); }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Environment name" />
          : <Select value={env.id} onChange={(v) => s.set({ activeEnvId: v })} choices={s.envs.map((e) => ({ value: e.id, label: e.name }))} />}
        <IconButton label="Rename environment" icon="Pencil" onClick={() => setRenaming(true)} />
        <IconButton label="New environment" icon="Plus" onClick={() => { const e = { id: uid(), name: `Environment ${s.envs.length + 1}`, vars: [] }; s.saveEnvs([...s.envs, e], e.id); }} />
        <IconButton label="Delete environment" icon="Trash2" disabled={s.envs.length < 2}
          onClick={() => { const rest = s.envs.filter((e) => e.id !== env.id); s.saveEnvs(rest, rest[0].id); }} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2 scroll-thin">
        <SecretsNote st={st} hasSecrets={s.envs.some((e) => e.vars.some((v) => v.secret))} />
        {!env.vars.length && <Empty icon="Variable" title="No variables yet" hint={<>Add one, then write <code className="font-mono text-fg-muted">{'{{name}}'}</code> in any tool input or text option.</>} />}
        <div className="space-y-1.5">
          {env.vars.map((v, i) => (
            <div key={i} className="group flex items-center gap-1">
              <TextInput value={v.key} placeholder="name" aria-label="Variable name" className={`w-[38%] font-mono ${dup.has(v.key) ? '!border-warn' : ''}`}
                onChange={(e) => save({ ...env, vars: env.vars.map((x, j) => (j === i ? { ...x, key: e.target.value.replace(/[^\w.-]/g, '') } : x)) })} />
              <TextInput value={v.value} placeholder={secretPending(v) ? (st.phase === 'loading' || st.phase === 'starting' ? 'loading…' : 'not available here: enter it again') : 'value'} aria-label="Variable value" type={v.secret && !reveal[i] ? 'password' : 'text'} className="flex-1 font-mono"
                onChange={(e) => save({ ...env, vars: env.vars.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
              <IconButton label={v.secret ? (reveal[i] ? 'Hide value' : 'Show value') : 'Mark as secret'} icon={v.secret ? (reveal[i] ? 'EyeOff' : 'Eye') : 'KeyRound'} active={v.secret}
                onClick={() => (v.secret ? setReveal({ ...reveal, [i]: !reveal[i] }) : save({ ...env, vars: env.vars.map((x, j) => (j === i ? { ...x, secret: true } : x)) }))} />
              <IconButton label="Copy {{name}}" icon="Copy" disabled={!v.key} onClick={() => copyText(`{{${v.key}}}`, 'Reference copied')} />
              <IconButton label="Delete variable" icon="X" onClick={() => save({ ...env, vars: env.vars.filter((_, j) => j !== i) })} />
            </div>
          ))}
        </div>
        {dup.size > 0 && <div className="mt-2 text-2xs text-warn">Duplicate names: the first one wins.</div>}
      </div>
      <div className="flex items-center gap-2 border-t border-line p-2">
        <Button onClick={() => save({ ...env, vars: [...env.vars, { key: '', value: '' }] })}><Icon name="Plus" size={13} />Add variable</Button>
        <span className="ml-auto text-2xs text-fg-subtle" title={secretPlace(st)}>{env.vars.some((v) => v.secret) ? secretPlace(st) : 'Stored on this device'}</span>
      </div>
    </div>
  );
}
