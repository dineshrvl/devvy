/**
 * The national ID types that ids.ts checks: names and examples only, so option lists and samples can be
 * built without loading the check functions (docs/perf/tool-load.md). ids.ts adds the rules to each.
 */
export interface IdMeta {
  /** Stable id: country code and short name ("in-aadhaar"). */
  id: string;
  /** ISO 3166 country code. */
  cc: string;
  country: string;
  name: string;
  /** A made-up value that passes the check, for help text and tests. */
  example: string;
}

export const ID_META: IdMeta[] = [
  { id: 'in-aadhaar', cc: 'IN', country: 'India', name: 'Aadhaar number', example: '2341 2341 2346' },
  { id: 'in-pan', cc: 'IN', country: 'India', name: 'PAN (Permanent Account Number)', example: 'ACUPA7085R' },
  { id: 'us-ssn', cc: 'US', country: 'United States', name: 'Social Security number (SSN)', example: '536-90-4399' },
  { id: 'us-itin', cc: 'US', country: 'United States', name: 'Individual Taxpayer Identification Number (ITIN)', example: '912-70-1234' },
  { id: 'gb-nino', cc: 'GB', country: 'United Kingdom', name: 'National Insurance number', example: 'AB 12 34 56 C' },
  { id: 'gb-nhs', cc: 'GB', country: 'United Kingdom', name: 'NHS number', example: '943 476 5870' },
  { id: 'ca-sin', cc: 'CA', country: 'Canada', name: 'Social Insurance Number (SIN)', example: '123 456 782' },
  { id: 'br-cpf', cc: 'BR', country: 'Brazil', name: 'CPF', example: '390.533.447-05' },
  { id: 'br-cnpj', cc: 'BR', country: 'Brazil', name: 'CNPJ (company number)', example: '16.727.230/0001-97' },
  { id: 'za-id', cc: 'ZA', country: 'South Africa', name: 'ID number', example: '7503305044089' },
  { id: 'sg-nric', cc: 'SG', country: 'Singapore', name: 'NRIC or FIN', example: 'S1234567D' },
  { id: 'es-dni', cc: 'ES', country: 'Spain', name: 'DNI', example: '54362315-K' },
  { id: 'es-nie', cc: 'ES', country: 'Spain', name: 'NIE (foreigner number)', example: 'X-2482300-W' },
  { id: 'it-cf', cc: 'IT', country: 'Italy', name: 'Codice fiscale', example: 'RCCMNL83S18D969H' },
  { id: 'nl-bsn', cc: 'NL', country: 'Netherlands', name: 'BSN (citizen service number)', example: '111222333' },
  { id: 'be-nn', cc: 'BE', country: 'Belgium', name: 'National register number', example: '85.07.30-033.28' },
  { id: 'fr-nir', cc: 'FR', country: 'France', name: 'Social security number (NIR)', example: '2 95 10 99 126 111 93' },
  { id: 'pl-pesel', cc: 'PL', country: 'Poland', name: 'PESEL', example: '44051401359' },
  { id: 'se-pnr', cc: 'SE', country: 'Sweden', name: 'Personnummer', example: '880320-0016' },
  { id: 'fi-hetu', cc: 'FI', country: 'Finland', name: 'Personal identity code (HETU)', example: '131052-308T' },
  { id: 'de-idnr', cc: 'DE', country: 'Germany', name: 'Tax ID (Steuer-ID)', example: '36 574 261 809' },
  { id: 'pt-nif', cc: 'PT', country: 'Portugal', name: 'NIF (tax number)', example: '501 964 843' },
  { id: 'ie-pps', cc: 'IE', country: 'Ireland', name: 'PPS number', example: '6433435OA' },
  { id: 'no-fnr', cc: 'NO', country: 'Norway', name: 'Fødselsnummer', example: '151086 95088' },
  { id: 'cn-ric', cc: 'CN', country: 'China', name: 'Resident identity card number', example: '360426199101010071' },
  { id: 'jp-mynumber', cc: 'JP', country: 'Japan', name: 'Individual Number (My Number)', example: '6214 9832 0257' },
  { id: 'kr-rrn', cc: 'KR', country: 'South Korea', name: 'Resident registration number', example: '971013-9019902' },
  { id: 'mx-curp', cc: 'MX', country: 'Mexico', name: 'CURP', example: 'BOXW310820HNERXN09' },
  { id: 'cl-rut', cc: 'CL', country: 'Chile', name: 'RUT / RUN', example: '12.531.909-2' },
  { id: 'ar-cuit', cc: 'AR', country: 'Argentina', name: 'CUIT / CUIL', example: '20-05536168-2' },
  { id: 'il-id', cc: 'IL', country: 'Israel', name: 'Identity number (Teudat Zehut)', example: '039337423' },
  { id: 'tr-tckn', cc: 'TR', country: 'Türkiye', name: 'T.C. Kimlik No', example: '17291716060' },
  { id: 'ae-eid', cc: 'AE', country: 'United Arab Emirates', name: 'Emirates ID number', example: '784-1990-1234567-1' },
];

/** Countries with an ID type, as [code, name], by name. */
export const ID_COUNTRIES: [string, string][] = [...new Map(ID_META.map((t) => [t.cc, t.country]))].sort((a, b) => a[1].localeCompare(b[1]));
