/** Form fields (AcroForm) with pdf-lib: list them, fill them, flatten them, and move values in and out as JSON. */
import type { PDFDocument, PDFField, PDFPage } from 'pdf-lib';
import { embedFontFor, lib, pageView } from './_pdf';

export type FieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'button' | 'signature' | 'other';
export type FieldValue = string | boolean | string[] | null;
export interface FieldBox { page: number; x: number; y: number; w: number; h: number }
export interface FieldInfo {
  name: string; kind: FieldKind; value: FieldValue; options?: string[]; required: boolean; readOnly: boolean;
  multiline?: boolean; maxLength?: number; password?: boolean; editable?: boolean; multiple?: boolean;
  /** An Acrobat date pattern such as "dd/mm/yyyy", when the form says the field holds a date. */
  dateFormat?: string; label?: string;
  /** Where the field is drawn: page index from 0 and a rectangle in points from the top left of the page as displayed. */
  boxes: FieldBox[];
}
export type FormValues = Record<string, FieldValue>;
export const KIND_LABEL: Record<FieldKind, string> = { text: 'Text', checkbox: 'Checkbox', radio: 'Radio buttons', dropdown: 'Dropdown', list: 'List', button: 'Button', signature: 'Signature', other: 'Other' };
export const fillable = (f: FieldInfo) => !f.readOnly && f.kind !== 'button' && f.kind !== 'signature' && f.kind !== 'other';

function kindOf(f: PDFField): FieldKind {
  if (f instanceof lib.PDFTextField) return 'text';
  if (f instanceof lib.PDFCheckBox) return 'checkbox';
  if (f instanceof lib.PDFRadioGroup) return 'radio';
  if (f instanceof lib.PDFDropdown) return 'dropdown';
  if (f instanceof lib.PDFOptionList) return 'list';
  if (f instanceof lib.PDFButton) return 'button';
  if (f instanceof lib.PDFSignature) return 'signature';
  return 'other';
}

/** A rectangle in the page's own coordinates as the reader sees it: origin top left, rotation and crop applied. */
export function toViewerRect(page: PDFPage, r: { x: number; y: number; width: number; height: number }): { x: number; y: number; w: number; h: number } {
  const v = pageView(page);
  const map = (x: number, y: number) => {
    if (v.rot === 90) return { x: y - v.y, y: v.x + v.w - x };
    if (v.rot === 180) return { x: v.x + v.w - x, y: v.y + v.h - y };
    if (v.rot === 270) return { x: v.y + v.h - y, y: x - v.x };
    return { x: x - v.x, y: y - v.y };
  };
  const a = map(r.x, r.y), b = map(r.x + r.width, r.y + r.height);
  return { x: Math.min(a.x, b.x), y: v.vh - Math.max(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function scriptOf(dict: import('pdf-lib').PDFDict): string {
  try {
    const aa = dict.lookupMaybe(lib.PDFName.of('AA'), lib.PDFDict);
    const action = aa?.lookupMaybe(lib.PDFName.of('F'), lib.PDFDict) ?? aa?.lookupMaybe(lib.PDFName.of('K'), lib.PDFDict);
    const js = action?.lookup(lib.PDFName.of('JS'));
    if (js instanceof lib.PDFString || js instanceof lib.PDFHexString) return js.decodeText();
    if (js instanceof lib.PDFRawStream) return new TextDecoder('latin1').decode(lib.decodePDFRawStream(js).decode());
  } catch { /* no readable script */ }
  return '';
}
/** The date pattern from the field's Acrobat format script, if it has one. */
export function dateFormatOf(script: string): string | undefined {
  const m = /AFDate_FormatEx\(\s*["']([^"']+)["']\s*\)/.exec(script) ?? /AFDate_KeystrokeEx\(\s*["']([^"']+)["']\s*\)/.exec(script);
  if (m) return m[1];
  const old = /AFDate_Format\(\s*(\d+)\s*\)/.exec(script);
  const table = ['m/d', 'm/d/yy', 'mm/dd/yy', 'mm/yy', 'd-mmm', 'd-mmm-yy', 'dd-mmm-yy', 'yy-mm-dd', 'mmm-yy', 'mmmm-yy', 'mmm d, yyyy', 'mmmm d, yyyy', 'm/d/yy h:MM tt', 'm/d/yy HH:MM'];
  return old ? table[Number(old[1])] : undefined;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Write an ISO date (2026-03-09) in an Acrobat date pattern. Time parts of a pattern are left out. */
export function formatDate(iso: string, pattern: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = pattern.replace(/\s*[hH]{1,2}:MM(:ss)?(\s*tt)?/, '');
  return date.replace(/yyyy|yy|mmmm|mmm|mm|m|dd|d/g, (t) => {
    switch (t) {
      case 'yyyy': return String(y);
      case 'yy': return String(y % 100).padStart(2, '0');
      case 'mmmm': return MONTHS[mo - 1];
      case 'mmm': return MONTHS[mo - 1].slice(0, 3);
      case 'mm': return String(mo).padStart(2, '0');
      case 'm': return String(mo);
      case 'dd': return String(d).padStart(2, '0');
      default: return String(d);
    }
  });
}
/** Read a date written in an Acrobat pattern back to ISO form, or '' when it does not fit. */
export function parseDate(text: string, pattern: string): string {
  const names: string[] = [];
  const date = pattern.replace(/\s*[hH]{1,2}:MM(:ss)?(\s*tt)?/, '');
  const source = date.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/yyyy|yy|mmmm|mmm|mm|m|dd|d/g, (t) => {
    names.push(t);
    return t === 'yyyy' ? '(\\d{4})' : t === 'yy' ? '(\\d{2})' : t === 'mmmm' || t === 'mmm' ? '([A-Za-z]+)' : '(\\d{1,2})';
  });
  const m = new RegExp(`^${source}$`).exec(text.trim());
  if (!m) return '';
  let y = 0, mo = 0, d = 1;
  names.forEach((t, i) => {
    const v = m[i + 1];
    if (t === 'yyyy') y = Number(v);
    else if (t === 'yy') y = 2000 + Number(v) - (Number(v) > 69 ? 100 : 0);
    else if (t === 'mmmm' || t === 'mmm') mo = MONTHS.findIndex((n) => n.toLowerCase().startsWith(v.toLowerCase().slice(0, 3))) + 1;
    else if (t === 'mm' || t === 'm') mo = Number(v);
    else d = Number(v);
  });
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function valueOf(f: PDFField, kind: FieldKind): FieldValue {
  try {
    if (kind === 'text') return (f as import('pdf-lib').PDFTextField).getText() ?? '';
    if (kind === 'checkbox') return (f as import('pdf-lib').PDFCheckBox).isChecked();
    if (kind === 'radio') return (f as import('pdf-lib').PDFRadioGroup).getSelected() ?? '';
    if (kind === 'dropdown') return (f as import('pdf-lib').PDFDropdown).getSelected()[0] ?? '';
    if (kind === 'list') return (f as import('pdf-lib').PDFOptionList).getSelected();
  } catch { /* rich text and damaged fields have no plain value */ }
  return kind === 'checkbox' ? false : kind === 'list' ? [] : kind === 'text' || kind === 'radio' || kind === 'dropdown' ? '' : null;
}

/** Every form field with its type, value and place on the page, in reading order. */
export function listFields(doc: PDFDocument): FieldInfo[] {
  let fields: PDFField[];
  try { fields = doc.getForm().getFields(); } catch { return []; }
  const pages = doc.getPages();
  const pageOf = new Map<string, number>();
  pages.forEach((p, i) => {
    pageOf.set(p.ref.toString(), i);
    try { for (const a of p.node.Annots()?.asArray() ?? []) if (a instanceof lib.PDFRef) pageOf.set(`annot:${a.toString()}`, i); } catch { /* no annotations */ }
  });
  const out: FieldInfo[] = [];
  for (const f of fields) {
    const kind = kindOf(f);
    const boxes: FieldBox[] = [];
    try {
      for (const w of f.acroField.getWidgets()) {
        const p = w.P();
        const ref = doc.context.getObjectRef(w.dict);
        const page = (p ? pageOf.get(p.toString()) : undefined) ?? (ref ? pageOf.get(`annot:${ref.toString()}`) : undefined);
        if (page === undefined) continue;
        boxes.push({ page, ...toViewerRect(pages[page], w.getRectangle()) });
      }
    } catch { /* a field without a readable widget is still listed */ }
    const info: FieldInfo = { name: f.getName(), kind, value: valueOf(f, kind), required: safe(() => f.isRequired(), false), readOnly: safe(() => f.isReadOnly(), false), boxes };
    try {
      const tu = f.acroField.dict.lookup(lib.PDFName.of('TU'));
      if (tu instanceof lib.PDFString || tu instanceof lib.PDFHexString) info.label = tu.decodeText();
    } catch { /* no tooltip */ }
    if (f instanceof lib.PDFTextField) {
      info.multiline = safe(() => f.isMultiline(), false); info.maxLength = safe(() => f.getMaxLength(), undefined); info.password = safe(() => f.isPassword(), false);
      const script = scriptOf(f.acroField.dict) || safe(() => scriptOf(f.acroField.getWidgets()[0].dict), '');
      const fmt = dateFormatOf(script);
      if (fmt) info.dateFormat = fmt;
    } else if (f instanceof lib.PDFRadioGroup || f instanceof lib.PDFDropdown || f instanceof lib.PDFOptionList) {
      info.options = safe(() => f.getOptions(), []);
      if (f instanceof lib.PDFDropdown) info.editable = safe(() => f.isEditable(), false);
      if (f instanceof lib.PDFOptionList) info.multiple = safe(() => f.isMultiselect(), false);
    }
    out.push(info);
  }
  const key = (f: FieldInfo) => { const b = f.boxes[0]; return b ? [b.page, Math.round(b.y / 8), b.x] : [1e9, 0, 0]; };
  return out.map((f, i) => ({ f, i, k: key(f) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2] || a.i - b.i).map((x) => x.f);
}
function safe<T>(fn: () => T, fallback: T): T { try { return fn(); } catch { return fallback; } }

/** The values to export: every field a person can fill. */
export function exportValues(fields: FieldInfo[]): FormValues {
  const out: FormValues = {};
  for (const f of fields) if (f.kind !== 'button' && f.kind !== 'signature' && f.kind !== 'other') out[f.name] = f.value;
  return out;
}

/** Read values from JSON text: an object of field name to value. Also accepts a list of {name, value}. */
export function parseValues(text: string): FormValues {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('This is not valid JSON. Expected an object such as {"Name": "Ada", "Agree": true}.'); }
  if (Array.isArray(data)) data = Object.fromEntries(data.filter((e) => e && typeof e === 'object' && 'name' in e).map((e) => [String((e as { name: unknown }).name), (e as { value?: unknown }).value ?? null]));
  if (!data || typeof data !== 'object') throw new Error('Expected a JSON object of field names and values, such as {"Name": "Ada", "Agree": true}.');
  const out: FormValues = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'boolean' || v === null) out[k] = v;
    else if (typeof v === 'number') out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.map(String);
    else throw new Error(`The value for "${k}" must be text, true or false, or a list of options.`);
  }
  return out;
}

const truthy = (v: FieldValue) => v === true || (typeof v === 'string' && /^(true|yes|on|1|x|checked)$/i.test(v.trim()));

export interface FillResult { filled: string[]; skipped: { name: string; reason: string }[]; notes: string[] }

/**
 * Put values into the form and redraw the fields. With `flatten` the fields become ordinary page content
 * that can no longer be edited. Fields that are not named in `values` keep what they hold.
 */
export async function fillForm(doc: PDFDocument, values: FormValues, opts: { flatten?: boolean; allowReadOnly?: boolean } = {}): Promise<FillResult> {
  const form = doc.getForm();
  const res: FillResult = { filled: [], skipped: [], notes: [] };
  const texts: string[] = [];
  if (safe(() => form.hasXFA(), false)) { form.deleteXFA(); res.notes.push('This form also carried an XFA version (an older Adobe format). It was removed so that readers show the values filled in here.'); }
  for (const [name, raw] of Object.entries(values)) {
    const f = form.getFieldMaybe(name);
    if (!f) { res.skipped.push({ name, reason: 'There is no field with this name.' }); continue; }
    if (!opts.allowReadOnly && safe(() => f.isReadOnly(), false)) { res.skipped.push({ name, reason: 'The field is read-only.' }); continue; }
    try {
      if (f instanceof lib.PDFTextField) {
        const text = raw === null ? '' : Array.isArray(raw) ? raw.join(', ') : String(raw);
        const max = safe(() => f.getMaxLength(), undefined);
        if (max !== undefined && text.length > max) { res.skipped.push({ name, reason: `The text is longer than the field allows (${max} characters).` }); continue; }
        f.setText(text || undefined);
        texts.push(text);
      } else if (f instanceof lib.PDFCheckBox) {
        if (truthy(raw)) f.check(); else f.uncheck();
      } else if (f instanceof lib.PDFRadioGroup) {
        const want = raw === null || raw === false ? '' : String(raw);
        if (!want) f.clear();
        else if (f.getOptions().includes(want)) f.select(want);
        else { res.skipped.push({ name, reason: `"${want}" is not one of its options: ${f.getOptions().join(', ')}.` }); continue; }
      } else if (f instanceof lib.PDFDropdown) {
        const want = raw === null ? '' : Array.isArray(raw) ? raw[0] ?? '' : String(raw);
        if (!want) f.clear();
        else if (f.getOptions().includes(want) || f.isEditable()) { f.select(want); texts.push(want); }
        else { res.skipped.push({ name, reason: `"${want}" is not one of its options: ${f.getOptions().join(', ')}.` }); continue; }
      } else if (f instanceof lib.PDFOptionList) {
        const want = raw === null || raw === '' ? [] : Array.isArray(raw) ? raw : [String(raw)];
        const bad = want.filter((w) => !f.getOptions().includes(w));
        if (bad.length) { res.skipped.push({ name, reason: `Not among its options: ${bad.join(', ')}.` }); continue; }
        if (!want.length) f.clear(); else f.select(want);
        texts.push(...want);
      } else { res.skipped.push({ name, reason: 'Buttons and signature fields cannot be filled.' }); continue; }
      res.filled.push(name);
    } catch (e) { res.skipped.push({ name, reason: String((e as Error)?.message ?? e).split('\n')[0] }); }
  }
  // Redraw with a font that has every character typed; text beyond Latin, Greek and Cyrillic is left to the reader to draw.
  const font = await embedFontFor(doc, 'helvetica', texts);
  let drawable = true;
  try { font.widthOfTextAtSize(texts.join(''), 10); } catch { drawable = false; }
  if (drawable) {
    try { form.updateFieldAppearances(font); } catch { drawable = false; }
  }
  if (!drawable) {
    if (opts.flatten) throw new Error('Some of the text uses a script that cannot be drawn into the page here (for example Chinese, Arabic or Devanagari). Save without flattening; a PDF reader will then draw the text itself.');
    form.acroForm.dict.set(lib.PDFName.of('NeedAppearances'), lib.PDFBool.True);
    res.notes.push('Some text uses a script this tool cannot draw. The values are stored, and the PDF reader that opens the file draws them.');
  }
  if (opts.flatten) {
    form.flatten({ updateFieldAppearances: false });
    // pdf-lib deletes the field objects but can leave references to them in the page's annotation list.
    for (const page of doc.getPages()) {
      const annots = safe(() => page.node.Annots(), undefined);
      if (!annots) continue;
      for (let i = annots.size() - 1; i >= 0; i--) {
        const entry = annots.get(i);
        if (entry instanceof lib.PDFRef && doc.context.lookup(entry) === undefined) annots.remove(i);
      }
    }
  }
  return res;
}

/** Fill and save in one step. */
export async function fillAndSave(doc: PDFDocument, values: FormValues, opts: { flatten?: boolean; allowReadOnly?: boolean } = {}): Promise<{ bytes: Uint8Array; result: FillResult }> {
  const result = await fillForm(doc, values, opts);
  return { bytes: await doc.save({ updateFieldAppearances: false }), result };
}

/** Only the entries that differ from what the form holds now. */
export function changedValues(fields: FieldInfo[], values: FormValues): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    if (!(f.name in values)) continue;
    const a = values[f.name], b = f.value;
    if (JSON.stringify(a ?? '') !== JSON.stringify(b ?? '')) out[f.name] = a;
  }
  return out;
}
