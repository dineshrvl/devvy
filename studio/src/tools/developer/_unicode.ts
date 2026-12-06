/**
 * Character facts: category, script and block for every code point, a small built-in name list, and the
 * full Unicode name table (the unicode-name package), which is loaded only when the inspector asks for it.
 */

export const CONTROL: [abbr: string, name: string][] = [
  ['NUL', 'Null'], ['SOH', 'Start of heading'], ['STX', 'Start of text'], ['ETX', 'End of text'], ['EOT', 'End of transmission'],
  ['ENQ', 'Enquiry'], ['ACK', 'Acknowledge'], ['BEL', 'Bell'], ['BS', 'Backspace'], ['HT', 'Horizontal tab'], ['LF', 'Line feed'],
  ['VT', 'Vertical tab'], ['FF', 'Form feed'], ['CR', 'Carriage return'], ['SO', 'Shift out'], ['SI', 'Shift in'],
  ['DLE', 'Data link escape'], ['DC1', 'Device control 1 (XON)'], ['DC2', 'Device control 2'], ['DC3', 'Device control 3 (XOFF)'],
  ['DC4', 'Device control 4'], ['NAK', 'Negative acknowledge'], ['SYN', 'Synchronous idle'], ['ETB', 'End of transmission block'],
  ['CAN', 'Cancel'], ['EM', 'End of medium'], ['SUB', 'Substitute'], ['ESC', 'Escape'], ['FS', 'File separator'],
  ['GS', 'Group separator'], ['RS', 'Record separator'], ['US', 'Unit separator'],
];

const PUNCT: Record<number, string> = {
  32: 'SPACE', 33: 'EXCLAMATION MARK', 34: 'QUOTATION MARK', 35: 'NUMBER SIGN', 36: 'DOLLAR SIGN', 37: 'PERCENT SIGN', 38: 'AMPERSAND',
  39: 'APOSTROPHE', 40: 'LEFT PARENTHESIS', 41: 'RIGHT PARENTHESIS', 42: 'ASTERISK', 43: 'PLUS SIGN', 44: 'COMMA', 45: 'HYPHEN-MINUS',
  46: 'FULL STOP', 47: 'SOLIDUS', 58: 'COLON', 59: 'SEMICOLON', 60: 'LESS-THAN SIGN', 61: 'EQUALS SIGN', 62: 'GREATER-THAN SIGN',
  63: 'QUESTION MARK', 64: 'COMMERCIAL AT', 91: 'LEFT SQUARE BRACKET', 92: 'REVERSE SOLIDUS', 93: 'RIGHT SQUARE BRACKET',
  94: 'CIRCUMFLEX ACCENT', 95: 'LOW LINE', 96: 'GRAVE ACCENT', 123: 'LEFT CURLY BRACKET', 124: 'VERTICAL LINE', 125: 'RIGHT CURLY BRACKET',
  126: 'TILDE', 127: 'DELETE',
  0x85: 'NEXT LINE', 0xa0: 'NO-BREAK SPACE', 0xa9: 'COPYRIGHT SIGN', 0xab: 'LEFT-POINTING DOUBLE ANGLE QUOTATION MARK', 0xad: 'SOFT HYPHEN',
  0xae: 'REGISTERED SIGN', 0xb0: 'DEGREE SIGN', 0xb1: 'PLUS-MINUS SIGN', 0xb5: 'MICRO SIGN', 0xb7: 'MIDDLE DOT',
  0xbb: 'RIGHT-POINTING DOUBLE ANGLE QUOTATION MARK', 0xd7: 'MULTIPLICATION SIGN', 0xf7: 'DIVISION SIGN',
  0x034f: 'COMBINING GRAPHEME JOINER', 0x061c: 'ARABIC LETTER MARK', 0x1680: 'OGHAM SPACE MARK', 0x180e: 'MONGOLIAN VOWEL SEPARATOR',
  0x2000: 'EN QUAD', 0x2001: 'EM QUAD', 0x2002: 'EN SPACE', 0x2003: 'EM SPACE', 0x2004: 'THREE-PER-EM SPACE', 0x2005: 'FOUR-PER-EM SPACE',
  0x2006: 'SIX-PER-EM SPACE', 0x2007: 'FIGURE SPACE', 0x2008: 'PUNCTUATION SPACE', 0x2009: 'THIN SPACE', 0x200a: 'HAIR SPACE',
  0x200b: 'ZERO WIDTH SPACE', 0x200c: 'ZERO WIDTH NON-JOINER', 0x200d: 'ZERO WIDTH JOINER', 0x200e: 'LEFT-TO-RIGHT MARK', 0x200f: 'RIGHT-TO-LEFT MARK',
  0x2010: 'HYPHEN', 0x2011: 'NON-BREAKING HYPHEN', 0x2012: 'FIGURE DASH', 0x2013: 'EN DASH', 0x2014: 'EM DASH', 0x2015: 'HORIZONTAL BAR',
  0x2018: 'LEFT SINGLE QUOTATION MARK', 0x2019: 'RIGHT SINGLE QUOTATION MARK', 0x201a: 'SINGLE LOW-9 QUOTATION MARK',
  0x201c: 'LEFT DOUBLE QUOTATION MARK', 0x201d: 'RIGHT DOUBLE QUOTATION MARK', 0x201e: 'DOUBLE LOW-9 QUOTATION MARK',
  0x2020: 'DAGGER', 0x2022: 'BULLET', 0x2026: 'HORIZONTAL ELLIPSIS', 0x2028: 'LINE SEPARATOR', 0x2029: 'PARAGRAPH SEPARATOR',
  0x202a: 'LEFT-TO-RIGHT EMBEDDING', 0x202b: 'RIGHT-TO-LEFT EMBEDDING', 0x202c: 'POP DIRECTIONAL FORMATTING', 0x202d: 'LEFT-TO-RIGHT OVERRIDE',
  0x202e: 'RIGHT-TO-LEFT OVERRIDE', 0x202f: 'NARROW NO-BREAK SPACE', 0x2032: 'PRIME', 0x2033: 'DOUBLE PRIME', 0x205f: 'MEDIUM MATHEMATICAL SPACE',
  0x2060: 'WORD JOINER', 0x2061: 'FUNCTION APPLICATION', 0x2062: 'INVISIBLE TIMES', 0x2063: 'INVISIBLE SEPARATOR', 0x2064: 'INVISIBLE PLUS',
  0x2066: 'LEFT-TO-RIGHT ISOLATE', 0x2067: 'RIGHT-TO-LEFT ISOLATE', 0x2068: 'FIRST STRONG ISOLATE', 0x2069: 'POP DIRECTIONAL ISOLATE',
  0x20ac: 'EURO SIGN', 0x2122: 'TRADE MARK SIGN', 0x2190: 'LEFTWARDS ARROW', 0x2191: 'UPWARDS ARROW', 0x2192: 'RIGHTWARDS ARROW',
  0x2193: 'DOWNWARDS ARROW', 0x2212: 'MINUS SIGN', 0x221e: 'INFINITY', 0x2260: 'NOT EQUAL TO', 0x2264: 'LESS-THAN OR EQUAL TO',
  0x2265: 'GREATER-THAN OR EQUAL TO', 0x2713: 'CHECK MARK', 0x2800: 'BRAILLE PATTERN BLANK', 0x3000: 'IDEOGRAPHIC SPACE', 0x3164: 'HANGUL FILLER',
  0xfeff: 'ZERO WIDTH NO-BREAK SPACE (BYTE ORDER MARK)', 0xfffc: 'OBJECT REPLACEMENT CHARACTER', 0xfffd: 'REPLACEMENT CHARACTER',
};
const DIGITS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
const GREEK = ['ALPHA', 'BETA', 'GAMMA', 'DELTA', 'EPSILON', 'ZETA', 'ETA', 'THETA', 'IOTA', 'KAPPA', 'LAMDA', 'MU', 'NU', 'XI', 'OMICRON', 'PI', 'RHO', '', 'SIGMA', 'TAU', 'UPSILON', 'PHI', 'CHI', 'PSI', 'OMEGA'];
const JAMO_L = ['G', 'GG', 'N', 'D', 'DD', 'R', 'M', 'B', 'BB', 'S', 'SS', '', 'J', 'JJ', 'C', 'K', 'T', 'P', 'H'];
const JAMO_V = ['A', 'AE', 'YA', 'YAE', 'EO', 'E', 'YEO', 'YE', 'O', 'WA', 'WAE', 'OE', 'YO', 'U', 'WEO', 'WE', 'WI', 'YU', 'EU', 'YI', 'I'];
const JAMO_T = ['', 'G', 'GG', 'GS', 'N', 'NJ', 'NH', 'D', 'L', 'LG', 'LM', 'LB', 'LS', 'LT', 'LP', 'LH', 'M', 'B', 'BS', 'S', 'SS', 'NG', 'J', 'C', 'K', 'T', 'P', 'H'];
const MARKS: Record<number, string> = {
  0x300: 'GRAVE', 0x301: 'ACUTE', 0x302: 'CIRCUMFLEX', 0x303: 'TILDE', 0x304: 'MACRON', 0x306: 'BREVE', 0x307: 'DOT ABOVE', 0x308: 'DIAERESIS',
  0x30a: 'RING ABOVE', 0x30b: 'DOUBLE ACUTE', 0x30c: 'CARON', 0x323: 'DOT BELOW', 0x327: 'CEDILLA', 0x328: 'OGONEK',
};
const ACCENTS = new Set([0x300, 0x301, 0x302, 0x30b]);
const CJK: [number, number][] = [[0x3400, 0x4dbf], [0x4e00, 0x9fff], [0x20000, 0x2a6df], [0x2a700, 0x2ebef], [0x30000, 0x323af]];

const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(4, '0');

/** The Unicode name where it follows a rule or is in the small built-in list; '' otherwise. Use loadNames() for every name. */
export function charName(cp: number): string {
  if (cp < 32) return `<control> ${CONTROL[cp][1].toUpperCase()}`;
  if (PUNCT[cp]) return PUNCT[cp];
  if (cp >= 0x80 && cp < 0xa0) return '<control>';
  if (cp >= 48 && cp <= 57) return `DIGIT ${DIGITS[cp - 48]}`;
  if (cp >= 65 && cp <= 90) return `LATIN CAPITAL LETTER ${String.fromCharCode(cp)}`;
  if (cp >= 97 && cp <= 122) return `LATIN SMALL LETTER ${String.fromCharCode(cp - 32)}`;
  if (cp >= 0x391 && cp <= 0x3a9 && GREEK[cp - 0x391]) return `GREEK CAPITAL LETTER ${GREEK[cp - 0x391]}`;
  if (cp >= 0x3b1 && cp <= 0x3c9 && cp !== 0x3c2) return `GREEK SMALL LETTER ${GREEK[cp - 0x3b1]}`;
  if (cp === 0x3c2) return 'GREEK SMALL LETTER FINAL SIGMA';
  if (MARKS[cp]) return `COMBINING ${MARKS[cp]}${ACCENTS.has(cp) ? ' ACCENT' : ''}`;
  if (cp >= 0xc0 && cp < 0x2000) {
    // Accented Latin letters are named after their base letter and mark: e + acute = LATIN SMALL LETTER E WITH ACUTE.
    const parts = Array.from(String.fromCodePoint(cp).normalize('NFD'), (c) => c.codePointAt(0)!);
    const base = parts[0];
    if (parts.length === 2 && MARKS[parts[1]] && ((base >= 65 && base <= 90) || (base >= 97 && base <= 122))) {
      return `LATIN ${base < 97 ? 'CAPITAL' : 'SMALL'} LETTER ${String.fromCharCode(base).toUpperCase()} WITH ${MARKS[parts[1]]}`;
    }
  }
  if (CJK.some(([a, b]) => cp >= a && cp <= b)) return `CJK UNIFIED IDEOGRAPH-${hex(cp)}`;
  if (cp >= 0xac00 && cp <= 0xd7a3) {
    const s = cp - 0xac00;
    return `HANGUL SYLLABLE ${JAMO_L[Math.floor(s / 588)]}${JAMO_V[Math.floor((s % 588) / 28)]}${JAMO_T[s % 28]}`;
  }
  if (cp >= 0xfe00 && cp <= 0xfe0f) return `VARIATION SELECTOR-${cp - 0xfe00 + 1}`;
  if (cp >= 0xe0100 && cp <= 0xe01ef) return `VARIATION SELECTOR-${cp - 0xe0100 + 17}`;
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return `REGIONAL INDICATOR SYMBOL LETTER ${String.fromCharCode(65 + cp - 0x1f1e6)}`;
  if (cp >= 0x1f3fb && cp <= 0x1f3ff) return `EMOJI MODIFIER FITZPATRICK TYPE-${['1-2', '3', '4', '5', '6'][cp - 0x1f3fb]}`;
  if (cp >= 0xe0020 && cp <= 0xe007e) return `TAG ${charName(cp - 0xe0000)}`;
  if (cp >= 0xd800 && cp <= 0xdfff) return '<surrogate>';
  if ((cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000) return '<private use>';
  return '';
}

const CATEGORIES: [string, string][] = [
  ['Lu', 'Uppercase letter'], ['Ll', 'Lowercase letter'], ['Lt', 'Titlecase letter'], ['Lm', 'Modifier letter'], ['Lo', 'Other letter'],
  ['Mn', 'Non-spacing mark'], ['Mc', 'Spacing mark'], ['Me', 'Enclosing mark'], ['Nd', 'Decimal digit'], ['Nl', 'Letter number'],
  ['No', 'Other number'], ['Pc', 'Connector punctuation'], ['Pd', 'Dash punctuation'], ['Ps', 'Open punctuation'], ['Pe', 'Close punctuation'],
  ['Pi', 'Initial quote'], ['Pf', 'Final quote'], ['Po', 'Other punctuation'], ['Sm', 'Math symbol'], ['Sc', 'Currency symbol'],
  ['Sk', 'Modifier symbol'], ['So', 'Other symbol'], ['Zs', 'Space separator'], ['Zl', 'Line separator'], ['Zp', 'Paragraph separator'],
  ['Cc', 'Control'], ['Cf', 'Format'], ['Cs', 'Surrogate'], ['Co', 'Private use'], ['Cn', 'Unassigned'],
];
let categoryTests: [string, string, RegExp][] | null = null;
/** General category, e.g. { code: 'Lu', label: 'Uppercase letter' }. */
export function charCategory(cp: number): { code: string; label: string } {
  if (cp >= 0xd800 && cp <= 0xdfff) return { code: 'Cs', label: 'Surrogate' };
  categoryTests ??= CATEGORIES.map(([code, label]) => [code, label, new RegExp(`^\\p{${code}}$`, 'u')]);
  const ch = String.fromCodePoint(cp);
  for (const [code, label, re] of categoryTests) if (re.test(ch)) return { code, label };
  return { code: 'Cn', label: 'Unassigned' };
}

// Every block of the Unicode Standard (through Unicode 17), as start:end:name in ascending order.
const BLOCK_DATA = '0000:007F:Basic Latin|0080:00FF:Latin-1 Supplement|0100:017F:Latin Extended-A|0180:024F:Latin Extended-B|0250:02AF:IPA Extensions|02B0:02FF:Spacing Modifier Letters|'
  + '0300:036F:Combining Diacritical Marks|0370:03FF:Greek and Coptic|0400:04FF:Cyrillic|0500:052F:Cyrillic Supplement|0530:058F:Armenian|0590:05FF:Hebrew|0600:06FF:Arabic|'
  + '0700:074F:Syriac|0750:077F:Arabic Supplement|0780:07BF:Thaana|07C0:07FF:NKo|0800:083F:Samaritan|0840:085F:Mandaic|0860:086F:Syriac Supplement|0870:089F:Arabic Extended-B|'
  + '08A0:08FF:Arabic Extended-A|0900:097F:Devanagari|0980:09FF:Bengali|0A00:0A7F:Gurmukhi|0A80:0AFF:Gujarati|0B00:0B7F:Oriya|0B80:0BFF:Tamil|0C00:0C7F:Telugu|'
  + '0C80:0CFF:Kannada|0D00:0D7F:Malayalam|0D80:0DFF:Sinhala|0E00:0E7F:Thai|0E80:0EFF:Lao|0F00:0FFF:Tibetan|1000:109F:Myanmar|10A0:10FF:Georgian|1100:11FF:Hangul Jamo|'
  + '1200:137F:Ethiopic|1380:139F:Ethiopic Supplement|13A0:13FF:Cherokee|1400:167F:Unified Canadian Aboriginal Syllabics|1680:169F:Ogham|16A0:16FF:Runic|1700:171F:Tagalog|'
  + '1720:173F:Hanunoo|1740:175F:Buhid|1760:177F:Tagbanwa|1780:17FF:Khmer|1800:18AF:Mongolian|18B0:18FF:Unified Canadian Aboriginal Syllabics Extended|1900:194F:Limbu|'
  + '1950:197F:Tai Le|1980:19DF:New Tai Lue|19E0:19FF:Khmer Symbols|1A00:1A1F:Buginese|1A20:1AAF:Tai Tham|1AB0:1AFF:Combining Diacritical Marks Extended|1B00:1B7F:Balinese|'
  + '1B80:1BBF:Sundanese|1BC0:1BFF:Batak|1C00:1C4F:Lepcha|1C50:1C7F:Ol Chiki|1C80:1C8F:Cyrillic Extended-C|1C90:1CBF:Georgian Extended|1CC0:1CCF:Sundanese Supplement|'
  + '1CD0:1CFF:Vedic Extensions|1D00:1D7F:Phonetic Extensions|1D80:1DBF:Phonetic Extensions Supplement|1DC0:1DFF:Combining Diacritical Marks Supplement|'
  + '1E00:1EFF:Latin Extended Additional|1F00:1FFF:Greek Extended|2000:206F:General Punctuation|2070:209F:Superscripts and Subscripts|20A0:20CF:Currency Symbols|'
  + '20D0:20FF:Combining Diacritical Marks for Symbols|2100:214F:Letterlike Symbols|2150:218F:Number Forms|2190:21FF:Arrows|2200:22FF:Mathematical Operators|'
  + '2300:23FF:Miscellaneous Technical|2400:243F:Control Pictures|2440:245F:Optical Character Recognition|2460:24FF:Enclosed Alphanumerics|2500:257F:Box Drawing|'
  + '2580:259F:Block Elements|25A0:25FF:Geometric Shapes|2600:26FF:Miscellaneous Symbols|2700:27BF:Dingbats|27C0:27EF:Miscellaneous Mathematical Symbols-A|'
  + '27F0:27FF:Supplemental Arrows-A|2800:28FF:Braille Patterns|2900:297F:Supplemental Arrows-B|2980:29FF:Miscellaneous Mathematical Symbols-B|'
  + '2A00:2AFF:Supplemental Mathematical Operators|2B00:2BFF:Miscellaneous Symbols and Arrows|2C00:2C5F:Glagolitic|2C60:2C7F:Latin Extended-C|2C80:2CFF:Coptic|'
  + '2D00:2D2F:Georgian Supplement|2D30:2D7F:Tifinagh|2D80:2DDF:Ethiopic Extended|2DE0:2DFF:Cyrillic Extended-A|2E00:2E7F:Supplemental Punctuation|'
  + '2E80:2EFF:CJK Radicals Supplement|2F00:2FDF:Kangxi Radicals|2FF0:2FFF:Ideographic Description Characters|3000:303F:CJK Symbols and Punctuation|3040:309F:Hiragana|'
  + '30A0:30FF:Katakana|3100:312F:Bopomofo|3130:318F:Hangul Compatibility Jamo|3190:319F:Kanbun|31A0:31BF:Bopomofo Extended|31C0:31EF:CJK Strokes|'
  + '31F0:31FF:Katakana Phonetic Extensions|3200:32FF:Enclosed CJK Letters and Months|3300:33FF:CJK Compatibility|3400:4DBF:CJK Unified Ideographs Extension A|'
  + '4DC0:4DFF:Yijing Hexagram Symbols|4E00:9FFF:CJK Unified Ideographs|A000:A48F:Yi Syllables|A490:A4CF:Yi Radicals|A4D0:A4FF:Lisu|A500:A63F:Vai|A640:A69F:Cyrillic Extended-B|'
  + 'A6A0:A6FF:Bamum|A700:A71F:Modifier Tone Letters|A720:A7FF:Latin Extended-D|A800:A82F:Syloti Nagri|A830:A83F:Common Indic Number Forms|A840:A87F:Phags-pa|'
  + 'A880:A8DF:Saurashtra|A8E0:A8FF:Devanagari Extended|A900:A92F:Kayah Li|A930:A95F:Rejang|A960:A97F:Hangul Jamo Extended-A|A980:A9DF:Javanese|A9E0:A9FF:Myanmar Extended-B|'
  + 'AA00:AA5F:Cham|AA60:AA7F:Myanmar Extended-A|AA80:AADF:Tai Viet|AAE0:AAFF:Meetei Mayek Extensions|AB00:AB2F:Ethiopic Extended-A|AB30:AB6F:Latin Extended-E|'
  + 'AB70:ABBF:Cherokee Supplement|ABC0:ABFF:Meetei Mayek|AC00:D7AF:Hangul Syllables|D7B0:D7FF:Hangul Jamo Extended-B|D800:DB7F:High Surrogates|'
  + 'DB80:DBFF:High Private Use Surrogates|DC00:DFFF:Low Surrogates|E000:F8FF:Private Use Area|F900:FAFF:CJK Compatibility Ideographs|FB00:FB4F:Alphabetic Presentation Forms|'
  + 'FB50:FDFF:Arabic Presentation Forms-A|FE00:FE0F:Variation Selectors|FE10:FE1F:Vertical Forms|FE20:FE2F:Combining Half Marks|FE30:FE4F:CJK Compatibility Forms|'
  + 'FE50:FE6F:Small Form Variants|FE70:FEFF:Arabic Presentation Forms-B|FF00:FFEF:Halfwidth and Fullwidth Forms|FFF0:FFFF:Specials|10000:1007F:Linear B Syllabary|'
  + '10080:100FF:Linear B Ideograms|10100:1013F:Aegean Numbers|10140:1018F:Ancient Greek Numbers|10190:101CF:Ancient Symbols|101D0:101FF:Phaistos Disc|10280:1029F:Lycian|'
  + '102A0:102DF:Carian|102E0:102FF:Coptic Epact Numbers|10300:1032F:Old Italic|10330:1034F:Gothic|10350:1037F:Old Permic|10380:1039F:Ugaritic|103A0:103DF:Old Persian|'
  + '10400:1044F:Deseret|10450:1047F:Shavian|10480:104AF:Osmanya|104B0:104FF:Osage|10500:1052F:Elbasan|10530:1056F:Caucasian Albanian|10570:105BF:Vithkuqi|105C0:105FF:Todhri|'
  + '10600:1077F:Linear A|10780:107BF:Latin Extended-F|10800:1083F:Cypriot Syllabary|10840:1085F:Imperial Aramaic|10860:1087F:Palmyrene|10880:108AF:Nabataean|'
  + '108E0:108FF:Hatran|10900:1091F:Phoenician|10920:1093F:Lydian|10940:1095F:Sidetic|10980:1099F:Meroitic Hieroglyphs|109A0:109FF:Meroitic Cursive|10A00:10A5F:Kharoshthi|'
  + '10A60:10A7F:Old South Arabian|10A80:10A9F:Old North Arabian|10AC0:10AFF:Manichaean|10B00:10B3F:Avestan|10B40:10B5F:Inscriptional Parthian|'
  + '10B60:10B7F:Inscriptional Pahlavi|10B80:10BAF:Psalter Pahlavi|10C00:10C4F:Old Turkic|10C80:10CFF:Old Hungarian|10D00:10D3F:Hanifi Rohingya|10D40:10D8F:Garay|'
  + '10E60:10E7F:Rumi Numeral Symbols|10E80:10EBF:Yezidi|10EC0:10EFF:Arabic Extended-C|10F00:10F2F:Old Sogdian|10F30:10F6F:Sogdian|10F70:10FAF:Old Uyghur|'
  + '10FB0:10FDF:Chorasmian|10FE0:10FFF:Elymaic|11000:1107F:Brahmi|11080:110CF:Kaithi|110D0:110FF:Sora Sompeng|11100:1114F:Chakma|11150:1117F:Mahajani|11180:111DF:Sharada|'
  + '111E0:111FF:Sinhala Archaic Numbers|11200:1124F:Khojki|11280:112AF:Multani|112B0:112FF:Khudawadi|11300:1137F:Grantha|11380:113FF:Tulu-Tigalari|11400:1147F:Newa|'
  + '11480:114DF:Tirhuta|11580:115FF:Siddham|11600:1165F:Modi|11660:1167F:Mongolian Supplement|11680:116CF:Takri|116D0:116FF:Myanmar Extended-C|11700:1174F:Ahom|'
  + '11800:1184F:Dogra|118A0:118FF:Warang Citi|11900:1195F:Dives Akuru|119A0:119FF:Nandinagari|11A00:11A4F:Zanabazar Square|11A50:11AAF:Soyombo|'
  + '11AB0:11ABF:Unified Canadian Aboriginal Syllabics Extended-A|11AC0:11AFF:Pau Cin Hau|11B00:11B5F:Devanagari Extended-A|11B60:11B7F:Sharada Supplement|11BC0:11BFF:Sunuwar|'
  + '11C00:11C6F:Bhaiksuki|11C70:11CBF:Marchen|11D00:11D5F:Masaram Gondi|11D60:11DAF:Gunjala Gondi|11DB0:11DEF:Tolong Siki|11EE0:11EFF:Makasar|11F00:11F5F:Kawi|'
  + '11FB0:11FBF:Lisu Supplement|11FC0:11FFF:Tamil Supplement|12000:123FF:Cuneiform|12400:1247F:Cuneiform Numbers and Punctuation|12480:1254F:Early Dynastic Cuneiform|'
  + '12F90:12FFF:Cypro-Minoan|13000:1342F:Egyptian Hieroglyphs|13430:1345F:Egyptian Hieroglyph Format Controls|13460:143FF:Egyptian Hieroglyphs Extended-A|'
  + '14400:1467F:Anatolian Hieroglyphs|16100:1613F:Gurung Khema|16800:16A3F:Bamum Supplement|16A40:16A6F:Mro|16A70:16ACF:Tangsa|16AD0:16AFF:Bassa Vah|16B00:16B8F:Pahawh Hmong|'
  + '16D40:16D7F:Kirat Rai|16E40:16E9F:Medefaidrin|16EA0:16EDF:Beria Erfe|16F00:16F9F:Miao|16FE0:16FFF:Ideographic Symbols and Punctuation|17000:187FF:Tangut|'
  + '18800:18AFF:Tangut Components|18B00:18CFF:Khitan Small Script|18D00:18D7F:Tangut Supplement|18D80:18DFF:Tangut Components Supplement|1AFF0:1AFFF:Kana Extended-B|'
  + '1B000:1B0FF:Kana Supplement|1B100:1B12F:Kana Extended-A|1B130:1B16F:Small Kana Extension|1B170:1B2FF:Nushu|1BC00:1BC9F:Duployan|1BCA0:1BCAF:Shorthand Format Controls|'
  + '1CC00:1CEBF:Symbols for Legacy Computing Supplement|1CEC0:1CEFF:Miscellaneous Symbols Supplement|1CF00:1CFCF:Znamenny Musical Notation|'
  + '1D000:1D0FF:Byzantine Musical Symbols|1D100:1D1FF:Musical Symbols|1D200:1D24F:Ancient Greek Musical Notation|1D2C0:1D2DF:Kaktovik Numerals|1D2E0:1D2FF:Mayan Numerals|'
  + '1D300:1D35F:Tai Xuan Jing Symbols|1D360:1D37F:Counting Rod Numerals|1D400:1D7FF:Mathematical Alphanumeric Symbols|1D800:1DAAF:Sutton SignWriting|'
  + '1DF00:1DFFF:Latin Extended-G|1E000:1E02F:Glagolitic Supplement|1E030:1E08F:Cyrillic Extended-D|1E100:1E14F:Nyiakeng Puachue Hmong|1E290:1E2BF:Toto|1E2C0:1E2FF:Wancho|'
  + '1E4D0:1E4FF:Nag Mundari|1E5D0:1E5FF:Ol Onal|1E6C0:1E6FF:Tai Yo|1E7E0:1E7FF:Ethiopic Extended-B|1E800:1E8DF:Mende Kikakui|1E900:1E95F:Adlam|1EC70:1ECBF:Indic Siyaq Numbers|'
  + '1ED00:1ED4F:Ottoman Siyaq Numbers|1EE00:1EEFF:Arabic Mathematical Alphabetic Symbols|1F000:1F02F:Mahjong Tiles|1F030:1F09F:Domino Tiles|1F0A0:1F0FF:Playing Cards|'
  + '1F100:1F1FF:Enclosed Alphanumeric Supplement|1F200:1F2FF:Enclosed Ideographic Supplement|1F300:1F5FF:Miscellaneous Symbols and Pictographs|1F600:1F64F:Emoticons|'
  + '1F650:1F67F:Ornamental Dingbats|1F680:1F6FF:Transport and Map Symbols|1F700:1F77F:Alchemical Symbols|1F780:1F7FF:Geometric Shapes Extended|'
  + '1F800:1F8FF:Supplemental Arrows-C|1F900:1F9FF:Supplemental Symbols and Pictographs|1FA00:1FA6F:Chess Symbols|1FA70:1FAFF:Symbols and Pictographs Extended-A|'
  + '1FB00:1FBFF:Symbols for Legacy Computing|20000:2A6DF:CJK Unified Ideographs Extension B|2A700:2B73F:CJK Unified Ideographs Extension C|'
  + '2B740:2B81F:CJK Unified Ideographs Extension D|2B820:2CEAF:CJK Unified Ideographs Extension E|2CEB0:2EBEF:CJK Unified Ideographs Extension F|'
  + '2EBF0:2EE5F:CJK Unified Ideographs Extension I|2F800:2FA1F:CJK Compatibility Ideographs Supplement|30000:3134F:CJK Unified Ideographs Extension G|'
  + '31350:323AF:CJK Unified Ideographs Extension H|323B0:3347F:CJK Unified Ideographs Extension J|E0000:E007F:Tags|E0100:E01EF:Variation Selectors Supplement|'
  + 'F0000:FFFFF:Supplementary Private Use Area-A|100000:10FFFF:Supplementary Private Use Area-B';
let blocks: [number, number, string][] | null = null;
/** The Unicode block a code point belongs to, or '' when it lies outside every block. */
export function charBlock(cp: number): string {
  blocks ??= BLOCK_DATA.split('|').map((b) => { const [s, e, name] = b.split(':'); return [parseInt(s, 16), parseInt(e, 16), name]; });
  let lo = 0, hi = blocks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, [s, e, name] = blocks[mid];
    if (cp < s) hi = mid - 1; else if (cp > e) lo = mid + 1; else return name;
  }
  return '';
}

// Script names as the regular expression engine knows them. The most common come first because lookups stop at the first match.
const SCRIPTS = ('Latin Common Inherited Han Hiragana Katakana Hangul Cyrillic Greek Arabic Hebrew Devanagari Bengali Gurmukhi Gujarati Oriya Tamil Telugu Kannada Malayalam Sinhala Thai Lao '
  + 'Tibetan Myanmar Georgian Armenian Ethiopic Khmer Mongolian Adlam Ahom Anatolian_Hieroglyphs Avestan Balinese Bamum Bassa_Vah Batak Bhaiksuki Bopomofo Brahmi Braille Buginese Buhid '
  + 'Canadian_Aboriginal Carian Caucasian_Albanian Chakma Cham Cherokee Chorasmian Coptic Cuneiform Cypriot Cypro_Minoan Deseret Dives_Akuru Dogra Duployan Egyptian_Hieroglyphs Elbasan '
  + 'Elymaic Garay Glagolitic Gothic Grantha Gunjala_Gondi Gurung_Khema Hanifi_Rohingya Hanunoo Hatran Imperial_Aramaic Inscriptional_Pahlavi Inscriptional_Parthian Javanese Kaithi Kawi '
  + 'Kayah_Li Kharoshthi Khitan_Small_Script Khojki Khudawadi Kirat_Rai Lepcha Limbu Linear_A Linear_B Lisu Lycian Lydian Mahajani Makasar Mandaic Manichaean Marchen Masaram_Gondi '
  + 'Medefaidrin Meetei_Mayek Mende_Kikakui Meroitic_Cursive Meroitic_Hieroglyphs Miao Modi Mro Multani Nabataean Nag_Mundari Nandinagari New_Tai_Lue Newa Nko Nushu '
  + 'Nyiakeng_Puachue_Hmong Ogham Ol_Chiki Ol_Onal Old_Hungarian Old_Italic Old_North_Arabian Old_Permic Old_Persian Old_Sogdian Old_South_Arabian Old_Turkic Old_Uyghur Osage Osmanya '
  + 'Pahawh_Hmong Palmyrene Pau_Cin_Hau Phags_Pa Phoenician Psalter_Pahlavi Rejang Runic Samaritan Saurashtra Sharada Shavian Siddham SignWriting Sogdian Sora_Sompeng Soyombo Sundanese '
  + 'Sunuwar Syloti_Nagri Syriac Tagalog Tagbanwa Tai_Le Tai_Tham Tai_Viet Takri Tangsa Tangut Thaana Tifinagh Tirhuta Todhri Toto Tulu_Tigalari Ugaritic Vai Vithkuqi Wancho Warang_Citi '
  + 'Yezidi Yi Zanabazar_Square').split(' ');
let scriptTests: [string, RegExp][] | null = null;
const scriptCache = new Map<number, string>();
/** The script a code point belongs to (Latin, Han, Common, Inherited and so on), or 'Unknown' for unassigned code points. */
export function charScript(cp: number): string {
  const hit = scriptCache.get(cp);
  if (hit !== undefined) return hit;
  if (!scriptTests) {
    scriptTests = [];
    // An engine with older Unicode data rejects script names it does not know; those are simply left out.
    for (const name of SCRIPTS) { try { scriptTests.push([name.replace(/_/g, ' '), new RegExp(`^\\p{Script=${name}}$`, 'u')]); } catch { /* not known to this engine */ } }
  }
  let out = 'Unknown';
  if (!(cp >= 0xd800 && cp <= 0xdfff)) {
    const ch = String.fromCodePoint(cp);
    for (const [name, re] of scriptTests) if (re.test(ch)) { out = name; break; }
  }
  if (scriptCache.size > 50000) scriptCache.clear();
  scriptCache.set(cp, out);
  return out;
}

export type NameLookup = (cp: number) => string;
let fullNames: Promise<NameLookup> | null = null;
/**
 * The complete Unicode name table, loaded on first use (it is large). Controls get their standard alias
 * (U+000A is "LINE FEED"), and code points without a name get a label such as "<private-use-E000>".
 */
export function loadNames(): Promise<NameLookup> {
  fullNames ??= import('unicode-name').then((m) => (cp: number) => {
    if (cp >= 0xd800 && cp <= 0xdfff) return `<surrogate-${cp.toString(16).toUpperCase()}>`;
    try { return m.unicodeReadableName(cp) ?? charName(cp); } catch { return charName(cp); }
  }).catch(() => charName);
  return fullNames;
}
/** Name of an emoji or other named sequence of several code points, such as a flag or a family emoji. */
export async function sequenceName(text: string): Promise<string> {
  try { const m = await import('unicode-name'); return m.unicodeSequenceName(text) ?? ''; } catch { return ''; }
}

/** Characters that are easy to miss in text, with the marker used to show them. */
export const INVISIBLE: Record<number, [marker: string, name: string]> = {
  0x09: ['→', 'Tab'], 0x0a: ['↵', 'Line feed'], 0x0d: ['␍', 'Carriage return'], 0x20: ['·', 'Space'],
  0x0b: ['[VT]', 'Vertical tab'], 0x0c: ['[FF]', 'Form feed'], 0x00: ['[NUL]', 'Null'], 0x1b: ['[ESC]', 'Escape'], 0x7f: ['[DEL]', 'Delete'],
  0x85: ['[NEL]', 'Next line'], 0xa0: ['[NBSP]', 'No-break space'], 0xad: ['[SHY]', 'Soft hyphen'], 0x034f: ['[CGJ]', 'Combining grapheme joiner'],
  0x061c: ['[ALM]', 'Arabic letter mark'], 0x1680: ['[OGHAM SP]', 'Ogham space mark'], 0x180e: ['[MVS]', 'Mongolian vowel separator'],
  0x2000: ['[EN QUAD]', 'En quad'], 0x2001: ['[EM QUAD]', 'Em quad'], 0x2002: ['[EN SP]', 'En space'], 0x2003: ['[EM SP]', 'Em space'],
  0x2004: ['[3/EM SP]', 'Three-per-em space'], 0x2005: ['[4/EM SP]', 'Four-per-em space'], 0x2006: ['[6/EM SP]', 'Six-per-em space'],
  0x2007: ['[FIG SP]', 'Figure space'], 0x2008: ['[PUNCT SP]', 'Punctuation space'], 0x2009: ['[THIN SP]', 'Thin space'], 0x200a: ['[HAIR SP]', 'Hair space'],
  0x200b: ['[ZWSP]', 'Zero width space'], 0x200c: ['[ZWNJ]', 'Zero width non-joiner'], 0x200d: ['[ZWJ]', 'Zero width joiner'],
  0x200e: ['[LRM]', 'Left-to-right mark'], 0x200f: ['[RLM]', 'Right-to-left mark'], 0x2028: ['[LSEP]', 'Line separator'], 0x2029: ['[PSEP]', 'Paragraph separator'],
  0x202a: ['[LRE]', 'Left-to-right embedding'], 0x202b: ['[RLE]', 'Right-to-left embedding'], 0x202c: ['[PDF]', 'Pop directional formatting'],
  0x202d: ['[LRO]', 'Left-to-right override'], 0x202e: ['[RLO]', 'Right-to-left override'], 0x202f: ['[NNBSP]', 'Narrow no-break space'],
  0x205f: ['[MMSP]', 'Medium mathematical space'], 0x2060: ['[WJ]', 'Word joiner'], 0x2061: ['[FA]', 'Function application'],
  0x2062: ['[IT]', 'Invisible times'], 0x2063: ['[IS]', 'Invisible separator'], 0x2064: ['[IP]', 'Invisible plus'],
  0x2066: ['[LRI]', 'Left-to-right isolate'], 0x2067: ['[RLI]', 'Right-to-left isolate'], 0x2068: ['[FSI]', 'First strong isolate'], 0x2069: ['[PDI]', 'Pop directional isolate'],
  0x2800: ['[BRAILLE BLANK]', 'Braille pattern blank'], 0x3000: ['[IDEOGRAPHIC SP]', 'Ideographic space'], 0x3164: ['[HANGUL FILLER]', 'Hangul filler'],
  0xfeff: ['[BOM]', 'Byte order mark / zero width no-break space'], 0xfffc: ['[OBJ]', 'Object replacement character'],
};
