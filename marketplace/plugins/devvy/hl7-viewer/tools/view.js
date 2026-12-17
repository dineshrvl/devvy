// HL7 v2 message viewer. Reads structure only: no profile validation, no code lookups.
const NAMES = {
  MSH: ['Field separator', 'Encoding characters', 'Sending application', 'Sending facility', 'Receiving application', 'Receiving facility', 'Date/time of message', 'Security', 'Message type', 'Message control ID', 'Processing ID', 'Version ID', 'Sequence number', 'Continuation pointer', 'Accept acknowledgment type', 'Application acknowledgment type', 'Country code', 'Character set'],
  EVN: ['Event type code', 'Recorded date/time', 'Date/time planned event', 'Event reason code', 'Operator ID', 'Event occurred'],
  PID: ['Set ID', 'Patient ID (external)', 'Patient identifier list', 'Alternate patient ID', 'Patient name', "Mother's maiden name", 'Date/time of birth', 'Administrative sex', 'Patient alias', 'Race', 'Patient address', 'County code', 'Phone number (home)', 'Phone number (business)', 'Primary language', 'Marital status', 'Religion', 'Patient account number', 'SSN number', "Driver's licence number"],
  PV1: ['Set ID', 'Patient class', 'Assigned patient location', 'Admission type', 'Preadmit number', 'Prior patient location', 'Attending doctor', 'Referring doctor', 'Consulting doctor', 'Hospital service', 'Temporary location', 'Preadmit test indicator', 'Re-admission indicator', 'Admit source', 'Ambulatory status', 'VIP indicator', 'Admitting doctor', 'Patient type', 'Visit number', 'Financial class'],
  NK1: ['Set ID', 'Name', 'Relationship', 'Address', 'Phone number', 'Business phone number', 'Contact role'],
  ORC: ['Order control', 'Placer order number', 'Filler order number', 'Placer group number', 'Order status', 'Response flag', 'Quantity/timing', 'Parent', 'Date/time of transaction', 'Entered by', 'Verified by', 'Ordering provider'],
  OBR: ['Set ID', 'Placer order number', 'Filler order number', 'Universal service identifier', 'Priority', 'Requested date/time', 'Observation date/time', 'Observation end date/time', 'Collection volume', 'Collector identifier', 'Specimen action code', 'Danger code', 'Relevant clinical information', 'Specimen received date/time', 'Specimen source', 'Ordering provider'],
  OBX: ['Set ID', 'Value type', 'Observation identifier', 'Observation sub-ID', 'Observation value', 'Units', 'References range', 'Abnormal flags', 'Probability', 'Nature of abnormal test', 'Observation result status', 'Effective date of reference range', 'User defined access checks', 'Date/time of the observation'],
  NTE: ['Set ID', 'Source of comment', 'Comment', 'Comment type'],
  AL1: ['Set ID', 'Allergen type code', 'Allergen code/description', 'Allergy severity code', 'Allergy reaction code', 'Identification date'],
  DG1: ['Set ID', 'Diagnosis coding method', 'Diagnosis code', 'Diagnosis description', 'Diagnosis date/time', 'Diagnosis type'],
  IN1: ['Set ID', 'Insurance plan ID', 'Insurance company ID', 'Insurance company name', 'Insurance company address'],
  MSA: ['Acknowledgment code', 'Message control ID', 'Text message', 'Expected sequence number', 'Delayed acknowledgment type', 'Error condition'],
  ERR: ['Error code and location', 'Error location', 'HL7 error code', 'Severity', 'Application error code'],
  SCH: ['Placer appointment ID', 'Filler appointment ID', 'Occurrence number', 'Placer group number', 'Schedule ID', 'Event reason', 'Appointment reason', 'Appointment type', 'Appointment duration', 'Appointment duration units'],
};

const text = input.replace(/^\uFEFF/, '').replace(/^\x0b/, '').replace(/\x1c\r?$/, '').trim();
if (!text) return '';
if (!/^(MSH|FHS|BHS)/.test(text)) throw new Error('An HL7 v2 message starts with MSH (or FHS/BHS for a batch). This text starts with "' + text.slice(0, 12) + '".');

const fieldSep = text[3];
const enc = text.slice(4, text.indexOf(fieldSep, 4) < 0 ? 8 : text.indexOf(fieldSep, 4));
const comp = enc[0] || '^', rep = enc[1] || '~', esc = enc[2] || '\\', sub = enc[3] || '&';

const unescape = (s) => {
  if (!s.includes(esc)) return s;
  const map = { F: fieldSep, S: comp, T: sub, R: rep, E: esc, '.br': '\n' };
  let out = '';
  const parts = s.split(esc);
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) { out += parts[i]; continue; }
    if (i === parts.length - 1) { out += esc + parts[i]; break; }
    const k = parts[i];
    if (map[k] !== undefined) out += map[k];
    else if (/^X[0-9A-Fa-f]+$/.test(k)) out += String.fromCharCode(...(k.slice(1).match(/../g) || []).map((h) => parseInt(h, 16)));
    else out += esc + k + esc;
  }
  return out;
};

const segments = text.split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
  const name = line.slice(0, 3);
  const header = name === 'MSH' || name === 'FHS' || name === 'BHS';
  const raw = line.split(fieldSep);
  // In a header segment field 1 is the separator itself and field 2 the encoding characters.
  const fields = header ? [fieldSep, raw[1] ?? '', ...raw.slice(2)] : raw.slice(1);
  return { name, header, fields };
});

if (options.json) {
  const value = (f) => {
    const reps = f.split(rep).map((r) => {
      const cs = r.split(comp).map((c) => { const ss = c.split(sub).map(unescape); return ss.length > 1 ? ss : ss[0]; });
      return cs.length > 1 ? cs : cs[0];
    });
    return reps.length > 1 ? reps : reps[0];
  };
  return segments.map((s) => ({
    segment: s.name,
    fields: Object.fromEntries(s.fields.map((f, i) => [s.name + '-' + (i + 1), s.header && i < 2 ? f : value(f)]).filter(([, v]) => options.empty || v !== '')),
  }));
}

const rows = [];
const counts = {};
for (const s of segments) {
  counts[s.name] = (counts[s.name] || 0) + 1;
  const label = counts[s.name] > 1 || segments.filter((x) => x.name === s.name).length > 1 ? s.name + ' #' + counts[s.name] : s.name;
  s.fields.forEach((f, i) => {
    const pos = s.name + '-' + (i + 1);
    const fname = (NAMES[s.name] || [])[i] || '';
    if (f === '') { if (options.empty) rows.push([label, pos, fname, '']); return; }
    if (!options.components || (s.header && i < 2)) { rows.push([label, pos, fname, s.header && i < 2 ? f : unescape(f)]); return; }
    const reps = f.split(rep);
    reps.forEach((r, ri) => {
      const base = reps.length > 1 ? pos + '[' + (ri + 1) + ']' : pos;
      const cs = r.split(comp);
      if (cs.length === 1 && !r.includes(sub)) { rows.push([label, base, fname, unescape(r)]); return; }
      cs.forEach((c, ci) => {
        if (c === '' && !options.empty) return;
        const ss = c.split(sub);
        if (ss.length === 1) rows.push([label, base + '.' + (ci + 1), fname, unescape(c)]);
        else ss.forEach((x, si) => { if (x !== '' || options.empty) rows.push([label, base + '.' + (ci + 1) + '.' + (si + 1), fname, unescape(x)]); });
      });
    });
  });
}
return { $output: 'table', columns: ['Segment', 'Position', 'Field', 'Value'], rows, filename: 'hl7-message.csv' };
