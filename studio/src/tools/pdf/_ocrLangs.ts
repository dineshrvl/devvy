/** Languages Tesseract can read, by code. The same list is the backend's allow-list for downloads; keep the two in step. */
export const OCR_LANGUAGE_NAMES: Record<string, string> = {
  afr: 'Afrikaans', amh: 'Amharic', ara: 'Arabic', asm: 'Assamese', aze: 'Azerbaijani', aze_cyrl: 'Azerbaijani (Cyrillic)',
  bel: 'Belarusian', ben: 'Bengali', bod: 'Tibetan', bos: 'Bosnian', bre: 'Breton', bul: 'Bulgarian', cat: 'Catalan',
  ceb: 'Cebuano', ces: 'Czech', chi_sim: 'Chinese (Simplified)', chi_sim_vert: 'Chinese (Simplified, vertical)',
  chi_tra: 'Chinese (Traditional)', chi_tra_vert: 'Chinese (Traditional, vertical)', chr: 'Cherokee', cos: 'Corsican',
  cym: 'Welsh', dan: 'Danish', deu: 'German', div: 'Dhivehi', dzo: 'Dzongkha', ell: 'Greek', eng: 'English',
  enm: 'English (Middle)', epo: 'Esperanto', est: 'Estonian', eus: 'Basque', fao: 'Faroese', fas: 'Persian',
  fil: 'Filipino', fin: 'Finnish', fra: 'French', frk: 'German (Fraktur)', frm: 'French (Middle)', fry: 'Western Frisian',
  gla: 'Scottish Gaelic', gle: 'Irish', glg: 'Galician', grc: 'Greek (Ancient)', guj: 'Gujarati', hat: 'Haitian Creole',
  heb: 'Hebrew', hin: 'Hindi', hrv: 'Croatian', hun: 'Hungarian', hye: 'Armenian', iku: 'Inuktitut', ind: 'Indonesian',
  isl: 'Icelandic', ita: 'Italian', ita_old: 'Italian (Old)', jav: 'Javanese', jpn: 'Japanese', jpn_vert: 'Japanese (vertical)',
  kan: 'Kannada', kat: 'Georgian', kat_old: 'Georgian (Old)', kaz: 'Kazakh', khm: 'Khmer', kir: 'Kyrgyz',
  kmr: 'Kurdish (Kurmanji)', kor: 'Korean', kor_vert: 'Korean (vertical)', lao: 'Lao', lat: 'Latin', lav: 'Latvian',
  lit: 'Lithuanian', ltz: 'Luxembourgish', mal: 'Malayalam', mar: 'Marathi', mkd: 'Macedonian', mlt: 'Maltese',
  mon: 'Mongolian', mri: 'Maori', msa: 'Malay', mya: 'Burmese', nep: 'Nepali', nld: 'Dutch', nor: 'Norwegian',
  oci: 'Occitan', ori: 'Odia', pan: 'Punjabi', pol: 'Polish', por: 'Portuguese',
  pus: 'Pashto', que: 'Quechua', ron: 'Romanian', rus: 'Russian', san: 'Sanskrit', sin: 'Sinhala', slk: 'Slovak',
  slv: 'Slovenian', snd: 'Sindhi', spa: 'Spanish', spa_old: 'Spanish (Old)', sqi: 'Albanian', srp: 'Serbian',
  srp_latn: 'Serbian (Latin)', sun: 'Sundanese', swa: 'Swahili', swe: 'Swedish', syr: 'Syriac', tam: 'Tamil',
  tat: 'Tatar', tel: 'Telugu', tgk: 'Tajik', tha: 'Thai', tir: 'Tigrinya', ton: 'Tongan', tur: 'Turkish',
  uig: 'Uyghur', ukr: 'Ukrainian', urd: 'Urdu', uzb: 'Uzbek', uzb_cyrl: 'Uzbek (Cyrillic)', vie: 'Vietnamese',
  yid: 'Yiddish', yor: 'Yoruba',
};
/** Helper data that ships with Tesseract and is not a language to read. */
export const NOT_LANGUAGES = new Set(['osd', 'snum', 'equ']);
export const languageName = (code: string) => OCR_LANGUAGE_NAMES[code] ?? code;

const byName = new Map(Object.entries(OCR_LANGUAGE_NAMES).map(([code, name]) => [name.toLowerCase(), code]));
/** Language codes from free text: codes or English names, separated by +, commas or spaces ("deu, Hindi" gives deu, hin). */
export function parseLanguageList(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[+,;\n]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const named = byName.get(part.toLowerCase());
    for (const piece of named ? [named] : part.split(/\s+/)) {
      const code = byName.get(piece.toLowerCase()) ?? piece;
      if (!/^[A-Za-z0-9]+(_[A-Za-z0-9]+)*$/.test(code)) throw new Error('Language codes use letters only, joined with +, for example eng+deu.');
      const tidy = OCR_LANGUAGE_NAMES[code.toLowerCase()] ? code.toLowerCase() : code;
      if (!out.includes(tidy)) out.push(tidy);
    }
  }
  return out;
}
