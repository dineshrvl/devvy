import { useState } from 'react';
import { useStore } from '~/state/store';
import type { Environment } from '~/core/variables';
import { Button, Empty, Icon, IconButton, Select, TextInput } from '~/components/ui';
import { copyText } from '~/lib/util';

const uid = () => Math.random().toString(36).slice(2, 9);

export function VariablesPane() {
  const s = useStore();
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
        {!env.vars.length && <Empty icon="Variable" title="No variables yet" hint={<>Add one, then write <code className="font-mono text-fg-muted">{'{{name}}'}</code> in any tool input or text option.</>} />}
        <div className="space-y-1.5">
          {env.vars.map((v, i) => (
            <div key={i} className="group flex items-center gap-1">
              <TextInput value={v.key} placeholder="name" aria-label="Variable name" className={`w-[38%] font-mono ${dup.has(v.key) ? '!border-warn' : ''}`}
                onChange={(e) => save({ ...env, vars: env.vars.map((x, j) => (j === i ? { ...x, key: e.target.value.replace(/[^\w.-]/g, '') } : x)) })} />
              <TextInput value={v.value} placeholder="value" aria-label="Variable value" type={v.secret && !reveal[i] ? 'password' : 'text'} className="flex-1 font-mono"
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
        <span className="ml-auto text-2xs text-fg-subtle">Stored on this device</span>
      </div>
    </div>
  );
}
