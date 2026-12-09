import { defineTool, Idle, type Output } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { bookletOrder, interleaveOrder, isBlankPixels, MM, PAGE_SIZES, pagesOrAll, parsePageSpec, SIZE_CHOICES, splitGroups } from './_pages';

const pdf = { id: 'file', kind: 'file' as const, accept: '.pdf,application/pdf', label: 'PDF' };
const PAGES_HELP = 'For example 1-3, 7, 10- (10- means page 10 to the end). Also: odd, even, last.';
const pagesOpt = (label: string, help = PAGES_HELP, def = '') => ({ id: 'pages', label, kind: 'text' as const, placeholder: '1-3, 7, 10-', default: def, help });

/** "2-5" for a run of consecutive pages, otherwise a short list such as "1_4_9". */
export function groupLabel(g: number[]): string {
  if (g.length === 1) return String(g[0] + 1);
  const run = g.every((v, i) => i === 0 || v === g[i - 1] + 1);
  if (run) return `${g[0] + 1}-${g[g.length - 1] + 1}`;
  const s = g.slice(0, 6).map((v) => v + 1).join('_');
  return g.length > 6 ? `${s}_etc` : s;
}

/** Indexes left after removing `remove` from a document of `total` pages. */
export function without(total: number, remove: number[]): number[] {
  const gone = new Set(remove);
  return Array.from({ length: total }, (_, i) => i).filter((i) => !gone.has(i));
}

/** Order for the duplicate tool: each chosen page followed by its copies, or all copies at the end. */
export function duplicateOrder(total: number, chosen: number[], copies: number, where: 'after' | 'end'): number[] {
  const pick = new Set(chosen);
  const out: number[] = [];
  for (let i = 0; i < total; i++) {
    out.push(i);
    if (where === 'after' && pick.has(i)) for (let c = 0; c < copies; c++) out.push(i);
  }
  if (where === 'end') for (let c = 0; c < copies; c++) for (const i of chosen) out.push(i);
  return out;
}

const sheetSize = (name: string, landscape: boolean): [number, number] => {
  const [w, h] = PAGE_SIZES[name] ?? PAGE_SIZES.A4;
  return landscape ? [h, w] : [w, h];
};

export default defineTool({
  id: 'pdf-organise', name: 'PDF Organise', category: 'pdf', icon: 'Files',
  description: 'Merge, split (by pages, by the text on them or by file size), extract, delete, reorder, rotate and impose PDF pages.',
  keywords: ['pdf', 'pages', 'combine', 'join'],
  modes: [
    { id: 'pdf-merge', name: 'Merge', description: 'Join several PDFs into one, in order.', keywords: ['combine', 'join', 'concatenate'],
      inputs: [{ id: 'files', kind: 'file', accept: '.pdf,application/pdf', multiple: true, label: 'PDFs', hint: 'Files are joined in the order listed' }],
      options: [{ id: 'order', label: 'Order', kind: 'select', default: 'added', choices: [{ value: 'added', label: 'As added' }, { value: 'name', label: 'By file name' }] }],
      help: {
        summary: 'Joins two or more PDFs into one file, each document following the one before it. Use it to combine chapters, scans or attachments into a single document.',
        steps: [
          'Add at least two PDFs.',
          'Keep the order in which you added them, or choose By file name to sort them. Numbers in names sort naturally, so 2 comes before 10.',
          'Download the result. It is named after the first file, with -merged added.',
        ],
        notes: [
          'Bookmarks are not carried into the merged file, and form fields may stop being fillable. Page content and comments are kept.',
          'The title and author of the originals are not kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const files = [...manyFiles(ctx, 'files', 2)];
        if (ctx.opt.order === 'name') files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const P = await import('./_pdf');
        const docs = [];
        for (const f of files) {
          try { docs.push(await P.loadDoc(f)); } catch (e) { throw new Error(`${f.name}: ${(e as Error).message}`); }
        }
        return P.pdfOut(await P.merge(docs), rename(files[0].name, '-merged', 'pdf'));
      } },

    { id: 'pdf-split', name: 'Split', description: 'Split one PDF into several files.', keywords: ['separate', 'burst'],
      inputs: [pdf],
      options: [
        { id: 'how', label: 'Split', kind: 'select', default: 'each', choices: [{ value: 'each', label: 'Every page into its own file' }, { value: 'every', label: 'Every N pages' }, { value: 'ranges', label: 'By ranges' }] },
        { id: 'every', label: 'Pages per file', kind: 'number', default: 2, min: 1, step: 1, showIf: (o) => o.how === 'every' },
        { id: 'ranges', label: 'Ranges, one file each', kind: 'text', default: '1-2, 3-', placeholder: '1-3, 4-6, 7-', help: 'Commas separate files. 7- means page 7 to the end.', showIf: (o) => o.how === 'ranges' },
      ],
      help: {
        summary: 'Cuts one PDF into several smaller PDFs: one per page, one per fixed number of pages, or one per range you list.',
        example: { input: 'A 10-page PDF, split By ranges with 1-3, 4-6, 7-', output: 'Three files holding pages 1 to 3, 4 to 6 and 7 to 10' },
        notes: [
          'With Every N pages, the last file holds whatever is left over.',
          'In By ranges, each comma starts a new file. To put pages that are not next to each other in the same file, separate them with a space: "1-3 7, 8-" gives one file with pages 1, 2, 3 and 7 and another with page 8 onwards.',
          'Ranges may overlap; a page listed in two ranges appears in both files.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const total = doc.getPageCount();
        const groups = splitGroups(total, ctx.opt.how, String(ctx.opt.ranges ?? ''), Number(ctx.opt.every));
        const pad = String(total).length;
        const files = [];
        for (let k = 0; k < groups.length; k++) {
          ctx.signal.throwIfAborted();
          const g = groups[k];
          const suffix = ctx.opt.how === 'each' ? `-page-${String(g[0] + 1).padStart(pad, '0')}` : `-pages-${groupLabel(g)}`;
          files.push(await P.pdfFile(await P.pick(doc, g), rename(f.name, suffix, 'pdf')));
        }
        return { kind: 'files', files };
      } },

    { id: 'pdf-split-text', name: 'Split by text', live: false,
      description: 'Split a combined PDF (payslips, Form 16, invoices, statements) into one file per person or document, starting a new file where a phrase appears or a number changes, and name each file from text on its page.',
      keywords: ['split pdf by text', 'split payslips pdf', 'split form 16', 'split invoices', 'split pdf and rename', 'rename pdf from content', 'split by employee', 'burst pdf', 'split by keyword', 'regex', 'employee id', 'invoice number', 'zip'],
      inputs: [pdf],
      options: [
        { id: 'how', label: 'Start a new file', kind: 'select', default: 'every', choices: [
          { value: 'match', label: 'At each page containing a phrase' },
          { value: 'change', label: 'Whenever the name value changes' },
          { value: 'every', label: 'Every N pages' }] },
        { id: 'start', label: 'Phrase that starts a file', kind: 'text', default: '', placeholder: 'Payslip for the month of', showIf: (o) => o.how === 'match', help: 'A page that contains this starts a new file; the pages after it belong to it until the next such page.' },
        { id: 'kind', label: 'The phrase is', kind: 'select', default: 'contains', choices: [{ value: 'contains', label: 'Plain text' }, { value: 'regex', label: 'A regular expression' }], showIf: (o) => o.how === 'match' },
        { id: 'every', label: 'Pages per file', kind: 'number', default: 1, min: 1, step: 1, showIf: (o) => o.how === 'every' },
        { id: 'name', label: 'Name each file from', kind: 'text', default: '', placeholder: 'Employee ID: (\\d+)', help: 'The label printed before the value, such as Employee ID: or Invoice No, takes the rest of that line. A regular expression takes its first group in brackets: Employee ID: (\\d+).' },
        { id: 'fileName', label: 'File name', kind: 'text', default: '', placeholder: 'payslip-{value}', help: '{value} is the text found, {n} the file number, {page} its first page and {file} the original file name. Empty: {value} when a name pattern is set, otherwise {file}-{n}.' },
        { id: 'matchCase', label: 'Match capitals exactly', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Cuts a PDF that holds many documents one after another, such as a month of payslips, Form 16 certificates or a batch of invoices, into one PDF each, and names every file from text on its pages: the employee ID, PAN or invoice number. All files download together as a ZIP.',
        steps: [
          'Add the PDF. With the defaults (every page) the Page text tab shows what was read from each page; use it to pick the words to look for.',
          'Choose how files start: at each page with a phrase such as "Payslip for the month", whenever a value such as the employee ID changes (for documents of several pages), or every N pages.',
          'In Name each file from, type the label printed before the value, such as Employee ID:, or a regular expression such as PAN:\\s*([A-Z]{5}\\d{4}[A-Z]).',
          'Optionally set the file name, such as payslip-{value}-march, then press Run and download all files as a ZIP.',
        ],
        example: { input: '6 pages: pages 1-2 say "Employee ID: 1001", pages 3-4 "Employee ID: 1002", pages 5-6 "Employee ID: 1003". Start a new file whenever the name value changes; Name each file from: Employee ID:', output: '1001.pdf (pages 1-2), 1002.pdf (pages 3-4), 1003.pdf (pages 5-6)' },
        notes: [
          'Only text that is really in the PDF can be read. A scanned PDF (pictures of pages) has none: run OCR on it first (PDF OCR), then split the result.',
          'With "At each page containing a phrase", pages before the first match (a cover page) go into the first file.',
          'With "Whenever the name value changes", a page where the value is not found stays with the file before it, so continuation pages are kept together.',
          'A file whose value is not found is named no-match and its number. Two files with the same value get -2, -3 added. Characters that cannot be in a file name are replaced.',
          'To protect each file with its own password afterwards, use Protect each file from a list in PDF Security and Size.',
          'Bookmarks are not carried into the files, and form fields may stop being fillable. The PDF stays on this device.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const J = await import('./_pdfjs');
        const { planTextSplit, matcher } = await import('./_textSplit');
        const doc = await P.loadDoc(f);
        const view = await J.openPdf(f);
        let texts: string[];
        try { texts = await J.allText(view, ctx.signal); } finally { await J.closePdf(view); }
        const how = (['match', 'change', 'every'].includes(ctx.opt.how) ? ctx.opt.how : 'every') as 'match' | 'change' | 'every';
        if (how === 'match' && !String(ctx.opt.start ?? '').trim()) throw new Idle('Enter the phrase that starts each new file');
        if (how === 'change' && !String(ctx.opt.name ?? '').trim()) throw new Idle('Enter what to read from each page in Name each file from');
        const plan = planTextSplit(texts, {
          how, every: Number(ctx.opt.every) || 1, name: String(ctx.opt.name ?? ''), matchCase: !!ctx.opt.matchCase,
          start: how === 'match' ? matcher(String(ctx.opt.start), ctx.opt.kind === 'regex' ? 'regex' : 'contains', !!ctx.opt.matchCase) : undefined,
          fileName: String(ctx.opt.fileName ?? ''), original: f.name,
        });
        const files = [];
        for (const p of plan.files) { ctx.signal.throwIfAborted(); files.push(await P.pdfFile(await P.pick(doc, p.pages), p.filename)); }
        const noValue = String(ctx.opt.name ?? '').trim() ? plan.files.filter((p) => !p.value).length : 0;
        const notes: Output[] = [];
        if (plan.blankPages === texts.length) notes.push({ kind: 'kv', rows: [{ label: 'No text found', value: 'None of the pages has text that can be read', hint: 'This looks like a scanned PDF. Run PDF OCR on it first, then split the result.' }] });
        return { kind: 'multi', parts: [
          { title: `Files (${files.length})`, output: { kind: 'files', files } },
          { title: 'Summary', output: { kind: 'table', filename: 'split-summary.csv', columns: ['File', 'Pages', 'Value found'], rows: plan.files.map((p) => [p.filename, groupLabel(p.pages), p.value ?? (String(ctx.opt.name ?? '').trim() ? 'not found' : '')]) } },
          ...(noValue ? [{ title: 'Check', output: { kind: 'kv' as const, rows: [{ label: 'Files without a value', value: String(noValue), hint: 'The naming pattern was not found on their pages; they are named no-match. Compare the pattern with the Page text tab.' }] } }] : []),
          ...notes.map((n) => ({ title: 'Note', output: n })),
          { title: 'Page text', output: { kind: 'table', columns: ['Page', 'Text read from the page'], rows: texts.map((t, i) => [i + 1, t.replace(/\s+/g, ' ').slice(0, 400) || '(no text)']) } },
        ] };
      } },

    { id: 'pdf-split-size', name: 'Split by size', live: false,
      description: 'Split a PDF into parts that are each under a size limit, such as 10 MB for an e-filing portal or 25 MB for email.',
      keywords: ['split pdf by size', 'split pdf under 10mb', 'split large pdf', 'e-filing', 'portal upload limit', 'email attachment limit', 'mb', 'chunks'],
      inputs: [pdf],
      options: [
        { id: 'max', label: 'Largest part', kind: 'number', default: 10, min: 0.05, step: 0.5 },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'mb', choices: [{ value: 'mb', label: 'MB' }, { value: 'kb', label: 'KB' }] },
      ],
      help: {
        summary: 'Cuts a large PDF into consecutive parts, each as many pages as fit under the size you set. Use it when a court, tax or job portal, or an email system, refuses files above a limit.',
        steps: ['Add the PDF.', 'Set the largest size a part may have, such as 10 MB.', 'Press Run and download the parts. They are numbered in page order: -part-1, -part-2 and so on.'],
        notes: [
          'Each part is measured as it is saved, so the sizes shown are the real file sizes. MB here is 1,024 x 1,024 bytes, as portals and Windows count it.',
          'Fonts and pictures used on several pages are stored once in each part that needs them, so the parts together can be larger than the original.',
          'A single page larger than the limit cannot be split further: it becomes a part of its own and is flagged. Make it smaller first with Compress to a size in PDF Security and Size.',
          'Bookmarks are not carried into the parts. The PDF stays on this device.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const { planBySize, toBytes } = await import('./_textSplit');
        const { formatBytes } = await import('~/lib/util');
        const limit = toBytes(Number(ctx.opt.max) || 0, ctx.opt.unit === 'kb' ? 'kb' : 'mb');
        if (limit < 1024) throw new Idle('Enter the largest size a part may have');
        if (f.size <= limit) return { kind: 'kv', hero: true, rows: [{ label: 'Already under the limit', value: formatBytes(f.size), hint: `The whole PDF is under ${formatBytes(limit)}, so there is nothing to split.` }] };
        const doc = await P.loadDoc(f);
        const total = doc.getPageCount();
        const made = new Map<string, Uint8Array>();
        const size = async (s: number, e: number) => {
          const key = `${s}-${e}`;
          let b = made.get(key);
          if (!b) { b = await (await P.pick(doc, Array.from({ length: e - s }, (_, k) => s + k))).save({ useObjectStreams: true }); made.set(key, b); }
          return b.length;
        };
        const { parts, oversize } = await planBySize(total, limit, size, ctx.signal);
        const files: { blob: Blob; filename: string }[] = [];
        for (let k = 0; k < parts.length; k++) {
          const [s, e] = parts[k];
          await size(s, e);
          files.push({ blob: P.toBlob(made.get(`${s}-${e}`)!), filename: rename(f.name, `-part-${k + 1}`, 'pdf') });
        }
        const rows = parts.map(([s, e], k) => [files[k].filename, groupLabel(Array.from({ length: e - s }, (_, i) => s + i)), formatBytes(files[k].blob.size), oversize.includes(s) ? 'One page over the limit' : '']);
        return { kind: 'multi', parts: [
          { title: `Parts (${files.length})`, output: { kind: 'files', files } },
          { title: 'Summary', output: { kind: 'table', filename: 'parts.csv', columns: ['File', 'Pages', 'Size', 'Note'], rows } },
        ] };
      } },

    { id: 'pdf-extract', name: 'Extract pages', description: 'Save chosen pages as a new PDF.',
      inputs: [pdf], options: [pagesOpt('Pages to keep', PAGES_HELP, '1')],
      help: {
        summary: 'Saves the pages you list as a new PDF and leaves out the rest.',
        example: { input: 'Pages to keep: 2, 5-7, last (12-page PDF)', output: 'A 5-page PDF holding pages 2, 5, 6, 7 and 12' },
        notes: [
          'Pages come out in the order you write them, so "5, 1" puts page 5 first. A page listed twice appears twice.',
          'A range written backwards counts down: 5-2 gives pages 5, 4, 3, 2.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const pages = parsePageSpec(String(ctx.opt.pages ?? ''), doc.getPageCount());
        if (!pages.length) throw new Idle('Enter the pages to keep');
        return P.pdfOut(await P.pick(doc, pages), rename(f.name, `-pages-${groupLabel(pages)}`, 'pdf'));
      } },

    { id: 'pdf-delete-pages', name: 'Delete pages', description: 'Remove chosen pages.', keywords: ['remove'],
      inputs: [pdf], options: [pagesOpt('Pages to delete')],
      help: {
        summary: 'Removes the pages you list and keeps everything else in its original order.',
        example: { input: 'Pages to delete: 1, 4-5 (6-page PDF)', output: 'A 3-page PDF holding the old pages 2, 3 and 6' },
        notes: [
          'At least one page must remain.',
          'The rest of the document is left as it was, including bookmarks, form fields and document properties.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const remove = [...new Set(parsePageSpec(String(ctx.opt.pages ?? ''), doc.getPageCount()))].sort((a, b) => b - a);
        if (!remove.length) throw new Idle('Enter the pages to delete');
        if (remove.length >= doc.getPageCount()) throw new Error('That would delete every page. Leave at least one.');
        for (const i of remove) doc.removePage(i);
        return P.pdfOut(doc, rename(f.name, '-trimmed', 'pdf'));
      } },

    { id: 'pdf-reorder', name: 'Reorder', description: 'Put pages in a new order.', keywords: ['rearrange', 'move'],
      inputs: [pdf],
      options: [
        { id: 'pages', label: 'New order', kind: 'text', placeholder: '3, 1, 2, 4-', help: 'List the pages in the order you want. A page can appear more than once.' },
        { id: 'rest', label: 'Append pages not listed', kind: 'toggle', default: true, help: 'On adds the pages you did not mention after the listed ones, in their original order. Off leaves them out.' },
      ],
      help: {
        summary: 'Rearranges the pages into the order you type.',
        example: { input: 'New order: 3, 1 (4-page PDF, Append pages not listed on)', output: 'Pages in the order 3, 1, 2, 4' },
        notes: [
          'With Append pages not listed turned off, pages you leave out are dropped from the result.',
          'To drag pages into place by eye instead, use the page grid in PDF Studio.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const total = doc.getPageCount();
        const order = parsePageSpec(String(ctx.opt.pages ?? ''), total);
        if (!order.length) throw new Idle('Enter the new page order');
        if (ctx.opt.rest) order.push(...without(total, order));
        return P.pdfOut(await P.pick(doc, order), rename(f.name, '-reordered', 'pdf'));
      } },

    { id: 'pdf-reverse', name: 'Reverse', description: 'Reverse the page order.',
      inputs: [pdf],
      help: {
        summary: 'Puts the last page first and the first page last. Useful for a stack that was scanned back to front.',
        notes: [
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        return P.pdfOut(await P.pick(doc, doc.getPageIndices().reverse()), rename(f.name, '-reversed', 'pdf'));
      } },

    { id: 'pdf-rotate', name: 'Rotate', description: 'Rotate all or some pages.',
      inputs: [pdf],
      options: [
        { id: 'angle', label: 'Rotate', kind: 'select', default: '90', choices: [{ value: '90', label: '90° clockwise' }, { value: '180', label: '180°' }, { value: '270', label: '90° anticlockwise' }] },
        pagesOpt('Pages', 'Leave empty for every page. ' + PAGES_HELP),
      ],
      help: {
        summary: 'Turns every page, or only the pages you list, by a quarter or half turn. Use it to fix pages that were scanned sideways or upside down.',
        notes: [
          'The turn is added to any rotation a page already has.',
          'Only the rotation setting of each page changes. Nothing is re-encoded, so there is no quality loss, and bookmarks and form fields are kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const add = Number(ctx.opt.angle);
        for (const i of new Set(pagesOrAll(ctx.opt.pages, doc.getPageCount()))) {
          const page = doc.getPage(i);
          page.setRotation(P.lib.degrees((page.getRotation().angle + add) % 360));
        }
        return P.pdfOut(doc, rename(f.name, '-rotated', 'pdf'));
      } },

    { id: 'pdf-duplicate', name: 'Duplicate pages', description: 'Copy pages within the document.', keywords: ['copy', 'repeat'],
      inputs: [pdf],
      options: [
        pagesOpt('Pages to duplicate', 'Leave empty for every page. ' + PAGES_HELP),
        { id: 'copies', label: 'Extra copies', kind: 'number', default: 1, min: 1, max: 50, step: 1 },
        { id: 'where', label: 'Place copies', kind: 'select', default: 'after', choices: [{ value: 'after', label: 'Right after each original' }, { value: 'end', label: 'At the end of the document' }] },
      ],
      help: {
        summary: 'Adds extra copies of chosen pages, either straight after each original or together at the end of the document.',
        example: { input: 'Pages: 2, extra copies: 2, placed right after each original (3-page PDF)', output: 'Pages in the order 1, 2, 2, 2, 3' },
        notes: [
          'At most 50 extra copies.',
          'Placed at the end, the chosen pages are repeated as a set: pages 2 and 3 with two extra copies give 1, 2, 3, 2, 3, 2, 3.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const total = doc.getPageCount();
        const copies = Math.min(50, Math.max(1, Math.floor(Number(ctx.opt.copies) || 1)));
        const chosen = [...new Set(pagesOrAll(ctx.opt.pages, total))].sort((a, b) => a - b);
        return P.pdfOut(await P.pick(doc, duplicateOrder(total, chosen, copies, ctx.opt.where)), rename(f.name, '-duplicated', 'pdf'));
      } },

    { id: 'pdf-extract-odd-even', name: 'Odd or even pages', description: 'Keep only the odd or the even pages.',
      inputs: [pdf],
      options: [{ id: 'which', label: 'Keep', kind: 'select', default: 'both', choices: [{ value: 'both', label: 'Both, as two files' }, { value: 'odd', label: 'Odd pages (1, 3, 5...)' }, { value: 'even', label: 'Even pages (2, 4, 6...)' }] }],
      help: {
        summary: 'Keeps only the odd-numbered or only the even-numbered pages, or gives you both as two separate files. Useful for printing double sided by hand, or for separating front sides from back sides.',
        notes: [
          'A one-page PDF has no even pages: choosing Even gives an error, and Both gives only the odd file.',
          'The result is a new file built from the chosen pages: bookmarks are not carried over, and form fields may stop being fillable.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const total = doc.getPageCount();
        const files = [];
        for (const w of ctx.opt.which === 'both' ? ['odd', 'even'] : [String(ctx.opt.which)]) {
          const pages = parsePageSpec(w, total);
          if (!pages.length) { if (ctx.opt.which !== 'both') throw new Error('This document has a single page, so there are no even pages.'); continue; }
          files.push(await P.pdfFile(await P.pick(doc, pages), rename(f.name, `-${w}`, 'pdf')));
        }
        return { kind: 'files', files };
      } },

    { id: 'pdf-interleave', name: 'Interleave', description: 'Alternate the pages of two PDFs, for example fronts and backs scanned separately.', keywords: ['alternate', 'mix', 'zip', 'duplex'],
      inputs: [{ ...pdf, id: 'a', label: 'First PDF (pages 1, 3, 5...)' }, { ...pdf, id: 'b', label: 'Second PDF (pages 2, 4, 6...)' }],
      options: [{ id: 'reverse', label: 'Second file is in reverse order', kind: 'toggle', help: 'Turn on when the back sides were scanned last page first.' }],
      help: {
        summary: 'Alternates the pages of two PDFs: page 1 of the first, page 1 of the second, page 2 of the first and so on. Use it when a single-sided scanner gave you all the front sides in one file and all the back sides in another.',
        steps: [
          'Add the file with the front sides as the first PDF.',
          'Add the file with the back sides as the second PDF.',
          'If you scanned the backs by flipping the whole stack over, so the last back side came first, turn on Second file is in reverse order.',
        ],
        notes: [
          'If one file has more pages than the other, its extra pages follow at the end.',
          'The result is named after the first file. Bookmarks are not carried over.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const a = oneFile(ctx, 'a'), b = oneFile(ctx, 'b');
        const P = await import('./_pdf');
        const da = await P.loadDoc(a), db = await P.loadDoc(b);
        const out = await P.lib.PDFDocument.create();
        // Copy each source once, then add pages in alternating order.
        const pa = await out.copyPages(da, da.getPageIndices()), pb = await out.copyPages(db, db.getPageIndices());
        for (const s of interleaveOrder(pa.length, pb.length, !!ctx.opt.reverse)) out.addPage(s.src === 0 ? pa[s.i] : pb[s.i]);
        return P.pdfOut(out, rename(a.name, '-interleaved', 'pdf'));
      } },

    { id: 'pdf-delete-blank', name: 'Delete blank pages', description: 'Find pages with nothing visible on them and remove them.', keywords: ['empty', 'white'],
      inputs: [pdf],
      options: [
        { id: 'ink', label: 'Ignore specks up to', kind: 'range', default: 0.1, min: 0, max: 2, step: 0.05, unit: '% of the page', help: 'Raise this for scans with dust or faint marks.' },
        { id: 'tolerance', label: 'Off-white tolerance', kind: 'range', default: 12, min: 0, max: 60, step: 1, help: 'How far from pure white still counts as blank paper.' },
      ],
      help: {
        summary: 'Finds pages with nothing visible on them and removes them. Useful after double-sided scanning when many back sides were empty.',
        steps: [
          'Add the PDF and read the Summary to see which pages were judged blank.',
          'If an empty scan was missed, raise Ignore specks or Off-white tolerance. If a page with faint content was removed, lower them.',
        ],
        notes: [
          'Each page is drawn as a small picture (about 320 pixels on its longer side) and counts as blank when nearly every pixel is close to white. Very faint or very small marks can be missed.',
          'A page filled with a colour other than white is not blank.',
          'When no blank pages are found, only the summary is shown and no file is made. When every page looks blank, nothing is removed and you get an error.',
          'Every page has to be drawn, so long documents take longer than with the other tools on this screen.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const [P, J] = await Promise.all([import('./_pdf'), import('./_pdfjs')]);
        const bytes = await P.readBytes(f);
        const doc = await P.loadDoc(bytes);
        const view = await J.openPdf(bytes);
        const blank: number[] = [];
        for (let i = 1; i <= view.numPages; i++) {
          ctx.signal.throwIfAborted();
          const page = await view.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          const canvas = await J.renderPage(page, Math.min(1, 320 / Math.max(vp.width, vp.height)));
          const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
          if (isBlankPixels(data, Number(ctx.opt.tolerance), Number(ctx.opt.ink) / 100)) blank.push(i - 1);
        }
        await J.closePdf(view);
        const total = doc.getPageCount();
        const summary: Output = { kind: 'kv', hero: true, rows: [
          { label: 'Blank pages found', value: String(blank.length) },
          { label: 'Blank page numbers', value: blank.length ? blank.map((i) => i + 1).join(', ') : 'None' },
          { label: 'Pages before', value: String(total) }, { label: 'Pages after', value: String(total - blank.length) },
        ] };
        if (!blank.length) return summary;
        if (blank.length === total) throw new Error('Every page looks blank, so nothing would be left. Lower the tolerance settings.');
        for (const i of [...blank].reverse()) doc.removePage(i);
        return { kind: 'multi', parts: [{ title: 'PDF', output: await P.pdfOut(doc, rename(f.name, '-no-blanks', 'pdf')) }, { title: 'Summary', output: summary }] };
      } },

    { id: 'pdf-booklet', name: 'Booklet', description: 'Arrange pages two per sheet so the printed stack folds into a booklet.', keywords: ['imposition', 'saddle stitch', 'fold'],
      inputs: [pdf],
      options: [
        { id: 'sheet', label: 'Sheet size', kind: 'select', default: 'A4', choices: SIZE_CHOICES, help: 'Sheets are landscape. Print double sided, flipping on the short edge.' },
        { id: 'gutter', label: 'Gap at the fold', kind: 'number', default: 0, min: 0, max: 40, unit: 'mm', help: 'Empty space between the two pages on a sheet, so thick booklets do not lose content in the fold.' },
        { id: 'rtl', label: 'Right-to-left binding', kind: 'toggle', help: 'Swaps the two pages on each sheet, for books read from right to left such as Arabic, Hebrew or Japanese.' },
      ],
      help: {
        summary: 'Rearranges the pages two to a sheet so that the printed stack, folded in half, reads as a booklet in the right order.',
        steps: [
          'Choose the paper you will print on. Each page is scaled to fit half of a landscape sheet.',
          'Print the result double sided, flipping on the short edge.',
          'Fold the stack in half and staple along the fold.',
        ],
        example: { input: 'An 8-page PDF', output: 'Four sheet sides holding pages 8 and 1, 2 and 7, 6 and 3, 4 and 5', note: 'That is two sheets of paper printed on both sides.' },
        notes: [
          'Blank pages are added at the end when the page count is not a multiple of four.',
          'The pages become drawings on new sheets, so links, comments, form fields and bookmarks are not kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const out = await P.lib.PDFDocument.create();
        const items = await P.embedForImposition(out, doc.getPages());
        const [w, h] = sheetSize(ctx.opt.sheet, true);
        const gutter = Math.max(0, Number(ctx.opt.gutter) || 0) * MM;
        const cw = (w - gutter) / 2;
        for (const pair of bookletOrder(items.length)) {
          const sheet = out.addPage([w, h]);
          const [l, r] = ctx.opt.rtl ? [pair[1], pair[0]] : pair;
          if (l !== null) P.drawFit(sheet, items[l], 0, 0, cw, h);
          if (r !== null) P.drawFit(sheet, items[r], cw + gutter, 0, cw, h);
        }
        return P.pdfOut(out, rename(f.name, '-booklet', 'pdf'));
      } },

    { id: 'pdf-n-up', name: 'N-up', description: 'Place several pages on each sheet.', keywords: ['multiple pages per sheet', 'handout', '2-up', '4-up'],
      inputs: [pdf],
      options: [
        { id: 'grid', label: 'Pages per sheet', kind: 'select', default: '2x1', choices: [{ value: '2x1', label: '2 (2 × 1)' }, { value: '1x2', label: '2 (1 × 2, stacked)' }, { value: '2x2', label: '4 (2 × 2)' }, { value: '3x2', label: '6 (3 × 2)' }, { value: '2x3', label: '6 (2 × 3)' }, { value: '4x2', label: '8 (4 × 2)' }, { value: '3x3', label: '9 (3 × 3)' }, { value: '4x4', label: '16 (4 × 4)' }] },
        { id: 'sheet', label: 'Sheet size', kind: 'select', default: 'A4', choices: SIZE_CHOICES },
        { id: 'orient', label: 'Sheet orientation', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], help: 'Automatic uses a landscape sheet when the grid has more columns than rows, and portrait otherwise.' },
        { id: 'margin', label: 'Sheet margin', kind: 'number', default: 8, min: 0, max: 50, unit: 'mm' },
        { id: 'gap', label: 'Gap between pages', kind: 'number', default: 4, min: 0, max: 50, unit: 'mm' },
        { id: 'border', label: 'Draw a border around each page', kind: 'toggle' },
      ],
      help: {
        summary: 'Shrinks the pages and places several on each sheet, for handouts or to save paper.',
        notes: [
          'Pages fill each sheet from left to right, then top to bottom.',
          'Each page keeps its proportions and is centred in its cell.',
          'If the margin and gap leave almost no room for the pages you get an error; make them smaller.',
          'The pages become drawings on new sheets, so links, comments, form fields and bookmarks are not kept.',
          'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const P = await import('./_pdf');
        const doc = await P.loadDoc(f);
        const out = await P.lib.PDFDocument.create();
        const items = await P.embedForImposition(out, doc.getPages());
        const [cols, rows] = String(ctx.opt.grid).split('x').map(Number);
        const landscape = ctx.opt.orient === 'auto' ? cols > rows : ctx.opt.orient === 'landscape';
        const [w, h] = sheetSize(ctx.opt.sheet, landscape);
        const margin = Math.max(0, Number(ctx.opt.margin) || 0) * MM, gap = Math.max(0, Number(ctx.opt.gap) || 0) * MM;
        const cw = (w - 2 * margin - gap * (cols - 1)) / cols, ch = (h - 2 * margin - gap * (rows - 1)) / rows;
        if (cw <= 10 || ch <= 10) throw new Error('The margin and gap leave no room for the pages. Make them smaller.');
        let sheet = null as ReturnType<typeof out.addPage> | null;
        items.forEach((item, i) => {
          const k = i % (cols * rows);
          if (k === 0) sheet = out.addPage([w, h]);
          const col = k % cols, row = Math.floor(k / cols);
          P.drawFit(sheet!, item, margin + col * (cw + gap), h - margin - (row + 1) * ch - row * gap, cw, ch, !!ctx.opt.border);
        });
        return P.pdfOut(out, rename(f.name, `-${cols * rows}up`, 'pdf'));
      } },
  ],
});
