import { defineTool, Idle, type HelpDoc, type OptionSpec, type Output } from '~/core/types';
import { utf8, utf8Decode, latin1 } from './_bytes';

export const need = (s: string | undefined) => { if (!s) throw new Idle(); return s; };
export const code = (value: string) => ({ kind: 'code' as const, value });

// ---------- text <-> byte values ----------

export function textToRadix(text: string, radix: 2 | 8 | 10 | 16, o: { pad?: boolean; separator?: string } = {}): string {
  const width = radix === 2 ? 8 : radix === 8 ? 3 : radix === 16 ? 2 : 0;
  return Array.from(utf8(text), (b) => (o.pad !== false && width ? b.toString(radix).padStart(width, '0') : b.toString(radix))).join(o.separator ?? ' ');
}

export function radixToBytes(src: string, radix: 2 | 8 | 10 | 16): Uint8Array {
  const width = radix === 2 ? 8 : radix === 8 ? 3 : radix === 16 ? 2 : 0;
  const name = { 2: 'binary', 8: 'octal', 10: 'decimal', 16: 'hex' }[radix];
  let tokens = src.trim().split(/[\s,;:|]+/).filter(Boolean).map((t) => t.replace(/^0[bxo]|^\\x?/i, ''));
  if (tokens.length === 1 && width && tokens[0].length > width) {
    const t = tokens[0];
    if (t.length % width) throw new Error(`Without separators, ${name} needs ${width} digits per byte. This has ${t.length} digits, which does not divide evenly.`);
    tokens = t.match(new RegExp(`.{${width}}`, 'g')) ?? [];
  }
  const ok = radix === 2 ? /^[01]+$/ : radix === 8 ? /^[0-7]+$/ : radix === 10 ? /^\d+$/ : /^[0-9a-f]+$/i;
  return Uint8Array.from(tokens.map((t) => {
    if (!ok.test(t)) throw new Error(`"${t}" is not a ${name} number.`);
    const v = parseInt(t, radix);
    if (v > 255) throw new Error(`"${t}" is ${v}, which is larger than one byte (255).`);
    return v;
  }));
}

export function looksLikeRadix(src: string, radix: 2 | 8 | 10 | 16): boolean {
  const tokens = src.trim().split(/[\s,;:|]+/).filter(Boolean);
  if (!tokens.length) return false;
  if (radix === 2) return tokens.every((t) => /^[01]{8,}$/.test(t) && t.length % 8 === 0);
  if (radix === 8) return tokens.length > 1 && tokens.every((t) => /^[0-3]?[0-7]{2}$/.test(t));
  if (radix === 10) return tokens.length > 1 && tokens.every((t) => /^\d{1,3}$/.test(t) && Number(t) <= 255);
  return tokens.every((t) => /^[0-9a-f]{2}$/i.test(t));
}

export function bytesAsText(bytes: Uint8Array): string {
  return utf8Decode(bytes) ?? latin1(bytes);
}

export function radixMode(id: string, name: string, radix: 2 | 8 | 10, sample: string, description: string, keywords: string[], help?: HelpDoc) {
  const label = { 2: 'binary', 8: 'octal', 10: 'decimal' }[radix];
  const options: OptionSpec[] = [
    { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: `Text to ${label}` }, { value: 'decode', label: `${label[0].toUpperCase()}${label.slice(1)} to text` }] },
    { id: 'separator', label: 'Separator', kind: 'select', default: 'space', showIf: (o) => o.direction !== 'decode',
      choices: [{ value: 'space', label: 'Space' }, { value: 'comma', label: 'Comma' }, { value: 'newline', label: 'New line' }, ...(radix === 10 ? [] : [{ value: 'none', label: 'None' }])] },
    ...(radix === 10 ? [] : [{ id: 'pad', label: `Pad to ${radix === 2 ? 8 : 3} digits`, kind: 'toggle', default: true, showIf: (o) => o.direction !== 'decode' && o.separator !== 'none' } as OptionSpec]),
  ];
  return { id, name, description, keywords, help, inputs: [{ id: 'src', kind: 'code' as const, label: `Text or ${label}`, sample }], options,
    run: ({ input, opt }: { input: Record<string, string>; opt: Record<string, any> }): Output => {
      const s = need(input.src);
      if (!s.trim()) throw new Idle();
      const decode = opt.direction === 'decode' || (opt.direction === 'auto' && looksLikeRadix(s, radix));
      if (decode) return code(bytesAsText(radixToBytes(s, radix)));
      const separator = { space: ' ', comma: ', ', newline: '\n', none: '' }[opt.separator as string] ?? ' ';
      return code(textToRadix(s, radix, { pad: opt.separator === 'none' || opt.pad !== false, separator }));
    } };
}



/** Text to binary, octal or decimal (ASCII) byte values and back, the base picked by an option. */
export function textCodesMode() {
  const options: OptionSpec[] = [
    { id: 'base', label: 'Codes in', kind: 'select', default: '2', choices: [{ value: '2', label: 'Binary (8 digits per byte)' }, { value: '8', label: 'Octal (000 to 377)' }, { value: '10', label: 'Decimal / ASCII codes (0 to 255)' }] },
    { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: 'Text to codes' }, { value: 'decode', label: 'Codes to text' }] },
    { id: 'separator', label: 'Separator', kind: 'select', default: 'space', showIf: (o) => o.direction !== 'decode',
      choices: [{ value: 'space', label: 'Space' }, { value: 'comma', label: 'Comma' }, { value: 'newline', label: 'New line' }, { value: 'none', label: 'None (binary and octal only)' }] },
    { id: 'pad', label: 'Pad to a fixed width', kind: 'toggle', default: true, help: '8 digits per byte in binary, 3 in octal.', showIf: (o) => String(o.base ?? '2') !== '10' && o.direction !== 'decode' && o.separator !== 'none' },
  ];
  return { id: 'text-to-codes', name: 'Text to codes',
    description: 'Text to binary, octal or decimal (ASCII) byte values, and back to text.',
    keywords: ['text to binary', 'binary to text', 'bits', 'text to octal', 'octal to text', 'char codes', 'ascii to text', 'decimal bytes', 'ascii codes'],
    help: {
      summary: 'Writes each byte of the text as a number in binary (eight ones and zeros), octal (000 to 377) or decimal (the ASCII code, 0 to 127 for plain ASCII), and turns such numbers back into text. Octal byte values appear in escape sequences such as \\110 in C and shell strings.',
      example: { input: 'Hi', output: 'Binary 01001000 01101001 · Octal 110 151 · Decimal 72 105' },
      notes: [
        'With "Detect automatically", binary input made only of groups of 8 (or 16, 24...) ones and zeros is decoded; octal and decimal input is decoded only when it is two or more numbers in range. Set Direction yourself for a single value, or to encode text that is itself only numbers, such as "10 20".',
        'Text is stored as UTF-8, so characters outside ASCII (accented letters, emoji) take two to four bytes each: "é" gives 195 169 in decimal. For Unicode numbers, use Code points.',
        'To convert a number, not text, to another base, use Number base converter.',
      ],
    },
    inputs: [{ id: 'src', kind: 'code' as const, label: 'Text or codes', sample: 'Hi there' }], options,
    run: ({ input, opt }: { input: Record<string, string>; opt: Record<string, any> }): Output => {
      const radix = (Number(opt.base) === 8 ? 8 : Number(opt.base) === 10 ? 10 : 2) as 2 | 8 | 10;
      const s = need(input.src);
      if (!s.trim()) throw new Idle();
      const decode = opt.direction === 'decode' || (opt.direction === 'auto' && looksLikeRadix(s, radix));
      if (decode) return code(bytesAsText(radixToBytes(s, radix)));
      const sepKey = radix === 10 && opt.separator === 'none' ? 'space' : String(opt.separator);
      const separator = { space: ' ', comma: ', ', newline: '\n', none: '' }[sepKey] ?? ' ';
      return code(textToRadix(s, radix, { pad: radix !== 10 && (sepKey === 'none' || opt.pad !== false), separator }));
    } };
}

// ---------- screen ----------

export const BASE_CHOICES = [{ value: '0', label: 'Detect (0x, 0b, 0o prefix, else decimal)' }, { value: '2', label: 'Binary (2)' }, { value: '8', label: 'Octal (8)' }, { value: '10', label: 'Decimal (10)' }, { value: '16', label: 'Hexadecimal (16)' }, { value: '32', label: 'Base 32' }, { value: '36', label: 'Base 36' }, { value: 'custom', label: 'Another base (2-36)' }];

export default defineTool({
  id: 'number-bases', name: 'Number Bases & Characters', category: 'developer', icon: 'Binary',
  description: 'Convert numbers between bases, text to binary, octal, ASCII and Unicode code points, and inspect characters and bytes.',
  keywords: ['binary', 'hex', 'octal', 'ascii', 'unicode', 'radix'],
  aliases: [
    { id: 'binary-converter', name: 'Text and binary', mode: 'text-to-codes', keywords: ['text to binary', 'binary to text'], opt: { base: '2' } },
    { id: 'octal-converter', name: 'Text and octal', mode: 'text-to-codes', keywords: ['text to octal', 'octal to text'], opt: { base: '8' } },
    { id: 'ascii-converter', name: 'Text and ASCII codes', mode: 'text-to-codes', keywords: ['ascii to text', 'char codes'], opt: { base: '10' } },
  ],
  modes: [
    { id: 'number-base-converter', name: 'Number base converter',
      help: {
        summary: 'Converts a number between decimal (base 10), hexadecimal (16), binary (2), octal (8) and any other base from 2 to 36. It can also show how a negative number is stored in a fixed number of bits (two\'s complement).',
        steps: [
          'Type the number. A 0x, 0b or 0o prefix marks it as hex, binary or octal; otherwise choose the base under "Written in".',
          'Read the result in each base.',
          'To see how a signed integer is stored, choose a two\'s complement width such as 32 bits.',
        ],
        example: { input: '255', output: 'Decimal: 255\nHexadecimal: ff\nBinary: 11111111\nOctal: 377\nBase 36: 73' },
        notes: [
          'Whole numbers of any length are converted exactly; there is no 64-bit limit.',
          'Fractions are exact too. Where a fraction never ends in the target base (0.1 in binary, for example) it is cut at "Fraction places" and the repeating digits are named.',
          'Two\'s complement applies to whole numbers only.',
          'The IEEE 754 rows show how the value is stored as a floating-point number, which may be a rounded value. The hint beside each row shows what is actually stored.',
        ],
      },
      keywords: ['radix', 'hex to decimal', 'binary to decimal', 'base 36', 'twos complement', 'binary fraction', 'signed', 'negative binary'],
      description: 'Numbers of any size, with fractions and negative values, between any bases from 2 to 36. Choose a bit width to see two\'s complement. Spaces and underscores between digits are ignored.',
      options: [
        { id: 'value', label: 'Number', kind: 'text', default: '255', placeholder: '255, -42, 0xff, 0b1111, 10.625' },
        { id: 'from', label: 'Written in', kind: 'select', default: '0', choices: BASE_CHOICES },
        { id: 'fromCustom', label: 'Input base', kind: 'number', default: 7, min: 2, max: 36, step: 1, showIf: (o) => o.from === 'custom' },
        { id: 'to', label: 'Extra output base', kind: 'number', default: 36, min: 2, max: 36, step: 1, help: 'Decimal, hex, binary and octal are always shown. This adds one more base of your choice.' },
        { id: 'width', label: 'Two\'s complement width', kind: 'select', default: '0', help: 'Two\'s complement is how computers store negative whole numbers. Choose the size of the integer type, for example 32 bits for an int.', choices: [{ value: '0', label: 'Off' }, { value: '8', label: '8 bits' }, { value: '16', label: '16 bits' }, { value: '32', label: '32 bits' }, { value: '64', label: '64 bits' }, { value: '128', label: '128 bits' }, { value: 'custom', label: 'Another width' }] },
        { id: 'widthCustom', label: 'Width', kind: 'number', default: 24, min: 2, max: 4096, step: 1, unit: 'bits', showIf: (o) => o.width === 'custom' },
        { id: 'reading', label: 'Read the input as', kind: 'select', default: 'value', showIf: (o) => !!o.width && o.width !== '0',
          help: 'With "bit pattern", ff at 8 bits is read as -1.',
          choices: [{ value: 'value', label: 'A value (minus sign for negatives)' }, { value: 'bits', label: 'A two\'s complement bit pattern' }] },
        { id: 'digits', label: 'Fraction places', kind: 'number', default: 20, min: 1, max: 1000, step: 1, help: 'Where a fraction does not end in the target base, it is cut after this many places.' },
        { id: 'ieee', label: 'Show IEEE 754 float bits', kind: 'toggle', help: 'Adds the bit patterns used to store the value as a 32-bit float and a 64-bit double.' },
        { id: 'group', label: 'Group digits', kind: 'toggle', help: 'Binary in fours, hex in fours, decimal in thousands.' },
        { id: 'upper', label: 'Uppercase letters', kind: 'toggle' },
      ],
      run: async (ctx) => (await import('./_numberBasesRun')).runNumberBaseConverter(ctx) },

    textCodesMode(),
    { id: 'ascii-table', name: 'ASCII table',
      help: {
        summary: 'A reference table of the ASCII character set: each of the 128 basic characters with its number in decimal, hex, octal and binary, its HTML code and its name. Use it to look up a control character or a character code.',
        notes: [
          'Filter by a single character (A), a number (65), a hex value (0x41) or part of a name (tab).',
          'A one-character filter matches that character or that decimal number, so "7" finds both the digit 7 and code 7.',
          'Latin-1 adds codes 128 to 255: accented Western European letters and symbols.',
        ],
      },
      keywords: ['character codes', 'control characters', 'chart'],
      options: [
        { id: 'range', label: 'Show', kind: 'select', default: 'ascii', choices: [{ value: 'ascii', label: 'ASCII (0-127)' }, { value: 'printable', label: 'Printable only (32-126)' }, { value: 'control', label: 'Control characters (0-31, 127)' }, { value: 'latin1', label: 'ASCII and Latin-1 (0-255)' }] },
        { id: 'find', label: 'Filter', kind: 'text', placeholder: 'a character, a number or part of a name' },
      ],
      run: async (ctx) => (await import('./_numberBasesRun')).runAsciiTable(ctx) },

    { id: 'unicode-converter', name: 'Unicode escapes',
      help: {
        summary: 'Writes non-ASCII characters as escape sequences such as \\u00E9, so text can be placed in source code or config files that must stay plain ASCII, and turns escapes back into readable text.',
        example: { input: 'Café 😀', output: 'Caf\\u00E9 \\uD83D\\uDE00', note: 'JavaScript style. The emoji needs two \\u escapes there.' },
        notes: [
          'With "Detect automatically", input containing anything that looks like an escape is decoded; otherwise it is encoded.',
          'Decoding understands \\uXXXX, \\u{X}, \\UXXXXXXXX, \\xXX, U+XXXX and numeric HTML references (&#233; and &#xE9;) mixed in one text. Named HTML entities such as &eacute; and escapes such as \\n are left as they are.',
          'Line breaks and tabs are kept as they are unless "Escape ASCII too" is on.',
        ],
      },
      keywords: ['\\u escape', 'unicode escape', 'unescape'],
      description: 'Writes characters as escape sequences, or turns \\uXXXX, \\u{X}, \\UXXXXXXXX, \\xXX, U+XXXX and &#...; back into text.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text or escapes', sample: 'Café → naïve 😀' }],
      options: [
        { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: 'Text to escapes' }, { value: 'decode', label: 'Escapes to text' }] },
        { id: 'style', label: 'Escape style', kind: 'select', default: 'js', showIf: (o) => o.direction !== 'decode', choices: [
          { value: 'js', label: 'JavaScript, Java, JSON  \\u00E9' }, { value: 'es6', label: 'JavaScript code point  \\u{E9}' }, { value: 'python', label: 'Python  \\u00E9 / \\U0001F600' },
          { value: 'css', label: 'CSS  \\E9' }, { value: 'html-hex', label: 'HTML hex  &#xE9;' }, { value: 'html-dec', label: 'HTML decimal  &#233;' }, { value: 'uplus', label: 'U+00E9' }] },
        { id: 'everything', label: 'Escape ASCII too', kind: 'toggle', help: 'Off: only characters outside plain ASCII are escaped. On: every character, including letters, digits and line breaks.', showIf: (o) => o.direction !== 'decode' },
      ],
      run: async (ctx) => (await import('./_numberBasesRun')).runUnicodeConverter(ctx) },

    { id: 'code-point-converter', name: 'Code points',
      help: {
        summary: 'A code point is the number Unicode gives to a character, written like U+0041 for "A". This lists the code point of every character in a text, or builds text from a list of code points.',
        example: { input: 'Hi 😀', output: 'U+0048 U+0069 U+0020 U+1F600' },
        notes: [
          '"Detect automatically" only decodes when every item has a prefix: U+, 0x or &#. For bare numbers, set Direction to "Code points to text".',
          'When decoding bare numbers, they are read as decimal if Notation is "65" and as hex otherwise.',
          'An emoji or accented letter that looks like one character can be several code points. Unicode inspector explains such sequences.',
        ],
      },
      keywords: ['U+ notation', 'codepoint', 'char code'],
      description: 'Lists the code point of every character, or builds text from a list such as U+0048 U+0069.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text or code points', sample: 'Héllo 😀' }],
      options: [
        { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: 'Text to code points' }, { value: 'decode', label: 'Code points to text' }] },
        { id: 'style', label: 'Notation', kind: 'select', default: 'uplus', choices: [{ value: 'uplus', label: 'U+0041' }, { value: 'hex', label: '0x41' }, { value: 'decimal', label: '65' }, { value: 'html', label: '&#x41;' }] },
        { id: 'separator', label: 'Separator', kind: 'select', default: 'space', showIf: (o) => o.direction !== 'decode', choices: [{ value: 'space', label: 'Space' }, { value: 'comma', label: 'Comma' }, { value: 'newline', label: 'New line' }] },
      ],
      run: async (ctx) => (await import('./_numberBasesRun')).runCodePointConverter(ctx) },

    { id: 'unicode-inspector', name: 'Unicode inspector',
      help: {
        summary: 'Shows exactly which characters a piece of text is made of: the official name, code point, script and byte encoding of each one. Use it to find out what an odd symbol is, why two strings that look the same do not match, or whether text hides invisible characters.',
        steps: [
          'Paste the text.',
          'Read the Characters tab for one row per character. Set List to "Only invisible and control characters" to find hidden ones.',
          'Check Summary for warnings, Sequences for emoji and accents built from several code points, and Normalisation to compare composed and decomposed forms.',
        ],
        notes: [
          'Only the first 20,000 characters are inspected.',
          'The full table of Unicode names is loaded the first time you use this, so the first run takes a moment longer.',
          'Normalisation matters when "é" is stored as one code point in one string and as "e" plus a combining accent in another: they look the same but compare as different. NFC and NFD are the two standard ways to make them match.',
          'Summary warns when Latin, Cyrillic or Greek letters are mixed, which can mean a look-alike (spoofed) word, and when direction controls are present.',
        ],
      },
      keywords: ['character info', 'utf-8 bytes', 'utf-16', 'what character is this', 'unicode name', 'script', 'block', 'normalization', 'nfc', 'nfd', 'grapheme', 'emoji sequence', 'html entity', 'css escape'],
      description: 'Every character with its official Unicode name, category, script, block, UTF-8 and UTF-16 bytes and HTML, CSS, JavaScript and URL escapes, plus emoji sequences, the four normalisation forms and warnings about hidden or look-alike characters.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'Aé ​中한€ 😀é Ω ﬁ 👩‍💻🇮🇳' }],
      options: [
        { id: 'show', label: 'List', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'Every character' }, { value: 'nonascii', label: 'Only non-ASCII' }, { value: 'hidden', label: 'Only invisible and control characters' }, { value: 'unique', label: 'Each different character once, with a count' }] },
      ],
      run: async (ctx) => (await import('./_numberBasesRun')).runUnicodeInspector(ctx) },

    { id: 'hex-viewer', name: 'Hex viewer',
      help: {
        summary: 'Shows the raw bytes of any file: the position (offset), each byte in hexadecimal, and the same bytes as text where they are printable. Use it to check a file signature, look for a byte order mark, or see why a file will not open.',
        steps: [
          'Add a file.',
          'To look further into the file, set "Start at offset" and "Bytes to show".',
          'Use the Table tab to read, the Text dump tab to copy, and the File tab for the size and detected type.',
        ],
        notes: [
          'At most 1,048,576 bytes (1 MB) are shown at a time. Move the start offset to see other parts. Files of any size can be opened because only the chosen part is read.',
          'In the ASCII column a dot stands for any byte that is not a printable ASCII character.',
          'This is a viewer. Bytes cannot be edited.',
          '"Type from first bytes" recognises a small set of common formats (PNG, JPEG, GIF, WebP, PDF, ZIP, gzip, MP3, MP4, WOFF2).',
        ],
      },
      keywords: ['hex dump', 'xxd', 'binary file', 'bytes'],
      description: 'Shows the bytes of any file as offset, hex and ASCII. Nothing is uploaded.',
      inputs: [{ id: 'file', kind: 'file', label: 'File', hint: 'Any file' }],
      options: [
        { id: 'width', label: 'Bytes per row', kind: 'select', default: '16', choices: [{ value: '8', label: '8' }, { value: '16', label: '16' }, { value: '24', label: '24' }, { value: '32', label: '32' }] },
        { id: 'start', label: 'Start at offset', kind: 'text', default: '0', placeholder: '0 or 0x1f0', help: 'Decimal, or hex with a 0x prefix.' },
        { id: 'length', label: 'Bytes to show', kind: 'number', default: 4096, min: 16, max: 1048576, step: 256, unit: 'bytes' },
        { id: 'upper', label: 'Uppercase hex', kind: 'toggle' },
      ],
      run: async (ctx) => (await import('./_numberBasesRun')).runHexViewer(ctx) },

    { id: 'whitespace-visualizer', name: 'Whitespace visualizer',
      help: {
        summary: 'Makes invisible characters visible: spaces show as ·, tabs as →, line endings as ↵, and unusual ones such as no-break or zero-width spaces as labels like [NBSP] and [ZWSP]. Use it when text that looks right fails to match, parse or align.',
        example: { input: 'a b	c', output: 'a·b→	c' },
        notes: [
          'The "Characters found" tab counts each kind and gives the line and column of its first occurrence.',
          'Summary reports mixed line endings (Windows CRLF and Unix LF in one file), mixed tab and space indentation, and lines with trailing whitespace.',
          'A carriage return shows as ␍, so a Windows line ending appears as ␍↵.',
          'The marked text is for reading only. Do not copy it back as your cleaned text.',
        ],
      },
      keywords: ['invisible characters', 'zero width', 'nbsp', 'show tabs', 'hidden characters'],
      description: 'Marks spaces, tabs, line endings and invisible characters such as no-break and zero-width spaces.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'name:\tDevvy \nprice:\u00a042\u200b USD\r\n  indented\u200d line\n\tmixed' }],
      options: [
        { id: 'spaces', label: 'Mark ordinary spaces', kind: 'toggle', default: true },
        { id: 'lineEnds', label: 'Mark line endings', kind: 'toggle', default: true },
      ],
      run: async (ctx) => (await import('./_numberBasesRun')).runWhitespaceVisualizer(ctx) },
  ],
});
