import { defineTool, Idle, type Output } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { ACCEPT, blobOf, bytesOf, fileOut, safeName, zipFiles } from './_ooxml';
import { officeBlob } from './_kit';

const DOCX_IN = { id: 'file', kind: 'file' as const, accept: ACCEPT.docx, label: 'Word document (.docx)' };
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const SAVED_NOTE = 'Only the parts being changed are rewritten. Styles, fonts, pictures and layout stay exactly as they were.';

export default defineTool({
  id: 'word-tools', name: 'Word Tools', category: 'office', icon: 'FileCog', usesBackendWhenAvailable: true,
  description: 'Merge, split, compare and clean Word documents; find and replace; tracked changes and comments; watermarks, headers, footers and page setup.',
  keywords: ['word', 'docx', 'merge', 'split', 'replace', 'track changes', 'comments', 'watermark', 'header', 'footer', 'metadata', 'compare'],
  modes: [
    { id: 'docx-merge', name: 'Merge documents', usesBackendWhenAvailable: true, live: false, description: 'Join several DOCX files into one, keeping each document\'s styles, lists, pictures, headers and footers.', keywords: ['combine word', 'join docx', 'append documents'],
      inputs: [{ id: 'files', kind: 'file', accept: ACCEPT.docx, multiple: true, label: 'Word documents, in order', hint: 'The first document gives the merged file its theme and settings.' }],
      options: [
        { id: 'separator', label: 'Between documents', kind: 'select', default: 'section', choices: [{ value: 'section', label: 'New page, each keeps its own page setup, headers and footers' }, { value: 'page', label: 'Page break, first document\'s page setup throughout' }, { value: 'none', label: 'Nothing: continue on the same page' }],
          help: 'The first choice puts a section break between documents, so a landscape document stays landscape and each keeps its own header and footer. The other two use the first document\'s page size, margins, header and footer for everything.' },
        { id: 'styles', label: 'When two documents define the same style differently', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep each document\'s look' }, { value: 'first', label: 'Use the first document\'s style' }],
          help: 'Keep each document\'s look copies the differing style under a new name, for example "Heading 1 (2)", so every part looks as it did. Use the first document\'s style gives a uniform look and a shorter style list.' },
        { id: 'engine', label: 'Merge on', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Backend when running, else this device' }, { value: 'device', label: 'This device only' }] },
      ],
      help: {
        summary: 'Joins Word documents end to end into one file. Text, styles, numbered and bulleted lists, tables, pictures, charts, footnotes, endnotes, headers and footers are carried across.',
        steps: ['Add the documents in the order they should appear (drag to reorder).', 'Choose what goes between them and how to treat clashing styles.', 'Press Run and download the merged file.'],
        notes: [
          'List numbering restarts in each document rather than continuing from the one before.',
          'Comments in the second and later documents are not carried over; the Summary tab says how many were dropped. Tracked changes are kept.',
          'The theme (theme colours and theme fonts), document settings and compatibility options come from the first document. Text in later documents that uses theme fonts or theme colours takes the first document\'s theme.',
          'A table of contents is not updated: open the result in Word, right-click the table and choose Update field.',
          'With the backend running the merge is done there with python-docx; the device path does the same job in the browser. Both produce the same structure.',
        ],
      },
      run: async (ctx) => {
        const files = manyFiles(ctx, 'files', 2);
        const name = rename(files[0].name, '-merged', 'docx');
        if (ctx.opt.engine !== 'device') {
          const blob = await officeBlob(ctx, '/word/merge', { files, separator: ctx.opt.separator, styles: ctx.opt.styles });
          if (blob) return fileOut({ blob, filename: name }, [{ label: 'Documents merged', value: String(files.length) }, { label: 'Merged on', value: 'The Devvy backend (python-docx)' }]);
        }
        const { mergeDocx } = await import('./_wordEdit');
        const { blob, report } = await mergeDocx(files, { separator: ctx.opt.separator, styles: ctx.opt.styles });
        return fileOut({ blob, filename: name }, [
          { label: 'Documents merged', value: String(report.documents) }, { label: 'Merged on', value: 'This device' },
          { label: 'Styles added', value: String(report.stylesAdded) }, { label: 'Styles kept under a new name', value: String(report.stylesRenamed) },
          { label: 'Lists carried over', value: String(report.lists) }, { label: 'Pictures and other parts copied', value: String(report.parts) },
          { label: 'Footnotes and endnotes carried over', value: String(report.notes) }, ...(report.commentsDropped ? [{ label: 'Comments not carried over', value: String(report.commentsDropped) }] : []),
        ]);
      } },

    { id: 'docx-split', name: 'Split document', live: false, description: 'Split a DOCX into several files at headings, page breaks or section breaks.', keywords: ['split word', 'separate chapters', 'extract pages'],
      inputs: [DOCX_IN],
      options: [
        { id: 'how', label: 'Split at', kind: 'select', default: 'heading', choices: [{ value: 'heading', label: 'Headings' }, { value: 'page', label: 'Page breaks the author inserted' }, { value: 'section', label: 'Section breaks' }, { value: 'rendered', label: 'Every page, as last laid out by Word' }],
          help: 'Page breaks the author inserted: manual page breaks, "page break before" paragraphs and next-page section breaks. Every page uses the page positions Word saved in the file the last time it was edited; a document made by other software may not have them.' },
        { id: 'level', label: 'Heading level', kind: 'select', default: '1', choices: [{ value: '1', label: 'Heading 1' }, { value: '2', label: 'Heading 1 and 2' }, { value: '3', label: 'Heading 1, 2 and 3' }], showIf: (o) => o.how === 'heading' },
        { id: 'zip', label: 'One zip file', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Cuts one Word document into several. Each piece is a complete document with the original styles, numbering, headers and footers, and only the pictures it uses.',
        notes: [
          'Split at headings: a new file starts at every heading of the chosen level. Anything before the first heading becomes its own file. Files are named after the heading text.',
          'Word documents do not store where pages end; pages are worked out each time the document is opened. "Every page" relies on positions Word saved, which go stale if the text was edited by other software afterwards.',
          'Numbered lists restart in each piece if the numbering began in an earlier piece. Cross-references and a table of contents that point into other pieces stop working.',
          SAVED_NOTE,
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { splitDocx } = await import('./_wordEdit');
        const how = ctx.opt.how as 'heading' | 'page' | 'section' | 'rendered';
        const pieces = await splitDocx(await bytesOf(f), how, Number(ctx.opt.level) || 1);
        if (pieces.length < 2) throw new Error(how === 'heading' ? 'No headings of that level were found, so there is nothing to split at. This tool looks for paragraphs in Word\'s Heading styles; text that is only made bold and large does not count.'
          : how === 'rendered' ? 'This file has no saved page positions (it was probably not last saved by Word), so it cannot be split by page here. Convert it to PDF and split the PDF instead.' : 'No break of that kind was found in this document, so there is nothing to split at.');
        const pad = String(pieces.length).length, base = rename(f.name, '', '').replace(/\.$/, '');
        const files = pieces.map((p, i) => ({ blob: p.blob, filename: `${base}-${String(i + 1).padStart(pad, '0')}${p.name ? `-${safeName(p.name).slice(0, 50)}` : ''}.docx` }));
        const table: Output = { kind: 'table', columns: ['File', 'Starts with', 'Blocks'], rows: pieces.map((p, i) => [files[i].filename, p.name || '(no heading)', p.paragraphs]) };
        return { kind: 'multi', parts: [{ title: 'Files', output: { kind: 'files', files: ctx.opt.zip ? [{ blob: await zipFiles(files), filename: `${base}-split.zip` }] : files } }, { title: 'Pieces', output: table }] };
      } },

    { id: 'docx-find-replace', name: 'Find and replace', live: false, description: 'Replace text throughout a DOCX, including headers, footers and footnotes, with plain text or a regular expression.', keywords: ['search replace word', 'regex docx', 'bulk replace'],
      inputs: [DOCX_IN],
      options: [
        { id: 'find', label: 'Find', kind: 'text', default: '', placeholder: 'Text or pattern to look for' },
        { id: 'replace', label: 'Replace with', kind: 'text', default: '', help: 'Leave empty to delete what is found. With Regular expression on, $1, $2 insert captured groups and $& the whole match.' },
        { id: 'regex', label: 'Regular expression', kind: 'toggle', default: false, help: 'Treat Find as a JavaScript regular expression, for example (\\d{2})/(\\d{2})/(\\d{4}) with Replace with $3-$2-$1.' },
        { id: 'matchCase', label: 'Match case', kind: 'toggle', default: false },
        { id: 'wholeWord', label: 'Whole words only', kind: 'toggle', default: false },
        { id: 'headers', label: 'Also in headers and footers', kind: 'toggle', default: true },
        { id: 'notes', label: 'Also in footnotes and endnotes', kind: 'toggle', default: true },
        { id: 'dry', label: 'Only list matches, change nothing', kind: 'toggle', default: false },
        { id: 'pairs', label: 'More replacements', kind: 'text', multiline: true, default: '', placeholder: 'old text => new text\nanother => replacement', help: 'Optional. One replacement per line, written as find => replace. They run after the one above, with the same settings.' },
      ],
      help: {
        summary: 'Finds text anywhere in a Word document and replaces it, without disturbing formatting. Use it to update a name, date or reference in the body, text boxes, tables, headers, footers and notes in one go.',
        steps: ['Add the document and type what to find and what to put in its place.', 'Turn on "Only list matches" and press Run to check what will change.', 'Turn it off and run again, then download the document.'],
        example: { input: 'Find: Acme Ltd   Replace with: Acme Group plc', output: 'Every "Acme Ltd" becomes "Acme Group plc", including one where "Acme" is bold and "Ltd" is not.', note: 'The replacement takes the formatting of the first character of the text it replaces.' },
        notes: [
          'Word often splits a visible word across several formatting runs (after spell-checking or editing). This tool matches across runs, which simple replace scripts miss.',
          'A match cannot span two paragraphs, a tab or a manual line break.',
          'Text deleted with tracked changes is not searched. Replacements are made directly and are not recorded as tracked changes.',
          'Field results (page numbers, dates, table of contents entries) are regenerated by Word, so replacing them has no lasting effect.',
          SAVED_NOTE,
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const jobs: [string, string][] = [];
        if (String(ctx.opt.find ?? '') !== '') jobs.push([String(ctx.opt.find), String(ctx.opt.replace ?? '')]);
        for (const line of String(ctx.opt.pairs ?? '').split('\n')) { const i = line.indexOf('=>'); if (i > 0 && line.slice(0, i).trim()) jobs.push([line.slice(0, i).trim(), line.slice(i + 2).trim()]); }
        if (!jobs.length) throw new Idle('Enter the text to find');
        const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
        const pkg = await Pkg.open(f);
        const hits: import('./_wordEdit').Hit[] = [];
        for (const [find, to] of jobs) hits.push(...await E.findReplace(pkg, E.buildPattern(find, { regex: !!ctx.opt.regex, matchCase: !!ctx.opt.matchCase, wholeWord: !!ctx.opt.wholeWord }), ctx.opt.dry ? null : to, { regex: !!ctx.opt.regex, headers: ctx.opt.headers !== false, notes: ctx.opt.notes !== false }));
        const table: Output = { kind: 'table', columns: ['Where', 'Found', ctx.opt.dry ? 'Would become' : 'Replaced with', 'Context'], rows: hits.map((h) => [h.part, h.before, ctx.opt.dry ? (jobs.length === 1 ? jobs[0][1] : '') : h.after, h.context]), filename: rename(f.name, '-matches', 'csv') };
        const summary: Output = { kind: 'kv', hero: true, rows: [{ label: ctx.opt.dry ? 'Matches found' : 'Replacements made', value: String(hits.length) }, ...['Body', 'Header', 'Footer', 'Footnote', 'Endnote'].map((p) => ({ label: p, value: String(hits.filter((h) => h.part === p).length) })).filter((r) => r.value !== '0')] };
        if (ctx.opt.dry || !hits.length) return { kind: 'multi', parts: [{ title: 'Summary', output: summary }, { title: 'Matches', output: table }] };
        return { kind: 'multi', parts: [{ title: 'File', output: { kind: 'files', files: [{ blob: await pkg.save(), filename: rename(f.name, '-replaced') }] } }, { title: 'Summary', output: summary }, { title: 'Matches', output: table }] };
      } },

    { id: 'docx-extract-images', name: 'Extract images', description: 'Save every picture embedded in a DOCX at its original quality.', keywords: ['word pictures', 'get images from docx', 'media'],
      inputs: [DOCX_IN],
      options: [{ id: 'zip', label: 'One zip file', kind: 'toggle', default: false }],
      help: {
        summary: 'Pulls out the pictures stored inside a Word document as separate files. They are the original embedded files, not screenshots, so nothing is recompressed.',
        notes: ['A picture used several times is stored once and extracted once.', 'Word may have cropped or resized a picture on the page; the extracted file is the full stored image.', 'EMF and WMF files are Windows vector formats that most viewers cannot open. Charts and SmartArt are drawings, not pictures, and are not extracted.', 'Pictures that are linked rather than embedded are not in the file and are listed in the table only.'],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { Pkg } = await import('./_word');
        const pkg = await Pkg.open(f);
        const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml', webp: 'image/webp', emf: 'image/emf', wmf: 'image/wmf' };
        const files: { blob: Blob; filename: string }[] = [];
        const rows: (string | number)[][] = [];
        for (const path of pkg.paths(/^word\/media\//)) {
          const data = (await pkg.bytes(path))!;
          const name = path.split('/').pop()!, ext = name.split('.').pop()!.toLowerCase();
          files.push({ blob: blobOf(data, TYPES[ext] ?? 'application/octet-stream'), filename: name });
          const { imageSize } = await import('./_wordBuild');
          const size = imageSize(data);
          rows.push([name, ext.toUpperCase(), size?.width ? `${size.width} x ${size.height}` : '', data.length]);
        }
        for (const part of pkg.stories()) for (const r of await pkg.relList(part)) if (r.external && /\/image$/.test(r.type)) rows.push([r.target, 'linked, not in the file', '', 0]);
        if (!files.length && !rows.length) throw new Error('This document has no embedded pictures.');
        const table: Output = { kind: 'table', columns: ['Picture', 'Type', 'Pixels', 'Bytes'], rows };
        if (!files.length) return table;
        return { kind: 'multi', parts: [{ title: 'Pictures', output: { kind: 'files', files: ctx.opt.zip ? [{ blob: await zipFiles(files), filename: rename(f.name, '-images', 'zip') }] : files } }, { title: 'List', output: table }] };
      } },

    { id: 'docx-comments-changes', name: 'List comments and tracked changes', description: 'Export every comment and tracked change in a DOCX as a table with author, date and text.', keywords: ['review', 'revisions', 'track changes report', 'export comments'],
      inputs: [DOCX_IN],
      help: {
        summary: 'Lists the review marks in a Word document: each comment with the text it is attached to, and each tracked insertion, deletion, move and formatting change. Use it to review feedback in a spreadsheet or to check a document for leftover changes before sending it.',
        notes: ['Each table has a CSV download. Dates are as stored in the file, usually in UTC.', 'Replies show the number of the comment they answer. Resolved comments are marked when the file records that (Word 2013 and later).', 'A replaced word appears as two rows: a deletion and an insertion.', 'The document is not changed.'],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { Pkg, listComments, listRevisions } = await import('./_word');
        const pkg = await Pkg.open(f);
        const comments = await listComments(pkg), revs = await listRevisions(pkg);
        const authors = [...new Set([...comments.map((c) => c.author), ...revs.map((r) => r.author)].filter(Boolean))];
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Comments', value: String(comments.length) }, { label: 'Tracked changes', value: String(revs.length) },
            { label: 'Insertions', value: String(revs.filter((r) => r.type === 'Insertion').length) }, { label: 'Deletions', value: String(revs.filter((r) => r.type === 'Deletion').length) },
            { label: 'Formatting changes', value: String(revs.filter((r) => /ormatting/.test(r.type)).length) }, { label: 'People', value: authors.join(', ') || 'none' }] } },
          { title: 'Comments', output: { kind: 'table', columns: ['#', 'Author', 'Date', 'Comment', 'Attached to', 'Reply to', 'Resolved'], rows: comments.map((c, i) => [i + 1, c.author, c.date, c.text, c.anchor, c.replyTo ? comments.findIndex((x) => x.id === c.replyTo) + 1 : '', c.resolved ? 'yes' : '']), filename: rename(f.name, '-comments', 'csv') } },
          { title: 'Tracked changes', output: { kind: 'table', columns: ['#', 'Change', 'Author', 'Date', 'Text', 'Where'], rows: revs.map((r, i) => [i + 1, r.type, r.author, r.date, r.text, r.part]), filename: rename(f.name, '-changes', 'csv') } },
        ] };
      } },

    { id: 'docx-accept-changes', name: 'Accept or reject all changes', live: false, description: 'Accept or reject every tracked change in a DOCX and turn change tracking off.', keywords: ['track changes', 'accept all', 'reject all', 'final version', 'revisions'],
      inputs: [DOCX_IN],
      options: [{ id: 'action', label: 'Action', kind: 'select', default: 'accept', choices: [{ value: 'accept', label: 'Accept all changes (keep the edited version)' }, { value: 'reject', label: 'Reject all changes (go back to the original)' }] }],
      help: {
        summary: 'Resolves every tracked change at once, as Review > Accept All or Reject All does in Word. Accepting keeps insertions and removes deleted text for good; rejecting does the opposite and restores the earlier formatting.',
        notes: [
          'Covers insertions, deletions, moves, inserted and deleted paragraph breaks and table rows, and formatting changes to text, paragraphs, tables and sections, in the body, headers, footers, footnotes and endnotes.',
          'Change tracking is switched off in the result so further edits are not marked. Comments are left in place; use Remove comments for those.',
          'Inserted or deleted table cells (not whole rows) only have their mark removed; the cell stays. This is rare.',
          'This cannot be undone on the result. Keep the original file if you may need the change history.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
        const pkg = await Pkg.open(f);
        const accept = ctx.opt.action !== 'reject';
        const n = await E.resolveAllRevisions(pkg, accept);
        if (!n) throw new Error('This document has no tracked changes.');
        return fileOut({ blob: await pkg.save(), filename: rename(f.name, accept ? '-accepted' : '-rejected') }, [{ label: accept ? 'Changes accepted' : 'Changes rejected', value: String(n) }]);
      } },

    { id: 'docx-remove-comments', name: 'Remove comments', description: 'Delete every comment and reply from a DOCX.', keywords: ['delete comments', 'strip comments', 'clean review'],
      inputs: [DOCX_IN],
      help: { summary: 'Deletes all comments, replies and their highlighted ranges from a Word document, leaving the text itself untouched.', notes: ['Tracked changes are not affected; use Accept or reject all changes for those.', 'Comment authors\' names go with the comments. To also clear the document\'s author and other properties use Remove personal metadata.', SAVED_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
        const pkg = await Pkg.open(f);
        const n = await E.removeComments(pkg);
        if (!n) throw new Error('This document has no comments.');
        return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-no-comments') }, [{ label: 'Comments removed', value: String(n) }]);
      } },

    { id: 'docx-remove-metadata', name: 'Remove personal metadata', description: 'Clear author, company, editing history ids and other hidden personal details from a DOCX.', keywords: ['document inspector', 'author', 'privacy', 'anonymise', 'properties', 'scrub'],
      inputs: [DOCX_IN],
      options: [
        { id: 'authors', label: 'Replace reviewer names with "Author"', kind: 'toggle', default: true, help: 'Names and dates on tracked changes and comments are replaced, the same as Word\'s "Remove personal information from file properties on save".' },
        { id: 'comments', label: 'Also delete comments', kind: 'toggle', default: false },
        { id: 'accept', label: 'Also accept all tracked changes', kind: 'toggle', default: false, help: 'Deleted text stays in the file until changes are accepted, where anyone can read it. Turn this on before sending a document outside your organisation.' },
      ],
      help: {
        summary: 'Removes hidden details that identify who wrote and edited a Word document, similar to Word\'s Document Inspector. Use it before publishing or sending a file.',
        notes: [
          'Cleared: author, last modified by, title, subject, keywords, comments field, category, revision number, company, manager, total editing time, last printed date, custom properties, the path of the attached template, the list of people, and the revision save ids (rsid) that tie edits to editing sessions.',
          'Not removed: the created and modified dates (Word expects them), hidden text, text in headers and footers, embedded files and pictures. Photos can carry their own metadata such as camera and location; that is not touched here.',
          'The Summary tab lists what was found.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
        const pkg = await Pkg.open(f);
        const r = await E.removeMetadata(pkg, { authors: ctx.opt.authors !== false, comments: !!ctx.opt.comments, accept: !!ctx.opt.accept });
        return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-clean') }, [
          { label: 'Properties cleared', value: r.fields.length ? r.fields.join(', ') : 'none held a value' },
          { label: 'Reviewer names replaced', value: String(r.authors) }, { label: 'Editing-session ids removed', value: String(r.rsids) },
          ...(ctx.opt.comments ? [{ label: 'Comments deleted', value: String(r.removedComments) }] : []), ...(ctx.opt.accept ? [{ label: 'Tracked changes accepted', value: String(r.resolved) }] : []),
        ]);
      } },

    { id: 'docx-compare', name: 'Compare two documents', live: false, description: 'Show what was added and removed between two DOCX files, as a marked-up page, a table and a Word file with tracked changes.', keywords: ['diff word', 'redline', 'blackline', 'versions', 'changes between'],
      inputs: [{ id: 'a', kind: 'file', accept: ACCEPT.docx, label: 'Original (.docx)' }, { id: 'b', kind: 'file', accept: ACCEPT.docx, label: 'Revised (.docx)' }],
      options: [
        { id: 'ignoreCase', label: 'Ignore capital letters', kind: 'toggle', default: false },
        { id: 'ignoreSpace', label: 'Ignore spacing differences', kind: 'toggle', default: true },
        { id: 'onlyChanges', label: 'Show only changed paragraphs', kind: 'toggle', default: false },
        { id: 'notes', label: 'Include headers, footers and notes', kind: 'toggle', default: false },
      ],
      help: {
        summary: 'Compares the text of two versions of a Word document and marks every insertion and deletion, word by word. Use it when a document came back edited without tracked changes.',
        steps: ['Add the original and the revised file.', 'Read the Comparison tab: removed text is struck through in red, added text is green.', 'Download the redline as HTML, the list of changes as CSV, or the Word file whose differences are real tracked changes you can accept or reject in Word.'],
        notes: [
          'This compares text, paragraph by paragraph. Changes to formatting, pictures, tables\' structure and layout are not detected. Table cells are compared as paragraphs in reading order.',
          'The Word file with tracked changes contains the text only, in plain formatting. It is a review document, not a replacement for the revised file.',
          'Tracked changes already in either file are read as accepted.',
        ],
      },
      run: async (ctx) => {
        const a = oneFile(ctx, 'a'), b = oneFile(ctx, 'b');
        const [{ Pkg, bodyOf, paragraphTexts, docxText }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
        const paras = async (f: File) => {
          const pkg = await Pkg.open(f);
          if (ctx.opt.notes) return (await docxText(pkg, { headers: true, notes: true })).split('\n').map((s) => s.trim()).filter(Boolean);
          return paragraphTexts(bodyOf(await pkg.need('word/document.xml')));
        };
        const rows = await E.diffParagraphs(await paras(a), await paras(b), { ignoreCase: !!ctx.opt.ignoreCase, ignoreSpace: ctx.opt.ignoreSpace !== false });
        const changed = rows.filter((r) => r.kind !== 'same');
        const words = (kind: 'ins' | 'del') => rows.reduce((n, r) => n + r.parts.filter((p) => p.kind === kind).reduce((m, p) => m + (p.text.match(/\S+/g)?.length ?? 0), 0), 0);
        const names: [string, string] = [a.name, b.name];
        const html = E.diffToHtml(rows, names, !!ctx.opt.onlyChanges);
        const table = changed.map((r, i) => [i + 1, r.kind === 'ins' ? 'Added paragraph' : r.kind === 'del' ? 'Removed paragraph' : 'Changed', r.a >= 0 ? r.a + 1 : '', r.b >= 0 ? r.b + 1 : '',
          r.parts.filter((p) => p.kind === 'del').map((p) => p.text.trim()).filter(Boolean).join(' ... '), r.parts.filter((p) => p.kind === 'ins').map((p) => p.text.trim()).filter(Boolean).join(' ... ')]);
        return { kind: 'multi', parts: [
          { title: 'Comparison', output: { kind: 'html', html, source: html, filename: rename(b.name, '-comparison', 'html') } },
          { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Result', value: changed.length ? `${plural(changed.length, 'paragraph')} differ` : 'The text of the two documents is the same' },
            { label: 'Paragraphs changed', value: String(rows.filter((r) => r.kind === 'change').length) }, { label: 'Paragraphs added', value: String(rows.filter((r) => r.kind === 'ins').length) }, { label: 'Paragraphs removed', value: String(rows.filter((r) => r.kind === 'del').length) },
            { label: 'Words added', value: String(words('ins')) }, { label: 'Words removed', value: String(words('del')) }] } },
          { title: 'Changes', output: { kind: 'table', columns: ['#', 'Change', 'Paragraph in original', 'Paragraph in revised', 'Removed', 'Added'], rows: table, filename: rename(b.name, '-changes', 'csv') } },
          { title: 'Word file', output: { kind: 'files', files: [{ blob: await E.diffToDocx(rows, names), filename: rename(b.name, '-tracked-changes', 'docx') }] } },
        ] };
      } },

    { id: 'docx-watermark', name: 'Add watermark', live: false, description: 'Put a text or picture watermark behind the text of every page of a DOCX.', keywords: ['draft', 'confidential', 'stamp', 'logo background'],
      inputs: [DOCX_IN, { id: 'image', kind: 'file', accept: 'image/png,image/jpeg,image/gif,.png,.jpg,.jpeg,.gif', label: 'Picture (only for a picture watermark)' }],
      options: [
        { id: 'text', label: 'Text', kind: 'text', default: 'DRAFT', help: 'Ignored when a picture is chosen.' },
        { id: 'diagonal', label: 'Diagonal', kind: 'toggle', default: true },
        { id: 'color', label: 'Colour', kind: 'color', default: '#c0c0c0' },
        { id: 'opacity', label: 'Opacity', kind: 'range', default: 50, min: 5, max: 100, step: 5, unit: '%', help: 'Lower values are fainter. Word\'s own "semitransparent" setting is 50%.' },
        { id: 'font', label: 'Font', kind: 'text', default: 'Calibri' },
        { id: 'size', label: 'Text height', kind: 'number', default: 0, min: 0, max: 400, unit: 'pt', help: '0 sizes the text to fill the page width.' },
        { id: 'width', label: 'Picture width', kind: 'range', default: 60, min: 10, max: 100, step: 5, unit: '% of text area', help: 'Only for a picture watermark.' },
        { id: 'replace', label: 'Replace an existing watermark', kind: 'toggle', default: true },
      ],
      help: {
        summary: 'Adds a watermark such as DRAFT or CONFIDENTIAL, or a faint logo, behind the text of every page. It is stored the way Word stores its own watermarks (Design > Watermark), so it can be changed or removed in Word afterwards.',
        steps: ['Add the document.', 'Type the text, or add a picture to use that instead.', 'Adjust colour and opacity, press Run and download.'],
        notes: [
          'A Word watermark lives in the page header. A header is created if the document has none. A section with its own headers gets the mark in each.',
          'The mark appears in Word, LibreOffice and in PDFs made from the file. Some simple viewers and previewers do not draw header shapes and will not show it.',
          'A watermark does not protect a document: anyone can remove it in Word. To make it hard to remove, convert to PDF and use the PDF watermark and protection tools in the PDF category.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const img = ctx.files.image?.[0];
        const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
        const pkg = await Pkg.open(f);
        const opacity = (Number(ctx.opt.opacity) || 50) / 100;
        const r = await E.addWatermark(pkg, img
          ? { image: { bytes: await bytesOf(img), widthPct: Number(ctx.opt.width) || 60, opacity }, replace: ctx.opt.replace !== false }
          : { text: { text: String(ctx.opt.text ?? ''), font: String(ctx.opt.font || 'Calibri'), color: String(ctx.opt.color || '#c0c0c0'), opacity, diagonal: ctx.opt.diagonal !== false, sizePt: Number(ctx.opt.size) || 0 }, replace: ctx.opt.replace !== false });
        return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-watermark') }, [{ label: 'Watermark', value: img ? `Picture ${img.name}` : `Text "${ctx.opt.text}"` }, { label: 'Headers carrying it', value: String(r.headers) }, { label: 'Earlier watermarks replaced', value: String(r.replaced) }]);
      } },

    { id: 'docx-header-footer', name: 'Page numbers, header and footer', live: false, description: 'Add page numbers and header or footer text to every page of a DOCX.', keywords: ['page numbering', 'page x of y', 'running header', 'footer text'],
      inputs: [DOCX_IN],
      options: [
        { id: 'footerC', label: 'Footer centre', kind: 'text', default: 'Page {page} of {pages}', help: 'Use {page} for the page number, {pages} for the total, {date} for today\'s date, {title} for the document title and {filename} for the file name.' },
        { id: 'footerL', label: 'Footer left', kind: 'text', default: '' },
        { id: 'footerR', label: 'Footer right', kind: 'text', default: '' },
        { id: 'headerL', label: 'Header left', kind: 'text', default: '' },
        { id: 'headerC', label: 'Header centre', kind: 'text', default: '' },
        { id: 'headerR', label: 'Header right', kind: 'text', default: '' },
        { id: 'mode', label: 'Existing header and footer', kind: 'select', default: 'replace', choices: [{ value: 'replace', label: 'Replace' }, { value: 'append', label: 'Keep and add a line below' }], help: 'Replace applies to the header only if you gave header text, and to the footer only if you gave footer text.' },
        { id: 'skipFirst', label: 'Leave the first page blank', kind: 'toggle', default: false, help: 'For a cover page. The first page still counts as page 1.' },
        { id: 'size', label: 'Text size', kind: 'number', default: 9, min: 6, max: 24, unit: 'pt' },
        { id: 'color', label: 'Colour', kind: 'color', default: '#595959' },
      ],
      help: {
        summary: 'Adds page numbers and running text to the top or bottom of every page. Each of the header and footer has a left, centre and right position.',
        example: { input: 'Footer centre: Page {page} of {pages}', output: 'Page 1 of 12, Page 2 of 12, ...', note: 'The numbers are live Word fields: they stay correct when pages are added or removed.' },
        notes: [
          '{page} and {pages} are stored as Word fields. Word and LibreOffice calculate them when the file is opened; the placeholder value in the file is 1 until then.',
          '{date}, {title} and {filename} are written as fixed text when you run the tool.',
          'The same header and footer is applied to every section, and to odd, even and first pages, so it shows whatever layout options the document uses.',
          'In "Keep and add a line below" mode a watermark and existing content stay. In Replace mode a watermark that lived in a replaced header is lost; add the watermark afterwards.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const header: [string, string, string] = [String(ctx.opt.headerL ?? ''), String(ctx.opt.headerC ?? ''), String(ctx.opt.headerR ?? '')];
        const footer: [string, string, string] = [String(ctx.opt.footerL ?? ''), String(ctx.opt.footerC ?? ''), String(ctx.opt.footerR ?? '')];
        if (![...header, ...footer].some((s) => s.trim())) throw new Idle('Enter header or footer text');
        const [{ Pkg }, E, { readProps }] = await Promise.all([import('./_word'), import('./_wordEdit'), import('./_ooxml')]);
        const pkg = await Pkg.open(f);
        const props = await readProps(pkg.zip);
        const r = await E.setHeaderFooter(pkg, { header, footer, mode: ctx.opt.mode === 'append' ? 'append' : 'replace', skipFirst: !!ctx.opt.skipFirst, sizePt: Number(ctx.opt.size) || 9, color: String(ctx.opt.color || ''),
          vars: { date: today(), title: props.title || rename(f.name, '', '').replace(/\.$/, ''), filename: f.name } });
        return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-numbered') }, [{ label: 'Header', value: r.header ? header.filter(Boolean).join(' | ') : 'not changed' }, { label: 'Footer', value: r.footer ? footer.filter(Boolean).join(' | ') : 'not changed' }]);
      } },

    { id: 'docx-page-setup', name: 'Page size, margins and orientation', live: false, description: 'Change the paper size, margins and orientation of every section of a DOCX.', keywords: ['a4 to letter', 'landscape', 'portrait', 'paper size', 'margins'],
      inputs: [DOCX_IN],
      options: [
        { id: 'size', label: 'Page size', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep' }, { value: 'A4', label: 'A4 (210 x 297 mm)' }, { value: 'Letter', label: 'US Letter (8.5 x 11 in)' }, { value: 'Legal', label: 'US Legal (8.5 x 14 in)' }, { value: 'A3', label: 'A3 (297 x 420 mm)' }, { value: 'A5', label: 'A5 (148 x 210 mm)' }, { value: 'B5', label: 'B5 (176 x 250 mm)' }, { value: 'custom', label: 'Custom' }] },
        { id: 'width', label: 'Width', kind: 'number', default: 210, min: 20, max: 558, unit: 'mm', showIf: (o) => o.size === 'custom' },
        { id: 'height', label: 'Height', kind: 'number', default: 297, min: 20, max: 558, unit: 'mm', showIf: (o) => o.size === 'custom' },
        { id: 'orientation', label: 'Orientation', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
        { id: 'margins', label: 'Margins', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep' }, { value: 'normal', label: 'Normal (25.4 mm)' }, { value: 'narrow', label: 'Narrow (12.7 mm)' }, { value: 'moderate', label: 'Moderate (25.4 mm top and bottom, 19 mm sides)' }, { value: 'wide', label: 'Wide (25.4 mm top and bottom, 50.8 mm sides)' }, { value: 'custom', label: 'Custom' }] },
        { id: 'top', label: 'Top', kind: 'number', default: 25, min: 0, max: 100, unit: 'mm', showIf: (o) => o.margins === 'custom' },
        { id: 'bottom', label: 'Bottom', kind: 'number', default: 25, min: 0, max: 100, unit: 'mm', showIf: (o) => o.margins === 'custom' },
        { id: 'left', label: 'Left', kind: 'number', default: 25, min: 0, max: 100, unit: 'mm', showIf: (o) => o.margins === 'custom' },
        { id: 'right', label: 'Right', kind: 'number', default: 25, min: 0, max: 100, unit: 'mm', showIf: (o) => o.margins === 'custom' },
      ],
      help: {
        summary: 'Changes the paper size, orientation and margins for the whole document, for example to move a document between A4 and US Letter or to make it landscape.',
        notes: [
          'Applies to every section. Text re-flows when the file is next opened, so page breaks will move.',
          'Tables and pictures with a fixed width wider than the new text area will stick out past the margin; adjust those in Word. Tab stops and header or footer alignment set for the old width also stay as they were.',
          'A section that was landscape stays landscape when you change only the page size.',
        ],
      },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const o = ctx.opt;
        if (o.size === 'keep' && o.orientation === 'keep' && o.margins === 'keep') throw new Idle('Choose a page size, orientation or margins');
        const M: Record<string, [number, number, number, number]> = { normal: [25.4, 25.4, 25.4, 25.4], narrow: [12.7, 12.7, 12.7, 12.7], moderate: [25.4, 19.05, 25.4, 19.05], wide: [25.4, 50.8, 25.4, 50.8], custom: [Number(o.top), Number(o.right), Number(o.bottom), Number(o.left)] };
        const m = M[o.margins];
        const [{ Pkg }, E] = await Promise.all([import('./_word'), import('./_wordEdit')]);
        const pkg = await Pkg.open(f);
        const doc = await pkg.need('word/document.xml');
        const n = E.setPageSetup(doc, { size: o.size, widthMm: Number(o.width), heightMm: Number(o.height), orientation: o.orientation, top: m?.[0], right: m?.[1], bottom: m?.[2], left: m?.[3] });
        const box = E.pageBox(E.sections(doc)[0]);
        const mm = (t: number) => `${Math.round((t / 1440) * 254) / 10} mm`;
        return fileOut({ blob: await pkg.save(), filename: rename(f.name, '-page-setup') }, [{ label: 'Sections changed', value: String(n) }, { label: 'Page', value: `${mm(box.width)} x ${mm(box.height)} (${box.width > box.height ? 'landscape' : 'portrait'})` }, { label: 'Margins (top, right, bottom, left)', value: [box.top, box.right, box.bottom, box.left].map(mm).join(', ') }]);
      } },
  ],
});
