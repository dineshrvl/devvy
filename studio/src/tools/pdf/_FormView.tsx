import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Switch } from '~/components/ui';
import { cn, copyText } from '~/lib/util';
import { SCREEN_SECRET_KEY, useScreenState } from '~/state/screenState';
import { fileNames, isRec, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { FILE_TYPES, openFile, refForDropped, saveFile, saveFileAs, saveSupport, type FileRef } from '~/platform/files';
import * as J from './_pdfjs';
import { pageSizes } from './_limits';
import { changedValues, exportValues, fillable, parseValues, type FieldInfo, type FieldValue, type FormValues } from './_forms';
import { FieldBoxes, FieldList, PageShot, valueFor } from './_formUi';

interface Loaded { ref: FileRef; bytes: Uint8Array; pdf: J.PDFDocumentProxy; sizes: { w: number; h: number }[]; fields: FieldInfo[] }

async function readFields(bytes: Uint8Array): Promise<FieldInfo[]> {
  const [P, F] = await Promise.all([import('./_pdf'), import('./_forms')]);
  return F.listFields(await P.loadDoc(bytes));
}

const okValue = (v: unknown): v is FieldValue => v === null || typeof v === 'string' || typeof v === 'boolean' || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
const valuesOf = (v: unknown): FormValues => (isRec(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => okValue(x))) as FormValues : {});

export default function FormView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The PDF is not saved: the values typed into it come back when the same file is opened again.
  // Password fields are kept with the tab only (a copy of the tab has them; a saved item does not).
  const resume = useRef(s0 && fileNames(s0.file)[0] ? { name: fileNames(s0.file)[0], values: valuesOf(s0.values), secret: valuesOf(isRec(s0[SCREEN_SECRET_KEY]) ? s0[SCREEN_SECRET_KEY].values : null) } : null);
  const [doc, setDoc] = useState<Loaded | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [active, setActive] = useState<string | null>(null);
  const [flatten, setFlatten] = useState(() => s0?.flatten === true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [width, setWidth] = useState(0);
  const main = useRef<HTMLDivElement>(null);
  const pageEls = useRef(new Map<number, HTMLDivElement>());
  const docRef = useRef<Loaded | null>(null);
  docRef.current = doc;
  useEffect(() => () => { if (docRef.current) void J.closePdf(docRef.current.pdf); }, []);
  useEffect(() => {
    const el = main.current; if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el); setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [doc]);

  const load = useCallback(async (ref: FileRef, bytes: Uint8Array, keep?: string) => {
    setError(''); setBusy('Opening');
    try {
      const fields = await readFields(bytes);
      const pdf = await J.openPdf(bytes);
      let sizes: { w: number; h: number }[];
      try { sizes = await pageSizes(pdf, 'Fill PDF Form', (d, n) => setBusy(`Opening: page ${d.toLocaleString('en-US')} of ${n.toLocaleString('en-US')}`)); }
      catch (e) { void J.closePdf(pdf); throw e; }
      if (docRef.current) void J.closePdf(docRef.current.pdf);
      pageEls.current.clear();
      const back = !keep && resume.current?.name === ref.name ? { ...resume.current.values, ...resume.current.secret } : null;
      resume.current = null;
      const names = new Set(fields.map((f) => f.name));
      setDoc({ ref, bytes, pdf, sizes, fields }); setValues(back ? Object.fromEntries(Object.entries(back).filter(([k]) => names.has(k))) : {}); setActive(null); setNotice(keep ?? '');
    } catch (e) { setError((e as Error).message || 'This file could not be opened.'); }
    setBusy('');
  }, []);
  const open = async () => { try { const f = await openFile([FILE_TYPES.pdf]); if (f) await load(f.ref, f.bytes); } catch (e) { setError((e as Error).message); } };
  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDrop: async (e: React.DragEvent) => {
      const f = [...e.dataTransfer.files].find((x) => /\.pdf$/i.test(x.name) || x.type === 'application/pdf');
      if (!f) return;
      e.preventDefault();
      await load(refForDropped(f), new Uint8Array(await f.arrayBuffer()));
    },
  };

  const changed = useMemo(() => (doc ? changedValues(doc.fields, values) : {}), [doc, values]);
  const r0 = resume.current;
  const split = useMemo(() => {
    const secret = new Set(doc?.fields.filter((f) => f.password).map((f) => f.name));
    const pub: FormValues = {}, hidden: FormValues = {};
    for (const [k, v] of Object.entries(changed)) (secret.has(k) ? hidden : pub)[k] = v;
    return { pub, hidden };
  }, [doc, changed]);
  useScreenState(tabId, { flatten, ...(doc ? { file: doc.ref.name, values: split.pub, [SCREEN_SECRET_KEY]: { values: split.hidden } }
    : r0 ? { file: r0.name, values: r0.values, [SCREEN_SECRET_KEY]: { values: r0.secret } } : {}) });
  const dirty = Object.keys(changed).length > 0;
  const missing = useMemo(() => (doc ? doc.fields.filter((f) => f.required && fillable(f) && !valueFor(f, values) && valueFor(f, values) !== false) : []), [doc, values]);
  const scale = doc && width > 80 ? Math.min(2.5, Math.max(0.2, (width - 48) / Math.max(...doc.sizes.map((s) => s.w)))) : 1;

  const pick = (name: string) => {
    setActive(name);
    const box = doc?.fields.find((f) => f.name === name)?.boxes[0];
    if (box) pageEls.current.get(box.page)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const save = async (as: boolean) => {
    if (!doc) return;
    setError(''); setBusy('Saving');
    try {
      const [P, F] = await Promise.all([import('./_pdf'), import('./_forms')]);
      const { bytes, result } = await F.fillAndSave(await P.loadDoc(doc.bytes), changed, { flatten });
      const name = doc.ref.name.replace(/\.pdf$/i, '') + (flatten ? '-flattened.pdf' : '-filled.pdf');
      // Flattening cannot be undone, so it never overwrites the file that was opened.
      const ref = as || flatten || !doc.ref.writable ? await saveFileAs(name, bytes, [FILE_TYPES.pdf]) : await saveFile(doc.ref, bytes, [FILE_TYPES.pdf]);
      if (ref) {
        const skipped = result.skipped.length ? ` Not filled: ${result.skipped.map((s) => `${s.name} (${s.reason})`).join('; ')}` : '';
        await load(ref, bytes, `Saved ${ref.name} with ${result.filled.length} field${result.filled.length === 1 ? '' : 's'} changed${flatten ? ', flattened into the page' : ''}.${skipped} ${result.notes.join(' ')}`.trim());
      }
    } catch (e) { setError((e as Error).message || 'The PDF could not be saved.'); }
    setBusy('');
  };
  const exportJson = async () => {
    if (!doc) return;
    const data = { ...exportValues(doc.fields), ...Object.fromEntries(Object.entries(values).filter(([k]) => doc.fields.some((f) => f.name === k))) };
    try { await saveFileAs(doc.ref.name.replace(/\.pdf$/i, '') + '-fields.json', JSON.stringify(data, null, 2), [FILE_TYPES.json]); } catch (e) { setError((e as Error).message); }
  };
  const importJson = async () => {
    if (!doc) return;
    try {
      const f = await openFile([FILE_TYPES.json]);
      if (!f) return;
      const incoming = parseValues(new TextDecoder().decode(f.bytes));
      const known = new Set(doc.fields.map((x) => x.name));
      const unknown = Object.keys(incoming).filter((k) => !known.has(k));
      setValues((v) => ({ ...v, ...Object.fromEntries(Object.entries(incoming).filter(([k]) => known.has(k))) }));
      setNotice(`${Object.keys(incoming).length - unknown.length} value${Object.keys(incoming).length - unknown.length === 1 ? '' : 's'} taken from ${f.ref.name}.${unknown.length ? ` No field is named: ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? ` and ${unknown.length - 8} more` : ''}.` : ''} Check them, then save.`);
    } catch (e) { setError((e as Error).message); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (doc && !busy) void save(e.shiftKey); }
  };

  if (!doc) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-canvas" {...drop}>
        <Empty icon="FormInput" title={busy ? 'Opening the PDF' : 'Open a PDF form to fill it in'}
          hint={error ? <span className="text-danger">{error}</span> : 'Drop a file here or choose one. The form is read and filled on this device.'}>
          {r0 && <ReopenNote names={[r0.name]} />}
          <Button variant="primary" size="md" className="mt-2" disabled={!!busy} onClick={() => void open()}><Icon name="FolderOpen" size={14} />Choose PDF</Button>
        </Empty>
      </div>
    );
  }
  const canFill = doc.fields.some(fillable);
  return (
    <div tabIndex={0} onKeyDown={onKey} className="flex h-full min-h-0 flex-col bg-panel outline-none" {...drop}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-2">
        <Button onClick={() => void open()}><Icon name="FolderOpen" size={13} />Open</Button>
        <span className="min-w-0 truncate text-xs text-fg" title={doc.ref.path ?? doc.ref.name}>{doc.ref.name}</span>
        <span className="shrink-0 text-2xs text-fg-subtle">{doc.fields.length} field{doc.fields.length === 1 ? '' : 's'}{dirty ? ` · ${Object.keys(changed).length} changed` : ''}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {busy && <span className="flex items-center gap-1 text-2xs text-fg-muted"><Icon name="Loader" size={12} className="animate-spin" />{busy}</span>}
          <Button disabled={!canFill} onClick={() => void importJson()} title="Fill the fields from a JSON file of field names and values"><Icon name="FileInput" size={13} />Import values</Button>
          <Button disabled={!doc.fields.length} onClick={() => void exportJson()} title="Save the field names and current values as JSON"><Icon name="FileOutput" size={13} />Export values</Button>
          <IconButton label="Copy the values as JSON" icon="Copy" disabled={!doc.fields.length} onClick={() => void copyText(JSON.stringify({ ...exportValues(doc.fields), ...values }, null, 2))} />
          <label className="flex items-center gap-1.5 text-2xs text-fg-muted" title="Turn the fields into ordinary page content. The values can then no longer be edited."><Switch checked={flatten} onChange={setFlatten} />Flatten</label>
          <Button variant="primary" disabled={!!busy || (!dirty && !flatten) || !canFill} onClick={() => void save(false)} title={saveSupport() === 'in-place' && doc.ref.writable && !flatten ? 'Save to the opened file (Ctrl or Cmd+S)' : 'Save a copy'}>
            <Icon name="Save" size={13} />{saveSupport() === 'in-place' && doc.ref.writable && !flatten ? 'Save' : 'Save a copy'}</Button>
          <Button disabled={!!busy || !canFill} onClick={() => void save(true)}>Save as</Button>
        </div>
      </div>
      {(error || notice || (flatten && canFill) || missing.length > 0) && (
        <div className={cn('flex shrink-0 items-center gap-2 border-b border-line px-3 py-1 text-2xs', error ? 'bg-danger/10 text-danger' : notice ? 'bg-accent/10 text-fg' : 'bg-warn/10 text-warn')}>
          <Icon name={error ? 'CircleAlert' : 'Info'} size={12} />
          <span className="min-w-0 flex-1">{error || notice || (flatten ? 'Flatten is on: the saved copy shows the values as ordinary page content and has no fields left to edit. It is always saved as a new file.' : `Required and still empty: ${missing.slice(0, 6).map((f) => f.label || f.name).join(', ')}${missing.length > 6 ? ` and ${missing.length - 6} more` : ''}.`)}</span>
          {(error || notice) && <button type="button" onClick={() => { setError(''); setNotice(''); }} aria-label="Dismiss"><Icon name="X" size={12} /></button>}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div ref={main} className="scroll-thin flex min-h-0 min-w-0 flex-1 flex-col items-center gap-4 overflow-auto bg-canvas p-6">
          {doc.sizes.map((s, i) => (
            <PageShot key={i} pdf={doc.pdf} index={i} size={s} scale={scale} boxRef={(el) => { if (el) pageEls.current.set(i, el); else pageEls.current.delete(i); }}>
              <svg viewBox={`0 0 ${s.w} ${s.h}`} className="absolute inset-0 h-full w-full">
                <FieldBoxes fields={doc.fields} page={i} values={values} active={active} onPick={setActive} scale={scale} />
              </svg>
            </PageShot>
          ))}
        </div>
        <div className="flex w-[320px] shrink-0 flex-col border-l border-line">
          {doc.fields.length
            ? <FieldList fields={doc.fields} values={values} active={active} onActive={pick} onChange={(name: string, v: FieldValue) => setValues((old) => ({ ...old, [name]: v }))} className="min-h-0 flex-1" />
            : <Empty icon="FormInput" title="No form fields in this PDF" hint="This file has no fillable fields. To type onto a flat form, use the Text tool in PDF Studio." />}
        </div>
      </div>
    </div>
  );
}
