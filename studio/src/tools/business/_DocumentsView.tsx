import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Panel, PanelGroup } from '~/components/panels';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { screenStart, useScreenState } from '~/state/screenState';
import { Button, Icon, IconButton, Segmented, Select, Switch, TextInput, inputCls } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { cn, copyText, download } from '~/lib/util';
import { api } from '~/platform/api';
import { loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { DocFileBar, useDocFile } from '~/tools/text/_kit';
import { hasPdfEngine, htmlToPdf, notoSansCovers } from '~/tools/_shared/pdf-export';
import {
  ACCENTS, blankDraft, blankItem, DOC_FILE_TYPE, docFileName, encodeDocFile, parseDocFile, codeLabel, computeTotals, convertDraft, CURRENCIES, DOC_CSS, DOC_SPECS, docText, dueFor, EXPENSE_CATEGORIES, fileBase, historyLabel,
  isDocType, lastNumber, LIB_KEYS, LOCALES, money, newId, nextNumber, parseClient, parseDraft, parseHistory, parseList, parseSavedItem, paymentQrText,
  printPage, renderDocHtml, sampleDraft, specOf, storageKey, TAX_ID_LABELS, TAX_LABELS, TEMPLATES, TERMS_PRESETS, upsert,
  type DocType, type Draft, type GstSplit, type HistoryEntry, type LineItem, type Party, type QrMatrix, type SavedItem, type Template, type TermsPreset,
} from './_docs';

function loadDraft(type: DocType): Draft {
  try {
    const raw = localStorage.getItem(storageKey(type));
    if (raw) return parseDraft(raw, type);
  } catch { /* stored draft is unreadable: start again from the sample */ }
  return sampleDraft(type);
}

/** The document a saved item (or the tab this one is a copy of) holds. */
function savedDraft(tabId: string): Draft | undefined {
  const start = screenStart(tabId);
  try { return start?.draft ? parseDraft(start.draft) : undefined; } catch { return undefined; }
}
/** The largest logo saved with the document (as a data URL); a larger one is left out. */
const SAVED_LOGO_MAX = 512 * 1024;

/** The settings a business reuses on every document: its own details, logo, currency, tax wording, design and payment details. */
const PROFILE_KEYS = ['seller', 'logo', 'currency', 'locale', 'taxLabel', 'taxIdLabel', 'gstSplit', 'taxInclusive', 'template', 'accent', 'paper', 'payment'] as const;
function loadProfile(type: DocType): Partial<Draft> {
  try {
    const raw = localStorage.getItem(LIB_KEYS.seller);
    if (!raw) return {};
    const full = parseDraft({ ...JSON.parse(raw), type, items: [] }, type);
    return Object.fromEntries(PROFILE_KEYS.map((k) => [k, full[k]])) as Partial<Draft>;
  } catch { return {}; }
}
/** An empty document that starts from the saved business profile. */
function freshDraft(type: DocType, number?: string): Draft {
  const spec = specOf(type);
  const d: Draft = { ...blankDraft(type), ...loadProfile(type), notes: spec.notes, terms: spec.terms };
  if (spec.layout === 'expenses' || spec.layout === 'packing') d.payment = { details: '', link: '', upi: '' };
  return number ? { ...d, number } : d;
}

/** A list kept in localStorage. */
function useStoredList<T>(key: string, parse: (v: any) => T | null): [T[], (next: T[]) => void] {
  const [list, setList] = useState<T[]>(() => { try { return parseList(localStorage.getItem(key), parse); } catch { return []; } });
  const save = (next: T[]) => {
    setList(next);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { toast.error('Storage on this device is full. Remove some saved documents, or save drafts as files.'); }
  };
  return [list, save];
}

/** Number field that lets the user clear it while typing. */
function NumInput({ value, onChange, className, ...p }: { value: number; onChange: (n: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(String(value));
  useEffect(() => { if ((parseFloat(text) || 0) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <TextInput type="number" inputMode="decimal" step="any" value={text} className={cn('font-mono', className)} {...p}
    onChange={(e) => { setText(e.target.value); onChange(parseFloat(e.target.value) || 0); }} />;
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cn('block min-w-0', className)}><div className="mb-1 truncate text-xs text-fg-muted">{label}</div>{children}</label>;
}
function Card({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-raised/40">
      <div className="flex h-8 items-center justify-between gap-2 border-b border-line px-3"><span className="eyebrow shrink-0">{title}</span>{right}</div>
      <div className="p-3">{children}</div>
    </section>
  );
}
const areaCls = cn(inputCls, 'h-auto resize-y py-1.5 leading-5');

/** A menu that runs an action for the chosen entry and then returns to its caption. */
function PickMenu({ caption, choices, onPick, className, disabled }: { caption: string; choices: { value: string; label: string }[]; onPick: (v: string) => void; className?: string; disabled?: boolean }) {
  return (
    <select aria-label={caption} value="" disabled={disabled || choices.length === 0} onChange={(e) => { if (e.target.value) onPick(e.target.value); }}
      className={cn(inputCls, 'h-7 w-auto max-w-[190px] cursor-pointer truncate pr-1 disabled:cursor-default disabled:opacity-40', className)}>
      <option value="">{caption}</option>
      {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
    </select>
  );
}

function PartyForm({ title, value, onChange, idLabel, right }: { title: string; value: Party; onChange: (p: Party) => void; idLabel: string; right?: ReactNode }) {
  const set = (k: keyof Party) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <Card title={title} right={right}>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Name" className="col-span-2"><TextInput value={value.name} onChange={set('name')} placeholder="Company or person" /></Field>
        <Field label="Address" className="col-span-2"><textarea rows={2} value={value.address} onChange={set('address')} className={areaCls} spellCheck={false} /></Field>
        <Field label="Email"><TextInput value={value.email} onChange={set('email')} /></Field>
        <Field label="Phone"><TextInput value={value.phone} onChange={set('phone')} /></Field>
        <Field label={idLabel} className="col-span-2"><TextInput value={value.taxId} onChange={set('taxId')} /></Field>
      </div>
    </Card>
  );
}

export default function DocumentsView({ entry, tabId }: ToolViewProps) {
  const [draft, setDraft] = useState<Draft>(() => savedDraft(tabId) ?? loadDraft(isDocType(entry) ? entry : 'invoice-generator'));
  useScreenState(tabId, { draft: draft.logo && draft.logo.data.length > SAVED_LOGO_MAX ? { ...draft, logo: null } : draft });
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<QrMatrix | null>(null);
  const [engine, setEngine] = useState<boolean | null>(null);
  const [clients, saveClients] = useStoredList<Party>(LIB_KEYS.clients, parseClient);
  const [savedItems, saveItems] = useStoredList<SavedItem>(LIB_KEYS.items, parseSavedItem);
  const [history, saveHistory] = useStoredList<HistoryEntry>(LIB_KEYS.history, parseHistory);
  const logoRef = useRef<HTMLInputElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  const spec = specOf(draft.type);
  const layout = spec.layout;
  const priced = layout !== 'packing';
  const canPay = layout !== 'packing' && layout !== 'expenses';
  const totals = useMemo(() => computeTotals(draft), [draft]);
  const qrText = useMemo(() => paymentQrText(draft, totals), [draft, totals]);
  const html = useMemo(() => renderDocHtml(draft, { qr: qrText ? qr : null }), [draft, qr, qrText]);
  const covered = useMemo(() => notoSansCovers(docText(draft)), [draft]);
  const m = (v: number) => money(v, draft.currency, false, draft.locale);

  // The draft as a real file on disk: Open, Save (in place where the platform allows) and Save As.
  const fileText = useMemo(() => encodeDocFile(draft), [draft]);
  const docRef = useRef<{ detach: () => Promise<boolean> } | null>(null);
  const doc = useDocFile({
    types: [DOC_FILE_TYPE], version: fileText, getData: () => fileText, suggestedName: docFileName(draft),
    onOpen: async (file) => {
      try { setDraft(parseDocFile(await file.text())); }
      catch (e) {
        toast.error((e as Error).message);
        // The hook has already attached the unreadable file; let go of it so Save cannot overwrite it with this draft.
        setTimeout(() => { void docRef.current?.detach(); }, 0);
      }
    },
  });
  docRef.current = doc;

  // The document chosen at mount already follows the entry (or the saved state); later entries switch it.
  const lastEntry = useRef(entry);
  useEffect(() => {
    if (entry === lastEntry.current) return;
    lastEntry.current = entry;
    if (isDocType(entry) && entry !== draft.type) setDraft(loadDraft(entry));
  }, [entry]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { localStorage.setItem(storageKey(draft.type), JSON.stringify(draft)); } catch { /* storage is full: the draft stays in memory */ }
  }, [draft]);
  useEffect(() => {
    const el = paneRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setZoom(Math.min(1, Math.max(0.3, (el.clientWidth - 32) / 794))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!qrText) { setQr(null); return; }
    let live = true;
    import('qrcode').then((Q) => {
      if (!live) return;
      try { const mods = Q.create(qrText, { errorCorrectionLevel: 'M' }).modules; setQr({ size: mods.size, data: mods.data }); }
      catch { setQr(null); }
    }).catch(() => setQr(null));
    return () => { live = false; };
  }, [qrText]);
  // Only text outside the bundled font needs the backend engine, so only then is it worth asking whether it is there.
  useEffect(() => {
    if (covered) return;
    let live = true;
    hasPdfEngine(api).then((ok) => { if (live) setEngine(ok); }).catch(() => { if (live) setEngine(false); });
    return () => { live = false; };
  }, [covered]);

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const setItem = (id: string, p: Partial<LineItem>) => setDraft((d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, ...p } : it)) }));
  const addItem = (over?: Partial<LineItem>) => setDraft((d) => {
    const last = d.items[d.items.length - 1];
    const line = blankItem({ rate: layout === 'hours' ? last?.rate ?? 0 : 0, tax: last?.tax ?? 0, date: layout === 'expenses' ? last?.date || d.date : '', ...over });
    const onlyEmpty = over && d.items.length === 1 && !last.description.trim() && !last.rate;
    return { ...d, items: onlyEmpty ? [line] : [...d.items, line] };
  });
  const moveItem = (i: number, by: number) => setDraft((d) => {
    const items = [...d.items]; const j = i + by;
    if (j < 0 || j >= items.length) return d;
    [items[i], items[j]] = [items[j], items[i]];
    return { ...d, items };
  });
  const setDate = (date: string) => setDraft((d) => ({ ...d, date, due: (specOf(d.type).dueLabel && dueFor(date, d.termsPreset)) || d.due }));
  const setPreset = (termsPreset: TermsPreset) => setDraft((d) => ({ ...d, termsPreset, due: dueFor(d.date, termsPreset) ?? d.due }));

  /** Keeps a copy of the open document in the saved list, replacing an earlier copy with the same type and number. */
  function remember(d: Draft, quiet = false): HistoryEntry[] {
    const next = upsert(history, { id: newId(), savedAt: Date.now(), draft: d }, (h) => `${h.draft.type}|${h.draft.number}`, 100);
    saveHistory(next);
    if (!quiet) toast.success(`${spec.name} ${d.number} saved on this device`);
    return next;
  }
  const inHistory = history.find((h) => h.draft.type === draft.type && h.draft.number.trim().toLowerCase() === draft.number.trim().toLowerCase());
  async function startNew() {
    if (!(await doc.detach())) return;
    const kept = remember(draft, true);
    setDraft(freshDraft(draft.type, nextNumber(lastNumber(draft.type, draft.number, kept), spec.prefix)));
    toast.success(`${spec.name} ${draft.number} saved. Started the next one.`);
  }
  async function duplicateAs(to: DocType) {
    if (!(await doc.detach())) return;
    const kept = remember(draft, true);
    const target = specOf(to);
    let current = '';
    try { const raw = localStorage.getItem(storageKey(to)); if (raw) current = parseDraft(raw, to).number; } catch { /* no draft of that type yet */ }
    const used = lastNumber(to, to === draft.type ? draft.number : current, kept);
    const number = used ? nextNumber(used, target.prefix) : `${target.prefix}-0001`;
    setDraft(convertDraft(draft, to, number));
    toast.success(`${target.name} ${number} created from ${spec.name.toLowerCase()} ${draft.number}`);
  }
  function saveProfile() {
    try {
      localStorage.setItem(LIB_KEYS.seller, JSON.stringify(Object.fromEntries(PROFILE_KEYS.map((k) => [k, draft[k]]))));
      toast.success('Saved. New documents start with these business details, logo, currency, tax wording, design and payment details.');
    } catch { toast.error('Storage on this device is full.'); }
  }
  function saveClient() {
    if (!draft.buyer.name.trim()) { toast.error('Enter a name first.'); return; }
    saveClients(upsert(clients, draft.buyer, (c) => c.name));
    toast.success(`${draft.buyer.name} saved`);
  }
  function saveLine(it: LineItem) {
    if (!it.description.trim()) { toast.error('Enter a description first.'); return; }
    saveItems(upsert(savedItems, { description: it.description, rate: it.rate, tax: it.tax, category: layout === 'expenses' ? '' : it.category }, (x) => x.description));
    toast.success('Item saved');
  }
  /** Typing the exact name of a saved item fills in its price, tax and code. */
  function describe(it: LineItem, description: string) {
    const hit = !it.rate ? savedItems.find((x) => x.description === description) : undefined;
    setItem(it.id, hit ? { description, rate: hit.rate, tax: hit.tax, ...(layout === 'expenses' ? {} : { category: hit.category }) } : { description });
  }

  async function exportPdf() {
    setBusy(true);
    try {
      const opts = { qr: qrText ? qr : null };
      let blob: Blob | null = null, engineError = '';
      try { blob = await htmlToPdf(api, printPage(draft, opts), { pageSize: draft.paper, useCssPage: true }); }
      catch (e) { engineError = (e as Error).message; }
      if (!blob) {
        const { buildDocPdf } = await import('./_docPdf');
        blob = await buildDocPdf(draft, opts);
        if (!covered) toast.warning('This PDF was made on the device, whose font covers Latin, Greek and Cyrillic only. Other scripts need the Devvy backend, or use Print.');
        else if (engineError) toast.warning(`The backend could not print this document (${engineError}). A simpler on-device PDF was made instead.`);
      }
      download(blob, `${fileBase(draft)}.pdf`);
      remember(draft, true);
    } catch (e) { toast.error(`The PDF could not be created. ${(e as Error).message}`); }
    finally { setBusy(false); }
  }
  function print() {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 60_000); };
    frame.srcdoc = printPage(draft, { qr: qrText ? qr : null });
    document.body.appendChild(frame);
  }
  async function setLogo(f?: File) {
    if (!f) return;
    try {
      const bmp = await loadBitmap(f);
      const k = Math.min(1, 480 / bmp.width, 240 / bmp.height);
      const { canvas, ctx } = makeCanvas(bmp.width * k, bmp.height * k);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close?.();
      patch({ logo: { data: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height } });
    } catch (e) { toast.error((e as Error).message); }
  }

  const qtyLabel = layout === 'hours' ? 'Hours' : 'Quantity';
  const rateLabel = layout === 'hours' ? 'Rate per hour' : layout === 'expenses' ? 'Amount' : draft.taxInclusive ? 'Unit price incl. tax' : 'Unit price';
  const headline = totals.paid > 0 ? totals.balance : totals.total;
  const typeHistory = history.filter((h) => h.draft.type === draft.type);

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={doc.onKeyDown}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f && /\.json$/i.test(f.name)) { e.preventDefault(); void doc.adopt(f); } }}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        <div className="w-40"><Select value={draft.type} onChange={(v) => { void doc.detach().then((ok) => { if (ok) setDraft(loadDraft(v as DocType)); }); }} choices={DOC_SPECS.map((d) => ({ value: d.id, label: d.name }))} /></div>
        <div className="w-48"><Select value={draft.currency} onChange={(v) => patch({ currency: v })} choices={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))} /></div>
        <Button onClick={startNew} title="Save this document and start the next one with the next number"><Icon name="FilePlus2" size={13} />New</Button>
        <PickMenu caption="Duplicate as…" choices={DOC_SPECS.map((d) => ({ value: d.id, label: d.id === draft.type ? `${d.name} (copy, next number)` : d.name }))} onPick={(v) => duplicateAs(v as DocType)} />
        <PickMenu caption={`Saved (${history.length})…`} choices={history.map((h) => ({ value: h.id, label: `${specOf(h.draft.type).name}: ${historyLabel(h)}` }))}
          onPick={(id) => { const h = history.find((x) => x.id === id); if (h) void doc.detach().then((ok) => { if (ok) setDraft({ ...h.draft, items: h.draft.items.map((it) => ({ ...it, id: newId() })) }); }); }} />
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <IconButton label={inHistory ? 'Update the saved copy' : 'Save on this device'} icon="BookmarkPlus" onClick={() => remember(draft)} />
          {inHistory && <IconButton label="Remove from saved documents" icon="BookmarkX" onClick={() => { saveHistory(history.filter((h) => h.id !== inHistory.id)); toast.success('Removed from saved documents'); }} />}
          <Button variant="ghost" onClick={() => setDraft(sampleDraft(draft.type))}><Icon name="FlaskConical" size={13} />Sample</Button>
          <Button variant="ghost" onClick={() => setDraft({ ...freshDraft(draft.type, draft.number), notes: '', terms: '' })}><Icon name="Eraser" size={13} />Clear</Button>
          <DocFileBar doc={doc} />
          <Button onClick={print}><Icon name="Printer" size={13} />Print</Button>
          <Button variant="primary" onClick={exportPdf} disabled={busy}><Icon name={busy ? 'LoaderCircle' : 'FileDown'} size={13} className={busy ? 'animate-spin' : ''} />Download PDF</Button>
        </div>
        <input ref={logoRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { setLogo(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <div className="min-h-0 flex-1">
        <PanelGroup direction="horizontal" autoSaveId="business-documents">
          <Panel id="form" order={1} defaultSize={44} minSize={28}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title={spec.name} right={typeHistory.length > 0 && <span className="font-mono text-2xs text-fg-subtle">{typeHistory.length} saved</span>} />
              <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
                <Card title="Details">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field label={spec.numberLabel}>
                      <div className="flex gap-1">
                        <TextInput value={draft.number} onChange={(e) => patch({ number: e.target.value })} className="font-mono" />
                        <IconButton label="Next free number" icon="ArrowUp10" onClick={() => patch({ number: nextNumber(lastNumber(draft.type, draft.number, history), spec.prefix) })} />
                      </div>
                    </Field>
                    <Field label={spec.dateLabel}><TextInput type="date" value={draft.date} onChange={(e) => setDate(e.target.value)} className="font-mono" /></Field>
                    {spec.dueLabel && <>
                      <Field label={spec.payments ? 'Payment terms' : `${spec.dueLabel} after`}>
                        <Select value={draft.termsPreset} onChange={(v) => setPreset(v as TermsPreset)}
                          choices={TERMS_PRESETS.map((t) => ({ value: t.id, label: spec.payments || t.days === undefined ? t.name : t.days === 0 ? 'Same day' : `${t.days} days` }))} />
                      </Field>
                      <Field label={spec.dueLabel}><TextInput type="date" value={draft.due} onChange={(e) => patch({ due: e.target.value, termsPreset: 'custom' })} className="font-mono" /></Field>
                    </>}
                    {spec.refLabel && <Field label={spec.refLabel} className={priced ? '' : 'col-span-2'}><TextInput value={draft.reference} onChange={(e) => patch({ reference: e.target.value })} /></Field>}
                    {priced && layout !== 'expenses' && <Field label="Place of supply (optional)" className={spec.refLabel ? '' : 'col-span-2'}><TextInput value={draft.placeOfSupply} placeholder="State or country, for GST" onChange={(e) => patch({ placeOfSupply: e.target.value })} /></Field>}
                    <div className="col-span-2 flex items-center gap-2.5">
                      {draft.logo
                        ? <img src={draft.logo.data} alt="Logo" className="h-9 max-w-[120px] rounded border border-line bg-white object-contain p-0.5" />
                        : <div className="flex h-9 w-9 items-center justify-center rounded border border-dashed border-line-strong text-fg-subtle"><Icon name="Image" size={15} /></div>}
                      <Button onClick={() => logoRef.current?.click()}><Icon name="Upload" size={13} />{draft.logo ? 'Replace logo' : 'Add logo'}</Button>
                      {draft.logo && <Button variant="ghost" onClick={() => patch({ logo: null })}>Remove</Button>}
                      <span className="text-2xs text-fg-subtle">PNG, JPEG, WebP or SVG</span>
                    </div>
                  </div>
                </Card>

                <Card title="Design">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field label="Template" className="col-span-2">
                      <Segmented<Template> value={draft.template} onChange={(template) => patch({ template })} items={TEMPLATES.map((t) => ({ value: t.id, label: t.name }))} className="flex-wrap" />
                    </Field>
                    <div className="col-span-2">
                      <div className="mb-1 text-xs text-fg-muted">Accent colour</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ACCENTS.map((c) => (
                          <button key={c} type="button" aria-label={`Accent ${c}`} onClick={() => patch({ accent: c })}
                            className={cn('h-6 w-6 rounded-full border border-black/10 transition-transform hover:scale-110', draft.accent === c && 'ring-2 ring-accent ring-offset-2 ring-offset-panel')} style={{ background: c }} />
                        ))}
                        <input type="color" aria-label="Custom accent colour" value={draft.accent} onChange={(e) => patch({ accent: e.target.value })} className="ml-1 h-7 w-9 cursor-pointer rounded border border-line bg-raised p-0.5" />
                        <span className="font-mono text-2xs text-fg-subtle">{draft.accent}</span>
                      </div>
                    </div>
                    <Field label="Number and date format"><Select value={draft.locale || 'auto'} onChange={(v) => patch({ locale: v === 'auto' ? '' : v })} choices={LOCALES.map((l) => ({ value: l.id || 'auto', label: l.name }))} /></Field>
                    <Field label="Paper"><Select value={draft.paper} onChange={(v) => patch({ paper: v === 'Letter' ? 'Letter' : 'A4' })} choices={[{ value: 'A4', label: 'A4 (210 × 297 mm)' }, { value: 'Letter', label: 'US Letter (8.5 × 11 in)' }]} /></Field>
                  </div>
                </Card>

                <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                  <PartyForm title={spec.sellerLabel} value={draft.seller} onChange={(seller) => patch({ seller })} idLabel={layout === 'expenses' ? 'Employee ID' : draft.taxIdLabel || 'Tax ID'}
                    right={<IconButton label="Save as my default business details, design and payment details" icon="BookmarkPlus" onClick={saveProfile} />} />
                  <PartyForm title={spec.buyerLabel} value={draft.buyer} onChange={(buyer) => patch({ buyer })} idLabel={layout === 'expenses' ? 'Reference' : draft.taxIdLabel || 'Tax ID'}
                    right={<div className="flex items-center gap-0.5">
                      <PickMenu caption={`Saved (${clients.length})`} className="h-6 max-w-[120px] border-0 bg-transparent px-1 text-2xs" choices={clients.map((c) => ({ value: c.name, label: c.name }))}
                        onPick={(name) => { const c = clients.find((x) => x.name === name); if (c) patch({ buyer: { ...c } }); }} />
                      <IconButton label="Save this client" icon="BookmarkPlus" onClick={saveClient} />
                      {clients.some((c) => c.name === draft.buyer.name) && <IconButton label="Remove this saved client" icon="BookmarkX" onClick={() => saveClients(clients.filter((c) => c.name !== draft.buyer.name))} />}
                    </div>} />
                </div>

                <Card title={layout === 'expenses' ? 'Expenses' : layout === 'hours' ? 'Time entries' : 'Line items'}
                  right={<span className="font-mono text-2xs text-fg-subtle">{draft.items.length} line{draft.items.length === 1 ? '' : 's'}</span>}>
                  <datalist id="bdoc-categories">{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
                  <datalist id="bdoc-items">{savedItems.map((x) => <option key={x.description} value={x.description} />)}</datalist>
                  <div className="space-y-2">
                    {draft.items.map((it, i) => (
                      <div key={it.id} className="rounded-md border border-line bg-panel p-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-5 shrink-0 text-center font-mono text-2xs text-fg-subtle">{i + 1}</span>
                          <TextInput value={it.description} list="bdoc-items" placeholder={layout === 'packing' ? 'Item' : 'Description'} aria-label="Description" onChange={(e) => describe(it, e.target.value)} />
                          {priced && <IconButton label="Save as a reusable item" icon="BookmarkPlus" onClick={() => saveLine(it)} />}
                          <IconButton label="Duplicate line" icon="Copy" onClick={() => setDraft((d) => ({ ...d, items: [...d.items.slice(0, i + 1), { ...it, id: newId() }, ...d.items.slice(i + 1)] }))} />
                          <IconButton label="Move up" icon="ChevronUp" disabled={i === 0} onClick={() => moveItem(i, -1)} />
                          <IconButton label="Move down" icon="ChevronDown" disabled={i === draft.items.length - 1} onClick={() => moveItem(i, 1)} />
                          <IconButton label="Remove line" icon="Trash2" disabled={draft.items.length === 1} onClick={() => patch({ items: draft.items.filter((x) => x.id !== it.id) })} />
                        </div>
                        <div className={cn('mt-2 grid grid-cols-2 gap-2 pl-[26px]', layout === 'items' || layout === 'hours' ? 'sm:grid-cols-5' : 'sm:grid-cols-4')}>
                          {layout === 'expenses' && <>
                            <Field label="Date"><TextInput type="date" value={it.date} onChange={(e) => setItem(it.id, { date: e.target.value })} className="font-mono" /></Field>
                            <Field label="Category"><TextInput list="bdoc-categories" value={it.category} onChange={(e) => setItem(it.id, { category: e.target.value })} /></Field>
                          </>}
                          {layout === 'packing' && <Field label="SKU" className="sm:col-span-2"><TextInput value={it.category} onChange={(e) => setItem(it.id, { category: e.target.value })} className="font-mono" /></Field>}
                          {layout !== 'expenses' && <Field label={qtyLabel}><NumInput value={it.quantity} min={0} onChange={(quantity) => setItem(it.id, { quantity })} /></Field>}
                          {priced && <>
                            <Field label={rateLabel}><NumInput value={it.rate} min={0} onChange={(rate) => setItem(it.id, { rate })} /></Field>
                            {layout !== 'expenses' && <Field label="Discount %"><NumInput value={it.discount} min={0} max={100} onChange={(discount) => setItem(it.id, { discount })} /></Field>}
                            <Field label={`${draft.gstSplit !== 'none' ? 'GST' : draft.taxLabel || 'Tax'} %`}><NumInput value={it.tax} min={0} onChange={(tax) => setItem(it.id, { tax })} /></Field>
                            {layout !== 'expenses' && <Field label={`${codeLabel(draft)} (optional)`}><TextInput value={it.category} onChange={(e) => setItem(it.id, { category: e.target.value })} className="font-mono" /></Field>}
                          </>}
                        </div>
                        {priced && (
                          <div className="mt-1.5 flex justify-end gap-3 pl-[26px] text-2xs text-fg-subtle">
                            {totals.lines[i]?.tax !== 0 && <span>{draft.taxInclusive ? 'Includes tax' : 'Tax'} <span className="font-mono text-fg-muted">{m(totals.lines[i]?.tax ?? 0)}</span></span>}
                            <span>{layout === 'expenses' ? 'Total' : 'Amount'} <span className="font-mono text-fg">{m((layout === 'expenses' ? totals.lines[i]?.total : totals.lines[i]?.net) ?? 0)}</span></span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <Button onClick={() => addItem()}><Icon name="Plus" size={13} />Add line</Button>
                    {priced && <PickMenu caption={`Add saved item (${savedItems.length})…`} className="max-w-[240px]"
                      choices={savedItems.map((x) => ({ value: x.description, label: `${x.description} · ${m(x.rate)}` }))}
                      onPick={(name) => { const x = savedItems.find((y) => y.description === name); if (x) addItem({ description: x.description, rate: x.rate, tax: x.tax, category: layout === 'expenses' ? '' : x.category }); }} />}
                    {priced && savedItems.length > 0 && <PickMenu caption="Remove saved item…" className="max-w-[170px] border-0 bg-transparent text-fg-subtle"
                      choices={savedItems.map((x) => ({ value: x.description, label: x.description }))} onPick={(name) => saveItems(savedItems.filter((x) => x.description !== name))} />}
                  </div>
                </Card>

                {priced && (
                  <Card title="Tax, discount and payments">
                    <datalist id="bdoc-tax-labels">{TAX_LABELS.map((c) => <option key={c} value={c} />)}</datalist>
                    <datalist id="bdoc-id-labels">{TAX_ID_LABELS.map((c) => <option key={c} value={c} />)}</datalist>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      <Field label="Tax name"><TextInput list="bdoc-tax-labels" value={draft.taxLabel} placeholder="Tax, VAT, GST" onChange={(e) => patch({ taxLabel: e.target.value })} /></Field>
                      {layout !== 'expenses' && <Field label="Registration label"><TextInput list="bdoc-id-labels" value={draft.taxIdLabel} placeholder="Tax ID, GSTIN, VAT no." onChange={(e) => patch({ taxIdLabel: e.target.value })} /></Field>}
                      <Field label="Indian GST split">
                        <Select value={draft.gstSplit} onChange={(v) => patch({ gstSplit: v as GstSplit, ...(v !== 'none' && !/gst/i.test(draft.taxIdLabel) ? { taxIdLabel: 'GSTIN' } : {}) })}
                          choices={[{ value: 'none', label: 'Off' }, { value: 'cgst-sgst', label: 'CGST + SGST (same state)' }, { value: 'igst', label: 'IGST (other state)' }]} />
                      </Field>
                      <label className="col-span-2 flex items-center gap-2 text-xs text-fg sm:col-span-3">
                        <Switch checked={draft.taxInclusive} onChange={(taxInclusive) => patch({ taxInclusive })} />
                        Prices already include tax <span className="text-fg-subtle">(tax is shown as part of the total, not added to it)</span>
                      </label>
                    </div>

                    <div className="mt-3 space-y-1.5">
                      <div className="text-xs text-fg-muted">Additional taxes on the whole document <span className="text-fg-subtle">(a second tax, a levy, or a negative rate for tax withheld)</span></div>
                      {draft.taxes.map((tx, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <TextInput value={tx.name} placeholder="Name, for example City tax or TDS" aria-label="Tax name" onChange={(e) => patch({ taxes: draft.taxes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                          <div className="w-24 shrink-0"><NumInput value={tx.rate} aria-label="Rate in percent" onChange={(rate) => patch({ taxes: draft.taxes.map((x, j) => (j === i ? { ...x, rate } : x)) })} /></div>
                          <span className="text-xs text-fg-subtle">%</span>
                          <IconButton label="Remove tax" icon="Trash2" onClick={() => patch({ taxes: draft.taxes.filter((_, j) => j !== i) })} />
                        </div>
                      ))}
                      <Button disabled={draft.taxes.length >= 10} onClick={() => patch({ taxes: [...draft.taxes, { name: '', rate: 0 }] })}><Icon name="Plus" size={13} />Add tax</Button>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      <Field label="Discount on whole document">
                        <div className="flex gap-1">
                          <NumInput value={draft.discount} min={0} onChange={(discount) => patch({ discount })} />
                          <Segmented value={draft.discountType} onChange={(discountType) => patch({ discountType })} items={[{ value: 'percent', label: '%' }, { value: 'amount', label: draft.currency }]} />
                        </div>
                      </Field>
                      {spec.shipping && <>
                        <Field label="Shipping"><NumInput value={draft.shipping} min={0} onChange={(shipping) => patch({ shipping })} /></Field>
                        <Field label="Tax on shipping %"><NumInput value={draft.shippingTax} min={0} onChange={(shippingTax) => patch({ shippingTax })} /></Field>
                      </>}
                      {spec.payments && <Field label={layout === 'expenses' ? 'Advance received' : 'Amount already paid'}>
                        <div className="flex gap-1">
                          <NumInput value={draft.paid} min={0} onChange={(paid) => patch({ paid })} />
                          {layout !== 'expenses' && <Button onClick={() => patch({ paid: totals.total })} title="Mark as paid in full">Paid</Button>}
                        </div>
                      </Field>}
                    </div>
                    <p className="mt-2 text-2xs text-fg-subtle">Line discounts are taken first, then the document discount. Tax is worked out on what remains, line by line.</p>
                    <label className="mt-2 flex items-center gap-2 text-xs text-fg"><Switch checked={draft.showWords} onChange={(showWords) => patch({ showWords })} />Print the amount in words</label>
                  </Card>
                )}

                {canPay && (
                  <Card title="Payment details" right={qrText ? <span className="text-2xs text-fg-subtle">QR code: {qrText.startsWith('upi:') ? 'UPI payment' : 'payment link'}</span> : undefined}>
                    <div className="grid grid-cols-2 gap-2.5">
                      <Field label="Bank details or instructions" className="col-span-2"><textarea rows={3} value={draft.payment.details} onChange={(e) => patch({ payment: { ...draft.payment, details: e.target.value } })} className={areaCls} spellCheck={false} placeholder={'Bank, account name, account number, IBAN / IFSC / sort code'} /></Field>
                      <Field label="Payment link"><TextInput value={draft.payment.link} placeholder="https://" onChange={(e) => patch({ payment: { ...draft.payment, link: e.target.value } })} /></Field>
                      <Field label="UPI ID"><TextInput value={draft.payment.upi} placeholder="name@bank" onChange={(e) => patch({ payment: { ...draft.payment, upi: e.target.value } })} className="font-mono" /></Field>
                    </div>
                    <p className="mt-2 text-2xs text-fg-subtle">A QR code is printed for the UPI ID (with the amount due when the currency is INR), or for the payment link when there is no UPI ID.</p>
                  </Card>
                )}

                <Card title="Notes and terms">
                  <div className="grid gap-2.5">
                    <Field label="Notes"><textarea rows={2} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} className={areaCls} /></Field>
                    <Field label="Terms"><textarea rows={2} value={draft.terms} onChange={(e) => patch({ terms: e.target.value })} className={areaCls} /></Field>
                  </div>
                </Card>
                <p className="flex items-start gap-1.5 pb-1 text-2xs text-fg-subtle"><Icon name="Lock" size={11} className="mt-0.5 shrink-0" />
                  Open, Save and Save As read and write the document as a JSON file on disk (Ctrl/Cmd+O, Ctrl/Cmd+S, Shift for Save As). The saved-documents list, clients and items are kept in this browser. Download PDF prints this exact preview with the Devvy backend's browser engine (every script, selectable text); without the backend the PDF is drawn on the device with a font that covers Latin, Greek and Cyrillic.</p>
              </div>
            </div>
          </Panel>
          <Handle />
          <Panel id="preview" order={2} defaultSize={56} minSize={30}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Preview" right={priced && <>
                <span className="font-mono text-xs text-fg">{m(headline)}</span>
                <IconButton label="Copy total" icon="Copy" onClick={() => copyText(m(headline))} />
              </>}>
                {!covered && engine === false && <span className="truncate text-2xs text-warn" title="Without the Devvy backend the PDF is drawn on the device with Noto Sans, which covers Latin, Greek and Cyrillic. Start the backend for other scripts, or use Print, which keeps every character.">Some characters need the backend for PDF export. Start it, or use Print.</span>}
              </PaneHead>
              <div ref={paneRef} className="min-h-0 flex-1 overflow-auto bg-canvas p-4 scroll-thin">
                <style>{DOC_CSS}</style>
                <div className="mx-auto overflow-hidden rounded-sm shadow-lg ring-1 ring-black/10" style={{ width: draft.paper === 'Letter' ? 816 : 794, minHeight: draft.paper === 'Letter' ? 1056 : 1123, zoom, background: '#fff' }}
                  dangerouslySetInnerHTML={{ __html: html }} />
              </div>
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}
