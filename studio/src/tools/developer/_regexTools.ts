/** Pattern explanation, flavour notes, quick reference and code export for the Regex screen. */

export interface ExplainItem { src: string; text: string; depth: number; kind: 'literal' | 'class' | 'escape' | 'anchor' | 'group' | 'quantified' | 'alt' | 'other' | 'error' }
export type Feature =
  | 'lookahead' | 'lookbehind' | 'backref' | 'namedGroup' | 'namedBackref' | 'pythonNamed' | 'unicodeProp' | 'atomic' | 'possessive'
  | 'inlineFlags' | 'comment' | 'braceUnicode' | 'shortUnicode' | 'wordClass' | 'digitClass' | 'dollar' | 'lazy' | 'classSetOps' | 'anchorsAZ';
export interface Explanation { items: ExplainItem[]; features: Set<Feature>; groups: number; names: string[]; error?: string }

const ESC: Record<string, string> = {
  d: 'a digit (0-9)', D: 'any character that is not a digit', w: 'a word character (letter, digit or underscore)', W: 'any character that is not a word character',
  s: 'a whitespace character (space, tab, line break)', S: 'any character that is not whitespace', b: 'a word boundary', B: 'a position that is not a word boundary',
  n: 'a line feed', r: 'a carriage return', t: 'a tab', f: 'a form feed', v: 'a vertical tab', 0: 'a null character',
  A: 'the start of the text (not JavaScript)', Z: 'the end of the text, before a final line break (not JavaScript)', z: 'the very end of the text (not JavaScript)',
  G: 'the position where the previous match ended (not JavaScript)', R: 'any line break sequence (PCRE and Java only)', h: 'a horizontal whitespace character (PCRE and Java only)',
};
const quote = (s: string) => `"${s.replace(/ /g, '\u2423')}"`;
const times = (n: string) => (n === '1' ? 'once' : n === '2' ? 'twice' : `${n} times`);

/** Describe a regular expression piece by piece in plain language. Reads JavaScript syntax and recognises common syntax from other flavours. */
export function explain(pattern: string, flags = ''): Explanation {
  const items: ExplainItem[] = [];
  const features = new Set<Feature>();
  const names: string[] = [];
  let groups = 0, i = 0, error: string | undefined;
  const multiline = flags.includes('m'), dotAll = flags.includes('s'), uni = flags.includes('u') || flags.includes('v');

  /** Reads one escape starting at the backslash. Returns its source, a description and whether it is an assertion or backreference. */
  const escape = (inClass: boolean): { src: string; text: string; kind: ExplainItem['kind'] } => {
    const start = i;
    const c = pattern[i + 1];
    if (c === undefined) { i++; return { src: '\\', text: 'a backslash with nothing after it', kind: 'error' }; }
    i += 2;
    let m: RegExpExecArray | null;
    const rest = pattern.slice(i);
    if (c === 'x' && (m = /^[0-9a-fA-F]{2}/.exec(rest))) { i += 2; return { src: pattern.slice(start, i), text: `the character with code ${m[0].toUpperCase()} (hex)`, kind: 'escape' }; }
    if (c === 'x' && (m = /^\{[0-9a-fA-F]+\}/.exec(rest))) { i += m[0].length; return { src: pattern.slice(start, i), text: `the character U+${m[0].slice(1, -1).toUpperCase()} (PCRE, Java and Go syntax; JavaScript writes \\u{...})`, kind: 'escape' }; }
    if (c === 'u' && (m = /^\{[0-9a-fA-F]+\}/.exec(rest))) { i += m[0].length; features.add('braceUnicode'); return { src: pattern.slice(start, i), text: `the character U+${m[0].slice(1, -1).toUpperCase()}${uni ? '' : ' (needs the u flag)'}`, kind: 'escape' }; }
    if (c === 'u' && (m = /^[0-9a-fA-F]{4}/.exec(rest))) { i += 4; features.add('shortUnicode'); return { src: pattern.slice(start, i), text: `the character U+${m[0].toUpperCase()}`, kind: 'escape' }; }
    if (c === 'c' && /^[A-Za-z]/.test(rest)) { i += 1; return { src: pattern.slice(start, i), text: `the control character Ctrl+${rest[0].toUpperCase()}`, kind: 'escape' }; }
    if ((c === 'p' || c === 'P') && (m = /^\{[^}]*\}/.exec(rest))) {
      i += m[0].length; features.add('unicodeProp');
      return { src: pattern.slice(start, i), text: `a character ${c === 'P' ? 'without' : 'with'} the Unicode property ${m[0].slice(1, -1)}${uni ? '' : ' (needs the u flag in JavaScript)'}`, kind: 'escape' };
    }
    if (c === 'k' && (m = /^<([^>]*)>/.exec(rest))) { i += m[0].length; features.add('backref'); features.add('namedBackref'); return { src: pattern.slice(start, i), text: `the same text that the group "${m[1]}" matched`, kind: 'other' }; }
    if (!inClass && /[1-9]/.test(c)) {
      m = /^\d*/.exec(rest); i += m![0].length; features.add('backref');
      return { src: pattern.slice(start, i), text: `the same text that group ${c}${m![0]} matched`, kind: 'other' };
    }
    if (inClass && c === 'b') return { src: '\\b', text: 'a backspace', kind: 'escape' };
    if (ESC[c]) {
      if (c === 'w' || c === 'W' || c === 'b' || c === 'B') features.add('wordClass');
      if (c === 'd' || c === 'D') features.add('digitClass');
      if ('AZzG'.includes(c)) features.add('anchorsAZ');
      return { src: `\\${c}`, text: ESC[c], kind: 'bBAZzG'.includes(c) ? 'anchor' : 'escape' };
    }
    return { src: `\\${c}`, text: `the character ${quote(c)}`, kind: 'literal' };
  };

  const charClass = (): { src: string; text: string } => {
    const start = i;
    i++;
    const negated = pattern[i] === '^';
    if (negated) i++;
    const parts: string[] = [];
    let closed = false;
    const one = (): { src: string; text: string; single: boolean } => {
      if (pattern[i] === '\\') { const e = escape(true); return { src: e.src, text: e.text.replace(/^the character /, ''), single: e.kind === 'literal' || /^the character|^a (tab|line feed|carriage return|null|backspace)/.test(e.text) }; }
      const cp = String.fromCodePoint(pattern.codePointAt(i)!);
      i += cp.length;
      return { src: cp, text: quote(cp), single: true };
    };
    while (i < pattern.length) {
      if (pattern[i] === ']') { closed = true; i++; break; } // [] is an empty class in JavaScript
      if (flags.includes('v') && (pattern.startsWith('--', i) || pattern.startsWith('&&', i))) { features.add('classSetOps'); parts.push(pattern[i] === '-' ? 'minus' : 'and also in'); i += 2; continue; }
      if (pattern[i] === '[' && pattern[i + 1] === ':' && /^\[:\^?\w+:\]/.test(pattern.slice(i))) {
        const m = /^\[:(\^?\w+):\]/.exec(pattern.slice(i))!; i += m[0].length; parts.push(`the POSIX class ${m[1]} (PCRE only)`); continue;
      }
      if (pattern[i] === '[' && flags.includes('v')) { const inner = charClass(); parts.push(`(${inner.text})`); continue; }
      const a = one();
      if (pattern[i] === '-' && pattern[i + 1] !== undefined && pattern[i + 1] !== ']' && a.single) {
        i++;
        const b = one();
        parts.push(`${a.text.replace(/^the character /, '')} to ${b.text.replace(/^the character /, '')}`);
      } else parts.push(a.text);
    }
    if (!closed) error ??= 'A character class is opened with [ but never closed with ].';
    const list = parts.length ? parts.join(', ') : 'nothing';
    const text = !parts.length ? (negated ? 'any character at all' : 'nothing (an empty set never matches)') : `${negated ? 'any one character except' : 'one character of'}: ${list}`;
    return { src: pattern.slice(start, i), text };
  };

  const quantifier = (): { src: string; text: string } | null => {
    const rest = pattern.slice(i);
    let m: RegExpExecArray | null, text = '';
    if ((m = /^[*+?]/.exec(rest))) text = m[0] === '*' ? 'zero or more times' : m[0] === '+' ? 'one or more times' : 'optional (zero times or once)';
    else if ((m = /^\{(\d+)\}/.exec(rest))) text = `exactly ${times(m[1])}`;
    else if ((m = /^\{(\d+),\}/.exec(rest))) text = `${m[1]} or more times`;
    else if ((m = /^\{(\d+),(\d+)\}/.exec(rest))) text = `between ${m[1]} and ${m[2]} times`;
    else if ((m = /^\{,(\d+)\}/.exec(rest))) text = `up to ${m[1]} times (Python syntax; JavaScript reads this as plain text)`;
    else return null;
    let src = m[0];
    i += src.length;
    if (pattern[i] === '?') { src += '?'; i++; text += ', as few as possible (lazy)'; features.add('lazy'); }
    else if (pattern[i] === '+') { src += '+'; i++; text += ', never giving characters back (possessive; not JavaScript or Go)'; features.add('possessive'); }
    return { src, text };
  };

  const sequence = (depth: number): void => {
    let lit = '', litSrc = '';
    const flush = () => { if (lit) { items.push({ src: litSrc, text: `the ${[...lit].length === 1 ? 'character' : 'text'} ${quote(lit)}`, depth, kind: 'literal' }); lit = ''; litSrc = ''; } };
    const atom = (it: ExplainItem) => {
      const q = quantifier();
      if (q) { it.src += q.src; it.text += `, ${q.text}`; if (it.kind !== 'group') it.kind = 'quantified'; }
      return it;
    };
    while (i < pattern.length) {
      const c = pattern[i];
      if (c === ')') { flush(); return; }
      if (c === '|') { flush(); items.push({ src: '|', text: 'or', depth, kind: 'alt' }); i++; continue; }
      if (c === '^') { flush(); i++; items.push({ src: '^', text: multiline ? 'the start of a line' : 'the start of the text', depth, kind: 'anchor' }); continue; }
      if (c === '$') { flush(); i++; features.add('dollar'); items.push({ src: '$', text: multiline ? 'the end of a line' : 'the end of the text', depth, kind: 'anchor' }); continue; }
      if (c === '.') { flush(); i++; items.push(atom({ src: '.', text: dotAll ? 'any character, line breaks included' : 'any character except a line break', depth, kind: 'class' })); continue; }
      if (c === '[') { flush(); const k = charClass(); items.push(atom({ src: k.src, text: k.text, depth, kind: 'class' })); continue; }
      if (c === '(') {
        flush();
        const start = i;
        const rest = pattern.slice(i);
        let text: string, m: RegExpExecArray | null, body = true;
        if ((m = /^\(\?#[^)]*/.exec(rest))) { text = 'a comment, ignored (not JavaScript)'; features.add('comment'); i += m[0].length; body = false; }
        else if ((m = /^\(\?([a-zA-Z]*(?:-[a-zA-Z]+)?)([:)])/.exec(rest)) && m[1]) {
          features.add('inlineFlags');
          text = m[2] === ')' ? `switches flags from here on: ${m[1]} (not JavaScript)` : `a group with its own flags: ${m[1]} (only the newest JavaScript engines)`;
          i += m[0].length - (m[2] === ')' ? 1 : 0); body = m[2] === ':';
        }
        else if (rest.startsWith('(?:')) { text = 'a group that is not captured'; i += 3; }
        else if (rest.startsWith('(?=')) { text = 'only if followed by (lookahead)'; features.add('lookahead'); i += 3; }
        else if (rest.startsWith('(?!')) { text = 'only if not followed by (negative lookahead)'; features.add('lookahead'); i += 3; }
        else if (rest.startsWith('(?<=')) { text = 'only if preceded by (lookbehind)'; features.add('lookbehind'); i += 4; }
        else if (rest.startsWith('(?<!')) { text = 'only if not preceded by (negative lookbehind)'; features.add('lookbehind'); i += 4; }
        else if (rest.startsWith('(?>')) { text = 'an atomic group: once matched it is never re-tried (not JavaScript or Go)'; features.add('atomic'); i += 3; }
        else if ((m = /^\(\?P=(\w+)/.exec(rest))) { text = `the same text that the group "${m[1]}" matched (Python syntax)`; features.add('backref'); features.add('pythonNamed'); i += m[0].length; body = false; }
        else if ((m = /^\(\?(P?)<([A-Za-z_$][\w$]*)>/.exec(rest))) {
          groups++; names.push(m[2]); features.add(m[1] ? 'pythonNamed' : 'namedGroup');
          text = `capturing group ${groups}, named "${m[2]}"${m[1] ? ' (Python and Go syntax; JavaScript writes (?<name>...))' : ''}`; i += m[0].length;
        }
        else if (rest.startsWith('(?')) { text = 'a group with syntax this explainer does not know'; i += 2; }
        else { groups++; text = `capturing group ${groups}`; i += 1; }
        const item: ExplainItem = { src: '', text, depth, kind: 'group' };
        items.push(item);
        if (body) sequence(depth + 1);
        if (pattern[i] === ')') i++; else error ??= 'A group is opened with ( but never closed with ).';
        item.src = pattern.slice(start, i);
        atom(item);
        continue;
      }
      if (c === '\\') {
        const before = i;
        const e = escape(false);
        if (e.kind === 'literal' && !/^[*+?{]/.test(pattern.slice(i))) { lit += pattern[before + 1]; litSrc += e.src; continue; }
        flush();
        items.push(atom({ src: e.src, text: e.text, depth, kind: e.kind }));
        continue;
      }
      // A plain character. When a quantifier follows, it applies to this character alone.
      const cp = String.fromCodePoint(pattern.codePointAt(i)!);
      i += cp.length;
      const save = i;
      const braceLiteral = cp === '{' || cp === '}';
      if (!braceLiteral && quantifier()) { i = save; flush(); items.push(atom({ src: cp, text: `the character ${quote(cp)}`, depth, kind: 'literal' })); continue; }
      lit += cp; litSrc += cp;
    }
    flush();
  };

  while (i < pattern.length) {
    sequence(0);
    if (i < pattern.length && pattern[i] === ')') { error ??= 'There is a closing ) without an opening (.'; items.push({ src: ')', text: 'a closing bracket with no opening bracket', depth: 0, kind: 'error' }); i++; }
  }
  return { items, features, groups, names, error };
}

/** One sentence that reads the top level of the pattern aloud. */
export function summarizePattern(pattern: string, flags = ''): string {
  if (!pattern) return '';
  const { items } = explain(pattern, flags);
  const top = items.filter((x) => x.depth === 0).map((x) => (x.kind === 'group' ? x.text.replace(/^capturing group (\d+)(, named "[^"]*")?/, 'group $1').replace(/^a group that is not captured/, 'a group') : x.text));
  if (!top.length) return '';
  const s = top.join(', then ').replace(/, then or, then /g, '; or ');
  return `Matches ${s}.`;
}

export type Flavour = 'javascript' | 'pcre' | 'python' | 'go' | 'java' | 'dotnet';
export const FLAVOURS: { id: Flavour; name: string; engine: string }[] = [
  { id: 'javascript', name: 'JavaScript', engine: 'ECMAScript RegExp. This screen runs your pattern with this engine.' },
  { id: 'python', name: 'Python', engine: 'The standard re module.' },
  { id: 'go', name: 'Go', engine: 'The regexp package (RE2 syntax, guaranteed linear time).' },
  { id: 'java', name: 'Java', engine: 'java.util.regex.' },
  { id: 'pcre', name: 'PCRE (PHP)', engine: 'PCRE2, as used by PHP preg_*, nginx, grep -P and many editors.' },
  { id: 'dotnet', name: '.NET (C#)', engine: 'System.Text.RegularExpressions, as used by C#, F#, VB.NET and PowerShell.' },
];

/** General differences worth knowing, shown in the reference. */
export const FLAVOUR_NOTES: Record<Flavour, string[]> = {
  javascript: [
    'Flags are written after the closing slash: /pattern/gimsuvyd.',
    'Named groups are (?<name>...) and \\k<name>. In a replacement use $1, $<name> and $& for the whole match.',
    'Lookbehind of any length is supported in current browsers and Node.js.',
    'No atomic groups, possessive quantifiers, \\A, \\Z, comments or (?i) switches. Flag groups such as (?i:...) work only in the newest engines.',
    '\\d, \\w and \\b are ASCII only, even with the u flag. Use \\p{L} or \\p{N} with the u flag for other scripts.',
    'A pattern with nested repeats can take exponential time; there is no built-in time limit.',
  ],
  python: [
    'Named groups are (?P<name>...) and (?P=name). (?<name>...) is not accepted by the re module.',
    'In a replacement use \\1 or \\g<1>, \\g<name>, and \\g<0> for the whole match. A dollar sign is plain text.',
    'For text strings \\d, \\w, \\s and \\b follow Unicode unless re.ASCII is set.',
    '$ also matches just before a final line break. Use \\Z for the very end.',
    'Lookbehind must have a fixed length. \\p{...} is not supported by re (the third-party regex module has it).',
    'Possessive quantifiers and atomic groups need Python 3.11 or later.',
    're.match only matches at the start of the text; use re.search or re.finditer to look anywhere.',
  ],
  go: [
    'RE2 syntax: no lookahead, no lookbehind, no backreferences, no atomic groups, no possessive quantifiers.',
    'Matching time is always linear in the text length, so patterns cannot hang.',
    'Named groups are (?P<name>...); (?<name>...) is also accepted from Go 1.22.',
    'Flags go inside the pattern: (?i) ignore case, (?m) multiline, (?s) dot matches line breaks, (?U) lazy by default.',
    'In a replacement use ${1} and ${name}. $1x would be read as the group named "1x".',
    '\\d, \\w and \\b are ASCII only. \\pL and \\p{Greek} are supported. Code points are written \\x{1F600}.',
  ],
  java: [
    'In source code every backslash is doubled: "\\\\d+" is the pattern \\d+.',
    'Named groups are (?<name>...) with letters and digits only (no underscore). In a replacement use $1 and ${name}.',
    'Lookbehind must have a bounded length. Atomic groups and possessive quantifiers are supported.',
    '\\d, \\w and \\b are ASCII only unless Pattern.UNICODE_CHARACTER_CLASS is set.',
    'matches() must match the whole text; find() looks anywhere.',
    'Code points are written \\x{1F600} or \\uXXXX.',
  ],
  pcre: [
    'The pattern is wrapped in delimiters with modifiers after them: /pattern/imsu.',
    'The u modifier is needed for UTF-8 text and \\p{...}.',
    'Named groups are (?<name>...), (?P<name>...) or (?\'name\'...). Supports recursion, conditionals, \\K, atomic groups and possessive quantifiers.',
    'Lookbehind alternatives must each have a fixed length (bounded lengths from PCRE2 10.43).',
    'Code points are written \\x{1F600}; \\uXXXX is not accepted.',
    'In PHP replacements use $1 or ${1}; named groups cannot be used in a replacement string.',
    'There is a backtracking limit (pcre.backtrack_limit in PHP); when it is hit the function returns false or null.',
  ],
  dotnet: [
    'Write the pattern in a verbatim string, @"\\d+", so backslashes are not doubled; a double quote inside it is written "".',
    'Named groups are (?<name>...) or (?\'name\'...) and \\k<name>. In a replacement use $1, ${name} and $& or $0 for the whole match.',
    '\\d, \\w and \\b cover all Unicode digits and letters unless RegexOptions.ECMAScript is set. \\d matches Arabic-Indic and other digits, which matters when validating numbers.',
    'Lookbehind may be of any length, including * and +. Atomic groups (?>...) are supported; possessive quantifiers are not.',
    '$ also matches before a final \\n, and with RegexOptions.Multiline only \\n ends a line: a \\r from a Windows line ending stays in the match. Use \\r?$.',
    '\\p{L} categories and \\p{IsGreek} named blocks are supported; Unicode scripts and binary properties are not. There is no escape for a code point above U+FFFF.',
    'Backtracking can take exponential time. Pass a match timeout, or RegexOptions.NonBacktracking (.NET 7 and later, without lookarounds and backreferences).',
  ],
};

/** Problems this particular pattern would have in another flavour. */
export function flavourIssues(pattern: string, flags: string, flavour: Flavour): string[] {
  const { features: f, names } = explain(pattern, flags);
  const out: string[] = [];
  const add = (cond: unknown, text: string) => { if (cond) out.push(text); };
  switch (flavour) {
    case 'javascript':
      add(f.has('atomic'), 'Atomic groups (?>...) are not supported.');
      add(f.has('possessive'), 'Possessive quantifiers such as a++ are not supported.');
      add(f.has('pythonNamed'), 'Write named groups as (?<name>...) and \\k<name>, not (?P<name>...).');
      add(f.has('inlineFlags'), 'Flag switches such as (?i) are not supported; use the flags after the pattern.');
      add(f.has('comment'), 'Comments (?#...) are not supported.');
      add(f.has('anchorsAZ'), '\\A, \\Z, \\z and \\G are not supported; use ^ and $ without the m flag.');
      add(f.has('unicodeProp') && !/[uv]/.test(flags), '\\p{...} needs the u flag.');
      break;
    case 'python':
      add(f.has('namedGroup'), 'Named groups must be written (?P<name>...). The export does this for you.');
      add(f.has('namedBackref'), 'Named backreferences are written (?P=name). The export does this for you.');
      add(f.has('unicodeProp'), '\\p{...} is not supported by the re module. Install the regex module or list the characters.');
      add(f.has('lookbehind'), 'Lookbehind must match a fixed number of characters.');
      add(f.has('possessive') || f.has('atomic'), 'Possessive quantifiers and atomic groups need Python 3.11 or later.');
      add(f.has('digitClass') || f.has('wordClass'), '\\d, \\w and \\b also match non-ASCII digits and letters. Pass re.ASCII for the JavaScript behaviour.');
      add(f.has('dollar') && !flags.includes('m'), '$ also matches before a final line break. Use \\Z to match only at the very end.');
      add(flags.includes('y'), 'There is no sticky flag. Use pattern.match(text, pos) to match at an exact position.');
      break;
    case 'go':
      add(f.has('lookahead') || f.has('lookbehind'), 'Lookahead and lookbehind are not supported by RE2. The pattern will not compile.');
      add(f.has('backref'), 'Backreferences are not supported by RE2. The pattern will not compile.');
      add(f.has('atomic') || f.has('possessive'), 'Atomic groups and possessive quantifiers are not supported.');
      add(f.has('namedGroup'), 'Named groups are written (?P<name>...) for Go versions before 1.22. The export does this for you.');
      add(flags.includes('y'), 'There is no sticky flag.');
      add(f.has('anchorsAZ') && /\\Z/.test(pattern), '\\Z is not supported; use \\z.');
      break;
    case 'java':
      add(names.some((n) => /[_$]/.test(n)), 'Group names may contain only letters and digits. Rename groups that use an underscore.');
      add(f.has('lookbehind'), 'Lookbehind must have a bounded length (no * or + inside).');
      add(f.has('pythonNamed'), 'Write named groups as (?<name>...), not (?P<name>...).');
      add(flags.includes('y'), 'There is no sticky flag. Use \\G at the start of the pattern, or matcher.lookingAt().');
      add(f.has('classSetOps'), 'Class subtraction is written [a-z&&[^aeiou]].');
      break;
    case 'pcre':
      add(f.has('braceUnicode') || f.has('shortUnicode'), 'Code points are written \\x{...}. The export converts \\u escapes.');
      add(f.has('unicodeProp') || /[^\x00-\x7f]/.test(pattern), 'Add the u modifier so the pattern and text are read as UTF-8. The export does this.');
      add(f.has('lookbehind'), 'Each lookbehind alternative must have a fixed length (bounded from PCRE2 10.43).');
      add(flags.includes('y'), 'Sticky matching is the A modifier (anchored) together with an offset.');
      add(f.has('classSetOps'), 'Class set operations (-- and &&) are not supported.');
      break;
    case 'dotnet':
      add(f.has('pythonNamed'), 'Write named groups as (?<name>...) and \\k<name>, not (?P<name>...).');
      add(f.has('possessive'), 'Possessive quantifiers are not supported. Wrap the repeat in an atomic group: (?>a+).');
      add(f.has('digitClass') || f.has('wordClass'), '\\d, \\w and \\b also match non-ASCII digits and letters. Pass RegexOptions.ECMAScript for the JavaScript behaviour.');
      add(f.has('dollar') && !flags.includes('m'), '$ also matches before a final line break. Use \\z to match only at the very end.');
      add(f.has('braceUnicode'), 'Code points are written \\uXXXX; above U+FFFF write the surrogate pair. The export converts them.');
      add(/\\[pP]\{(?:Script|sc|Script_Extensions|scx)=/.test(pattern), 'Unicode script properties are not supported. \\p{IsGreek} is a block, not the script.');
      add(flags.includes('y'), 'There is no sticky flag. Start the pattern with \\G and call Match(text, position).');
      add(f.has('classSetOps'), 'Class subtraction is written [a-z-[aeiou]]; there is no intersection.');
      break;
    default: break;
  }
  return out;
}

const unslash = (p: string) => p.replace(/\\\//g, '/');
/** Replace every match of `re` in the pattern, leaving escaped backslash pairs alone. */
function convert(pattern: string, table: [RegExp, (m: string[]) => string][]): string {
  let out = '';
  for (let i = 0; i < pattern.length;) {
    if (pattern[i] === '\\' && pattern[i + 1] === '\\') { out += '\\\\'; i += 2; continue; }
    let hit = false;
    for (const [re, fn] of table) {
      const m = re.exec(pattern.slice(i));
      if (m && m.index === 0) { out += fn(m); i += m[0].length; hit = true; break; }
    }
    if (!hit) { out += pattern[i]; i++; }
  }
  return out;
}
/** Rewrite a JavaScript replacement string ($1, $<name>, $&, $$) for another language. */
function convertReplacement(r: string, map: { group: (n: string) => string; named: (n: string) => string; whole: string; dollar: string; escape?: (s: string) => string }): string {
  let out = '';
  for (let i = 0; i < r.length;) {
    const rest = r.slice(i);
    let m: RegExpExecArray | null;
    if (rest.startsWith('$$')) { out += map.dollar; i += 2; }
    else if (rest.startsWith('$&')) { out += map.whole; i += 2; }
    else if ((m = /^\$<([^>]+)>/.exec(rest))) { out += map.named(m[1]); i += m[0].length; }
    else if ((m = /^\$(\d{1,2})/.exec(rest))) { out += map.group(m[1]); i += m[0].length; }
    else { out += map.escape ? map.escape(r[i]) : r[i]; i++; }
  }
  return out;
}
const dq = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;

/** The pattern rewritten in each flavour's own syntax, without any surrounding code. */
export function translatePattern(pattern: string, flavour: Flavour): string {
  const p = unslash(pattern);
  const hex = (h: string) => h.toUpperCase();
  switch (flavour) {
    case 'javascript': return pattern;
    case 'python': return convert(p, [
      [/^\(\?<(?![=!])([^>]+)>/, (m) => `(?P<${m[1]}>`], [/^\\k<([^>]+)>/, (m) => `(?P=${m[1]})`],
      [/^\\u\{([0-9a-fA-F]+)\}/, (m) => (m[1].length <= 4 ? `\\u${m[1].padStart(4, '0')}` : `\\U${m[1].padStart(8, '0')}`)],
    ]);
    case 'go': return convert(p, [
      [/^\(\?<(?![=!])([^>]+)>/, (m) => `(?P<${m[1]}>`],
      [/^\\u\{([0-9a-fA-F]+)\}/, (m) => `\\x{${hex(m[1])}}`], [/^\\u([0-9a-fA-F]{4})/, (m) => `\\x{${hex(m[1])}}`],
    ]);
    case 'java': return convert(p, [[/^\\u\{([0-9a-fA-F]+)\}/, (m) => `\\x{${hex(m[1])}}`]]);
    case 'pcre': return convert(p, [[/^\\u\{([0-9a-fA-F]+)\}/, (m) => `\\x{${hex(m[1])}}`], [/^\\u([0-9a-fA-F]{4})/, (m) => `\\x{${hex(m[1])}}`]]);
    case 'dotnet': return convert(p, [[/^\\u\{([0-9a-fA-F]+)\}/, (m) => {
      const cp = parseInt(m[1], 16), u4 = (n: number) => `\\u${n.toString(16).toUpperCase().padStart(4, '0')}`;
      // .NET strings are UTF-16: a code point above U+FFFF is its two surrogate halves, grouped so a quantifier applies to both.
      return cp <= 0xffff ? u4(cp) : `(?:${u4(0xd800 + ((cp - 0x10000) >> 10))}${u4(0xdc00 + ((cp - 0x10000) & 0x3ff))})`;
    }]]);
    default: return p;
  }
}

/** A short, runnable snippet that finds matches (and replaces, when a replacement is given) in the chosen language. */
export function exportCode(flavour: Flavour, pattern: string, flags: string, replacement?: string | null): string {
  const g = flags.includes('g'), i = flags.includes('i'), m = flags.includes('m'), s = flags.includes('s'), u = flags.includes('u') || flags.includes('v');
  const has = typeof replacement === 'string';
  const issues = flavourIssues(pattern, flags, flavour);
  const p = translatePattern(pattern, flavour);
  const note = (c: string) => issues.map((x) => `${c} Note: ${x}`).join('\n') + (issues.length ? '\n' : '');
  switch (flavour) {
    case 'javascript': {
      const lit = `/${pattern.replace(/\\.|\[(?:\\.|[^\]\\])*\]|\//g, (x) => (x === '/' ? '\\/' : x)) || '(?:)'}/${flags}`;
      return `${note('//')}const re = ${lit};
const text = 'your text here';

${g ? `for (const match of text.matchAll(re)) {
  console.log(match[0], 'at', match.index, match.slice(1), match.groups);
}` : `const match = re.exec(text);
if (match) console.log(match[0], 'at', match.index, match.slice(1), match.groups);`}

const isMatch = ${g || flags.includes('y') ? `${lit.slice(0, lit.lastIndexOf('/') + 1)}${flags.replace(/[gy]/g, '')}` : 're'}.test(text);${has ? `
const result = text.replace(re, ${JSON.stringify(replacement)});` : ''}
`;
    }
    case 'python': {
      const raw = !p.includes('"') ? `r"${p}"` : !p.includes("'") ? `r'${p}'` : `r"""${p}"""`;
      const fl = [i && 're.IGNORECASE', m && 're.MULTILINE', s && 're.DOTALL'].filter(Boolean).join(' | ');
      const rep = has ? convertReplacement(replacement!, { group: (n) => `\\g<${n}>`, named: (n) => `\\g<${n}>`, whole: '\\g<0>', dollar: '$', escape: (c) => (c === '\\' ? '\\\\' : c) }) : '';
      return `${note('#')}import re

pattern = re.compile(${raw}${fl ? `, ${fl}` : ''})
text = "your text here"

${g ? `for match in pattern.finditer(text):
    print(match.group(0), "at", match.start(), match.groups(), match.groupdict())` : `match = pattern.search(text)
if match:
    print(match.group(0), "at", match.start(), match.groups(), match.groupdict())`}

is_match = pattern.search(text) is not None${has ? `
result = pattern.sub(${dq(rep)}, text${g ? '' : ', count=1'})` : ''}
`;
    }
    case 'go': {
      const inline = `${i ? 'i' : ''}${m ? 'm' : ''}${s ? 's' : ''}`;
      const full = `${inline ? `(?${inline})` : ''}${p}`;
      const lit = full.includes('`') ? dq(full) : `\`${full}\``;
      const rep = has ? convertReplacement(replacement!, { group: (n) => `\${${n}}`, named: (n) => `\${${n}}`, whole: '${0}', dollar: '$$' }) : '';
      return `${note('//')}package main

import (
	"fmt"
	"regexp"
)

func main() {
	re := regexp.MustCompile(${lit})
	text := "your text here"

${g ? `	for _, m := range re.FindAllStringSubmatchIndex(text, -1) {
		fmt.Println(text[m[0]:m[1]], "at", m[0])
	}
	fmt.Println(re.FindAllStringSubmatch(text, -1))` : `	if m := re.FindStringSubmatch(text); m != nil {
		fmt.Println(m[0], m[1:], re.FindStringIndex(text))
	}`}

	fmt.Println(re.MatchString(text))${has ? (g ? `
	fmt.Println(re.ReplaceAllString(text, ${dq(rep)}))` : `
	// Go has no replace-first function: replace the first match by hand.
	if loc := re.FindStringSubmatchIndex(text); loc != nil {
		out := re.ExpandString(nil, ${dq(rep)}, text, loc)
		fmt.Println(text[:loc[0]] + string(out) + text[loc[1]:])
	}`) : ''}
}
`;
    }
    case 'java': {
      const fl = [i && 'Pattern.CASE_INSENSITIVE', i && u && 'Pattern.UNICODE_CASE', m && 'Pattern.MULTILINE', s && 'Pattern.DOTALL'].filter(Boolean).join(' | ');
      const rep = has ? convertReplacement(replacement!, { group: (n) => `$${n}`, named: (n) => `\${${n}}`, whole: '$0', dollar: '\\$', escape: (c) => (c === '\\' ? '\\\\' : c) }) : '';
      return `${note('//')}import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class RegexExample {
    public static void main(String[] args) {
        Pattern pattern = Pattern.compile(${dq(p)}${fl ? `, ${fl}` : ''});
        String text = "your text here";
        Matcher matcher = pattern.matcher(text);

        ${g ? 'while' : 'if'} (matcher.find()) {
            System.out.println(matcher.group() + " at " + matcher.start());
            for (int i = 1; i <= matcher.groupCount(); i++) {
                System.out.println("  group " + i + ": " + matcher.group(i));
            }
        }

        boolean isMatch = pattern.matcher(text).find();${has ? `
        String result = pattern.matcher(text).${g ? 'replaceAll' : 'replaceFirst'}(${dq(rep)});` : ''}
    }
}
`;
    }
    case 'pcre': {
      const needU = u || /\\p\{|\\P\{|\\x\{|[^\x00-\x7f]/.test(p);
      // Escape the delimiter where it is not already escaped, then make the result safe inside a single-quoted PHP string.
      const delimited = convert(p, [[/^\\[\s\S]/, (x) => x[0]], [/^\//, () => '\\/']]);
      const php = `'/${delimited.replace(/\\\\/g, '\\\\\\\\').replace(/'/g, "\\'")}/${i ? 'i' : ''}${m ? 'm' : ''}${s ? 's' : ''}${needU ? 'u' : ''}'`;
      const named = has && /\$<[^>]+>/.test(replacement!);
      const rep = has ? convertReplacement(replacement!, { group: (n) => `\${${n}}`, named: (n) => `\${${n}}`, whole: '$0', dollar: '\\$' }) : '';
      return `<?php
${note('//')}$re = ${php};
$text = 'your text here';

${g ? `preg_match_all($re, $text, $matches, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
foreach ($matches as $match) {
    echo $match[0][0], ' at ', $match[0][1], PHP_EOL;
}` : `if (preg_match($re, $text, $match, PREG_OFFSET_CAPTURE)) {
    echo $match[0][0], ' at ', $match[0][1], PHP_EOL;
}`}

$isMatch = preg_match($re, $text) === 1;${has ? `${named ? '\n// PHP cannot use group names in a replacement string: replace ${name} with the group number, or use preg_replace_callback.' : ''}
$result = preg_replace($re, '${rep.replace(/\\(?!\$)/g, '\\\\').replace(/'/g, "\\'")}', $text${g ? '' : ', 1'});` : ''}
`;
    }
    case 'dotnet': {
      const fl = [i && 'RegexOptions.IgnoreCase', m && 'RegexOptions.Multiline', s && 'RegexOptions.Singleline'].filter(Boolean).join(' | ') || 'RegexOptions.None';
      const verbatim = `@"${p.replace(/"/g, '""')}"`;
      const rep = has ? convertReplacement(replacement!, { group: (n) => `\${${n}}`, named: (n) => `\${${n}}`, whole: '$0', dollar: '$$' }) : '';
      return `${note('//')}using System;
using System.Text.RegularExpressions;

class RegexExample
{
    static void Main()
    {
        // The timeout stops a pattern that backtracks without end.
        var regex = new Regex(${verbatim}, ${fl}, TimeSpan.FromSeconds(2));
        var text = "your text here";

${g ? `        foreach (Match match in regex.Matches(text))
        {
            Console.WriteLine($"{match.Value} at {match.Index}");
            foreach (Group group in match.Groups) Console.WriteLine($"  {group.Name}: {group.Value}");
        }` : `        var match = regex.Match(text);
        if (match.Success)
        {
            Console.WriteLine($"{match.Value} at {match.Index}");
            foreach (Group group in match.Groups) Console.WriteLine($"  {group.Name}: {group.Value}");
        }`}

        bool isMatch = regex.IsMatch(text);${has ? `
        string result = regex.Replace(text, ${dq(rep)}${g ? '' : ', 1'});` : ''}
    }
}
`;
    }
    default: return '';
  }
}

export interface RefEntry { token: string; text: string }
export const QUICK_REFERENCE: { group: string; entries: RefEntry[] }[] = [
  { group: 'Characters', entries: [
    { token: '.', text: 'Any character except a line break (any at all with the s flag)' }, { token: '\\d', text: 'A digit, 0 to 9' }, { token: '\\D', text: 'Not a digit' },
    { token: '\\w', text: 'A letter, digit or underscore' }, { token: '\\W', text: 'Not a word character' }, { token: '\\s', text: 'Whitespace: space, tab, line break' },
    { token: '\\S', text: 'Not whitespace' }, { token: '\\t', text: 'Tab' }, { token: '\\n', text: 'Line feed' }, { token: '\\r', text: 'Carriage return' },
    { token: '\\.', text: 'A literal dot; a backslash makes any special character plain' }, { token: '\\x41', text: 'Character by hex code' },
    { token: '\\u00E9', text: 'Character by Unicode code unit' }, { token: '\\u{1F600}', text: 'Character by code point (u flag)' },
    { token: '\\p{L}', text: 'Any letter in any script (u flag). Also \\p{Lu}, \\p{N}, \\p{P}, \\p{Script=Greek}, \\p{Emoji}' }, { token: '\\P{L}', text: 'Anything that is not a letter (u flag)' },
  ] },
  { group: 'Sets', entries: [
    { token: '[abc]', text: 'One of a, b or c' }, { token: '[^abc]', text: 'Any character except a, b or c' }, { token: '[a-z]', text: 'One character in the range a to z' },
    { token: '[A-Za-z0-9_]', text: 'Ranges and single characters can be mixed' }, { token: '[\\s\\d]', text: 'Classes can be used inside a set' },
    { token: '[.+*?]', text: 'Most special characters are plain inside a set' }, { token: '[\\]\\\\^-]', text: 'Escape ] \\ ^ and - inside a set' },
    { token: '[\\p{L}--[a-z]]', text: 'Set subtraction (v flag); && is intersection' },
  ] },
  { group: 'Anchors and boundaries', entries: [
    { token: '^', text: 'Start of the text, or of each line with the m flag' }, { token: '$', text: 'End of the text, or of each line with the m flag' },
    { token: '\\b', text: 'Word boundary: between a word character and a non-word character' }, { token: '\\B', text: 'Not at a word boundary' },
  ] },
  { group: 'Quantifiers', entries: [
    { token: 'a*', text: 'Zero or more' }, { token: 'a+', text: 'One or more' }, { token: 'a?', text: 'Zero or one (optional)' },
    { token: 'a{3}', text: 'Exactly 3' }, { token: 'a{2,}', text: '2 or more' }, { token: 'a{2,5}', text: 'Between 2 and 5' },
    { token: 'a*?', text: 'Lazy: as few as possible. Works on every quantifier: +? ?? {2,5}?' },
  ] },
  { group: 'Groups and alternatives', entries: [
    { token: '(abc)', text: 'Capturing group, numbered from 1 by its opening bracket' }, { token: '(?:abc)', text: 'Group without capturing' },
    { token: '(?<name>abc)', text: 'Named capturing group' }, { token: 'a|b', text: 'Either a or b; put it in a group to limit its reach' },
    { token: '\\1', text: 'The same text group 1 matched' }, { token: '\\k<name>', text: 'The same text the named group matched' },
  ] },
  { group: 'Lookaround', entries: [
    { token: 'a(?=b)', text: 'a only if followed by b' }, { token: 'a(?!b)', text: 'a only if not followed by b' },
    { token: '(?<=b)a', text: 'a only if preceded by b' }, { token: '(?<!b)a', text: 'a only if not preceded by b' },
  ] },
  { group: 'Flags', entries: [
    { token: 'g', text: 'Global: find every match' }, { token: 'i', text: 'Ignore case' }, { token: 'm', text: 'Multiline: ^ and $ work on every line' },
    { token: 's', text: 'Dot all: . also matches line breaks' }, { token: 'u', text: 'Unicode: \\p{...}, \\u{...} and whole code points' },
    { token: 'v', text: 'Unicode sets: everything in u plus set subtraction, intersection and string properties' },
    { token: 'y', text: 'Sticky: each match must start exactly where the previous one ended' }, { token: 'd', text: 'Indices: also record where each group starts and ends' },
  ] },
  { group: 'Replacement', entries: [
    { token: '$1', text: 'Text of group 1 (up to $99)' }, { token: '$<name>', text: 'Text of a named group' }, { token: '$&', text: 'The whole match' },
    { token: '$`', text: 'Everything before the match' }, { token: "$'", text: 'Everything after the match' }, { token: '$$', text: 'A dollar sign' },
  ] },
];

export interface TestCase { text: string; expect: 'match' | 'none' }
export interface TestOutcome { matched: boolean; pass: boolean }
/** Unit-test style check: each text either should or should not match. `full` requires the whole text to match. */
export function runCases(pattern: string, flags: string, cases: TestCase[], full = false): { outcomes: TestOutcome[]; passed: number; error?: string } {
  if (!pattern) return { outcomes: cases.map(() => ({ matched: false, pass: false })), passed: 0 };
  let re: RegExp;
  try { re = full ? new RegExp(`^(?:${pattern})$`, flags.replace(/[gym]/g, '')) : new RegExp(pattern, flags.replace(/[gy]/g, '')); }
  catch (e) { return { outcomes: cases.map(() => ({ matched: false, pass: false })), passed: 0, error: (e as Error).message }; }
  const outcomes = cases.map((c) => { const matched = re.test(c.text); return { matched, pass: matched === (c.expect === 'match') }; });
  return { outcomes, passed: outcomes.filter((o) => o.pass).length };
}
