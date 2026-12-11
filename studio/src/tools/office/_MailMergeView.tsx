import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Badge, Button, Empty, Icon, IconButton, Select, Switch, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { api } from '~/platform/api';
import { openFile, saveFileAs, type FileType } from '~/platform/files';
import { cn } from '~/lib/util';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, numIn, ReopenNote, str, useScreenStart } from '~/tools/_shared/screenSave';
import { MIME, blobOf, zipFiles } from './_ooxml';
import { autoMap, buildRecords, fileName, fill, inspectTemplate, joinFilled, readData, SAMPLE_CSV, sampleTemplate, uniqueNames, type Data, type Row, type TemplateInfo } from './_mail';

const DOCX_TYPE: FileType = { description: 'Word document', extensions: ['docx'], mime: MIME.docx };
const DATA_TYPE: FileType = { description: 'Data file', extensions: ['csv', 'tsv', 'xlsx', 'xlsm', 'xls', 'ods', 'json'], mime: 'text/csv' };
const ZIP_TYPE: FileType = { description: 'Zip archive', extensions: ['zip'], mime: MIME.zip };
const PDF_TYPE: FileType = { description: 'PDF', extensions: ['pdf'], mime: MIME.pdf };
type Out = 'docx-zip' | 'docx-one' | 'pdf-zip' | 'pdf-one';

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="block min-w-0"><div className="mb-1 text-xs text-fg-muted">{label}</div>{children}{hint && <div className="mt-1 text-2xs text-fg-subtle">{hint}</div>}</label>;
}
function Section({ n, title, children, right }: { n: number; title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border-b border-line p-3">
      <div className="mb-2 flex items-center gap-2"><span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent/15 text-2xs font-semibold text-accent">{n}</span><span className="text-xs font-medium text-fg">{title}</span><span className="ml-auto flex items-center gap-1">{right}</span></div>
      {children}
    </section>
  );
}

const SAMPLE_NAMES = ['sample-letter.docx', 'sample-orders.csv'];

export default function MailMergeView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The template and the data file are not saved (the sample is made again); the field mapping and options are.
  const [was, setWas] = useState(() => ({ template: fileNames(s0?.template)[0] ?? '', data: fileNames(s0?.data)[0] ?? '' }));
  const [tpl, setTpl] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [info, setInfo] = useState<TemplateInfo | null>(null);
  const [tplError, setTplError] = useState('');
  const [dataFile, setDataFile] = useState<File | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [dataError, setDataError] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>(() => (isRec(s0?.mapping) ? Object.fromEntries(Object.entries(s0.mapping).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {}));
  const [groupBy, setGroupBy] = useState(() => str(s0?.groupBy, '', 300));
  const [pattern, setPattern] = useState(() => str(s0?.pattern, 'document-{n}', 500));
  const [keepMissing, setKeepMissing] = useState(() => s0?.keepMissing === true);
  const [restart, setRestart] = useState(() => s0?.restart !== false);
  const [index, setIndex] = useState(() => numIn(s0?.index, 0, 1e6, 0));
  const [previewError, setPreviewError] = useState('');
  const [busy, setBusy] = useState<{ label: string; done: number; total: number } | null>(null);
  const [over, setOver] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);
  useScreenState(tabId, { template: tpl?.name ?? was.template, data: dataFile?.name ?? was.data, mapping, groupBy, pattern, keepMissing, restart, index });
  const reopen = [!tpl && was.template, !dataFile && was.data].filter((x): x is string => !!x);

  const loadTemplate = useCallback(async (name: string, bytes: Uint8Array) => {
    setTpl({ name, bytes }); setInfo(null); setTplError(''); setWas((w) => ({ ...w, template: '' }));
    try { setInfo(await inspectTemplate(bytes)); } catch (e) { setTplError((e as Error).message); }
  }, []);
  const loadData = useCallback(async (file: File, sheet?: string, keepIndex = false) => {
    setDataFile(file); setDataError(''); if (!keepIndex) setIndex(0); setWas((w) => ({ ...w, data: '' }));
    try { const d = await readData(file, sheet); setData(d); if (!d.rows.length) setDataError('The data file has no rows below the header.'); }
    catch (e) { setData(null); setDataError((e as Error).message); }
  }, []);
  const take = useCallback((file: File) => {
    if (/\.(docx|docm|dotx)$/i.test(file.name)) void file.arrayBuffer().then((b) => loadTemplate(file.name, new Uint8Array(b)));
    else if (/\.(csv|tsv|txt|xlsx|xlsm|xlsb|xls|ods|json)$/i.test(file.name)) void loadData(file);
    else toast.error('Drop a .docx template or a CSV, Excel or JSON data file.');
  }, [loadTemplate, loadData]);
  const sample = async (again = false) => {
    await loadTemplate(SAMPLE_NAMES[0], await sampleTemplate());
    await loadData(new File([SAMPLE_CSV], SAMPLE_NAMES[1], { type: 'text/csv' }), undefined, again);
    if (!again) { setGroupBy('order'); setPattern('Letter {last_name} {n}'); }
  };
  // A merge saved with the sample opens with it again.
  useEffect(() => { if (was.template === SAMPLE_NAMES[0] && was.data === SAMPLE_NAMES[1]) void sample(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fields are matched to columns by name whenever the template or the data changes; choices already made are kept.
  useEffect(() => {
    if (!info || !data) return;
    setMapping((prev) => {
      const auto = autoMap(info.fields, data.columns);
      const next: Record<string, string> = {};
      for (const f of info.fields) next[f] = prev[f] !== undefined && (prev[f] === '' || data.columns.includes(prev[f])) ? prev[f] : auto[f] ?? '';
      return next;
    });
    setGroupBy((g) => (g && data.columns.includes(g) ? g : ''));
  }, [info, data]);

  const records = useMemo<Row[]>(() => (info && data ? buildRecords(data.rows, { mapping, sections: info.sections, groupBy: groupBy || undefined }) : []), [info, data, mapping, groupBy]);
  const current = records[Math.min(index, Math.max(0, records.length - 1))];
  const provided = useMemo(() => new Set([...(data?.columns ?? []), ...(groupBy ? ['rows', 'count'] : [])]), [data, groupBy]);
  const unmapped = (info?.fields ?? []).filter((f) => !mapping[f] && !provided.has(f.split('.')[0]));

  // Preview of the current record, drawn like the printed page.
  useEffect(() => {
    const host = preview.current;
    if (!host) return;
    host.innerHTML = '';
    setPreviewError('');
    if (!tpl || !info || !current) return;
    let stale = false;
    void (async () => {
      try {
        const bytes = await fill(tpl.bytes, current, { missing: keepMissing ? 'keep' : 'blank' });
        const D = await import('docx-preview');
        if (stale) return;
        const tmp = document.createElement('div');
        await D.renderAsync(blobOf(bytes, MIME.docx), tmp, undefined, { className: 'docx', inWrapper: true, breakPages: true, useBase64URL: true, renderHeaders: true, renderFooters: true, experimental: true });
        if (!stale) { host.innerHTML = ''; host.appendChild(tmp); }
      } catch (e) { if (!stale) setPreviewError((e as Error).message); }
    })();
    return () => { stale = true; };
  }, [tpl, info, current, keepMissing]);

  const produce = async (kind: Out) => {
    if (!tpl || !records.length) return;
    const ctl = new AbortController();
    job.current = ctl;
    const pdf = kind.startsWith('pdf');
    const base = tpl.name.replace(/\.[^.]+$/, '');
    try {
      const docs: Uint8Array[] = [];
      for (let i = 0; i < records.length; i++) {
        ctl.signal.throwIfAborted();
        setBusy({ label: 'Filling the template', done: i, total: records.length });
        docs.push(await fill(tpl.bytes, records[i], { missing: keepMissing ? 'keep' : 'blank' }));
        if (i % 20 === 19) await new Promise((r) => setTimeout(r));
      }
      const names = uniqueNames(records.map((r, i) => fileName(pattern, r, i, pdf ? 'pdf' : 'docx', String(records.length).length)));
      let out: Blob, name: string, type: FileType;
      if (kind === 'docx-one') { setBusy({ label: 'Joining documents', done: records.length, total: records.length }); out = await joinFilled(docs, { restartNumbering: restart }); name = `${base}-merged.docx`; type = DOCX_TYPE; }
      else if (kind === 'docx-zip') { out = await zipFiles(docs.map((d, i) => ({ blob: blobOf(d, MIME.docx), filename: names[i] }))); name = `${base}-merged.zip`; type = ZIP_TYPE; }
      else {
        const { docxToPdfBlob } = await import('./_wordPdf');
        const pdfs: Blob[] = [];
        let engine = '';
        for (let i = 0; i < docs.length; i++) {
          ctl.signal.throwIfAborted();
          setBusy({ label: 'Converting to PDF', done: i, total: docs.length });
          const r = await docxToPdfBlob(new File([docs[i] as BlobPart], names[i].replace(/\.pdf$/, '.docx'), { type: MIME.docx }), api, ctl.signal);
          pdfs.push(r.blob); engine = r.engine;
        }
        if (kind === 'pdf-zip') { out = await zipFiles(pdfs.map((b, i) => ({ blob: b, filename: names[i] }))); name = `${base}-merged-pdf.zip`; type = ZIP_TYPE; }
        else {
          const { PDFDocument } = await import('pdf-lib');
          const all = await PDFDocument.create();
          for (const b of pdfs) { const src = await PDFDocument.load(await b.arrayBuffer()); (await all.copyPages(src, src.getPageIndices())).forEach((pg) => all.addPage(pg)); }
          out = blobOf(await all.save(), MIME.pdf); name = `${base}-merged.pdf`; type = PDF_TYPE;
        }
        toast.message(`PDF method: ${engine}`);
      }
      const saved = await saveFileAs(name, out, [type]);
      if (saved) toast.success(`${records.length} ${records.length === 1 ? 'document' : 'documents'} written to ${saved.name}`);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast.error((e as Error).message);
    } finally { setBusy(null); job.current = null; }
  };

  const ready = !!tpl && !!info && records.length > 0 && !busy;
  const columnChoices = [{ value: '', label: '(leave empty)' }, ...(data?.columns ?? []).map((c) => ({ value: c, label: c }))];

  return (
    <div className={cn('flex h-full min-h-0', over && 'ring-2 ring-inset ring-accent')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); Array.from(e.dataTransfer.files).forEach(take); }}>
      <div className="scroll-thin flex w-[360px] shrink-0 flex-col overflow-y-auto border-r border-line bg-panel">
        <Section n={1} title="Template" right={<Button variant="ghost" onClick={() => void sample()}>Sample</Button>}>
          <div className="flex items-center gap-2">
            <Button onClick={async () => { const f = await openFile([DOCX_TYPE]); if (f) await loadTemplate(f.ref.name, f.bytes); }}><Icon name="FileText" size={13} />Open template (.docx)</Button>
            {tpl && <span className="min-w-0 truncate text-xs text-fg-muted" title={tpl.name}>{tpl.name}</span>}
          </div>
          {tplError && <p className="mt-2 text-xs text-danger" role="alert">{tplError}</p>}
          {info && <p className="mt-2 text-2xs text-fg-subtle">{info.fields.length ? `${info.fields.length} field${info.fields.length === 1 ? '' : 's'} found${info.sections.length ? `, ${info.sections.length} used as a condition or loop` : ''}.` : 'No {fields} were found in this document. Write placeholders such as {first_name} in the template.'}</p>}
          {!tpl && <p className="mt-2 text-2xs text-fg-subtle">A Word document with placeholders in curly braces, for example Dear {'{first_name}'}.</p>}
        </Section>

        <Section n={2} title="Data">
          <div className="flex items-center gap-2">
            <Button onClick={async () => { const f = await openFile([DATA_TYPE]); if (f) await loadData(f.file); }}><Icon name="Table2" size={13} />Open data (CSV, Excel, JSON)</Button>
            {dataFile && <span className="min-w-0 truncate text-xs text-fg-muted" title={dataFile.name}>{dataFile.name}</span>}
          </div>
          {dataError && <p className="mt-2 text-xs text-danger" role="alert">{dataError}</p>}
          {data && <p className="mt-2 text-2xs text-fg-subtle">{data.rows.length} row{data.rows.length === 1 ? '' : 's'}, {data.columns.length} column{data.columns.length === 1 ? '' : 's'}. {data.note}</p>}
          {data && data.sheets.length > 1 && <div className="mt-2"><Field label="Sheet"><Select value={data.sheet} onChange={(s) => dataFile && void loadData(dataFile, s)} choices={data.sheets.map((s) => ({ value: s, label: s }))} /></Field></div>}
          {data && <div className="mt-2"><Field label="One document per" hint={groupBy ? 'Rows with the same value make one document. Loop over them with {#rows} ... {/rows}.' : undefined}>
            <Select value={groupBy} onChange={(v) => { setGroupBy(v); setIndex(0); }} choices={[{ value: '', label: 'Row' }, ...data.columns.map((c) => ({ value: c, label: `Distinct value of ${c}` }))]} /></Field></div>}
        </Section>

        <Section n={3} title="Fields" right={unmapped.length ? <Badge tone="warn">{unmapped.length} without data</Badge> : info && data ? <Badge tone="accent">all matched</Badge> : null}>
          {!info || !data ? <p className="text-2xs text-fg-subtle">Open a template and a data file to match fields to columns.</p> : (
            <div className="space-y-1.5">
              {info.fields.map((f) => {
                const auto = provided.has(f.split('.')[0]) && !mapping[f];
                return (
                  <div key={f} className="flex items-center gap-2">
                    <code className="w-[42%] shrink-0 truncate text-xs text-fg" title={f}>{`${info.delimiters?.start ?? '{'}${f}${info.delimiters?.end ?? '}'}`}</code>
                    {groupBy && (f === 'rows' || f === 'count') ? <span className="text-2xs text-fg-subtle">from grouping</span>
                      : f.includes('.') ? <span className="text-2xs text-fg-subtle">nested value in the data</span>
                        : <Select className="min-w-0 flex-1" value={mapping[f] ?? ''} onChange={(v) => setMapping((m) => ({ ...m, [f]: v }))} choices={auto ? [{ value: '', label: `${f} (same name)` }, ...columnChoices.slice(1)] : columnChoices} />}
                    {info.sections.includes(f) && <Badge>section</Badge>}
                  </div>
                );
              })}
              {!info.fields.length && <p className="text-2xs text-fg-subtle">Nothing to match.</p>}
            </div>
          )}
        </Section>

        <Section n={4} title="Output">
          <div className="space-y-2">
            <Field label="File name for each document" hint="Use {n} for the record number and any field, for example Invoice {invoice_no}."><TextInput value={pattern} onChange={(e) => setPattern(e.target.value)} aria-label="File name pattern" /></Field>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-fg">Keep the placeholder when a value is missing<Switch checked={keepMissing} onChange={setKeepMissing} /></label>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-fg">Restart page numbers for each record (one file)<Switch checked={restart} onChange={setRestart} /></label>
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <Button variant="primary" disabled={!ready} onClick={() => void produce('docx-zip')}>DOCX per record (zip)</Button>
              <Button disabled={!ready} onClick={() => void produce('docx-one')}>One DOCX</Button>
              <Button disabled={!ready} onClick={() => void produce('pdf-zip')}>PDF per record (zip)</Button>
              <Button disabled={!ready} onClick={() => void produce('pdf-one')}>One PDF</Button>
            </div>
            {busy && <div className="flex items-center gap-2 text-xs text-fg-muted" role="status"><div className="h-1 flex-1 overflow-hidden rounded bg-raised"><div className="h-full bg-accent transition-all" style={{ width: `${(busy.done / Math.max(1, busy.total)) * 100}%` }} /></div>{busy.label} {busy.done}/{busy.total}<Button variant="ghost" onClick={() => job.current?.abort()}>Cancel</Button></div>}
          </div>
        </Section>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <PaneHead title="Preview" right={<>
          <IconButton label="Previous record" icon="ChevronLeft" disabled={index <= 0} onClick={() => setIndex((i) => Math.max(0, i - 1))} />
          <span className="px-1 text-xs tabular-nums text-fg-muted">{records.length ? `${Math.min(index, records.length - 1) + 1} of ${records.length}` : '0 of 0'}</span>
          <IconButton label="Next record" icon="ChevronRight" disabled={index >= records.length - 1} onClick={() => setIndex((i) => Math.min(records.length - 1, i + 1))} />
        </>} />
        {previewError && <div className="border-b border-line bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">{previewError}</div>}
        <div className="scroll-thin relative min-h-0 flex-1 overflow-auto bg-canvas">
          {(!tpl || !current) && <div className="absolute inset-0"><Empty icon="Mails" title="Mail merge" hint="Open a Word template with {placeholders} and a data file, or drop both here. Each row of data makes one document."><ReopenNote names={reopen} /><Button onClick={() => void sample()}>Try the sample</Button></Empty></div>}
          <div ref={preview} className="mail-merge-preview" />
        </div>
      </div>
    </div>
  );
}
