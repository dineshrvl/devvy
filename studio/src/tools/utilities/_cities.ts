/** City search for the world clock: major cities mapped to IANA zones, merged with every zone the runtime knows. */

export interface Place { zone: string; city: string; country: string }

// "City|Country|Zone". A compact hand-written table of large and commonly searched cities.
const RAW = `Abu Dhabi|United Arab Emirates|Asia/Dubai
Accra|Ghana|Africa/Accra
Addis Ababa|Ethiopia|Africa/Addis_Ababa
Adelaide|Australia|Australia/Adelaide
Ahmedabad|India|Asia/Kolkata
Algiers|Algeria|Africa/Algiers
Almaty|Kazakhstan|Asia/Almaty
Amman|Jordan|Asia/Amman
Amsterdam|Netherlands|Europe/Amsterdam
Anchorage|United States|America/Anchorage
Ankara|Türkiye|Europe/Istanbul
Athens|Greece|Europe/Athens
Atlanta|United States|America/New_York
Auckland|New Zealand|Pacific/Auckland
Austin|United States|America/Chicago
Baghdad|Iraq|Asia/Baghdad
Baku|Azerbaijan|Asia/Baku
Bangkok|Thailand|Asia/Bangkok
Barcelona|Spain|Europe/Madrid
Beijing|China|Asia/Shanghai
Beirut|Lebanon|Asia/Beirut
Belgrade|Serbia|Europe/Belgrade
Bengaluru|India|Asia/Kolkata
Bangalore|India|Asia/Kolkata
Berlin|Germany|Europe/Berlin
Bogota|Colombia|America/Bogota
Boston|United States|America/New_York
Brasilia|Brazil|America/Sao_Paulo
Brisbane|Australia|Australia/Brisbane
Brussels|Belgium|Europe/Brussels
Bucharest|Romania|Europe/Bucharest
Budapest|Hungary|Europe/Budapest
Buenos Aires|Argentina|America/Argentina/Buenos_Aires
Cairo|Egypt|Africa/Cairo
Calgary|Canada|America/Edmonton
Cape Town|South Africa|Africa/Johannesburg
Caracas|Venezuela|America/Caracas
Casablanca|Morocco|Africa/Casablanca
Chennai|India|Asia/Kolkata
Chicago|United States|America/Chicago
Colombo|Sri Lanka|Asia/Colombo
Copenhagen|Denmark|Europe/Copenhagen
Dallas|United States|America/Chicago
Dar es Salaam|Tanzania|Africa/Dar_es_Salaam
Delhi|India|Asia/Kolkata
New Delhi|India|Asia/Kolkata
Denver|United States|America/Denver
Detroit|United States|America/Detroit
Dhaka|Bangladesh|Asia/Dhaka
Doha|Qatar|Asia/Qatar
Dubai|United Arab Emirates|Asia/Dubai
Dublin|Ireland|Europe/Dublin
Edinburgh|United Kingdom|Europe/London
Frankfurt|Germany|Europe/Berlin
Geneva|Switzerland|Europe/Zurich
Guangzhou|China|Asia/Shanghai
Hanoi|Vietnam|Asia/Bangkok
Havana|Cuba|America/Havana
Helsinki|Finland|Europe/Helsinki
Ho Chi Minh City|Vietnam|Asia/Ho_Chi_Minh
Hong Kong|Hong Kong|Asia/Hong_Kong
Honolulu|United States|Pacific/Honolulu
Houston|United States|America/Chicago
Hyderabad|India|Asia/Kolkata
Islamabad|Pakistan|Asia/Karachi
Istanbul|Türkiye|Europe/Istanbul
Jakarta|Indonesia|Asia/Jakarta
Jerusalem|Israel|Asia/Jerusalem
Johannesburg|South Africa|Africa/Johannesburg
Kabul|Afghanistan|Asia/Kabul
Karachi|Pakistan|Asia/Karachi
Kathmandu|Nepal|Asia/Kathmandu
Kinshasa|DR Congo|Africa/Kinshasa
Kolkata|India|Asia/Kolkata
Kuala Lumpur|Malaysia|Asia/Kuala_Lumpur
Kuwait City|Kuwait|Asia/Kuwait
Kyiv|Ukraine|Europe/Kyiv
Lagos|Nigeria|Africa/Lagos
Lahore|Pakistan|Asia/Karachi
Las Vegas|United States|America/Los_Angeles
Lima|Peru|America/Lima
Lisbon|Portugal|Europe/Lisbon
London|United Kingdom|Europe/London
Los Angeles|United States|America/Los_Angeles
Luxembourg|Luxembourg|Europe/Luxembourg
Madrid|Spain|Europe/Madrid
Manila|Philippines|Asia/Manila
Melbourne|Australia|Australia/Melbourne
Mexico City|Mexico|America/Mexico_City
Miami|United States|America/New_York
Milan|Italy|Europe/Rome
Minneapolis|United States|America/Chicago
Montevideo|Uruguay|America/Montevideo
Montreal|Canada|America/Toronto
Moscow|Russia|Europe/Moscow
Mumbai|India|Asia/Kolkata
Munich|Germany|Europe/Berlin
Muscat|Oman|Asia/Muscat
Nairobi|Kenya|Africa/Nairobi
New York|United States|America/New_York
Osaka|Japan|Asia/Tokyo
Oslo|Norway|Europe/Oslo
Ottawa|Canada|America/Toronto
Panama City|Panama|America/Panama
Paris|France|Europe/Paris
Perth|Australia|Australia/Perth
Philadelphia|United States|America/New_York
Phoenix|United States|America/Phoenix
Prague|Czechia|Europe/Prague
Pune|India|Asia/Kolkata
Reykjavik|Iceland|Atlantic/Reykjavik
Riga|Latvia|Europe/Riga
Rio de Janeiro|Brazil|America/Sao_Paulo
Riyadh|Saudi Arabia|Asia/Riyadh
Rome|Italy|Europe/Rome
Saint Petersburg|Russia|Europe/Moscow
Salt Lake City|United States|America/Denver
San Diego|United States|America/Los_Angeles
San Francisco|United States|America/Los_Angeles
San Jose|United States|America/Los_Angeles
San Juan|Puerto Rico|America/Puerto_Rico
Santiago|Chile|America/Santiago
Sao Paulo|Brazil|America/Sao_Paulo
Seattle|United States|America/Los_Angeles
Seoul|South Korea|Asia/Seoul
Shanghai|China|Asia/Shanghai
Shenzhen|China|Asia/Shanghai
Singapore|Singapore|Asia/Singapore
Sofia|Bulgaria|Europe/Sofia
Stockholm|Sweden|Europe/Stockholm
Sydney|Australia|Australia/Sydney
Taipei|Taiwan|Asia/Taipei
Tallinn|Estonia|Europe/Tallinn
Tashkent|Uzbekistan|Asia/Tashkent
Tbilisi|Georgia|Asia/Tbilisi
Tehran|Iran|Asia/Tehran
Tel Aviv|Israel|Asia/Jerusalem
Tokyo|Japan|Asia/Tokyo
Toronto|Canada|America/Toronto
Tunis|Tunisia|Africa/Tunis
Ulaanbaatar|Mongolia|Asia/Ulaanbaatar
Vancouver|Canada|America/Vancouver
Vienna|Austria|Europe/Vienna
Vilnius|Lithuania|Europe/Vilnius
Warsaw|Poland|Europe/Warsaw
Washington DC|United States|America/New_York
Wellington|New Zealand|Pacific/Auckland
Yangon|Myanmar|Asia/Yangon
Yerevan|Armenia|Asia/Yerevan
Zurich|Switzerland|Europe/Zurich`;

export const CITIES: Place[] = RAW.split('\n').map((l) => { const [city, country, zone] = l.split('|'); return { city, country, zone }; });

/** Common abbreviations people type. Each maps to one representative zone; several are ambiguous worldwide, so the label says which. */
export const ABBREVIATIONS: Record<string, [zone: string, meaning: string]> = {
  utc: ['UTC', 'Coordinated Universal Time'], gmt: ['UTC', 'Greenwich Mean Time'], z: ['UTC', 'Zulu time'],
  est: ['America/New_York', 'US Eastern'], edt: ['America/New_York', 'US Eastern'], et: ['America/New_York', 'US Eastern'],
  cst: ['America/Chicago', 'US Central'], cdt: ['America/Chicago', 'US Central'], ct: ['America/Chicago', 'US Central'],
  mst: ['America/Denver', 'US Mountain'], mdt: ['America/Denver', 'US Mountain'], mt: ['America/Denver', 'US Mountain'],
  pst: ['America/Los_Angeles', 'US Pacific'], pdt: ['America/Los_Angeles', 'US Pacific'], pt: ['America/Los_Angeles', 'US Pacific'],
  akst: ['America/Anchorage', 'Alaska'], hst: ['Pacific/Honolulu', 'Hawaii'],
  bst: ['Europe/London', 'British time'], wet: ['Europe/Lisbon', 'Western European'], cet: ['Europe/Paris', 'Central European'], cest: ['Europe/Paris', 'Central European'],
  eet: ['Europe/Athens', 'Eastern European'], eest: ['Europe/Athens', 'Eastern European'], msk: ['Europe/Moscow', 'Moscow time'],
  ist: ['Asia/Kolkata', 'India Standard Time'], pkt: ['Asia/Karachi', 'Pakistan'], gst: ['Asia/Dubai', 'Gulf Standard Time'],
  ict: ['Asia/Bangkok', 'Indochina'], sgt: ['Asia/Singapore', 'Singapore'], hkt: ['Asia/Hong_Kong', 'Hong Kong'], jst: ['Asia/Tokyo', 'Japan'], kst: ['Asia/Seoul', 'Korea'],
  awst: ['Australia/Perth', 'Australian Western'], acst: ['Australia/Adelaide', 'Australian Central'], aest: ['Australia/Sydney', 'Australian Eastern'], aedt: ['Australia/Sydney', 'Australian Eastern'],
  nzst: ['Pacific/Auckland', 'New Zealand'], nzdt: ['Pacific/Auckland', 'New Zealand'], brt: ['America/Sao_Paulo', 'Brasilia'], art: ['America/Argentina/Buenos_Aires', 'Argentina'],
  sast: ['Africa/Johannesburg', 'South Africa'], wat: ['Africa/Lagos', 'West Africa'], eat: ['Africa/Nairobi', 'East Africa'],
};

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_/.,-]+/g, ' ').replace(/\s+/g, ' ').trim();
export const zoneCity = (zone: string) => (zone.split('/').pop() ?? zone).replace(/_/g, ' ');

const okCache = new Map<string, boolean>();
/** Whether this runtime accepts a zone name. Lists from the runtime use older spellings (Asia/Calcutta), so membership is not enough. */
export function zoneOk(zone: string): boolean {
  let ok = okCache.get(zone);
  if (ok === undefined) { try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); ok = true; } catch { ok = false; } okCache.set(zone, ok); }
  return ok;
}

/**
 * Search cities, countries, zone names and abbreviations. `zones` is the runtime's own zone list;
 * every zone is findable by its name even when no city in the table uses it.
 */
export function searchPlaces(query: string, zones: string[], limit = 12): Place[] {
  const q = fold(query);
  if (!q) return [];
  const scored: { p: Place; score: number }[] = [];
  const seen = new Set<string>();
  const push = (p: Place, score: number) => { const k = `${p.zone}#${p.city}`; if (!seen.has(k)) { seen.add(k); scored.push({ p, score }); } };
  const abbr = ABBREVIATIONS[q];
  if (abbr) push({ zone: abbr[0], city: zoneCity(abbr[0]), country: `${q.toUpperCase()}: ${abbr[1]}` }, -1);
  for (const p of CITIES) {
    if (!zoneOk(p.zone)) continue;
    const c = fold(p.city), n = fold(p.country);
    if (c === q) push(p, 0);
    else if (c.startsWith(q)) push(p, 1);
    else if (c.split(' ').some((w) => w.startsWith(q))) push(p, 2);
    else if (n === q || n.startsWith(q)) push(p, fold(zoneCity(p.zone)) === c ? 3 : 3.5); // the city a zone is named after comes first
    else if (q.length >= 3 && (c.includes(q) || n.includes(q))) push(p, 5);
  }
  for (const z of zones) {
    const name = fold(z), city = fold(zoneCity(z));
    const score = city === q ? 0.5 : city.startsWith(q) ? 1.5 : name.split(' ').some((w) => w.startsWith(q)) ? 4 : q.length >= 3 && name.includes(q) ? 6 : -9;
    if (score === -9) continue;
    // Skip a bare zone when the table already offers the same city in that zone.
    if (scored.some((s) => s.p.zone === z && fold(s.p.city) === city)) continue;
    push({ zone: z, city: zoneCity(z), country: z.includes('/') ? z.split('/')[0].replace(/_/g, ' ') : 'Time zone' }, score);
  }
  return scored.sort((a, b) => a.score - b.score || a.p.city.localeCompare(b.p.city)).slice(0, limit).map((s) => s.p);
}

/** Clock entries are stored as "Zone" or "Zone#City, Country", so a chosen city keeps its name. */
export const placeKey = (p: Place) => (fold(zoneCity(p.zone)) === fold(p.city) ? p.zone : `${p.zone}#${p.city}`);
export function placeOf(key: string): { zone: string; label: string } {
  const [zone, label] = key.split('#');
  return { zone, label: label || zoneCity(zone) };
}
