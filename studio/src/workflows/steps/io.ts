/** Workflow inputs and outputs, fixed values and ZIP. */
import type { DataType } from '../model';
import { resolveDeep } from '../expr';
import { coerce, isFile, makeFile, tableToCsv, isTable, toText, type WfFile } from '../values';
import { choice, type StepKind } from './types';

export const INPUT_TYPES = choice(['any', 'Anything'], ['text', 'Text'], ['number', 'Number'], ['json', 'JSON'], ['boolean', 'Yes / no'], ['choice', 'Choice'], ['file', 'File'], ['files', 'Files'], ['table', 'Table (CSV)']);
export const inputPortType = (t: string): DataType => (t === 'file' || t === 'files' ? 'files' : t === 'choice' ? 'text' : (t as DataType) || 'text');

export const inputStep: StepKind = {
  kind: 'input', label: 'Workflow input', group: 'input-output', icon: 'LogIn',
  description: 'A value given when the workflow runs: text, number, JSON, yes/no, a choice, or files. Its step name is the input\'s name, so {{inputs.<name>}} reads it.',
  settings: [
    { id: 'type', label: 'Type', kind: 'select', choices: INPUT_TYPES, default: 'text' },
    { id: 'label', label: 'Label', kind: 'text', help: 'Shown in the run form.' },
    { id: 'choices', label: 'Choices', kind: 'text', placeholder: 'small, medium, large', showIf: (s) => s.type === 'choice', help: 'Separate with commas.' },
    { id: 'default', label: 'Default', kind: 'textarea', help: 'Used when the run form leaves this empty. Not used for files.' },
    { id: 'required', label: 'Required', kind: 'toggle', default: false },
  ],
  create: () => ({ settings: { type: 'text', default: '', required: false } }),
  ports: (step) => ({ inputs: [], outputs: [{ id: 'value', label: 'Value', type: inputPortType(step.settings.type), primary: true }] }),
  async run(ctx) {
    const t = ctx.settings.type ?? 'text';
    let v = ctx.given[ctx.step.id];
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) v = t === 'file' || t === 'files' ? undefined : ctx.settings.default;
    if ((v === undefined || v === '') && ctx.settings.required) throw new Error(`The workflow input "${ctx.settings.label || ctx.step.id}" needs a value.`);
    if (v === undefined || v === '') return { value: t === 'text' || t === 'choice' ? '' : undefined };
    if (t === 'choice') {
      const list = String(ctx.settings.choices ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (list.length && !list.includes(String(v))) throw new Error(`"${v}" is not one of the choices for ${ctx.step.id}: ${list.join(', ')}.`);
    }
    if ((t === 'file' || t === 'files') && Array.isArray(v)) v = v.map((f) => (f instanceof File ? makeFile(f, f.name, f.type) : f));
    else if ((t === 'file' || t === 'files') && v instanceof File) v = [makeFile(v, v.name, v.type)];
    return { value: await coerce(v, inputPortType(t), `input ${ctx.step.id}`) };
  },
};

export const SAVE_CHOICES = choice(['none', 'Keep in the run only'], ['download', 'Download'], ['save-as', 'Save As (choose where)'], ['cloud', 'Save to cloud']);

export const outputStep: StepKind = {
  kind: 'output', label: 'Workflow output', group: 'input-output', icon: 'LogOut',
  description: 'A result of the workflow, shown after a run and returned by sub-workflow calls. It can also download or save the value as a file.',
  settings: [
    { id: 'save', label: 'When the run ends', kind: 'select', choices: SAVE_CHOICES, default: 'none', help: 'Save As and Save to cloud ask where to save when the run reaches this step. Save to cloud uses a cloud account connected in the app.' },
    { id: 'filename', label: 'File name', kind: 'text', placeholder: 'result.txt', showIf: (s) => s.save && s.save !== 'none', help: 'Templates allowed, for example report-{{inputs.city}}.json. For several files each keeps its own name.' },
  ],
  create: () => ({ settings: { save: 'none' } }),
  ports: () => ({ inputs: [{ id: 'value', label: 'Value', type: 'any', required: true }], outputs: [{ id: 'value', label: 'Value', type: 'any', primary: true }] }),
  async run(ctx) {
    const v = ctx.inputs.value;
    const how = ctx.settings.save ?? 'none';
    if (how !== 'none' && v !== undefined) {
      if (!ctx.host.saveFile) ctx.log('Saving files is not available here; the value is kept in the run.');
      else {
        const files = await asFiles(v, String(ctx.settings.filename || ''));
        for (const f of files) {
          const where = await ctx.host.saveFile(files.length === 1 && ctx.settings.filename ? String(ctx.settings.filename) : f.name, f.blob, how);
          ctx.log(`Saved ${f.name}${where ? ` (${where})` : ''}.`);
        }
      }
    }
    return { value: v };
  },
};

async function asFiles(v: unknown, name: string): Promise<WfFile[]> {
  if (isFile(v)) return [v];
  if (Array.isArray(v) && v.length && v.every(isFile)) return v as WfFile[];
  if (isTable(v)) return [makeFile(new Blob([tableToCsv(v)], { type: 'text/csv' }), name || 'table.csv')];
  if (typeof v === 'string') return [makeFile(new Blob([v], { type: 'text/plain' }), name || 'result.txt')];
  return [makeFile(new Blob([toText(v)], { type: 'application/json' }), name || 'result.json')];
}

export const valueStep: StepKind = {
  kind: 'value', label: 'Value', group: 'input-output', icon: 'TextCursorInput',
  description: 'A fixed value or a text built from a template, such as "Hello {{inputs.name}}". JSON values are parsed.',
  settings: [
    { id: 'type', label: 'Type', kind: 'select', choices: choice(['text', 'Text'], ['json', 'JSON'], ['number', 'Number'], ['boolean', 'Yes / no'], ['table', 'Table (CSV)']), default: 'text' },
    { id: 'value', label: 'Value', kind: 'textarea', raw: true, help: 'Templates allowed. A value that is exactly one {{expression}} keeps its type. For JSON, templates inside strings are filled in field by field, so {"n": "{{inputs.n}}"} keeps n a number.' },
  ],
  create: () => ({ settings: { type: 'text', value: '' } }),
  ports: (step) => ({ inputs: [], outputs: [{ id: 'value', label: 'Value', type: (step.settings.type as DataType) ?? 'text', primary: true }] }),
  async run(ctx) {
    const raw = ctx.settings.value ?? '';
    const type = (ctx.settings.type as DataType) ?? 'text';
    const info = { missing: new Set<string>() };
    if (type === 'json' && typeof raw === 'string' && /^\s*[[{]/.test(raw)) {
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { parsed = undefined; }
      if (parsed !== undefined) return { value: resolveDeep(parsed, ctx.scope, info) };
    }
    return { value: await coerce(resolveDeep(raw, ctx.scope, info), type, 'value') };
  },
};

export const zipStep: StepKind = {
  kind: 'zip', label: 'Make ZIP', group: 'transform', icon: 'FileArchive',
  description: 'Packs files into one ZIP archive. Files with the same name get -1, -2 added.',
  settings: [
    { id: 'name', label: 'Archive name', kind: 'text', default: 'files.zip' },
    { id: 'level', label: 'Compression', kind: 'select', choices: choice(['0', 'Store (fastest)'], ['6', 'Normal'], ['9', 'Smallest']), default: '6', help: 'Images and PDFs are already compressed; Store is usually as small.' },
  ],
  create: () => ({ settings: { name: 'files.zip', level: '6' } }),
  ports: () => ({ inputs: [{ id: 'files', label: 'Files', type: 'files', required: true }], outputs: [{ id: 'file', label: 'ZIP', type: 'files', primary: true }] }),
  async run(ctx) {
    const { zipSync } = await import('fflate');
    const files = (ctx.inputs.files ?? []) as WfFile[];
    const entries: Record<string, Uint8Array> = {};
    for (const f of files) {
      let name = f.name, n = 1;
      while (entries[name]) name = f.name.replace(/(\.[^.]*)?$/, `-${n++}$1`);
      entries[name] = new Uint8Array(await f.blob.arrayBuffer());
    }
    const level = Number(ctx.settings.level ?? 6) as 0 | 6 | 9;
    const name = String(ctx.settings.name || 'files.zip');
    return { file: [makeFile(new Blob([zipSync(entries, { level })], { type: 'application/zip' }), name.endsWith('.zip') ? name : `${name}.zip`)] };
  },
};
