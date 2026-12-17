import { useRef, useState } from 'react';
import { useStore } from '~/state/store';
import type { Environment } from '~/core/variables';
import { Button, Empty, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { copyText } from '~/lib/util';
import { secretPending, type SecretStatus } from '~/core/secretValues';
import { useSecretStatus } from '~/state/useSecretStatus';
import { memoryOnly, resolveLegacySecrets, retryKeychain, setMemoryOnly } from '~/state/secrets';
import { LegacySecretsNote } from '~/components/LegacySecretsNote';
import type { ImportedVariables } from '~/core/variableImport';

// Loaded when a file is imported.
const importLib = () => import('~/core/variableImport');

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
  // A long list (logins for many environments and tools): find a variable by a part of its name.
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase();
  const fileRef = useRef<HTMLInputElement>(null);
  const [imp, setImp] = useState<{ name: string; text: string; prefix: string; got?: ImportedVariables; error?: string } | null>(null);
  const readImport = async (name: string, text: string, prefix: string) => {
    try { setImp({ name, text, prefix, got: await (await importLib()).variablesFromFile(name, text, prefix) }); }
    catch (e) { setImp({ name, text, prefix, error: e instanceof Error ? e.message : String(e) }); }
  };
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
        {!env.vars.length && !imp && <Empty icon="Variable" title="No variables yet" hint={<>Add one, then write <code className="font-mono text-fg-muted">{'{{name}}'}</code> in any tool input or text option.</>} />}
        {env.vars.length >= 6 && (
          <div className="mb-2 flex items-center gap-1.5">
            <TextInput value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Find among ${env.vars.length} variables`} aria-label="Find a variable" className="min-w-0 flex-1" data-testid="variables-find" />
            {needle && <span className="shrink-0 text-2xs text-fg-subtle" data-testid="variables-find-count">{env.vars.filter((v) => v.key.toLowerCase().includes(needle)).length} shown</span>}
          </div>
        )}
        <div className="space-y-1.5">
          {env.vars.map((v, i) => (needle && !v.key.toLowerCase().includes(needle) ? null : (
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
          )))}
          {!!needle && !env.vars.some((v) => v.key.toLowerCase().includes(needle)) && <div className="px-1 py-3 text-center text-xs text-fg-subtle">No variable has “{find.trim()}” in its name.</div>}
        </div>
        {dup.size > 0 && <div className="mt-2 text-2xs text-warn">Duplicate names: the first one wins.</div>}
        {imp && (
          <div className="mt-3 space-y-2 rounded-md border border-line bg-raised p-2.5 text-xs" data-testid="variables-import">
            <div className="font-medium">Import from {imp.name}</div>
            <label className="flex items-center gap-2">
              <span className="shrink-0 text-fg-muted">Name prefix</span>
              <TextInput value={imp.prefix} placeholder="such as prod_ (optional)" aria-label="Name prefix" className="min-w-0 flex-1 font-mono"
                onChange={(e) => void readImport(imp.name, imp.text, e.target.value.replace(/[^\w]/g, ''))} />
            </label>
            <div className="text-2xs text-fg-subtle">Nested names are joined with “_”, so <code className="font-mono">db: {'{'}host{'}'}</code> becomes <code className="font-mono">{imp.prefix}db_host</code>.</div>
            {imp.error ? <div className="text-warn" data-testid="variables-import-error">{imp.error}</div> : imp.got && (
              <>
                <div className="max-h-40 overflow-auto font-mono text-2xs text-fg-muted scroll-thin" data-testid="variables-import-preview">
                  {imp.got.vars.map((v) => <div key={v.key}>{v.key}{v.secret ? '  (secret)' : ''}{env.vars.some((x) => x.key === v.key) ? '  replaces the current value' : ''}</div>)}
                </div>
                {imp.got.skipped > 0 && <div className="text-2xs text-fg-subtle">{imp.got.skipped} empty or placeholder value{imp.got.skipped === 1 ? '' : 's'} (such as CHANGE_ME) left out.</div>}
              </>
            )}
            <div className="flex gap-2">
              <Button variant="primary" disabled={!imp.got?.vars.length} data-testid="variables-import-confirm" onClick={() => void importLib().then((m) => { save({ ...env, vars: m.mergeVariables(env.vars, imp.got!.vars) }); setImp(null); })}>
                Import {imp.got?.vars.length ?? 0} variable{imp.got?.vars.length === 1 ? '' : 's'} into {env.name}</Button>
              <Button onClick={() => setImp(null)}>Cancel</Button>
            </div>
            <div className="text-2xs text-fg-subtle">Values are read on this computer and kept like any variable (secret ones in the secure store). The file is not kept.</div>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-line p-2">
        <Button onClick={() => save({ ...env, vars: [...env.vars, { key: '', value: '' }] })}><Icon name="Plus" size={13} />Add variable</Button>
        <Button onClick={() => fileRef.current?.click()} title="Variables from a .env, YAML or JSON file"><Icon name="Upload" size={13} />Import…</Button>
        <input ref={fileRef} type="file" accept=".env,.yaml,.yml,.json,.txt,text/plain" hidden aria-label="Variables file" data-testid="variables-import-file"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void f.text().then((t) => readImport(f.name, t, imp?.prefix ?? '')); }} />
        <span className="ml-auto text-2xs text-fg-subtle" title={secretPlace(st)}>{env.vars.some((v) => v.secret) ? secretPlace(st) : 'Stored on this device'}</span>
      </div>
    </div>
  );
}
