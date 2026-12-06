import { defineTool, Idle, type KvRow, type Output } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';

const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF form' };
const show = (v: unknown) => (v === null || v === undefined ? '' : Array.isArray(v) ? v.join(', ') : v === true ? 'checked' : v === false ? 'not checked' : String(v));

async function read(f: File) {
  const [P, F] = await Promise.all([import('./_pdf'), import('./_forms')]);
  const doc = await P.loadDoc(f);
  return { P, F, doc, fields: F.listFields(doc) };
}

export default defineTool({
  id: 'pdf-form-data', name: 'PDF Form Data', category: 'pdf', icon: 'ListChecks',
  description: 'List the fields of a PDF form, export their values as JSON, and fill a form from JSON. For filling in by hand, use Fill PDF Form.',
  keywords: ['pdf', 'form', 'fields', 'acroform', 'json', 'fdf', 'fill', 'flatten', 'batch'],
  modes: [
    { id: 'pdf-form-fields', name: 'List form fields', description: 'Every field of a PDF form: name, type, current value, options, page and position.', keywords: ['inspect', 'field names', 'acroform', 'dump fields'],
      inputs: [pdf],
      help: {
        summary: 'Lists every form field in a PDF with its exact name, type, current value, allowed options, and where it sits. Use it to see what a form contains, or to learn the field names before filling it from JSON.',
        notes: [
          'Position is the page number and the field rectangle in points (1/72 inch) from the top left corner of the page as displayed: x, y, width, height.',
          'A radio group or a field shown in several places has one row, with the position of its first appearance and the count of the others.',
          'The date pattern is shown only when the form marks the field as a date.',
          'A PDF without form fields gives the result "No form fields". Scanned forms and forms flattened earlier have none.',
        ],
      },
      run: async (ctx) => {
        const { fields, F } = await read(oneFile(ctx));
        if (!fields.length) return { kind: 'kv', hero: true, rows: [{ label: 'Result', value: 'No form fields', hint: 'This PDF has no fillable fields. It may be a scan, or a form that was flattened.' }] };
        const rows = fields.map((f) => {
          const b = f.boxes[0];
          const flags = [f.required ? 'required' : '', f.readOnly ? 'read-only' : '', f.multiline ? 'multi-line' : '', f.maxLength !== undefined ? `max ${f.maxLength}` : '', f.editable ? 'typing allowed' : '', f.multiple ? 'several choices' : '', f.dateFormat ? `date ${f.dateFormat}` : ''].filter(Boolean).join(', ');
          return [f.name, F.KIND_LABEL[f.kind], f.password ? '(hidden)' : show(f.value), (f.options ?? []).join(' | '), flags, b ? b.page + 1 : '', b ? `${b.x.toFixed(0)}, ${b.y.toFixed(0)}, ${b.w.toFixed(0)}, ${b.h.toFixed(0)}${f.boxes.length > 1 ? ` (+${f.boxes.length - 1})` : ''}` : '', f.label ?? ''];
        });
        const count = (k: string) => fields.filter((f) => f.kind === k).length;
        const summary: KvRow[] = [
          { label: 'Fields', value: String(fields.length) },
          ...(['text', 'checkbox', 'radio', 'dropdown', 'list', 'signature', 'button'] as const).filter((k) => count(k)).map((k) => ({ label: F.KIND_LABEL[k], value: String(count(k)) })),
          { label: 'Required', value: String(fields.filter((f) => f.required).length) }, { label: 'Read-only', value: String(fields.filter((f) => f.readOnly).length) },
        ];
        return { kind: 'multi', parts: [
          { title: 'Fields', output: { kind: 'table', columns: ['Name', 'Type', 'Value', 'Options', 'Rules', 'Page', 'Position (pt)', 'Tooltip'], rows, filename: 'form-fields.csv' } },
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } },
        ] };
      } },

    { id: 'pdf-form-export', name: 'Export form values', description: 'Save the values of a filled form as JSON: field name to value.', keywords: ['extract form data', 'json', 'read form', 'form to json'],
      inputs: [pdf],
      help: {
        summary: 'Reads what has been filled into a PDF form and gives it as JSON, one entry per field. Use it to collect answers from returned forms, or as a template for Fill form from JSON.',
        example: { output: '{\n  "Name": "Ada Lovelace",\n  "Subscribe": true,\n  "Country": "India",\n  "Interests": ["Maths", "Music"]\n}', note: 'Text fields give text, checkboxes true or false, radio groups and dropdowns the chosen option (empty text when nothing is chosen), and lists a list.' },
        notes: ['Buttons and signature fields are left out.', 'A text field that is empty gives an empty text, so every fillable field appears.'],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { fields, F } = await read(f);
        if (!fields.length) throw new Error('This PDF has no form fields.');
        return { kind: 'code', language: 'json', value: JSON.stringify(F.exportValues(fields), null, 2), filename: rename(f.name, '-fields', 'json') };
      } },

    { id: 'pdf-form-import', name: 'Fill form from JSON', description: 'Fill a PDF form with values from JSON, optionally flattening it.', keywords: ['fill form', 'json to pdf', 'batch fill', 'populate', 'flatten', 'mail merge'],
      inputs: [pdf, { id: 'values', kind: 'code', language: 'json', label: 'Values (JSON)', placeholder: '{\n  "Name": "Ada Lovelace",\n  "Subscribe": true\n}' }],
      options: [
        { id: 'flatten', label: 'Flatten: make the answers a fixed part of the page', kind: 'toggle', default: false, help: 'The fields are removed and their contents drawn onto the page, so the answers can no longer be edited. This cannot be undone.' },
        { id: 'readonly', label: 'Also fill read-only fields', kind: 'toggle', default: false, help: 'Forms mark some fields as not for the person filling in, such as totals. Turn this on to set them anyway.' },
      ],
      help: {
        summary: 'Puts values from JSON into the fields of a PDF form and gives back the filled PDF. Use it when the answers already exist as data, or to fill the same form many times.',
        steps: [
          'Add the PDF form.',
          'Paste JSON with one entry per field: the exact field name, then the value. List form fields shows the names, and Export form values gives a ready template.',
          'Download the file ending in -filled, and check the Result tab for anything that was not filled.',
        ],
        example: { input: '{"Name": "Ada Lovelace", "Subscribe": true, "Country": "India"}', output: 'form-filled.pdf with the three fields set', note: 'Use text for text fields, true or false for checkboxes, the option text for radio groups and dropdowns, and a list for lists that allow several choices.' },
        notes: [
          'Fields that are not named in the JSON keep what they hold.',
          'An entry is skipped, and listed in the Result tab with the reason, when no field has that name, the option does not exist, the text is longer than the field allows, or the field is read-only.',
          'A list of {"name": ..., "value": ...} objects is accepted as well.',
          'Text beyond Latin, Greek and Cyrillic is stored in the field and drawn by the PDF reader that opens the file; such text cannot be flattened here.',
        ],
      },
      run: async (ctx): Promise<Output> => {
        const f = oneFile(ctx);
        const raw = (ctx.input.values ?? '').trim();
        if (!raw) throw new Idle('Paste the values as JSON');
        const { doc, fields, F } = await read(f);
        if (!fields.length) throw new Error('This PDF has no form fields to fill.');
        const values = F.parseValues(raw);
        const { bytes, result } = await F.fillAndSave(doc, values, { flatten: !!ctx.opt.flatten, allowReadOnly: !!ctx.opt.readonly });
        const rows: KvRow[] = [
          { label: 'Fields filled', value: `${result.filled.length} of ${Object.keys(values).length} given`, hint: `The form has ${fields.length} fields.` },
          ...(ctx.opt.flatten ? [{ label: 'Flattened', value: 'Yes', hint: 'The answers are now page content and the form has no fields left.' }] : []),
          ...result.skipped.map((s) => ({ label: `Not filled: ${s.name}`, value: s.reason })),
          ...result.notes.map((n) => ({ label: 'Note', value: n })),
        ];
        return { kind: 'multi', parts: [
          { title: 'PDF', output: { kind: 'files', files: [{ blob: new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }), filename: rename(f.name, ctx.opt.flatten ? '-flattened' : '-filled', 'pdf') }] } },
          { title: 'Result', output: { kind: 'kv', hero: true, rows } },
        ] };
      } },
  ],
});
