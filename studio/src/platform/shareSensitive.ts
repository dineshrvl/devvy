/**
 * Before a result is shared: does it look like it holds secrets or personal details? Uses the same
 * detectors as the text redactor (tools/text/_redact.ts): keys and tokens, emails, phone numbers,
 * card numbers, IBANs, national ID numbers and random-looking strings. On the device, in the share
 * dialog's lazy chunk only.
 */
import { redact, type RedactOptions } from '~/tools/text/_redact';

const OPTIONS: RedactOptions = { secrets: true, emails: true, phones: true, cards: true, ibans: true, ids: 'all', entropy: true, style: 'label' };

export interface Sensitive {
  /** The plain names of what was found ("AWS access key ID", "Email address"), each once. */
  kinds: string[];
  /** How many matches. */
  count: number;
}

/** What looks private in `texts`, or null when nothing does. */
export function findSensitive(...texts: string[]): Sensitive | null {
  const kinds = new Set<string>();
  let count = 0;
  for (const t of texts) {
    if (!t) continue;
    const r = redact(t, OPTIONS);
    for (const f of r.findings) kinds.add(f.name);
    count += r.findings.length;
  }
  return count ? { kinds: [...kinds], count } : null;
}

/** The text with what looks private replaced by labels ([EMAIL], [AWS_KEY]…). */
export const redactForShare = (text: string): string => redact(text, OPTIONS).value;
