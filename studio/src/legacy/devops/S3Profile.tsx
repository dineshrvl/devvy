/** The S3 credentials form, used by the S3 screen. Profiles are stored through '@/lib/connections'. */
import { useEffect, useState } from 'react';
import axios from 'axios';
import { Button, Field, Icon, MissingVars, Note, SecretInput, SecretNotice, TextInput, errorText, isUnreachable } from '@/kit';
import { connectionSecretsSecure, resolveConnection, useKeepSecrets } from '@/lib/connections';
import { Modal, Spinner } from './ui';
import { S3_ENDPOINT_PRESETS, S3_PROBLEM_TEXT, S3_REGIONS, classifyS3Error, newS3Profile, s3Credentials, s3ProfileProblems, type S3Profile } from './core';

export type S3Test = { state: 'idle' } | { state: 'running' } | { state: 'ok'; buckets: number } | { state: 'failed'; text: string; detail: string; missing: string[] };

/** Read-only check of a profile: lists buckets. Variables are resolved first. */
export async function testS3Profile(profile: S3Profile): Promise<S3Test> {
  const { value, missing } = resolveConnection(profile);
  if (missing.length) return { state: 'failed', text: 'Some variables are not defined in the active environment.', detail: '', missing };
  try {
    const r = await axios.post('/api/s3/list-buckets', s3Credentials(value));
    return { state: 'ok', buckets: Array.isArray(r?.data?.buckets) ? r.data.buckets.length : 0 };
  } catch (e) {
    const detail = errorText(e);
    return { state: 'failed', text: S3_PROBLEM_TEXT[classifyS3Error(detail, isUnreachable(e))], detail, missing: [] };
  }
}

export function S3ProfileDialog({ open, profile, names, onClose, onSave, onDelete }: {
  open: boolean; profile: S3Profile | null; names: string[]; onClose: () => void; onSave: (p: S3Profile) => void; onDelete?: (p: S3Profile) => void;
}) {
  const [p, setP] = useState<S3Profile>(() => profile ?? newS3Profile());
  const [test, setTest] = useState<S3Test>({ state: 'idle' });
  const [keep, setKeep] = useKeepSecrets();
  useEffect(() => { if (open) { setP(profile ?? newS3Profile({ name: names.length ? '' : 'default' })); setTest({ state: 'idle' }); } }, [open, profile]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<S3Profile>) => { setP((cur) => ({ ...cur, ...patch })); setTest({ state: 'idle' }); };
  const problems = s3ProfileProblems(p);
  const name = p.name.trim();
  const nameProblem = !name ? 'Give the profile a name.' : names.some((n) => n.toLowerCase() === name.toLowerCase() && n !== profile?.name) ? `Another profile is already named "${name}".` : '';
  const runTest = async () => { setTest({ state: 'running' }); setTest(await testS3Profile(p)); };
  return (
    <Modal open={open} onClose={onClose} title={profile ? 'Edit S3 profile' : 'New S3 profile'} wide
      footer={<>
        {profile && onDelete && <Button variant="danger" className="mr-auto" onClick={() => onDelete(profile)}><Icon name="Trash2" size={13} />Delete profile</Button>}
        <Button onClick={runTest} disabled={problems.length > 0 || test.state === 'running'}>{test.state === 'running' ? <Spinner /> : <Icon name="PlugZap" size={13} />}Test connection</Button>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!!nameProblem} onClick={() => onSave({ ...p, name, accessKeyId: p.accessKeyId.trim(), region: p.region.trim() || 'us-east-1', endpoint: (p.endpoint ?? '').trim() })}>Save profile</Button>
      </>}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-2xs text-fg-muted">Start from</span>
          {S3_ENDPOINT_PRESETS.map((pre) => (
            <Button key={pre.label} className="h-6" onClick={() => set({ endpoint: pre.endpoint, region: pre.region, ...(pre.accessKeyId ? { accessKeyId: pre.accessKeyId, secretAccessKey: pre.secretAccessKey } : {}), name: p.name || pre.label })}>{pre.label}</Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Profile name" hint={nameProblem || undefined}><TextInput value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="prod-readonly" /></Field>
          <Field label="Region" hint="AWS region of the buckets. Cloudflare R2 uses auto.">
            <TextInput value={p.region} onChange={(e) => set({ region: e.target.value })} placeholder="us-east-1" list="devvy-s3-regions" className="font-mono" />
            <datalist id="devvy-s3-regions">{S3_REGIONS.map((r) => <option key={r} value={r} />)}</datalist>
          </Field>
          <Field label="Access key ID" hint="A value or a {{variable}}.">
            <TextInput value={p.accessKeyId} onChange={(e) => set({ accessKeyId: e.target.value })} placeholder="AKIA... or {{aws_access_key_id}}" autoComplete="off" className="font-mono" />
          </Field>
          <Field label="Secret access key" hint="A value (kept in memory) or a secret {{variable}}.">
            <SecretInput value={p.secretAccessKey} onChange={(v) => set({ secretAccessKey: v })} placeholder="Secret or {{aws_secret_access_key}}" />
          </Field>
          <Field label="Endpoint URL" className="col-span-2" hint="Leave empty for Amazon S3. Set it for LocalStack (http://localhost:4566), MinIO, Cloudflare R2 and other S3-compatible stores; they are addressed path-style.">
            <TextInput value={p.endpoint ?? ''} onChange={(e) => set({ endpoint: e.target.value })} placeholder="https://s3.example.internal" className="font-mono" />
          </Field>
        </div>
        <SecretNotice keep={keep} onKeep={setKeep} secure={connectionSecretsSecure()} what="Secret access keys typed here" />
        <Note>
          The best way to keep a key across restarts: define a secret variable (for example <code className="font-mono">aws_secret_access_key</code>) in Variables and enter <code className="font-mono">{'{{aws_secret_access_key}}'}</code> here.
          Temporary credentials with a session token (STS, SSO) are not supported by the backend yet; use a long-lived access key.
          Requests go from the local Devvy backend to the store, signed with Signature V4.
        </Note>
        {problems.length > 0 && <Note tone="warn">{problems.join(' ')}</Note>}
        {test.state === 'ok' && <Note tone="ok">Connected. {test.buckets} bucket{test.buckets === 1 ? '' : 's'} visible to these credentials.</Note>}
        {test.state === 'failed' && <>
          <Note tone="danger">{test.text}{test.detail && <div className="mt-1 break-all font-mono text-2xs opacity-80">{test.detail}</div>}</Note>
          <MissingVars names={test.missing} />
        </>}
      </div>
    </Modal>
  );
}
