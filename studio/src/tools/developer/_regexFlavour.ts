/**
 * Construct-by-construct portability of a JavaScript regular expression. The pattern is scanned once; each
 * construct that does not exist, is written differently, or matches differently in PCRE2, Python (re), Go (RE2),
 * Java (java.util.regex) or .NET is reported with its position and what to do about it. Nothing is executed in
 * those engines: these are documented differences, not test results.
 */
export type Engine = 'pcre' | 'python' | 'go' | 'java' | 'dotnet';
export const ENGINES: { id: Engine; name: string }[] = [
  { id: 'pcre', name: 'PCRE2' }, { id: 'python', name: 'Python' }, { id: 'go', name: 'Go (RE2)' }, { id: 'java', name: 'Java' }, { id: 'dotnet', name: '.NET' },
];
/** error: will not compile or cannot be expressed. differs: compiles but can match differently, or needs a recent version. info: a small difference worth knowing. */
export type Level = 'error' | 'differs' | 'info';
export interface Finding { engine: Engine; level: Level; /** The construct as written in the pattern. */ src: string; /** What kind of construct it is, in plain words. */ construct: string; note: string; /** 0-based offsets of each occurrence in the pattern. */ positions: number[] }

type Verdicts = Partial<Record<Engine, [Level, string]>>;
const GC_SHORT = /^(L[ultmoC&]?|M[nce]?|N[dlo]?|P[cdseifo]?|S[mcko]?|Z[slp]?|C[cfson]?)$/;
const GC_LONG = /^(Letter|Cased_Letter|Uppercase_Letter|Lowercase_Letter|Titlecase_Letter|Modifier_Letter|Other_Letter|Mark|Nonspacing_Mark|Spacing_Mark|Enclosing_Mark|Number|Decimal_Number|Letter_Number|Other_Number|Punctuation|Connector_Punctuation|Dash_Punctuation|Open_Punctuation|Close_Punctuation|Initial_Punctuation|Final_Punctuation|Other_Punctuation|Symbol|Math_Symbol|Currency_Symbol|Modifier_Symbol|Other_Symbol|Separator|Space_Separator|Line_Separator|Paragraph_Separator|Other|Control|Format|Surrogate|Private_Use|Unassigned|punct|digit)$/;

/** The text of a group starting at `open` (the index of its "("), up to its matching ")". */
function groupBody(p: string, open: number): string {
  let depth = 0, inClass = false;
  for (let i = open; i < p.length; i++) {
    const c = p[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') inClass = true;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return p.slice(open, i + 1);
  }
  return p.slice(open);
}
/** How the width of a lookbehind body varies: fixed, alternatives, bounded or unbounded. */
export function lookbehindWidth(body: string): 'fixed' | 'alternatives' | 'bounded' | 'unbounded' {
  let inClass = false, alts = false, bounded = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c === '*' || c === '+') return 'unbounded';
    if (c === '|') alts = true;
    if (c === '?' && body[i - 1] !== '(') bounded = true;
    if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(body.slice(i));
      if (m) { if (m[2] !== undefined && m[3] === '') return 'unbounded'; if (m[2] !== undefined && m[3] !== m[1]) bounded = true; i += m[0].length - 1; }
    }
  }
  return bounded ? 'bounded' : alts ? 'alternatives' : 'fixed';
}

function propertyVerdicts(name: string): { construct: string; v: Verdicts } {
  const eq = /^([A-Za-z_]+)=(.+)$/.exec(name);
  const key = eq ? eq[1] : '', value = eq ? eq[2] : name;
  if (/^(Script|sc)$/.test(key)) return { construct: 'Unicode script property', v: {
    python: ['error', `The re module has no \\p{...}. Use the third-party regex module, or list the character ranges.`],
    go: ['error', `Go writes a script as \\p{${value}}, without "Script=".`],
    dotnet: ['error', `.NET has no script properties. \\p{Is${value}} is the named Unicode block, a fixed range of code points, which is not the same set as the script.`],
    pcre: ['differs', `The "Script=" form needs PCRE2 10.40 or later. \\p{${value}} works in every version.`],
  } };
  if (/^(Script_Extensions|scx)$/.test(key)) return { construct: 'Unicode script extensions property', v: {
    python: ['error', 'The re module has no \\p{...}.'], go: ['error', `Go has no Script_Extensions. \\p{${value}} is the plain script, which leaves out shared characters.`],
    java: ['error', `Java has no Script_Extensions. \\p{script=${value}} is the plain script, which leaves out shared characters.`], dotnet: ['error', '.NET has no script properties.'],
    pcre: ['differs', 'Needs PCRE2 10.40 or later.'],
  } };
  const gc = /^(General_Category|gc)$/.test(key);
  if (gc || GC_SHORT.test(value) || GC_LONG.test(value)) {
    const long = gc || !GC_SHORT.test(value);
    const short = 'Write the short category name, for example \\p{L} or \\p{Lu}.';
    return { construct: 'Unicode general category', v: {
      python: ['error', 'The re module has no \\p{...}. Use the third-party regex module, or a class such as [^\\W\\d_] for letters.'],
      ...(long ? { go: ['differs', short] as [Level, string], java: ['differs', short] as [Level, string], dotnet: ['error', short] as [Level, string], pcre: ['differs', short] as [Level, string] } : {}),
    } };
  }
  if (value === 'Any') return { construct: 'Unicode property', v: { python: ['error', 'The re module has no \\p{...}. Use (?s:.) for any character.'], go: ['error', 'Go has no \\p{Any}. Use (?s:.).'], dotnet: ['error', '.NET has no \\p{Any}. Use [\\s\\S].'], java: ['error', 'Java has no \\p{Any}. Use (?s:.).'] } };
  return { construct: 'Unicode binary property', v: {
    python: ['error', 'The re module has no \\p{...}. Use the third-party regex module.'],
    go: ['error', 'Go supports only general categories and scripts in \\p{...}, not binary properties such as this one.'],
    java: ['differs', `Java writes binary properties with an "Is" prefix: \\p{Is${value}}. It has a fixed list (Alphabetic, Ideographic, Letter, Lowercase, Uppercase, Titlecase, Punctuation, Control, White_Space, Digit, Hex_Digit, Join_Control, Noncharacter_Code_Point, Assigned; Emoji and its relatives from Java 21).`],
    dotnet: ['error', '.NET supports only general categories and named blocks in \\p{...}, not binary properties.'],
    pcre: ['differs', 'Binary properties need PCRE2 10.40 or later.'],
  } };
}

/** Every construct in the pattern that is not the same in all five engines. */
export function scanFlavours(pattern: string, flags = ''): Finding[] {
  const found = new Map<string, Finding>();
  const emit = (at: number, src: string, construct: string, v: Verdicts) => {
    for (const { id } of ENGINES) {
      const hit = v[id];
      if (!hit) continue;
      const key = `${id}\u0000${src}\u0000${hit[1]}`;
      const f = found.get(key);
      if (f) f.positions.push(at); else found.set(key, { engine: id, level: hit[0], src, construct, note: hit[1], positions: [at] });
    }
  };
  const all = (level: Level, note: string): Verdicts => ({ pcre: [level, note], python: [level, note], go: [level, note], java: [level, note], dotnet: [level, note] });
  const multiline = flags.includes('m'), dotAll = flags.includes('s'), sets = flags.includes('v');
  const p = pattern;

  /** An escape at index i (the backslash). Returns how many characters it spans. */
  const escape = (i: number, inClass: boolean): number => {
    const rest = p.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^\\[pP]\{([^}]*)\}/.exec(rest))) { const r = propertyVerdicts(m[1].replace(/^\^/, '')); emit(i, m[0], r.construct, r.v); return m[0].length; }
    if ((m = /^\\u\{([0-9a-fA-F]+)\}/.exec(rest))) {
      const hex = m[1].toUpperCase(), cp = parseInt(hex, 16);
      emit(i, m[0], 'code point escape', {
        pcre: ['error', `PCRE writes this \\x{${hex}}.`], go: ['error', `Go writes this \\x{${hex}}.`], java: ['error', `Java writes this \\x{${hex}}.`],
        python: ['error', `Python writes this ${cp <= 0xffff ? `\\u${hex.padStart(4, '0')}` : `\\U${hex.padStart(8, '0')}`}.`],
        dotnet: ['error', cp <= 0xffff ? `.NET writes this \\u${hex.padStart(4, '0')}.` : '.NET has no escape for a code point above U+FFFF. Write the two surrogate halves as \\uD83D\\uDE00-style pairs, or put the character itself in the pattern.'],
      });
      return m[0].length;
    }
    if ((m = /^\\u([0-9a-fA-F]{4})/.exec(rest))) { emit(i, m[0], 'code unit escape', { pcre: ['error', `PCRE has no \\u. Write \\x{${m[1].toUpperCase()}}.`], go: ['error', `Go has no \\u. Write \\x{${m[1].toUpperCase()}}.`] }); return m[0].length; }
    if ((m = /^\\c[A-Za-z]/.exec(rest))) { const hex = (m[0].toUpperCase().charCodeAt(2) ^ 64).toString(16).padStart(2, '0'); emit(i, m[0], 'control character escape', { python: ['error', `Python has no \\cX. Write \\x${hex}.`], go: ['error', `Go has no \\cX. Write \\x${hex}.`] }); return m[0].length; }
    if (!inClass && (m = /^\\k<([^>]*)>/.exec(rest))) {
      emit(i, m[0], 'named backreference', { go: ['error', 'RE2 has no backreferences. The pattern will not compile; restructure it or check the repeat in code.'], python: ['error', `Python writes this (?P=${m[1]}).`] });
      return m[0].length;
    }
    if (!inClass && (m = /^\\[1-9]\d*/.exec(rest))) { emit(i, m[0], 'backreference', { go: ['error', 'RE2 has no backreferences. The pattern will not compile; restructure it or check the repeat in code.'] }); return m[0].length; }
    const c = rest[1];
    if (c === 'd' || c === 'D' || c === 'w' || c === 'W') emit(i, `\\${c}`, c.toLowerCase() === 'd' ? 'digit class' : 'word character class', {
      python: ['differs', `On text (str) this also covers non-ASCII ${c.toLowerCase() === 'd' ? 'digits such as Arabic-Indic ٣' : 'letters and digits such as é and ß'}. Pass re.ASCII for the JavaScript meaning.`],
      dotnet: ['differs', `This also covers non-ASCII ${c.toLowerCase() === 'd' ? 'digits' : 'letters and digits'}. Pass RegexOptions.ECMAScript, or write ${c.toLowerCase() === 'd' ? '[0-9]' : '[A-Za-z0-9_]'}, for the JavaScript meaning.`],
    });
    else if (c === 's' || c === 'S') emit(i, `\\${c}`, 'whitespace class', {
      go: ['differs', 'Only tab, line feed, form feed, carriage return and space. JavaScript also includes vertical tab, no-break space, U+FEFF and the other Unicode spaces.'],
      java: ['differs', 'ASCII whitespace only unless UNICODE_CHARACTER_CLASS is set. JavaScript also includes no-break space, U+FEFF and the other Unicode spaces.'],
      pcre: ['differs', 'ASCII whitespace only unless the pattern is compiled with UCP (in PHP, the u modifier does not turn it on; add (*UCP) at the start). JavaScript also includes no-break space, U+FEFF and the other Unicode spaces.'],
      python: ['info', 'Unicode whitespace as in JavaScript, except that U+FEFF is not included and the separators U+001C to U+001F are.'],
      dotnet: ['info', 'Unicode whitespace as in JavaScript, except that U+FEFF is not included.'],
    });
    else if ((c === 'b' || c === 'B') && !inClass) emit(i, `\\${c}`, 'word boundary', {
      python: ['differs', 'Word characters include non-ASCII letters on text (str), so a boundary inside "café" differs. Pass re.ASCII for the JavaScript meaning.'],
      dotnet: ['differs', 'Word characters include non-ASCII letters. Pass RegexOptions.ECMAScript for the JavaScript meaning.'],
    });
    else if (c === 'v') emit(i, '\\v', 'vertical tab escape', {
      java: ['differs', 'In Java \\v is any vertical whitespace (line feed, vertical tab, form feed, carriage return, U+0085, U+2028, U+2029). Write \\x0B for the vertical tab alone.'],
      pcre: ['differs', 'In PCRE \\v is any vertical whitespace (line feed, vertical tab, form feed, carriage return, U+0085, U+2028, U+2029). Write \\x0B for the vertical tab alone.'],
    });
    else if (c === 'q' && sets && rest[2] === '{') { const end = rest.indexOf('}'); emit(i, rest.slice(0, end < 0 ? rest.length : end + 1), 'string alternative in a class', all('error', 'Strings inside a character class exist only in JavaScript (v flag). Write an alternation outside the class.')); return end < 0 ? rest.length : end + 1; }
    return Math.min(2, rest.length);
  };

  let lastQuantifier = false, atom = false;
  for (let i = 0; i < p.length;) {
    const c = p[i], rest = p.slice(i);
    let m: RegExpExecArray | null;
    if (c === '\\') { i += escape(i, false); lastQuantifier = false; atom = true; continue; }
    if (c === '[') {
      const start = i;
      const neg = p[i + 1] === '^';
      let j = i + (neg ? 2 : 1), depth = 1;
      if (p[j] === ']') { emit(start, p.slice(start, j + 1), neg ? 'class matching any character' : 'empty class', all('error', neg ? 'Only JavaScript reads [^] as "any character". Elsewhere the class is unterminated. Write [\\s\\S].' : 'Only JavaScript reads [] as "never matches". Elsewhere the class is unterminated. Write (?!) or remove it.')); i = j + 1; lastQuantifier = false; atom = true; continue; }
      for (; j < p.length && depth > 0;) {
        const d = p[j];
        if (d === '\\') { j += escape(j, true); continue; }
        if (d === ']') { depth--; j++; continue; }
        if (d === '[') {
          if (sets) { depth++; emit(j, '[', 'nested class', { pcre: ['error', 'Nested classes need the JavaScript v flag. PCRE has none; rewrite the class.'], python: ['error', 'Nested classes need the JavaScript v flag. Python has none; rewrite the class.'], go: ['error', 'Nested classes need the JavaScript v flag. Go has none; rewrite the class.'], dotnet: ['error', '.NET has no nested classes except subtraction, written [a-z-[aeiou]].'] }); }
          else {
            const posix = /^\[:\^?[a-z]+:\]/.exec(p.slice(j));
            emit(j, posix ? posix[0] : '[', 'literal [ inside a class', {
              java: ['differs', 'Java starts a nested class at an unescaped [ inside a class. Write \\[ for a literal bracket.'],
              ...(posix ? { pcre: ['differs', `PCRE reads ${posix[0]} inside a class as a POSIX class, not as these characters. Escape the bracket.`] as [Level, string] } : {}),
              python: ['info', 'Python accepts it but warns ("possible nested set"). Write \\[.'],
              dotnet: p[j - 1] === '-' ? ['differs', '.NET reads -[ inside a class as class subtraction. Write \\[.'] : undefined,
            } as Verdicts);
          }
          j++; continue;
        }
        if (d === '&' && p[j + 1] === '&') {
          emit(j, '&&', sets ? 'class intersection' : 'two ampersands in a class', sets
            ? { pcre: ['error', 'PCRE has no class intersection. Use a lookahead: (?=[a-z])[^aeiou].'], python: ['error', 'Python has no class intersection. Use a lookahead: (?=[a-z])[^aeiou].'], go: ['error', 'Go has no class intersection and no lookahead; list the characters.'], dotnet: ['error', '.NET has no intersection. Use subtraction, [a-z-[aeiou]], or a lookahead.'] }
            : { java: ['differs', 'Java reads && inside a class as intersection. Write a single & or escape one of them.'] });
          j += 2; continue;
        }
        if (sets && d === '-' && p[j + 1] === '-') {
          emit(j, '--', 'class subtraction', { pcre: ['error', 'PCRE has no class subtraction. Use a lookahead: (?![aeiou])[a-z].'], python: ['error', 'Python has no class subtraction. Use a lookahead: (?![aeiou])[a-z].'], go: ['error', 'Go has no class subtraction and no lookahead; list the characters.'], java: ['error', 'Java writes subtraction as intersection with a negated class: [a-z&&[^aeiou]].'], dotnet: ['error', '.NET writes subtraction as [a-z-[aeiou]].'] });
          j += 2; continue;
        }
        j++;
      }
      i = j; lastQuantifier = false; atom = true; continue;
    }
    if (c === '(') {
      if ((m = /^\(\?<?[=!]/.exec(rest))) {
        const behind = m[0].length === 4;
        if (!behind) emit(i, m[0], m[0] === '(?=' ? 'lookahead' : 'negative lookahead', { go: ['error', 'RE2 has no lookahead. The pattern will not compile; match more and check the rest in code.'] });
        else {
          const width = lookbehindWidth(groupBody(p, i).slice(4, -1));
          const v: Verdicts = { go: ['error', 'RE2 has no lookbehind. The pattern will not compile; capture the text before it in a group instead.'] };
          if (width === 'alternatives') v.python = ['differs', 'Every alternative inside a Python lookbehind must match the same number of characters, or the pattern is refused ("look-behind requires fixed-width pattern").'];
          if (width === 'bounded') { v.python = ['error', 'Python lookbehind must match a fixed number of characters ("look-behind requires fixed-width pattern").']; v.pcre = ['differs', 'A lookbehind whose length varies needs PCRE2 10.43 or later; earlier versions refuse it.']; }
          if (width === 'unbounded') {
            v.python = ['error', 'Python lookbehind must match a fixed number of characters; * and + are refused.'];
            v.pcre = ['error', 'PCRE lookbehind must have a known maximum length (and a fixed length before 10.43); * and + are refused.'];
            v.java = ['error', 'Java lookbehind needs an obvious maximum length; * and + are refused. Use a bounded repeat such as {0,100}.'];
          }
          emit(i, m[0], m[0] === '(?<=' ? 'lookbehind' : 'negative lookbehind', v);
        }
        i += m[0].length; lastQuantifier = false; atom = false; continue;
      }
      if ((m = /^\(\?<([^>]*)>/.exec(rest))) {
        const name = m[1];
        emit(i, m[0], 'named group', {
          python: ['error', `Python writes named groups (?P<${name}>...).`],
          go: ['differs', `Accepted from Go 1.22. Earlier versions need (?P<${name}>...).`],
          java: /^[A-Za-z][A-Za-z0-9]*$/.test(name) ? undefined : ['error', 'Java group names may contain only ASCII letters and digits and must start with a letter.'],
          dotnet: /\$/.test(name) ? ['error', '.NET group names cannot contain $.'] : undefined,
          pcre: name.length > 32 ? ['differs', 'Group names longer than 32 characters need PCRE2 10.44 or later.'] : /\$/.test(name) ? ['error', 'PCRE group names may contain only letters, digits and underscore.'] : undefined,
        } as Verdicts);
        i += m[0].length; lastQuantifier = false; atom = false; continue;
      }
      if ((m = /^\(\?P[<=]/.exec(rest))) { emit(i, m[0], 'Python-style named group', { java: ['error', 'Java writes (?<name>...) and \\k<name>.'], dotnet: ['error', '.NET writes (?<name>...) and \\k<name>.'] }); i += m[0].length; lastQuantifier = false; atom = false; continue; }
      if (rest.startsWith('(?>')) { emit(i, '(?>', 'atomic group', { go: ['error', 'RE2 has no atomic groups. They are not needed there: matching never backtracks.'], python: ['differs', 'Needs Python 3.11 or later.'] }); i += 3; lastQuantifier = false; atom = false; continue; }
      i++; lastQuantifier = false; atom = false; continue;
    }
    if (c === '{' && atom && (m = /^\{(\d+)(?:,(\d*))?\}/.exec(rest))) {
      const big = Math.max(Number(m[1]), Number(m[2] || 0));
      if (big > 1000) emit(i, m[0], 'large repeat count', { go: ['error', 'Go refuses repeat counts above 1000 ("invalid repeat count").'], ...(big > 65535 ? { pcre: ['error', 'PCRE refuses repeat counts above 65535.'] as [Level, string] } : {}) });
      i += m[0].length; lastQuantifier = true; continue;
    }
    if (c === '{') { emit(i, '{', 'literal brace', { java: ['error', 'Java refuses an unescaped { that is not a repeat count ("Illegal repetition"). Write \\{.'] }); i++; lastQuantifier = false; atom = true; continue; }
    if (c === '*' || c === '+' || c === '?') {
      if (lastQuantifier && c === '+') {
        emit(i - 1, p.slice(i - 1, i + 1), 'possessive quantifier', { go: ['error', 'RE2 has no possessive quantifiers. They are not needed there: matching never backtracks.'], dotnet: ['error', '.NET has no possessive quantifiers. Wrap the repeat in an atomic group: (?>a+).'], python: ['differs', 'Needs Python 3.11 or later.'] });
        lastQuantifier = false;
      } else lastQuantifier = c !== '?' || !lastQuantifier;
      i++; continue;
    }
    if (c === '.' && !dotAll) emit(i, '.', 'any character except line breaks', {
      python: ['info', 'Excludes only \\n. JavaScript also excludes \\r, U+2028 and U+2029, so here the dot matches the \\r of a Windows line ending.'],
      go: ['info', 'Excludes only \\n. JavaScript also excludes \\r, U+2028 and U+2029, so here the dot matches the \\r of a Windows line ending.'],
      dotnet: ['info', 'Excludes only \\n. JavaScript also excludes \\r, U+2028 and U+2029, so here the dot matches the \\r of a Windows line ending.'],
      pcre: ['info', 'Excludes only \\n by default (it follows the newline setting). JavaScript also excludes \\r, U+2028 and U+2029.'],
      java: ['info', 'Also excludes U+0085 (next line), which JavaScript lets the dot match.'],
    });
    else if (c === '$' && !multiline) emit(i, '$', 'end of text', {
      python: ['differs', 'Also matches just before a line break that ends the text. Write \\Z for the very end only.'],
      pcre: ['differs', 'Also matches just before a line break that ends the text. Write \\z, or add the D modifier, for the very end only.'],
      java: ['differs', 'Also matches just before a line break that ends the text. Write \\z for the very end only.'],
      dotnet: ['differs', 'Also matches just before a \\n that ends the text. Write \\z for the very end only.'],
    });
    else if ((c === '$' || c === '^') && multiline) emit(i, c, c === '$' ? 'end of line' : 'start of line', {
      python: ['differs', 'Only \\n counts as a line break. JavaScript also treats \\r, U+2028 and U+2029 as one.'],
      go: ['differs', 'Only \\n counts as a line break. JavaScript also treats \\r, U+2028 and U+2029 as one.'],
      dotnet: ['differs', `Only \\n counts as a line break, so with Windows line endings ${c === '$' ? '$ matches after the \\r, which stays in the match. Write \\r?$.' : '^ still works, but the previous line ends in \\r.'}`],
      pcre: ['differs', 'Only \\n counts as a line break by default. Start the pattern with (*ANYCRLF) or (*ANY) for others.'],
    });
    i++; lastQuantifier = false; atom = c !== '|' && c !== ')' ? true : c === ')';
  }
  if (flags.includes('y')) emit(-1, 'y flag', 'sticky matching', {
    python: ['differs', 'There is no sticky flag. Call pattern.match(text, pos), which matches only at that position.'], go: ['error', 'There is no sticky matching. Slice the text and anchor the pattern with ^.'],
    java: ['differs', 'There is no sticky flag. Start the pattern with \\G, or use matcher.region(pos, end) with lookingAt().'], dotnet: ['differs', 'There is no sticky flag. Start the pattern with \\G and call regex.Match(text, pos).'],
    pcre: ['differs', 'There is no sticky flag. Use the A modifier (PCRE2_ANCHORED) with a start offset, or \\G.'],
  });
  const order: Record<Level, number> = { error: 0, differs: 1, info: 2 };
  return [...found.values()].sort((a, b) => order[a.level] - order[b.level] || a.positions[0] - b.positions[0]);
}

export const findingsFor = (pattern: string, flags: string, engine: Engine): Finding[] => scanFlavours(pattern, flags).filter((f) => f.engine === engine);
