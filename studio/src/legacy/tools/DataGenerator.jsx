import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Button, Empty, Handle, Icon, IconButton, Note, PaneHead, Panel, PanelGroup, Segmented, Select, Switch, TextInput, Toolbar,
  CopyButton, cn, download, editorOptions, formatBytes, readOnlyEditorOptions,
} from '@/kit';
import { SAVE_TYPES, pickFile, saveOut, saveVerb } from '@/data/save';
import { FORMATS_OUT, PRESETS, SAMPLE_SCHEMA, SQL_DIALECTS, TYPES, TYPE_BY_ID, defaultOpts, guessType, newField } from '@/data/datagen';

/**
 * Data Generator: realistic test data from a list of fields or a JSON Schema.
 * Rows and the output file are built in data/datagen.worker.js, so a million rows do not
 * block the page. Only the first rows are shown; Download gives the whole file.
 */

const MAX_ROWS = 1_000_000;
const LIVE_ROWS = 2_000;
const PREVIEW_ROWS = 100;
const TEMPLATES_KEY = 'devvy:datagen:templates';

const LOCALES = ['en', 'en_US', 'en_GB', 'en_AU', 'en_CA', 'en_IN', 'en_IE', 'en_ZA', 'de', 'de_AT', 'de_CH', 'fr', 'fr_BE', 'fr_CA', 'fr_CH', 'es', 'es_MX', 'it', 'pt_BR', 'pt_PT', 'nl', 'nl_BE',
  'sv', 'nb_NO', 'da', 'fi', 'pl', 'cs_CZ', 'sk', 'hu', 'ro', 'hr', 'el', 'tr', 'ru', 'uk', 'he', 'ar', 'fa', 'ur', 'ta_IN', 'bn_BD', 'ne', 'th', 'vi', 'id_ID', 'ja', 'ko', 'zh_CN', 'zh_TW', 'af_ZA', 'zu_ZA', 'yo_NG'];
const localeLabel = (code) => {
  try { return `${new Intl.DisplayNames(['en'], { type: 'language' }).of(code.replace(/_/g, '-').replace(/-(latin|cyrl)$/, ''))} (${code})`; } catch { return code; }
};
const LOCALE_CHOICES = LOCALES.map((l) => ({ value: l, label: localeLabel(l) }));
const TYPE_CHOICES = TYPES.map((t) => ({ value: t.id, label: `${t.group}: ${t.label}` }));
const FORMAT_CHOICES = FORMATS_OUT.map((f) => ({ value: f.id, label: f.label }));

function loadTemplates() {
  try { const v = JSON.parse(localStorage.getItem(TEMPLATES_KEY) || '[]'); return Array.isArray(v) ? v.filter((t) => t && t.name && Array.isArray(t.fields)) : []; } catch { return []; }
}
function saveTemplates(list) {
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list)); return true; } catch { return false; }
}
const cleanFields = (fields) => fields.map(({ id, name, type, opts, nullPct }) => ({ id, name, type, opts, nullPct }));

function Labeled({ label, children, className }) {
  return <label className={cn('flex max-w-full items-center gap-1.5 text-xs text-fg-muted [&>*:last-child]:min-w-0', className)}><span className="whitespace-nowrap">{label}</span>{children}</label>;
}

function FieldRow({ field, index, count, onChange, onRemove, onMove, onDuplicate }) {
  const type = TYPE_BY_ID[field.type] || TYPE_BY_ID.word;
  const setOpt = (id, v) => onChange({ ...field, opts: { ...field.opts, [id]: v } });
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5 hover:bg-hover/40">
      <TextInput value={field.name} placeholder="field or a.b or tags[3]" aria-label="Field name" className="w-40 font-mono"
        onChange={(e) => onChange({ ...field, name: e.target.value })} />
      <Select className="w-48" value={type.id} choices={TYPE_CHOICES}
        onChange={(v) => onChange({ ...field, type: v, opts: defaultOpts(v) })} />
      {/* At least 20rem wide, so in a narrow pane the options move to a line of their own instead of running under "Null %". */}
      {type.opts.length > 0 && <div data-role="field-options" className="flex min-w-[min(100%,20rem)] flex-1 flex-wrap items-center gap-1.5">
        {type.opts.map((o) => (
          <Labeled key={o.id} label={o.label}>
            {o.kind === 'select'
              ? <Select className="w-36" value={String(field.opts?.[o.id] ?? o.default)} choices={o.choices} onChange={(v) => setOpt(o.id, v)} />
              : <TextInput type={o.kind === 'number' ? 'number' : 'text'} min={o.min} max={o.max} step="any" placeholder={o.placeholder}
                  value={field.opts?.[o.id] ?? ''} onChange={(e) => setOpt(o.id, e.target.value)}
                  className={cn(o.kind === 'number' ? 'w-20' : o.id === 'template' || o.id === 'formula' || o.id === 'values' || o.id === 'pattern' ? 'w-64 font-mono' : 'w-28')} />}
          </Labeled>
        ))}
      </div>}
      <Labeled label="Null %">
        <TextInput type="number" min="0" max="100" value={field.nullPct ?? 0} className="w-14"
          onChange={(e) => onChange({ ...field, nullPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />
      </Labeled>
      <div className="flex shrink-0 items-center">
        <IconButton label="Move up" icon="ChevronUp" disabled={index === 0} onClick={() => onMove(-1)} />
        <IconButton label="Move down" icon="ChevronDown" disabled={index === count - 1} onClick={() => onMove(1)} />
        <IconButton label="Duplicate" icon="CopyPlus" onClick={onDuplicate} />
        <IconButton label="Remove field" icon="Trash2" onClick={onRemove} />
      </div>
    </div>
  );
}

function DataGenerator({ tab, setTabs, editorTheme = 'devvy-dark' }) {
  const saved = tab.data || {};
  const [mode, setMode] = useState(saved.mode === 'schema' ? 'schema' : 'fields');
  const [fields, setFields] = useState(() => (Array.isArray(saved.fields) && saved.fields.length ? saved.fields : PRESETS[0].fields()));
  const [schema, setSchema] = useState(typeof saved.jsonSchema === 'string' ? saved.jsonSchema : SAMPLE_SCHEMA);
  const [count, setCount] = useState(Number(saved.count) > 0 ? Number(saved.count) : 100);
  const [seed, setSeed] = useState(saved.seed ?? 123);
  const [locale, setLocale] = useState(LOCALES.includes(saved.locale) ? saved.locale : 'en');
  const [format, setFormat] = useState(FORMATS_OUT.some((f) => f.id === saved.format) ? saved.format : 'json');
  const [fopts, setFopts] = useState({ pretty: true, header: true, table: 'users', dialect: 'postgres', create: true, batch: 500, ...(saved.fopts || {}) });
  const [result, setResult] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [templates, setTemplates] = useState(loadTemplates);
  const [templateName, setTemplateName] = useState('');
  const [picked, setPicked] = useState('');

  const worker = useRef(null);
  const runId = useRef(0);
  const fmt = FORMATS_OUT.find((f) => f.id === format) || FORMATS_OUT[0];

  useEffect(() => {
    const t = setTimeout(() => {
      setTabs((prev) => prev.map((x) => (x.tabId === tab.tabId
        ? { ...x, data: { ...x.data, mode, fields: cleanFields(fields), jsonSchema: schema.length <= 200_000 ? schema : '', count, seed, locale, format, fopts } }
        : x)));
    }, 400);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, fields, schema, count, seed, locale, format, fopts]);

  const stop = useCallback(() => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => stop, [stop]);

  const generate = useCallback(() => {
    if (progress) stop(); // a run is in flight: replace it
    if (!worker.current) {
      const w = new Worker(new URL('../data/datagen.worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const m = e.data || {};
        if (m.id !== runId.current) return;
        if (m.type === 'progress') setProgress({ done: m.done, total: m.total });
        else if (m.type === 'done') { setProgress(null); setError(''); setResult(m); }
        else if (m.type === 'error') { setProgress(null); setError(m.message); }
      };
      w.onerror = (e) => { setProgress(null); setError(e.message || 'Generation stopped unexpectedly. There may not be enough memory for this many rows.'); stop(); };
      worker.current = w;
    }
    const id = ++runId.current;
    const n = Math.max(1, Math.min(MAX_ROWS, Math.floor(Number(count) || 1)));
    setProgress({ done: 0, total: n });
    worker.current.postMessage({
      type: 'generate', id, mode, fields: cleanFields(fields).filter((f) => f.name.trim()), schema, count: n, seed, locale, format, mime: fmt.mime,
      opts: { ...fopts, table: fopts.table || 'data' }, previewRows: PREVIEW_ROWS,
    });
  }, [progress, stop, mode, fields, schema, count, seed, locale, format, fmt.mime, fopts]);

  const cancel = () => { runId.current++; stop(); setProgress(null); };

  // Small results follow every change. Larger ones wait for Generate.
  const live = Number(count) <= LIVE_ROWS;
  const generateRef = useRef(generate);
  generateRef.current = generate;
  useEffect(() => {
    if (!live) return undefined;
    const t = setTimeout(() => generateRef.current(), 300);
    return () => clearTimeout(t);
  }, [live, mode, fields, schema, count, seed, locale, format, fopts]);

  const updateField = (i, f) => setFields((list) => list.map((x, n) => (n === i ? f : x)));
  const moveField = (i, d) => setFields((list) => { const next = [...list]; const j = i + d; if (j < 0 || j >= next.length) return list; [next[i], next[j]] = [next[j], next[i]]; return next; });
  const addField = () => setFields((list) => {
    let n = list.length + 1, name = `field${n}`;
    while (list.some((f) => f.name === name)) name = `field${++n}`;
    return [...list, newField(name, 'word')];
  });
  const guessAll = () => setFields((list) => list.map((f) => { const t = guessType(f.name, f.type); return t === f.type ? f : { ...f, type: t, opts: defaultOpts(t) }; }));

  const templateChoices = useMemo(() => [
    { value: 'none', label: 'Templates' },
    ...PRESETS.map((p) => ({ value: `preset:${p.name}`, label: `Preset: ${p.name}` })),
    ...templates.map((t) => ({ value: `saved:${t.name}`, label: `Saved: ${t.name}` })),
  ], [templates]);
  const pickTemplate = (v) => {
    setPicked(v);
    if (v.startsWith('preset:')) { const p = PRESETS.find((x) => x.name === v.slice(7)); if (p) { setFields(p.fields()); setMode('fields'); } }
    else if (v.startsWith('saved:')) {
      const t = templates.find((x) => x.name === v.slice(6));
      if (t) { setFields(t.fields.map((f) => ({ ...newField(f.name, TYPE_BY_ID[f.type] ? f.type : 'word', f.opts, f.nullPct) }))); setTemplateName(t.name); setMode('fields'); }
    }
  };
  const saveTemplate = () => {
    const name = templateName.trim();
    if (!name) { toast.error('Give the template a name.'); return; }
    const next = [...templates.filter((t) => t.name !== name), { name, fields: cleanFields(fields) }].sort((a, b) => a.name.localeCompare(b.name));
    if (!saveTemplates(next)) { toast.error('Could not save: browser storage is full or unavailable.'); return; }
    setTemplates(next); setPicked(`saved:${name}`); toast.success(`Saved "${name}"`);
  };
  const deleteTemplate = () => {
    const name = picked.slice(6);
    const next = templates.filter((t) => t.name !== name);
    saveTemplates(next); setTemplates(next); setPicked(''); toast.success(`Removed "${name}"`);
  };

  const saveTemplateFile = () => saveOut(`${(templateName.trim() || 'fields').replace(/[^\w.-]+/g, '_')}.datagen.json`,
    JSON.stringify({ type: 'devvy-datagen-template', version: 1, name: templateName.trim(), fields: cleanFields(fields) }, null, 2), SAVE_TYPES.json);
  const openTemplateFile = async () => {
    const file = await pickFile(SAVE_TYPES.json);
    if (!file) return;
    try {
      const v = JSON.parse(await file.text());
      const list = Array.isArray(v) ? v : v?.fields;
      if (!Array.isArray(list) || !list.length || !list.every((f) => f && typeof f.name === 'string' && typeof f.type === 'string')) throw new Error('it does not hold a list of fields with a name and a type');
      setFields(list.map((f) => newField(f.name, TYPE_BY_ID[f.type] ? f.type : 'word', TYPE_BY_ID[f.type] ? f.opts : {}, Number(f.nullPct) || 0)));
      setTemplateName(typeof v?.name === 'string' && v.name ? v.name : file.name.replace(/(\.datagen)?\.json$/i, ''));
      setPicked(''); setMode('fields');
      toast.success(`Opened ${file.name}`);
    } catch (e) { toast.error(`${file.name} is not a field template: ${e.message}`); }
  };

  const setF = (patch) => setFopts((o) => ({ ...o, ...patch }));
  const busy = !!progress;
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const previewLanguage = result ? (FORMATS_OUT.find((f) => f.id === result.previewFormat)?.language || 'plaintext') : fmt.language;
  const filename = `${(fopts.table || 'data').replace(/[^\w.-]+/g, '_')}.${fmt.ext}`;

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <Toolbar right={busy ? <span className="text-xs text-fg-muted">{progress.done.toLocaleString()} / {progress.total.toLocaleString()} rows · {pct}%</span> : null}>
        {busy && !live
          ? <Button variant="outline" onClick={cancel}><Icon name="Square" size={12} />Cancel</Button>
          : <Button variant="primary" onClick={generate}><Icon name="Play" size={13} />Generate</Button>}
        <Labeled label="Rows">
          <TextInput type="number" min="1" max={MAX_ROWS} value={count} className="w-24"
            onChange={(e) => setCount(e.target.value === '' ? '' : Math.min(MAX_ROWS, Math.max(1, Math.floor(Number(e.target.value) || 1))))} />
        </Labeled>
        <Labeled label="Seed">
          <TextInput type="number" value={seed} placeholder="random" className="w-24" title="The same seed gives the same rows. Relative dates are measured from today 00:00 UTC. Empty: different rows each time."
            onChange={(e) => setSeed(e.target.value === '' ? '' : Number(e.target.value))} />
          <IconButton label="New random seed" icon="Dices" onClick={() => setSeed(Math.floor(Math.random() * 1_000_000))} />
        </Labeled>
        <Labeled label="Locale"><Select className="w-44" value={locale} onChange={setLocale} choices={LOCALE_CHOICES} /></Labeled>
        <Labeled label="Format"><Select className="w-28" value={format} onChange={setFormat} choices={FORMAT_CHOICES} /></Labeled>
        {format === 'json' && <Labeled label="Pretty"><Switch checked={fopts.pretty !== false} onChange={(v) => setF({ pretty: v })} /></Labeled>}
        {(format === 'csv' || format === 'tsv') && <Labeled label="Header row"><Switch checked={fopts.header !== false} onChange={(v) => setF({ header: v })} /></Labeled>}
        {(format === 'sql' || format === 'xlsx') && (
          <Labeled label={format === 'sql' ? 'Table' : 'Sheet'}><TextInput value={fopts.table} onChange={(e) => setF({ table: e.target.value })} className="w-28 font-mono" placeholder="data" /></Labeled>
        )}
        {format === 'sql' && <>
          <Labeled label="Dialect"><Select className="w-36" value={fopts.dialect} onChange={(v) => setF({ dialect: v })} choices={SQL_DIALECTS} /></Labeled>
          <Labeled label="CREATE TABLE"><Switch checked={!!fopts.create} onChange={(v) => setF({ create: v })} /></Labeled>
          <Labeled label="Rows per INSERT"><TextInput type="number" min="1" max="10000" value={fopts.batch} className="w-16" onChange={(e) => setF({ batch: Math.max(1, Number(e.target.value) || 1) })} /></Labeled>
        </>}
      </Toolbar>
      {busy && <div className="h-0.5 shrink-0 bg-line"><div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} /></div>}

      <PanelGroup direction="horizontal" className="min-h-0 flex-1">
        <Panel defaultSize={52} minSize={25}>
          <div className="flex h-full min-h-0 flex-col bg-panel">
            <PaneHead title="Definition" right={mode === 'fields' ? <>
              <IconButton label="Pick a type for each field from its name" icon="WandSparkles" onClick={guessAll} />
              <Button variant="ghost" onClick={addField}><Icon name="Plus" size={13} />Field</Button>
            </> : <CopyButton text={() => schema} />}>
              <Segmented value={mode} onChange={setMode} items={[{ value: 'fields', label: 'Fields' }, { value: 'schema', label: 'JSON Schema' }]} />
              {mode === 'fields' && <span className="text-2xs text-fg-subtle">{fields.length} fields</span>}
            </PaneHead>
            {mode === 'fields' ? (
              <>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
                  <Select className="w-44" value={picked || 'none'} onChange={pickTemplate} choices={templateChoices} />
                  <TextInput value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Template name" className="w-40" />
                  <Button onClick={saveTemplate}><Icon name="Save" size={13} />Save</Button>
                  {picked.startsWith('saved:') && <Button variant="danger" onClick={deleteTemplate}><Icon name="Trash2" size={13} />Delete</Button>}
                  <span className="text-2xs text-fg-subtle">Saved in this browser.</span>
                  <span className="flex-1" />
                  <Button variant="ghost" onClick={openTemplateFile}><Icon name="FolderOpen" size={13} />Open template</Button>
                  <Button variant="ghost" onClick={saveTemplateFile} disabled={!fields.length}><Icon name="Download" size={13} />{saveVerb() === 'Download' ? 'Download template' : 'Save template as'}</Button>
                </div>
                <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                  {fields.length === 0
                    ? <Empty icon="ListPlus" title="No fields" hint="Add a field or pick a template."><Button variant="primary" onClick={addField}>Add a field</Button></Empty>
                    : fields.map((f, i) => (
                      <FieldRow key={f.id} field={f} index={i} count={fields.length} onChange={(nf) => updateField(i, nf)}
                        onRemove={() => setFields((list) => list.filter((_, n) => n !== i))} onMove={(d) => moveField(i, d)}
                        onDuplicate={() => setFields((list) => [...list.slice(0, i + 1), newField(`${f.name}Copy`, f.type, f.opts, f.nullPct), ...list.slice(i + 1)])} />
                    ))}
                  <div className="space-y-1 px-3 py-2.5 text-2xs text-fg-subtle">
                    <div>Names shape the output: <code className="font-mono">address.city</code> nests an object, <code className="font-mono">tags[3]</code> makes an array of three, <code className="font-mono">items[1-4].sku</code> an array of one to four objects.</div>
                    <div>Template: <code className="font-mono">{'{firstName|lower}@example.com'}</code> (filters: lower, upper, slug, capitalize, initial, trim; <code className="font-mono">{'{row}'}</code> is the row number). Formula: arithmetic over other fields, for example <code className="font-mono">round(price * qty, 2)</code>.</div>
                    <div>One of a list: <code className="font-mono">paid:5, pending:2, failed</code> picks by weight.</div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="shrink-0 border-b border-line px-3 py-1.5 text-2xs text-fg-subtle">
                  One row per record of the schema (for an array schema, one row per item). Supported: type, properties, required, enum, const, format, pattern, minimum, maximum, multipleOf, minLength, maxLength, items, minItems, maxItems, oneOf, anyOf, allOf and local $ref.
                </div>
                <div className="min-h-0 flex-1">
                  <Editor value={schema} language="json" theme={editorTheme} onChange={(v) => setSchema(v ?? '')} options={editorOptions}
                    loading={<div className="h-full w-full bg-panel" />} />
                </div>
              </div>
            )}
          </div>
        </Panel>
        <Handle />
        <Panel minSize={25}>
          <div className="flex h-full min-h-0 flex-col bg-panel">
            <PaneHead title="Output" right={<>
              <CopyButton text={() => result?.preview || ''} disabled={!result} label={result && result.rows > result.previewRows ? 'Copy the preview' : 'Copy'} />
              <Button disabled={!result || busy} onClick={() => saveOut(filename, result.blob, SAVE_TYPES[fmt.id])} title={`${saveVerb()}: ${filename}`}><Icon name="Download" size={13} />{saveVerb()}</Button>
            </>}>
              {result && !error && (
                <span className="truncate text-2xs text-fg-subtle">
                  {result.rows.toLocaleString()} rows · {formatBytes(result.bytes)} · {result.elapsed < 1000 ? `${result.elapsed} ms` : `${(result.elapsed / 1000).toFixed(1)} s`}
                  {result.rows > result.previewRows ? ` · showing the first ${result.previewRows}` : ''}
                </span>
              )}
            </PaneHead>
            {error && <div className="shrink-0 border-b border-line p-2"><Note tone="danger">{error}</Note></div>}
            {result && format === 'xlsx' && !error && <div className="shrink-0 border-b border-line p-2"><Note>Preview shown as CSV. Download gives the .xlsx workbook.</Note></div>}
            {!live && !result && !busy && !error && <div className="shrink-0 border-b border-line p-2"><Note>Above {LIVE_ROWS.toLocaleString()} rows the output is built when you choose Generate.</Note></div>}
            <div className="min-h-0 flex-1">
              {result
                ? <Editor value={result.preview} language={previewLanguage} theme={editorTheme} options={{ ...readOnlyEditorOptions, wordWrap: 'off' }} loading={<div className="h-full w-full bg-panel" />} />
                : <Empty icon="DatabaseZap" title={busy ? 'Generating' : 'No output yet'} hint={busy ? undefined : 'Choose Generate.'} />}
            </div>
          </div>
        </Panel>
      </PanelGroup>
    </div>
  );
}

export default DataGenerator;
