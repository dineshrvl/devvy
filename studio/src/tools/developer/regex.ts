import { defineTool } from '~/core/types';

export default defineTool({
  id: 'regex-studio', name: 'Regex', category: 'developer', icon: 'Regex',
  description: 'Test a JavaScript regular expression with live highlighting, get it explained in plain language, keep should-match and should-not-match tests, then extract, replace or split with it. Exports code for JavaScript, Python, Go, Java, PCRE and .NET, and lists construct by construct what will not work or will match differently in each of those engines. Includes a quick reference and a library of common patterns.',
  help: {
    summary: 'A regular expression (regex) is a pattern that describes text to find, such as "three digits, a dash, four digits". This screen lets you write a pattern, see what it matches in your own text as you type, have it explained in plain words, and then use it to extract, replace or split text.',
    steps: [
      'Type the pattern in the box at the top, without the surrounding slashes. Switch flags on or off beside it: g finds every match, i ignores case, m makes ^ and $ work on each line.',
      'Paste the text to test on the left. Matches are highlighted, and the Matches tab lists each one with its position and captured groups.',
      'Open Explain to read what each part of the pattern means, in order.',
      'Use the pattern from the Extract, Replace or Split tab.',
      'Open Code to get the pattern as working code for JavaScript, Python, Go, Java, PCRE (PHP and others) or .NET (C#). Above the code, each construct in your pattern that is a problem in that language is listed with its position and what to write instead.',
    ],
    notes: [
      'Extract (the "Regex match extractor") lists every match, or one captured group from each, one per line or separated as you choose. Turn on the g flag to get all of them.',
      'Replace swaps each match for the text you give. Use $1 for group 1, $<name> for a named group and $& for the whole match.',
      'Split (the "Regex splitter") cuts the test text into pieces wherever the pattern matches.',
      'Escape (the "Regex escape" tool) turns literal text containing characters such as . * ? ( ) into a pattern that matches exactly that text.',
      'Library has ready-made patterns for emails, URLs, dates, UUIDs and more, and Reference is a cheat sheet of the syntax.',
      'Tests keeps a list of texts that should and should not match. They are re-checked every time the pattern changes.',
      'Patterns run on this browser\'s JavaScript engine only. No PCRE, RE2, Java or .NET engine is included, so matches for those are not computed here.',
      'What the Code tab does instead is read your pattern and report, for the chosen language, every construct that is known to differ. Each is marked "Will not work" (it does not compile or cannot be expressed, such as lookbehind or a backreference in Go, \\p{...} in Python, or a possessive quantifier in .NET), "Behaves differently" (it compiles but can match other text or needs a recent version, such as \\d and \\w matching non-ASCII characters in Python and .NET, $ matching before a final line break, or a variable-length lookbehind in PCRE) or "Small difference" (such as the dot matching a carriage return). The position of each occurrence in the pattern is given.',
      'Covered: lookahead and lookbehind (with fixed, bounded or unbounded length), backreferences, named groups and their name rules, atomic groups and possessive quantifiers, \\p{...} by kind (general category, script, script extensions, binary property), \\u and \\u{...} escapes, \\cX, \\v, \\d \\w \\s \\b, the dot, ^ and $ with and without the m flag, the y flag, [] and [^], brackets and && inside a class, v-flag class subtraction and intersection, literal braces and large repeat counts. The list is drawn from each engine\'s documentation; it cannot foresee everything, so test in the target language before relying on a pattern.',
      'Without the g flag only the first match is found, and Replace changes only the first match.',
      'At most 5,000 matches are listed and Split returns at most 10,000 pieces.',
      'A pattern that takes more than 2 seconds on the test text is stopped. This usually means nested repeats such as (a+)+, which can also freeze a real program.',
      'Library patterns are practical, not complete validators. The email pattern, for example, accepts common addresses but does not prove an address exists.',
      'The pattern, flags, tests and test text are remembered in this browser for next time (test text only up to 200,000 characters, and the first 200 tests).',
    ],
  },
  keywords: ['regex', 'regexp', 'regular expression', 'pattern', 'match', 'explain regex', 'regex cheat sheet', 'regex to code', 'pcre', 'regex unit tests', 're2', 'c# regex', '.net regex', 'python regex', 'java regex', 'go regex', 'regex compatibility', 'regex flavours'],
  view: () => import('./_RegexView'),
  savesState: true,
  aliases: [
    { id: 'regex-tester', name: 'Regex tester', keywords: ['test regex', 'regexp tester', 'match'] },
    { id: 'regex-match-extractor', name: 'Regex match extractor', keywords: ['extract matches', 'capture groups', 'find all'] },
    { id: 'regex-splitter', name: 'Regex splitter', keywords: ['split text', 'split by pattern'] },
    { id: 'regex-escape', name: 'Regex escape', keywords: ['escape special characters', 'literal'] },
    { id: 'regex-library', name: 'Regex library', keywords: ['common patterns', 'email regex', 'url regex', 'cheat sheet'] },
  ],
});
