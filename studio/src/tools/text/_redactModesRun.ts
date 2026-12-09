// Run functions of _redactModes.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { maskKeep } from '~/tools/_shared/ids';
import { redactFile, Redactor, type Finding, type RedactOptions } from './_redact';

const NAMES: Record<string, string> = { email: 'Email addresses', phone: 'Phone numbers', card: 'Card numbers', iban: 'IBANs', id: 'National ID numbers', ip: 'IP addresses', url: 'Links', secret: 'Secrets and tokens', entropy: 'Random-looking strings', custom: 'Custom matches' };

/** Results too large for the on-screen editor are offered as a file, with a preview. */
const BIG = 1_500_000;
const PREVIEW = 100_000;

function options(o: Record<string, any>): RedactOptions {
  return { ...o, keepFirst: Number(o.keepFirst ?? 0), keepLast: Number(o.keepLast ?? 4) } as RedactOptions;
}

/** Run over the chosen file (in slices) or the text. */
async function runOn(ctx: RunContext, o: RedactOptions): Promise<{ r: Redactor; text?: string; blob?: Blob; name: string }> {
  const f = ctx.files.file?.[0];
  if (f) {
    const { parts, redactor } = await redactFile(f, o, { signal: ctx.signal });
    const blob = new Blob(parts, { type: 'text/plain;charset=utf-8' });
    const dot = f.name.lastIndexOf('.');
    const name = dot > 0 ? `${f.name.slice(0, dot)}-redacted${f.name.slice(dot)}` : `${f.name}-redacted.txt`;
    return { r: redactor, blob, text: blob.size <= BIG ? parts.join('') : undefined, name };
  }
  const s = ctx.input.src ?? '';
  if (!s.trim()) throw new Idle();
  const r = new Redactor(o);
  return { r, text: r.run(s), name: 'redacted.txt' };
}

function resultParts(res: { r: Redactor; text?: string; blob?: Blob; name: string }, title: string): { title: string; output: Output }[] {
  if (res.text !== undefined) return [{ title, output: { kind: 'code', value: res.text, filename: res.name } }];
  return [
    { title: `${title} file`, output: { kind: 'files', files: [{ blob: res.blob!, filename: res.name }] } },
    { title: 'Preview', output: { kind: 'code', value: '', filename: res.name } },
  ];
}
async function withPreview(parts: { title: string; output: Output }[], blob?: Blob) {
  const p = parts.find((x) => x.title === 'Preview');
  if (p && blob) (p.output as { value: string }).value = `${await blob.slice(0, PREVIEW).text()}\n\n… (the rest is in the file)`;
  return parts;
}

function summary(r: Redactor, extra: { label: string; value: string }[] = []): Output {
  const tagRows = Object.entries(r.byTag).filter(([tag]) => !['EMAIL', 'PHONE', 'CARD', 'IBAN', 'IP', 'URL', 'CUSTOM'].includes(tag))
    .map(([tag, n]) => ({ label: r.names.get(tag) ?? tag, value: fmt(n) }));
  return { kind: 'kv', hero: true, rows: [
    { label: 'Items redacted', value: fmt(r.total) },
    ...Object.entries(r.counts).map(([k, n]) => ({ label: NAMES[k] ?? k, value: fmt(n) })),
    ...tagRows, ...extra,
  ] };
}

/** A finding as shown in a table: secrets keep only a few characters at each end, and a key block only its first line. */
export function shownValue(f: Finding): string {
  const v = f.tag === 'PRIVATE_KEY' ? f.value.split('\n')[0] : f.value.replace(/\s+/g, ' ');
  const masked = f.kind === 'secret' || f.kind === 'entropy' ? (f.tag === 'PRIVATE_KEY' ? v : maskKeep(v, 4, 4)) : maskKeep(v, 0, 4);
  return masked.length > 80 ? `${masked.slice(0, 77)}...` : masked;
}

export async function runTextRedactor(ctx: RunContext): Promise<Output> {
  const res = await runOn(ctx, options(ctx.opt));
  const parts = await withPreview(resultParts(res, `Redacted (${fmt(res.r.total)})`), res.blob);
  parts.push({ title: 'Summary', output: summary(res.r) });
  if (ctx.opt.style === 'pseudonym' && ctx.opt.showMap) {
    parts.push({ title: 'Placeholders', output: { kind: 'table', columns: ['Placeholder', 'Original'], rows: [...res.r.originals], filename: 'placeholders.csv' } });
  }
  return { kind: 'multi', parts };
}

export async function runSecretScanner(ctx: RunContext): Promise<Output> {
  const p = !!ctx.opt.personal;
  const o: RedactOptions = { secrets: true, entropy: ctx.opt.entropy !== false, emails: p, cards: p, ibans: p, ids: p ? 'all' : 'off', style: 'label' };
  const res = await runOn(ctx, o);
  const rows = res.r.findings.map((f) => [f.line, f.name, shownValue(f)]);
  const parts: { title: string; output: Output }[] = [
    { title: `Found (${fmt(res.r.total)})`, output: rows.length ? { kind: 'table', columns: ['Line', 'What', 'Value (masked)'], rows, filename: 'secrets-found.csv' } : { kind: 'kv', rows: [{ label: 'Found', value: 'Nothing that looks like a secret' }] } },
    ...await withPreview(resultParts(res, 'Redacted'), res.blob),
    { title: 'Summary', output: summary(res.r) },
  ];
  return { kind: 'multi', parts };
}
