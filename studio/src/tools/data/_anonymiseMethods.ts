/** Anonymise Columns methods, for the help text; kept apart from _anonymise.ts so the tool's definition loads without it. */

/** The methods, as written in the rules, with what each does. */
export const METHODS: [string, string][] = [
  ['keep', 'leave the column as it is'],
  ['drop', 'remove the column'],
  ['clear', 'empty every cell'],
  ['hash', 'salted SHA-256: the same value always gives the same code with the same salt'],
  ['mask F L', 'hide all but the first F and last L letters and digits (mask 0 4)'],
  ['pseudonym', 'a made-up value, the same for the same input in this run (names, emails, IDs)'],
  ['shift', 'move dates by a random number of days per person, so intervals stay true'],
  ['band W [TOP]', 'numbers into bands of W (30-39); TOP and above become one band (band 10 90 gives 90+)'],
  ['prefix N', 'keep the first N letters and digits (postcode, phone area)'],
  ['zip3', 'US ZIP code to its first 3 digits, and 000 for the 17 sparsely populated areas HIPAA names'],
  ['outward', 'UK postcode to its outward code (SW1A 1AA to SW1A)'],
  ['month', 'dates to year and month (2024-03)'],
  ['year', 'dates to the year (2024)'],
  ['round N', 'numbers to the nearest N (round 1000)'],
  ['suppress K', 'counts from 1 to K-1 become <K (small-cell suppression)'],
];
