/** Toolbar actions for the Markdown editor, as pure text edits so they can be tested. */

export type FormatAction = 'bold' | 'italic' | 'strike' | 'code' | 'link' | 'image' | 'h1' | 'h2' | 'h3' | 'quote' | 'ul' | 'ol' | 'task' | 'codeblock' | 'table' | 'hr';

export const FORMAT_ACTIONS: ({ id: FormatAction; label: string; icon: string; keys?: string } | { id: 'sep'; key: string })[] = [
  { id: 'bold', label: 'Bold', icon: 'Bold', keys: 'Ctrl/Cmd+B' }, { id: 'italic', label: 'Italic', icon: 'Italic', keys: 'Ctrl/Cmd+I' },
  { id: 'strike', label: 'Strikethrough', icon: 'Strikethrough', keys: 'Ctrl/Cmd+Shift+X' }, { id: 'code', label: 'Inline code', icon: 'Code', keys: 'Ctrl/Cmd+E' },
  { id: 'sep', key: 's1' },
  { id: 'h1', label: 'Heading 1', icon: 'Heading1' }, { id: 'h2', label: 'Heading 2', icon: 'Heading2' }, { id: 'h3', label: 'Heading 3', icon: 'Heading3' },
  { id: 'sep', key: 's2' },
  { id: 'ul', label: 'Bulleted list', icon: 'List' }, { id: 'ol', label: 'Numbered list', icon: 'ListOrdered' }, { id: 'task', label: 'Task list', icon: 'ListChecks' }, { id: 'quote', label: 'Quote', icon: 'TextQuote' },
  { id: 'sep', key: 's3' },
  { id: 'link', label: 'Link', icon: 'Link', keys: 'Ctrl/Cmd+K' }, { id: 'image', label: 'Image', icon: 'Image' }, { id: 'table', label: 'Table', icon: 'Table' },
  { id: 'codeblock', label: 'Code block', icon: 'SquareCode' }, { id: 'hr', label: 'Divider', icon: 'Minus' },
];

export interface Edit { from: number; to: number; insert: string; selectFrom: number; selectTo: number }

const WRAP: Partial<Record<FormatAction, [string, string]>> = { bold: ['**', 'bold text'], italic: ['_', 'italic text'], strike: ['~~', 'struck text'], code: ['`', 'code'] };
const LINE_MARK = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/;

/** The edit for a toolbar action on the selection [start, end) of `value`. Pressing the same action again removes it. */
export function applyFormat(value: string, start: number, end: number, action: FormatAction): Edit {
  const sel = value.slice(start, end);
  const wrap = WRAP[action];
  if (wrap) {
    const [mark, placeholder] = wrap;
    const n = mark.length;
    // Already wrapped, with the marks inside or just outside the selection: unwrap.
    if (sel.length >= n * 2 && sel.startsWith(mark) && sel.endsWith(mark)) {
      const inner = sel.slice(n, -n);
      return { from: start, to: end, insert: inner, selectFrom: start, selectTo: start + inner.length };
    }
    if (value.slice(start - n, start) === mark && value.slice(end, end + n) === mark) {
      return { from: start - n, to: end + n, insert: sel, selectFrom: start - n, selectTo: start - n + sel.length };
    }
    const body = sel || placeholder;
    return { from: start, to: end, insert: `${mark}${body}${mark}`, selectFrom: start + n, selectTo: start + n + body.length };
  }
  if (action === 'link' || action === 'image') {
    const isUrl = /^(https?:\/\/|mailto:)\S+$/.test(sel.trim());
    const label = isUrl ? (action === 'image' ? 'description' : 'link text') : sel || (action === 'image' ? 'description' : 'link text');
    const url = isUrl ? sel.trim() : 'https://';
    const pre = action === 'image' ? '![' : '[';
    const insert = `${pre}${label}](${url})`;
    // Leave the part still to be typed selected: the address, or the text when the address was the selection.
    const urlAt = start + pre.length + label.length + 2;
    return isUrl ? { from: start, to: end, insert, selectFrom: start + pre.length, selectTo: start + pre.length + label.length }
      : { from: start, to: end, insert, selectFrom: urlAt, selectTo: urlAt + url.length };
  }
  if (action === 'hr' || action === 'table' || action === 'codeblock') {
    const before = value.slice(0, start);
    const lead = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const after = value.slice(end);
    const tail = after === '' || after.startsWith('\n\n') ? '\n' : after.startsWith('\n') ? '\n' : '\n\n';
    if (action === 'hr') { const insert = `${lead}---${tail}`; return { from: start, to: end, insert, selectFrom: start + insert.length, selectTo: start + insert.length }; }
    if (action === 'codeblock') {
      const body = sel || 'code';
      const insert = `${lead}\`\`\`\n${body}\n\`\`\`${tail}`;
      const at = start + lead.length + 4;
      return { from: start, to: end, insert, selectFrom: at, selectTo: at + body.length };
    }
    const insert = `${lead}| Column 1 | Column 2 | Column 3 |\n| -------- | -------- | -------- |\n| Cell     | Cell     | Cell     |\n| Cell     | Cell     | Cell     |${tail}`;
    return { from: start, to: end, insert, selectFrom: start + lead.length + 2, selectTo: start + lead.length + 10 };
  }
  // Line actions work on every line the selection touches.
  const from = value.lastIndexOf('\n', start - 1) + 1;
  let to = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  if (to < 0) to = value.length;
  const lines = value.slice(from, to).split('\n');
  const mark = (i: number) => (action === 'h1' ? '# ' : action === 'h2' ? '## ' : action === 'h3' ? '### ' : action === 'quote' ? '> ' : action === 'ul' ? '- ' : action === 'task' ? '- [ ] ' : `${i + 1}. `);
  const kind = (m: string | undefined) => (!m ? '' : /^#/.test(m) ? `h${m.trim().length}` : m.startsWith('>') ? 'quote' : /\[[ xX]\]/.test(m) ? 'task' : /^\d/.test(m) ? 'ol' : 'ul');
  const filled = lines.filter((l) => l.trim() !== '' || lines.length === 1);
  const allSame = filled.every((l) => kind(l.match(LINE_MARK)?.[2]) === action);
  let n = 0;
  const out = lines.map((l) => {
    if (l.trim() === '' && lines.length > 1) return l;
    const m = l.match(LINE_MARK)!;
    const rest = l.slice(m[0].length);
    // A quote keeps what is inside it; the other kinds replace one another.
    const keep = action === 'quote' && !allSame && m[2] && !m[2].startsWith('>') ? m[2] : '';
    return allSame ? `${m[1]}${rest}` : `${m[1]}${mark(n++)}${keep}${rest}`;
  });
  const insert = out.join('\n');
  return { from, to, insert, selectFrom: lines.length === 1 ? from + insert.length : from, selectTo: from + insert.length };
}
