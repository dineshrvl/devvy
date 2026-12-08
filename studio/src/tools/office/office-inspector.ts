import { defineTool, Idle } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { ACCEPT } from './_ooxml';

const NOT_OFFICE = 'This is not a Word, Excel or PowerPoint file. Choose a .docx, .xlsx or .pptx file, or one of their template or macro versions.';

const KINDS = { docx: 'Word document', xlsx: 'Excel workbook', pptx: 'PowerPoint presentation' } as const;

export default defineTool({
  id: 'office-inspector', name: 'Office File Inspector', category: 'office', icon: 'ScanSearch',
  description: 'Look inside any .docx, .xlsx or .pptx: its parts and what takes the space, document properties, fonts used, embedded files, macros and links to outside the file.',
  keywords: ['inspect docx', 'inspect xlsx', 'inspect pptx', 'macros', 'vba', 'docm', 'xlsm', 'pptm', 'embedded files', 'ole', 'fonts used', 'external links', 'file size', 'package parts', 'is this file safe', 'metadata'],
  modes: [
    { id: 'office-file-inspector', name: 'Inspect an Office file', description: 'Parts, sizes, properties, fonts, embedded files, macros and external links of a Word, Excel or PowerPoint file.',
      keywords: ['macro check', 'why is my file so large', 'what fonts does this document use', 'hidden content', 'ooxml', 'zip contents'],
      inputs: [{ id: 'file', kind: 'file', accept: ACCEPT.office + ',.dotx,.dotm,.xltx,.xltm,.potx,.potm,.ppsx,.ppsm', label: 'Word, Excel or PowerPoint file', reject: NOT_OFFICE }],
      help: {
        summary: 'A modern Office file is a zip package of many small parts. This shows what the package holds, without opening it in Office: useful to check a file from someone else before opening it, to find out why a file is large, or to see what a file reveals about its author.',
        steps: [
          'Choose a .docx, .xlsx or .pptx file (macro-enabled .docm, .xlsm and .pptm and templates work too).',
          'Read the Summary tab first. The Macros row says clearly whether the file contains code that can run.',
          'Use Size by content to see what takes the space, and Parts for every file inside the package, largest first.',
        ],
        notes: [
          'Macros: a file with a VBA project, Excel 4.0 macro sheets, ActiveX controls or a DDE field can run code on the computer that opens it. Only enable macros in files from people you trust. A file with no macros can still contain links that load content from the internet; see the External links tab.',
          'Fonts are the font names the content asks for. A font that is not marked embedded must be installed on the computer that opens the file, otherwise a substitute is used and the layout can shift.',
          'External links are things the file points to outside itself: hyperlinks, linked pictures, other workbooks, templates and data connections. They can reveal file paths, user names and server names.',
          'Sizes are before compression; the Summary gives the compressed total, which is close to the file size on disk.',
          'Nothing is changed and nothing is run: the file is only read, on this device. Password-protected (encrypted) files and the older .doc, .xls and .ppt formats cannot be inspected.',
          'To remove what you find, use Word Tools, Excel Tools or PowerPoint Tools (remove metadata, remove comments, compress images).',
        ],
      },
      run: async (ctx) => {
        const f = ctx.files.file?.[0];
        if (!f) throw new Idle('Choose an Office file to inspect');
        const [O, I] = await Promise.all([import('./_ooxml'), import('./_inspect')]);
        // A password-protected or old binary (.doc) file keeps its own message; anything else is simply not an Office file.
        const zip = await O.openPackage(f).catch((e: Error) => { throw new Error(/password|older binary/.test(e.message) ? e.message : NOT_OFFICE); });
        const r = await I.inspectPackage(zip, f.name);
        if (!r.kind) throw new Error(NOT_OFFICE);
        const p = r.props;
        const prop = (label: string, value: string) => ({ label, value: value || '-' });
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', rows: [
            { label: 'Kind', value: KINDS[r.kind] },
            { label: 'Macros', value: r.macros.length ? `PRESENT. This file can run code: ${r.macros.join('; ')}` : 'None found' },
            { label: 'External links', value: r.links.length ? `${r.links.length} (see the External links tab)` : 'None' },
            { label: 'Embedded files and media', value: r.embedded.length ? `${r.embedded.length}, ${formatBytes(r.embedded.reduce((a, e) => a + e.size, 0))}` : 'None' },
            { label: 'Fonts named', value: String(r.fonts.length) },
            { label: 'Digital signature', value: r.signed ? 'Signed' : 'Not signed' },
            { label: 'Parts in the package', value: String(r.parts.length) },
            { label: 'Size of the contents', value: `${formatBytes(r.total)} (${formatBytes(r.packed)} compressed; the file is ${formatBytes(f.size)})` },
            { label: 'Author', value: p.creator || '-' }, { label: 'Last modified by', value: p.lastModifiedBy || '-' },
          ] } },
          { title: 'Size by content', output: { kind: 'table', filename: 'size-by-content.csv', columns: ['Content', 'Parts', 'Size', 'Bytes', 'Share'], rows: r.groups.map((g) => [g.group, g.parts, formatBytes(g.size), g.size, `${r.total ? ((g.size / r.total) * 100).toFixed(1) : '0'}%`]) } },
          { title: 'Parts', output: { kind: 'table', filename: 'parts.csv', columns: ['Part', 'Content type', 'Size', 'Bytes', 'Compressed bytes'], rows: r.parts.map((x) => [x.path, x.type, formatBytes(x.size), x.size, x.packed]) } },
          { title: 'Properties', output: { kind: 'kv', rows: [prop('Title', p.title), prop('Subject', p.subject), prop('Author', p.creator), prop('Last modified by', p.lastModifiedBy), prop('Created', p.created), prop('Modified', p.modified), prop('Revision', p.revision), prop('Keywords', p.keywords), prop('Comments', p.description), prop('Category', p.category), prop('Company', p.company), prop('Manager', p.manager), prop('Template', p.template), prop('Application', [p.application, p.appVersion].filter(Boolean).join(' ')), prop('Total editing time (minutes)', p.totalTime), prop('Pages', p.pages), prop('Words', p.words), prop('Slides', p.slides)] } },
          { title: 'Fonts', output: { kind: 'table', filename: 'fonts.csv', columns: ['Font', 'Times named', 'Embedded in the file'], rows: r.fonts.map((x) => [x.name, x.uses, x.embedded ? 'yes' : 'no']) } },
          { title: 'Embedded files', output: { kind: 'table', filename: 'embedded.csv', columns: ['Part', 'What', 'Size', 'Bytes'], rows: r.embedded.map((x) => [x.path, x.what, formatBytes(x.size), x.size]) } },
          { title: 'External links', output: { kind: 'table', filename: 'external-links.csv', columns: ['Found in', 'Kind', 'Target'], rows: r.links.map((l) => [l.part, l.kind, l.target]) } },
        ] };
      } },
  ],
});
