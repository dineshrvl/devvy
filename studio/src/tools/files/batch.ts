import { defineTool, type OptValues } from '~/core/types';
import { manyFiles, rename } from '~/tools/_shared/files';
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';
import { formatBytes } from '~/lib/util';
import { pickReadable } from '~/tools/_shared/contrast';
import { aborted } from './_bytes';
import { uniqueNames } from './_zip';

export type CaseMode = 'keep' | 'lower' | 'upper' | 'title' | 'kebab' | 'snake';
export interface RenameOptions { pattern: string; find?: string; replace?: string; regex?: boolean; caseMode?: CaseMode; start?: number; pad?: number }

const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
export function applyCase(s: string, mode: CaseMode): string {
  switch (mode) {
    case 'lower': return s.toLowerCase();
    case 'upper': return s.toUpperCase();
    case 'title': return s.toLowerCase().replace(/(^|[\s_\-.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
    case 'kebab': return words(s).join('-').toLowerCase();
    case 'snake': return words(s).join('_').toLowerCase();
    default: return s;
  }
}
const split = (name: string): [string, string] => { const dot = name.lastIndexOf('.'); return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, '']; };

/**
 * New names for a list of files. Find and replace runs on the name without its extension, then the case change,
 * then the pattern: {name} is the result so far, {original} the untouched name, {ext} the extension, {n} a counter and {date} the file date.
 * The extension is kept when the pattern does not mention {ext}. Clashing names get -1, -2 and so on.
 */
export function renameAll(names: string[], o: RenameOptions, dates: string[] = []): string[] {
  const pattern = o.pattern.trim() || '{name}';
  let finder: RegExp | null = null;
  if (o.find) {
    try { finder = new RegExp(o.regex ? o.find : o.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'); }
    catch { throw new Error('The text to find is not a valid regular expression.'); }
  }
  const start = Math.round(o.start ?? 1), pad = Math.max(1, Math.round(o.pad ?? 1));
  const out = names.map((full, i) => {
    const [base, ext] = split(full);
    let name = finder ? base.replace(finder, o.replace ?? '') : base;
    name = applyCase(name, o.caseMode ?? 'keep');
    let result = pattern.replace(/\{(name|original|ext|n|date)\}/gi, (_, key: string) => {
      switch (key.toLowerCase()) {
        case 'name': return name;
        case 'original': return base;
        case 'ext': return ext;
        case 'n': return String(start + i).padStart(pad, '0');
        default: return dates[i] ?? '';
      }
    });
    if (!/\{ext\}/i.test(pattern) && ext) result += `.${ext}`;
    result = result.replace(/[\\/:*?"<>|]/g, '-').replace(/\.+$/, '').trim();
    return result || full;
  });
  return uniqueNames(out);
}

export interface SheetLayout { width: number; height: number; rows: number; cells: { x: number; y: number; w: number; h: number }[] }
/** Positions of the picture boxes on a contact sheet. Labels sit in `label` pixels under each box, the title in `title` pixels at the top. */
export function sheetLayout(count: number, columns: number, cellW: number, cellH: number, gap: number, label = 0, title = 0): SheetLayout {
  const cols = Math.max(1, Math.min(Math.round(columns), Math.max(1, count)));
  const rows = Math.ceil(count / cols);
  const cells = Array.from({ length: count }, (_, i) => ({ x: gap + (i % cols) * (cellW + gap), y: gap + title + Math.floor(i / cols) * (cellH + label + gap), w: cellW, h: cellH }));
  return { width: gap + cols * (cellW + gap), height: gap + title + rows * (cellH + label + gap), rows, cells };
}

export type ResizeMode = 'none' | 'width' | 'height' | 'fit' | 'percent' | 'exact';
/** Output size for a resize rule. Pictures are not enlarged unless `enlarge` is set (exact sizes always apply). */
export function targetSize(w: number, h: number, mode: ResizeMode, boxW: number, boxH: number, percent = 100, enlarge = false): { width: number; height: number } {
  let k = 1;
  if (mode === 'exact') return { width: Math.max(1, Math.round(boxW)), height: Math.max(1, Math.round(boxH)) };
  if (mode === 'width') k = boxW / w;
  else if (mode === 'height') k = boxH / h;
  else if (mode === 'fit') k = Math.min(boxW / w, boxH / h);
  else if (mode === 'percent') k = percent / 100;
  if (!isFinite(k) || k <= 0) k = 1;
  if (!enlarge && k > 1) k = 1;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

const fileDate = (f: File) => { const d = new Date(f.lastModified || Date.now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const RATIOS: Record<string, number> = { '1:1': 1, '4:3': 3 / 4, '3:2': 2 / 3, '16:9': 9 / 16, '3:4': 4 / 3, '2:3': 3 / 2 };
const MAX_SIDE = 16384, MAX_AREA = 180_000_000;
const imageInput = (label: string) => [{ id: 'files', kind: 'file' as const, multiple: true, accept: 'image/*', label }];
const outExt = (f: File, format: string) => {
  if (format !== 'keep') return format;
  const e = f.name.split('.').pop()?.toLowerCase() ?? '';
  return e === 'jpeg' || e === 'jpg' ? 'jpg' : e === 'webp' ? 'webp' : 'png';
};

export default defineTool({
  id: 'batch-file-tools', name: 'Batch Tools', category: 'files', icon: 'Files',
  description: 'Rename many files with a pattern, resize and convert many images, and build a contact sheet.',
  keywords: ['bulk', 'batch', 'rename', 'resize', 'thumbnails'],
  modes: [
    { id: 'batch-rename', name: 'Batch rename', description: 'Rename many files with a pattern, find and replace, and a case change. Check the preview, then download the renamed copies.',
      keywords: ['bulk rename', 'rename files', 'numbering'],
      help: {
        summary: 'Gives many files new names in one go, using a pattern with a counter, find and replace, and a change of letter case. Use it to turn camera names such as IMG_0042.JPG into something meaningful, or to number a set of documents.',
        steps: [
          'Add the files.',
          'Write the name pattern. Text is used as typed and the parts in curly brackets are filled in for each file.',
          'Check the Preview tab, which lists each current name beside its new one.',
          'Download the renamed copies from the Renamed files tab.',
        ],
        example: { input: 'IMG_0007.JPG, IMG_0042.JPG   (Name pattern: holiday-{n})', output: 'holiday-01.JPG, holiday-02.JPG' },
        notes: [
          'The files on your disk are not renamed. You download copies with the new names, and the originals stay as they are.',
          'The steps run in a fixed order: find and replace first, then the letter case, then the pattern. {name} is the name after those changes and {original} is the untouched name. Both are without the extension.',
          '{date} is the date the file was last modified, written as 2026-03-05.',
          'The extension is added back automatically. Put {ext} in the pattern only if you want to place it yourself.',
          'If two files would get the same name, -1, -2 and so on are added. Characters that are not allowed in file names are replaced with a hyphen.',
          'Find is case-sensitive and replaces every occurrence in the name.',
        ] },
      inputs: [{ id: 'files', kind: 'file', multiple: true, label: 'Files to rename' }],
      options: [
        { id: 'pattern', label: 'Name pattern', kind: 'text', default: '{name}-{n}', help: '{name} current name, {original} untouched name, {n} counter, {date} file date, {ext} extension. The extension is kept unless you place {ext} yourself.' },
        { id: 'find', label: 'Find', kind: 'text', placeholder: 'Text to replace in the name' },
        { id: 'replace', label: 'Replace with', kind: 'text' },
        { id: 'regex', label: 'Find is a regular expression', kind: 'toggle', help: 'Reads Find as a pattern. For example \\d+ matches any run of digits, and $1 in "Replace with" inserts a bracketed group.' },
        { id: 'caseMode', label: 'Letter case', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep as is' }, { value: 'lower', label: 'lower case' }, { value: 'upper', label: 'UPPER CASE' }, { value: 'title', label: 'Title Case' }, { value: 'kebab', label: 'kebab-case' }, { value: 'snake', label: 'snake_case' }] },
        { id: 'start', label: 'Counter starts at', kind: 'number', default: 1, min: 0, step: 1 },
        { id: 'pad', label: 'Counter digits', kind: 'number', default: 2, min: 1, max: 8, step: 1, help: 'Zeros are added in front to reach this many digits, so 2 gives 01, 02, 03. This keeps files in order when sorted by name.' },
        { id: 'sort', label: 'Number files in name order', kind: 'toggle', default: true, help: 'Off keeps the order the files were added in.' },
      ],
      run: (ctx) => {
        let files = manyFiles(ctx);
        if (ctx.opt.sort) files = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const names = renameAll(files.map((f) => f.name), ctx.opt as RenameOptions, files.map(fileDate));
        const changed = names.filter((n, i) => n !== files[i].name).length;
        return { kind: 'multi', parts: [
          { title: `Preview (${changed} of ${files.length} change)`, output: { kind: 'table', filename: 'rename-preview.csv', columns: ['#', 'Current name', 'New name', 'Changed'],
            rows: files.map((f, i) => [i + 1, f.name, names[i], names[i] === f.name ? '' : 'Yes']) } },
          { title: 'Renamed files', output: { kind: 'files', files: files.map((f, i) => ({ blob: f, filename: names[i] })) } },
        ] };
      } },
    { id: 'contact-sheet', name: 'Contact sheet', description: 'Lay many images out as one grid picture, with optional file names.',
      keywords: ['thumbnail grid', 'photo index', 'montage', 'proof sheet'],
      help: {
        summary: 'Arranges many pictures as small thumbnails in a grid and saves the grid as one image. Photographers call this a contact sheet. Use it to give someone an overview of a shoot, or to print an index of a folder of images.',
        steps: [
          'Add the images. They are placed left to right, top to bottom, in the order added.',
          'Set the number of columns and the thumbnail width. The sheet grows downwards to fit every picture.',
          'Choose whether file names are printed under the pictures, then download the sheet.',
        ],
        notes: [
          '"Show all" fits the whole picture inside its box and leaves empty bands at the sides. "Fill and crop" fills the box and cuts off whatever does not fit.',
          'The sheet can be at most 16,384 pixels on a side. With many pictures, use a smaller thumbnail width or more columns.',
          'A file that cannot be read as an image leaves an empty box.',
          'Long file names are shortened with an ellipsis to fit under the thumbnail.',
          'JPEG and WebP sheets are saved at 90% quality. PNG is lossless and larger.',
        ] },
      inputs: imageInput('Images for the sheet'),
      options: [
        { id: 'columns', label: 'Columns', kind: 'range', default: 4, min: 1, max: 12 },
        { id: 'cell', label: 'Thumbnail width', kind: 'number', default: 320, min: 40, max: 2000, step: 10, unit: 'px' },
        { id: 'ratio', label: 'Thumbnail shape', kind: 'select', default: '1:1', help: 'Width to height of each box. 1:1 is square, 3:2 and 4:3 suit landscape photos, 2:3 and 3:4 suit portrait ones.', choices: Object.keys(RATIOS).map((r) => ({ value: r, label: r })) },
        { id: 'fit', label: 'Picture in its box', kind: 'select', default: 'contain', choices: [{ value: 'contain', label: 'Show all' }, { value: 'cover', label: 'Fill and crop' }] },
        { id: 'gap', label: 'Spacing', kind: 'number', default: 16, min: 0, max: 200, unit: 'px' },
        { id: 'labels', label: 'Show file names', kind: 'toggle', default: true },
        { id: 'title', label: 'Title', kind: 'text', placeholder: 'Optional heading' },
        { id: 'background', label: 'Background', kind: 'color', default: '#ffffff' },
        { id: 'format', label: 'Save as', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPEG' }, { value: 'webp', label: 'WebP' }] },
      ],
      run: async (ctx) => {
        const files = manyFiles(ctx);
        const o = ctx.opt;
        const cellW = Math.max(40, Math.round(Number(o.cell) || 320)), cellH = Math.round(cellW * (RATIOS[o.ratio] ?? 1));
        const gap = Math.max(0, Math.round(Number(o.gap) || 0));
        const fontSize = Math.max(10, Math.round(cellW / 22));
        const labelH = o.labels ? Math.round(fontSize * 1.9) : 0;
        const title = String(o.title ?? '').trim();
        const titleSize = Math.max(16, Math.round(cellW / 9));
        const lay = sheetLayout(files.length, o.columns, cellW, cellH, gap, labelH, title ? Math.round(titleSize * 1.8) : 0);
        if (lay.width > MAX_SIDE || lay.height > MAX_SIDE || lay.width * lay.height > MAX_AREA) {
          throw new Error(`The sheet would be ${lay.width.toLocaleString()} x ${lay.height.toLocaleString()} px, which is larger than a browser can draw. Use a smaller thumbnail width or more columns.`);
        }
        const bg = /^#[0-9a-f]{6}$/i.test(o.background) ? o.background : '#ffffff';
        // Light text where it has the higher contrast on the background (the title colours below).
        const dark = pickReadable(bg, '#111827', '#f9fafb') === '#f9fafb';
        const { canvas, ctx: g } = makeCanvas(lay.width, lay.height);
        g.fillStyle = bg; g.fillRect(0, 0, lay.width, lay.height);
        g.textBaseline = 'middle';
        if (title) { g.fillStyle = dark ? '#f9fafb' : '#111827'; g.font = `600 ${titleSize}px system-ui, -apple-system, "Segoe UI", sans-serif`; g.textAlign = 'left'; g.fillText(title, gap || 8, gap + titleSize * 0.8, lay.width - 2 * (gap || 8)); }
        const failed: string[] = [];
        for (let i = 0; i < files.length; i++) {
          aborted(ctx.signal);
          const c = lay.cells[i];
          g.fillStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';
          g.fillRect(c.x, c.y, c.w, c.h);
          try {
            const bmp = await loadBitmap(files[i]);
            const k = o.fit === 'cover' ? Math.max(c.w / bmp.width, c.h / bmp.height) : Math.min(c.w / bmp.width, c.h / bmp.height);
            const w = bmp.width * k, h = bmp.height * k;
            g.save(); g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip();
            g.drawImage(bmp, c.x + (c.w - w) / 2, c.y + (c.h - h) / 2, w, h);
            g.restore();
            bmp.close?.();
          } catch { failed.push(files[i].name); }
          if (labelH) {
            g.font = `${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.fillStyle = dark ? '#d1d5db' : '#374151';
            let name = files[i].name;
            while (name.length > 4 && g.measureText(name).width > c.w) name = `${name.slice(0, -2).trimEnd()}…`;
            g.fillText(name, c.x + c.w / 2, c.y + c.h + labelH / 2 + 1);
          }
        }
        if (failed.length === files.length) throw new Error('None of these files could be read as an image.');
        return { kind: 'image', blob: await canvasBlob(canvas, o.format, 0.9), filename: `contact-sheet.${o.format}` };
      } },
    // Kept for workflows and the API: Batch Images (images/batch.ts) is the screen people use, and it cannot run as a step.
    { id: 'batch-images', name: 'Batch images', unlisted: true, description: 'Resize, convert and compress many images in one go. Download them one by one or all together as a ZIP.',
      keywords: ['bulk resize', 'convert images', 'compress images', 'webp', 'jpeg'],
      help: {
        summary: 'Resizes, converts and compresses many images with one set of settings. Use it to shrink photos for a website or an email, or to turn a folder of PNG files into JPEG or WebP.',
        steps: [
          'Add the images.',
          'Choose how to resize. "Fit inside a box" makes each image as large as possible within the width and height without changing its shape.',
          'Choose the format and quality.',
          'Download the results. The Report tab lists the size of each file before and after.',
        ],
        example: { input: 'A 4000 x 3000 photo with Fit inside a box, 1600 x 1600', output: '1600 x 1200' },
        notes: [
          'Small images are not enlarged unless "Allow enlarging small images" is on. "Exact size" and percentages above 100 always apply.',
          'Every image is saved again, even with "Keep size". For JPEG and WebP this loses a little quality each time, so work from the originals.',
          '"Keep" keeps PNG, JPEG and WebP. Any other format, such as GIF or BMP, is saved as PNG, and an animated image becomes a single still frame.',
          'Hidden information in the files, such as camera details and GPS location, is not copied to the results.',
          'Lower quality gives smaller JPEG and WebP files; around 80% is hard to tell from the original. The Change column can show a plus sign when a file grew, which happens when converting to PNG or raising quality.',
          'JPEG has no transparency. Transparent areas are filled with the background colour.',
          'The largest result allowed is 16,384 pixels on a side. A file that cannot be processed is skipped and named in the Report.',
        ] },
      inputs: imageInput('Images to process'),
      options: [
        { id: 'mode', label: 'Resize', kind: 'select', default: 'fit', help: 'All choices except "Exact size" keep the shape of the picture.', choices: [{ value: 'none', label: 'Keep size' }, { value: 'fit', label: 'Fit inside a box' }, { value: 'width', label: 'Set width' }, { value: 'height', label: 'Set height' }, { value: 'percent', label: 'Scale by percent' }, { value: 'exact', label: 'Exact size (may stretch)' }] },
        { id: 'width', label: 'Width', kind: 'number', default: 1600, min: 1, max: MAX_SIDE, step: 1, unit: 'px', showIf: (o: OptValues) => ['fit', 'width', 'exact'].includes(o.mode) },
        { id: 'height', label: 'Height', kind: 'number', default: 1600, min: 1, max: MAX_SIDE, step: 1, unit: 'px', showIf: (o: OptValues) => ['fit', 'height', 'exact'].includes(o.mode) },
        { id: 'percent', label: 'Scale', kind: 'range', default: 50, min: 1, max: 200, unit: '%', showIf: (o: OptValues) => o.mode === 'percent' },
        { id: 'enlarge', label: 'Allow enlarging small images', kind: 'toggle', showIf: (o: OptValues) => ['fit', 'width', 'height'].includes(o.mode) },
        { id: 'format', label: 'Format', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep (PNG, JPEG or WebP)' }, { value: 'jpg', label: 'JPEG' }, { value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }] },
        { id: 'quality', label: 'Quality', kind: 'range', default: 82, min: 1, max: 100, unit: '%', help: 'For JPEG and WebP. PNG is always lossless.' },
        { id: 'background', label: 'Background for JPEG', kind: 'color', default: '#ffffff', help: 'Fills transparent areas, which JPEG cannot store.' },
        { id: 'suffix', label: 'Add to file names', kind: 'text', placeholder: 'For example -small', help: 'Added before the extension, so photo.jpg becomes photo-small.jpg. Leave empty to keep the names.' },
      ],
      run: async (ctx) => {
        const files = manyFiles(ctx);
        const o = ctx.opt;
        const done: { blob: Blob; filename: string }[] = [];
        const report: (string | number)[][] = [];
        for (const f of files) {
          aborted(ctx.signal);
          try {
            const bmp = await loadBitmap(f);
            const size = targetSize(bmp.width, bmp.height, o.mode, Number(o.width) || bmp.width, Number(o.height) || bmp.height, Number(o.percent) || 100, !!o.enlarge || o.mode === 'percent');
            if (size.width > MAX_SIDE || size.height > MAX_SIDE) throw new Error(`Result would be ${size.width} x ${size.height} px, above the ${MAX_SIDE} px limit`);
            const ext = outExt(f, o.format);
            const { canvas, ctx: g } = makeCanvas(size.width, size.height);
            if (ext === 'jpg') { g.fillStyle = /^#[0-9a-f]{6}$/i.test(o.background) ? o.background : '#ffffff'; g.fillRect(0, 0, size.width, size.height); }
            g.drawImage(bmp, 0, 0, size.width, size.height);
            const blob = await canvasBlob(canvas, ext, Math.min(1, Math.max(0.01, (Number(o.quality) || 82) / 100)));
            const filename = rename(f.name, String(o.suffix ?? '').replace(/[\\/:*?"<>|]/g, '-'), ext);
            done.push({ blob, filename });
            report.push([f.name, `${bmp.width} x ${bmp.height}`, `${size.width} x ${size.height}`, formatBytes(f.size), formatBytes(blob.size), f.size ? `${blob.size <= f.size ? '-' : '+'}${Math.abs((1 - blob.size / f.size) * 100).toFixed(0)}%` : '', filename]);
            bmp.close?.();
          } catch (e) { report.push([f.name, '', '', formatBytes(f.size), '', '', `Skipped: ${(e as Error).message}`]); }
        }
        if (!done.length) throw new Error(`None of these files could be processed. ${String(report[0]?.[6] ?? '')}`);
        const names = uniqueNames(done.map((d) => d.filename));
        const before = files.reduce((a, f) => a + f.size, 0), after = done.reduce((a, d) => a + d.blob.size, 0);
        return { kind: 'multi', parts: [
          { title: `Images (${done.length})`, output: { kind: 'files', files: done.map((d, i) => ({ ...d, filename: names[i] })) } },
          { title: `Report: ${formatBytes(before)} to ${formatBytes(after)}`, output: { kind: 'table', filename: 'batch-images.csv', columns: ['File', 'Original size', 'New size', 'Before', 'After', 'Change', 'Saved as'], rows: report } },
        ] };
      } },
  ],
});
