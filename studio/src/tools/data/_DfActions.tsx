/**
 * DataFrame Studio's no-code actions: a small form per action that writes pandas code (_dfCode.ts)
 * into a new cell and runs it.
 */
import { Fragment, useMemo, useState } from 'react';
import { Button, Icon, Select, TextInput } from '~/components/ui';
import {
  AGGS, castCode, dropColumnsCode, FILTER_OPS, filterCode, groupCode, kindOf, mergeCode, missingCode, pivotCode, profileCode, renameCode, sortCode,
  type Agg, type CastTo, type FillMethod, type FilterOp, type How,
} from './_dfCode';
import type { Frame } from './_pyRuntime';

export type ActionId = 'profile' | 'filter' | 'sort' | 'group' | 'pivot' | 'merge' | 'missing' | 'types' | 'rename' | 'drop';
export const ACTIONS: { value: ActionId; label: string }[] = [
  { value: 'profile', label: 'Profile' }, { value: 'filter', label: 'Filter rows' }, { value: 'sort', label: 'Sort' },
  { value: 'group', label: 'Group by and aggregate' }, { value: 'pivot', label: 'Pivot' }, { value: 'merge', label: 'Merge two DataFrames' },
  { value: 'missing', label: 'Fill or drop missing values' }, { value: 'types', label: 'Change a column type' },
  { value: 'rename', label: 'Rename columns' }, { value: 'drop', label: 'Drop columns' },
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex min-w-[9rem] flex-col gap-1 text-[11.5px] text-fg-muted">{label}{children}</label>;
}

function Picks({ options, value, onChange, label }: { options: string[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <fieldset className="flex max-h-28 min-w-[10rem] flex-col overflow-auto rounded-md border border-line bg-raised px-2 py-1 text-xs scroll-thin">
      <legend className="px-1 text-[11.5px] text-fg-muted">{label}</legend>
      {options.map((o) => (
        <label key={o} className="flex items-center gap-1.5 py-0.5">
          <input type="checkbox" checked={value.includes(o)} onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((x) => x !== o))} />
          <span className="truncate">{o}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function DfActions({ frames, onCode, onClose, initial = 'profile' }: { frames: Frame[]; onCode: (code: string) => void; onClose: () => void; initial?: ActionId }) {
  const [action, setAction] = useState<ActionId>(initial);
  const [df, setDf] = useState(frames.find((f) => f.name === 'df')?.name ?? frames[0]?.name ?? 'df');
  const frame = frames.find((f) => f.name === df);
  const cols = useMemo(() => frame?.columns.map((c) => c.name) ?? [], [frame]);
  const kind = (c: string) => kindOf(frame?.columns.find((x) => x.name === c)?.dtype);
  const [c1, setC1] = useState(''); const [c2, setC2] = useState(''); const [c3, setC3] = useState('');
  const [op, setOp] = useState<FilterOp>('==');
  const [value, setValue] = useState('');
  const [many, setMany] = useState<string[]>([]);
  const [agg, setAgg] = useState<Agg>('sum');
  const [desc, setDesc] = useState(false);
  const [how, setHow] = useState<How>('left');
  const [right, setRight] = useState(frames.find((f) => f.name !== df)?.name ?? '');
  const [fill, setFill] = useState<FillMethod>('value');
  const [cast, setCast] = useState<CastTo>('number');
  const [renames, setRenames] = useState<Record<string, string>>({});
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState('');
  const pick = (v: string) => v || cols[0] || '';
  const colChoices = cols.map((c) => ({ value: c, label: c }));
  const rightCols = frames.find((f) => f.name === right)?.columns.map((c) => ({ value: c.name, label: c.name })) ?? [];

  const make = (): string => {
    const out = keep ? df : `${df}_result`;
    switch (action) {
      case 'profile': return profileCode(df);
      case 'filter': return filterCode(df, pick(c1), op, value, kind(pick(c1)), out);
      case 'sort': return sortCode(df, (many.length ? many : [pick(c1)]).map((column) => ({ column, desc })), out);
      case 'group': return groupCode(df, many.length ? many : [pick(c1)], c2 ? [{ column: c2, fn: agg }] : [], `${df}_grouped`);
      case 'pivot': return pivotCode(df, pick(c1), c2 || cols[1] || pick(c1), c3 || cols[2] || pick(c1), agg);
      case 'merge': if (!right) throw new Error('Load a second file first: a merge needs two DataFrames.'); return mergeCode(df, right, pick(c1), c2 || rightCols[0]?.value || pick(c1), how);
      case 'missing': return missingCode(df, many, fill, value, many[0] ? kind(many[0]) : 'text');
      case 'types': return castCode(df, pick(c1), cast);
      case 'rename': return renameCode(df, renames);
      case 'drop': if (!many.length) throw new Error('Choose the columns to drop.'); return dropColumnsCode(df, many);
      default: return '';
    }
  };
  const submit = () => { try { setError(''); onCode(make()); } catch (e) { setError((e as Error).message); } };

  return (
    <div className="rounded-lg border border-line bg-panel p-3 text-xs" role="region" aria-label="Action" data-testid="df-actions">
      <div className="mb-2 flex flex-wrap items-end gap-2">
        <Field label="Action"><Select aria-label="Action" value={action} onChange={(v) => { setAction(v as ActionId); setMany([]); setError(''); }} choices={ACTIONS} /></Field>
        <Field label="DataFrame"><Select aria-label="DataFrame" value={df} onChange={setDf} choices={frames.map((f) => ({ value: f.name, label: `${f.name} (${f.rows.toLocaleString()} × ${f.cols})` }))} /></Field>
        <div className="ml-auto flex gap-1"><Button onClick={submit}><Icon name="Play" size={13} />Add as a cell and run</Button><Button onClick={onClose}>Close</Button></div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {action === 'filter' && <>
          <Field label="Column"><Select aria-label="Column" value={pick(c1)} onChange={setC1} choices={colChoices} /></Field>
          <Field label="Condition"><Select aria-label="Condition" value={op} onChange={(v) => setOp(v as FilterOp)} choices={FILTER_OPS} /></Field>
          {op !== 'isna' && op !== 'notna' && <Field label="Value"><TextInput aria-label="Value" value={value} onChange={(e) => setValue(e.target.value)} /></Field>}
        </>}
        {action === 'sort' && <>
          <Picks label="Sort by, in this order" options={cols} value={many} onChange={setMany} />
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={desc} onChange={(e) => setDesc(e.target.checked)} />Largest first</label>
        </>}
        {action === 'group' && <>
          <Picks label="Group by" options={cols} value={many} onChange={setMany} />
          <Field label="Aggregate column"><Select aria-label="Aggregate column" value={c2} onChange={setC2} choices={[{ value: '', label: 'Count rows' }, ...colChoices]} /></Field>
          <Field label="With"><Select aria-label="Aggregation" value={agg} onChange={(v) => setAgg(v as Agg)} choices={AGGS.map((a) => ({ value: a, label: a }))} /></Field>
        </>}
        {action === 'pivot' && <>
          <Field label="Rows (index)"><Select aria-label="Rows" value={pick(c1)} onChange={setC1} choices={colChoices} /></Field>
          <Field label="Columns"><Select aria-label="Columns" value={c2 || cols[1] || ''} onChange={setC2} choices={colChoices} /></Field>
          <Field label="Values"><Select aria-label="Values" value={c3 || cols[2] || ''} onChange={setC3} choices={colChoices} /></Field>
          <Field label="With"><Select aria-label="Aggregation" value={agg} onChange={(v) => setAgg(v as Agg)} choices={AGGS.map((a) => ({ value: a, label: a }))} /></Field>
        </>}
        {action === 'merge' && <>
          <Field label="With"><Select aria-label="Right DataFrame" value={right} onChange={setRight} choices={frames.filter((f) => f.name !== df).map((f) => ({ value: f.name, label: f.name }))} /></Field>
          <Field label={`Key in ${df}`}><Select aria-label="Left key" value={pick(c1)} onChange={setC1} choices={colChoices} /></Field>
          <Field label={`Key in ${right || 'the other'}`}><Select aria-label="Right key" value={c2 || rightCols[0]?.value || ''} onChange={setC2} choices={rightCols} /></Field>
          <Field label="Keep"><Select aria-label="Join type" value={how} onChange={(v) => setHow(v as How)} choices={[{ value: 'left', label: `Every row of ${df}` }, { value: 'inner', label: 'Rows in both' }, { value: 'outer', label: 'Rows in either' }, { value: 'right', label: `Every row of ${right || 'the other'}` }]} /></Field>
        </>}
        {action === 'missing' && <>
          <Picks label="Columns (none: all)" options={cols} value={many} onChange={setMany} />
          <Field label="How"><Select aria-label="How" value={fill} onChange={(v) => setFill(v as FillMethod)} choices={[{ value: 'value', label: 'Fill with a value' }, { value: 'mean', label: 'Fill with the mean' }, { value: 'median', label: 'Fill with the median' }, { value: 'mode', label: 'Fill with the most common' }, { value: 'ffill', label: 'Fill from the row above' }, { value: 'bfill', label: 'Fill from the row below' }, { value: 'drop', label: 'Drop rows with missing values' }]} /></Field>
          {fill === 'value' && <Field label="Value"><TextInput aria-label="Fill value" value={value} onChange={(e) => setValue(e.target.value)} /></Field>}
        </>}
        {action === 'types' && <>
          <Field label="Column"><Select aria-label="Column" value={pick(c1)} onChange={setC1} choices={colChoices} /></Field>
          <Field label="To"><Select aria-label="New type" value={cast} onChange={(v) => setCast(v as CastTo)} choices={[{ value: 'number', label: 'Number' }, { value: 'integer', label: 'Whole number' }, { value: 'text', label: 'Text' }, { value: 'date', label: 'Date and time' }, { value: 'category', label: 'Category' }, { value: 'bool', label: 'True / false' }]} /></Field>
        </>}
        {action === 'rename' && (
          <div className="grid max-h-36 grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 overflow-auto scroll-thin">
            {cols.map((c) => <Fragment key={c}><span className="truncate text-fg-muted">{c}</span><TextInput aria-label={`New name for ${c}`} placeholder={c} value={renames[c] ?? ''} onChange={(e) => setRenames({ ...renames, [c]: e.target.value })} /></Fragment>)}
          </div>
        )}
        {action === 'drop' && <Picks label="Columns to drop" options={cols} value={many} onChange={setMany} />}
        {(action === 'filter' || action === 'sort') && <label className="flex items-center gap-1.5"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Replace {df} with the result</label>}
      </div>
      {error && <div role="alert" className="mt-2 text-danger">{error}</div>}
    </div>
  );
}
