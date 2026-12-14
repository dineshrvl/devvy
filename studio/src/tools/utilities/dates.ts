import { defineTool, Idle, type OptionSpec } from '~/core/types';
import { kv, need, sig } from './_util';
import {
  addDays, addMonths, addWorkingDays, calendarDiff, clockText, dayOfYear, dayText, daysBetween, diffText, durationWords, isLeap, isoDuration, isoWeek, localZone, longDay,
  meetingSlots, meetingWindows, nowText, offsetText, parseDay, resolveZone, parseHolidays, parseLocal, sumDurations, todayText, WEEKDAYS, workingDays, zonedToInstant, zoneList, zoneOffset,
} from './_dates';

const pad = (n: number, w = 2) => String(Math.abs(Math.trunc(n))).padStart(w, '0');
const count = (n: number) => n.toLocaleString('en-US');
/** A number with its noun, singular for exactly one: "1 day", "2 days", "0 days", "1,200 weeks". */
export const plural = (n: number, word: string, many = `${word}s`) => `${count(n)} ${Math.abs(n) === 1 ? word : many}`;
const WEEKENDS = [{ value: '0,6', label: 'Saturday and Sunday' }, { value: '5,6', label: 'Friday and Saturday' }, { value: '0', label: 'Sunday only' }, { value: '5', label: 'Friday only' }, { value: '', label: 'No weekend' }];
const weekendOf = (v: string) => String(v ?? '').split(',').filter(Boolean).map(Number);
const holidaysOpt: OptionSpec = { id: 'holidays', label: 'Holidays to skip (optional)', kind: 'text', multiline: true, placeholder: '2026-12-25\n2027-01-01', help: 'One date per line, as YYYY-MM-DD.' };
const plusDays = (n: number) => dayText(addDays(parseDay(todayText()), n));

/**
 * Any reasonable date text, or a Unix time in seconds or milliseconds. Blank means now.
 * ISO-style text with no zone or offset (2026-03-09 or 2026-03-09T14:30) is read as wall-clock time in `zone`.
 */
export function parseAnyDate(src: string, zone = localZone()): Date {
  const s = String(src ?? '').trim();
  if (!s) return new Date();
  if (/^-?\d{1,11}(\.\d+)?$/.test(s)) return new Date(Number(s) * 1000);
  if (/^-?\d{12,16}$/.test(s)) return new Date(Number(s));
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?)?$/);
  if (m) {
    const check = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)));
    if (check.getUTCMonth() !== +m[2] - 1 || check.getUTCDate() !== +m[3] || +(m[4] ?? 0) > 23 || +(m[5] ?? 0) > 59 || +(m[6] ?? 0) > 59) throw new Error(`"${s}" is not a date in the calendar.`);
    return new Date(zonedToInstant(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), zone) + +(m[6] ?? 0) * 1000 + Math.round(Number(m[7] ?? 0) * 1000));
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) throw new Error(`"${s}" could not be read as a date. Try 2026-03-09T14:30:00Z, 9 March 2026 14:30, or a Unix time.`);
  return d;
}

/**
 * The common machine-readable forms of an instant. The forms that depend on a calendar day (date only, week date,
 * ordinal date) and the form with an offset are worked out in `zone`; the rest are UTC by definition.
 */
export function isoForms(d: Date, zone = localZone()) {
  const off = zoneOffset(zone, d.getTime());
  // The wall clock in the zone, held in the UTC fields of a Date.
  const wall = new Date(d.getTime() + off);
  const day = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()));
  const w = isoWeek(day);
  return {
    zone,
    offset: offsetText(off),
    utc: d.toISOString(),
    utcSeconds: d.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    local: `${wall.toISOString().slice(0, 19)}${offsetText(off)}`,
    date: dayText(day),
    utcDate: d.toISOString().slice(0, 10),
    basic: d.toISOString().replace(/[-:]|\.\d{3}/g, ''),
    week: `${w.year}-W${pad(w.week)}-${w.weekday}`,
    ordinal: `${day.getUTCFullYear()}-${pad(dayOfYear(day), 3)}`,
    rfc2822: d.toUTCString().replace('GMT', '+0000'),
    http: d.toUTCString(),
    unix: Math.floor(d.getTime() / 1000),
    unixMs: d.getTime(),
  };
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31556952], ['month', 2629746], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]];
/** "3 days ago" or "in 2 hours" for a gap in seconds (negative is the past). */
export function relativeText(seconds: number, locale = 'en', style: Intl.RelativeTimeFormatStyle = 'long', numeric: 'auto' | 'always' = 'auto'): string {
  const f = new Intl.RelativeTimeFormat(locale, { style, numeric });
  const abs = Math.abs(seconds);
  for (const [unit, size] of UNITS) if (abs >= size || unit === 'second') return f.format(Math.trunc(seconds / size), unit);
  return '';
}

const ZONES = [...new Set([localZone(), ...zoneList()])];
const zoneChoices = ZONES.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }));
const COMMON = ['UTC', 'America/Los_Angeles', 'America/Chicago', 'America/New_York', 'America/Sao_Paulo', 'Europe/London', 'Europe/Berlin', 'Africa/Johannesburg', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland'];
const inZone = (ts: number, zone: string) => new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts));

export default defineTool({
  id: 'dates-time', name: 'Dates and Time', category: 'utilities', icon: 'CalendarDays',
  description: 'Differences between dates, working days, week numbers, ages, durations, formats and time zones.',
  keywords: ['date', 'calendar', 'time', 'days between'],
  modes: [
    { id: 'date-difference', name: 'Date difference',
      help: {
        summary: 'Counts the time between two dates as years, months and days, and as total days, weeks, weekdays and hours. It counts whole calendar months first and then the days left over. A month runs to the same day number in the next month, or to that month\'s last day when it is shorter, so 31 January to the last day of February is one month. Use it for the length of a project, a notice period or the days left until an event.',
        example: { input: 'From 2026-01-01 to 2026-12-25', output: 'Difference 11 months, 24 days\nDays 358' },
        notes: [
          'The last day is not counted unless you turn on "Count the last day too".',
          'The order of the dates does not matter. An empty date means today.',
          'Weekdays here are Monday to Friday with no holidays taken out. Use Working days for other weekends or to skip holidays.',
          'Hours, minutes and seconds are the day count multiplied up. They do not allow for a time of day or for clocks changing.',
        ],
      },
      description: 'Time between two dates in years, months, days and weeks. Leave the end blank to count to today.', keywords: ['days between', 'days until', 'countdown to date', 'how long'],
      options: [{ id: 'start', label: 'From', kind: 'date', default: todayText() }, { id: 'end', label: 'To', kind: 'date', default: plusDays(100), docDefault: 'today + 100 days' },
        { id: 'inclusive', label: 'Count the last day too', kind: 'toggle', help: 'Off counts the nights between the dates (Monday to Friday is 4 days). On counts both end days (5 days).' }],
      run: ({ opt }) => {
        const a = parseDay(opt.start, 'The first date');
        let b = parseDay(opt.end, 'The second date');
        const back = b < a;
        if (opt.inclusive) b = addDays(b, back ? -1 : 1);
        const d = calendarDiff(a, b), w = workingDays(a < b ? a : b, a < b ? b : a, [0, 6], new Set(), false);
        const today = parseDay(todayText()), until = daysBetween(today, parseDay(opt.end));
        return kv([{ label: 'Difference', value: diffText(d), hint: back ? 'The second date is earlier than the first' : undefined }, { label: 'Days', value: count(d.totalDays) },
          { label: 'Weeks', value: `${plural(Math.floor(d.totalDays / 7), 'week')}, ${plural(d.totalDays % 7, 'day')}` }, { label: 'Months', value: `${plural(d.years * 12 + d.months, 'month')}, ${plural(d.days, 'day')}` },
          { label: 'Weekdays (Mon to Fri)', value: count(w.working) }, { label: 'Weekend days', value: count(w.weekendDays) },
          { label: 'Hours', value: count(d.totalDays * 24) }, { label: 'Minutes', value: count(d.totalDays * 1440) }, { label: 'Seconds', value: count(d.totalDays * 86400) },
          { label: 'From', value: longDay(a) }, { label: 'To', value: longDay(parseDay(opt.end)) },
          { label: 'Second date from today', value: until === 0 ? 'Today' : until > 0 ? `In ${plural(until, 'day')}` : `${plural(-until, 'day')} ago` }]);
      } },

    { id: 'add-days', name: 'Add or subtract days',
      help: {
        summary: 'Finds the date a number of days, working days, weeks, months or years before or after a starting date. Use it for deadlines, due dates and "90 days from today".',
        example: { input: 'Start 2026-01-31, add 1 month', output: 'ISO date 2026-02-28', note: 'February has no 31st, so the result is its last day.' },
        notes: [
          'Adding months or years keeps the day of the month where it can, and falls back to the last day of a shorter month.',
          'Working days skip the weekend you choose and any holidays you list. The start date itself is not counted, so 1 working day after a Friday is the following Monday.',
          'No public holidays are built in. Add your own, one date per line as YYYY-MM-DD.',
          'The amount is rounded to a whole number.',
        ],
      },
      description: 'The date a number of days, weeks, months or years before or after another date.', keywords: ['date plus days', 'days from today', 'days from now', 'business days from'],
      options: [{ id: 'start', label: 'Start date', kind: 'date', default: todayText() },
        { id: 'dir', label: 'Direction', kind: 'select', default: 'add', choices: [{ value: 'add', label: 'Add' }, { value: 'sub', label: 'Subtract' }] },
        { id: 'n', label: 'Amount', kind: 'number', default: 90, min: 0, step: 1 },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'days', choices: [{ value: 'days', label: 'Days' }, { value: 'work', label: 'Working days' }, { value: 'weeks', label: 'Weeks' }, { value: 'months', label: 'Months' }, { value: 'years', label: 'Years' }] },
        { id: 'weekend', label: 'Weekend', kind: 'select', default: '0,6', choices: WEEKENDS.slice(0, 4), showIf: (o) => o.unit === 'work' },
        { ...holidaysOpt, showIf: (o) => o.unit === 'work' }],
      run: ({ opt }) => {
        const a = parseDay(opt.start, 'The start date'), n = Math.round(need(opt, 'n', 'an amount')) * (opt.dir === 'sub' ? -1 : 1);
        if (Math.abs(n) > 3650000) throw new Error('That amount is too large.');
        const r = opt.unit === 'work' ? addWorkingDays(a, n, weekendOf(opt.weekend), parseHolidays(opt.holidays)) : opt.unit === 'months' ? addMonths(a, n) : opt.unit === 'years' ? addMonths(a, n * 12) : addDays(a, n * (opt.unit === 'weeks' ? 7 : 1));
        if (isNaN(r.getTime())) throw new Error('The result is outside the range of dates that can be shown.');
        const w = isoWeek(r), gap = daysBetween(parseDay(todayText()), r);
        return kv([{ label: 'Result', value: longDay(r) }, { label: 'ISO date', value: dayText(r) }, { label: 'Day of the week', value: WEEKDAYS[r.getUTCDay()] },
          { label: 'Calendar days moved', value: count(Math.abs(daysBetween(a, r))) }, { label: 'Week number', value: `Week ${w.week} of ${w.year}` },
          { label: 'From today', value: gap === 0 ? 'Today' : gap > 0 ? `In ${plural(gap, 'day')}` : `${plural(-gap, 'day')} ago` }]);
      } },

    { id: 'working-days', name: 'Working days',
      help: {
        summary: 'Counts the working (business) days between two dates, leaving out weekends and any holidays you list. Use it for delivery estimates, leave requests and project plans.',
        steps: [
          'Choose the two dates.',
          'Choose which days are the weekend where you work.',
          'List public holidays and other days off, one per line as YYYY-MM-DD.',
        ],
        example: { input: 'From 2026-12-21 to 2026-12-31, weekend Saturday and Sunday, last day counted, holiday 2026-12-25', output: 'Working days 8' },
        notes: [
          'No public holidays are built in, because they differ by country and region.',
          'A holiday that falls on a weekend is not taken off twice.',
          'Both end dates are counted by default. Turn off "Count the last day too" to leave the last one out.',
          'The range must be under 400 years.',
        ],
      },
      description: 'Business days between two dates, leaving out weekends and your own list of holidays.', keywords: ['business days', 'weekdays', 'workdays', 'net days'],
      options: [{ id: 'start', label: 'From', kind: 'date', default: todayText() }, { id: 'end', label: 'To', kind: 'date', default: plusDays(30), docDefault: 'today + 30 days' },
        { id: 'weekend', label: 'Weekend', kind: 'select', default: '0,6', choices: WEEKENDS }, { id: 'inclusive', label: 'Count the last day too', kind: 'toggle', default: true, help: 'On counts both the first and the last date when they are working days.' }, holidaysOpt],
      run: ({ opt }) => {
        const a = parseDay(opt.start, 'The first date'), b = parseDay(opt.end, 'The second date');
        const r = workingDays(a, b, weekendOf(opt.weekend), parseHolidays(opt.holidays), !!opt.inclusive);
        return kv([{ label: 'Working days', value: count(r.working) }, { label: 'Calendar days', value: count(r.total) }, { label: 'Weekend days', value: count(r.weekendDays) },
          { label: 'Holidays on working days', value: count(r.holidayDays) }, { label: 'Working weeks', value: sig(r.working / Math.max(1, 7 - weekendOf(opt.weekend).length), 4) },
          { label: 'Working hours at 8 a day', value: count(r.working * 8) }, { label: 'From', value: longDay(a < b ? a : b) }, { label: 'To', value: longDay(a < b ? b : a) }]);
      } },

    { id: 'week-number', name: 'Week number',
      help: {
        summary: 'Gives the week number of a date under ISO 8601, the international standard used in most of Europe and in business calendars, along with the day of the year, the quarter and whether it is a leap year.',
        example: { input: '2026-03-09', output: 'ISO week: Week 11\nISO week date 2026-W11-1\nDay of the year 68 of 365' },
        notes: [
          'ISO weeks start on Monday, and week 1 is the week that contains the first Thursday of the year. So the first days of January can belong to week 52 or 53 of the previous year, and the last days of December to week 1 of the next.',
          'The US week number follows a different rule: weeks start on Sunday and week 1 is the week containing 1 January. Check which one the other person means.',
          'In the ISO week date, the last digit is the day of the week, from 1 for Monday to 7 for Sunday.',
        ],
      },
      description: 'ISO week number, day of the year and quarter for any date.', keywords: ['iso week', 'calendar week', 'day of year', 'quarter'],
      options: [{ id: 'date', label: 'Date', kind: 'date', default: todayText() }],
      run: ({ opt }) => {
        const d = parseDay(opt.date), w = isoWeek(d), y = d.getUTCFullYear(), doy = dayOfYear(d), len = isLeap(y) ? 366 : 365;
        const monday = addDays(d, 1 - w.weekday);
        const jan1 = new Date(Date.UTC(y, 0, 1)), us = Math.floor((doy - 1 + jan1.getUTCDay()) / 7) + 1;
        const weeksInYear = isoWeek(new Date(Date.UTC(w.year, 11, 28))).week;
        return kv([{ label: 'ISO week', value: `Week ${w.week}`, hint: `of ${weeksInYear} in ${w.year}` }, { label: 'ISO week date', value: `${w.year}-W${pad(w.week)}-${w.weekday}` },
          { label: 'Week runs', value: `${dayText(monday)} to ${dayText(addDays(monday, 6))}`, hint: 'Monday to Sunday' },
          { label: 'US week number', value: `Week ${us}`, hint: 'Weeks start on Sunday; week 1 contains 1 January' },
          { label: 'Day of the week', value: WEEKDAYS[d.getUTCDay()] }, { label: 'Day of the year', value: `${doy} of ${len}` }, { label: 'Days left in the year', value: String(len - doy) },
          { label: 'Quarter', value: `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${y}` }, { label: 'Leap year', value: isLeap(y) ? 'Yes' : 'No' }, { label: 'Date', value: longDay(d) }]);
      } },

    { id: 'age-calculator', name: 'Age',
      help: {
        summary: 'Works out an exact age in years, months and days from a date of birth, on today\'s date or any other date, and counts the days to the next birthday. It counts whole calendar years and months since the birth date, then the days left over.',
        example: { input: 'Date of birth 1990-06-15, age on 2026-12-06', output: 'Age 36 years\nExact age 36 years, 5 months, 21 days' },
        notes: [
          'Change "Age on" to find an age on a past or future date, for example on a school or retirement cut-off date.',
          'Someone born on 29 February has their birthday counted on 28 February in years that are not leap years.',
          'Hours are the day count times 24. The time of birth is not taken into account.',
        ],
      },
      description: 'Exact age in years, months and days, and the time to the next birthday.', keywords: ['birthday', 'how old', 'date of birth'],
      options: [{ id: 'birth', label: 'Date of birth', kind: 'date', default: '1990-06-15' }, { id: 'on', label: 'Age on', kind: 'date', default: todayText() }],
      run: ({ opt }) => {
        const b = parseDay(opt.birth, 'The date of birth'), on = parseDay(opt.on, 'The second date');
        if (b > on) throw new Error('The date of birth is after the other date.');
        const d = calendarDiff(b, on);
        let next = addMonths(b, (d.years + 1) * 12);
        if (daysBetween(on, addMonths(b, d.years * 12)) === 0) next = on;
        const to = daysBetween(on, next);
        return kv([{ label: 'Age', value: plural(d.years, 'year'), hint: diffText(d) }, { label: 'Exact age', value: diffText(d) },
          { label: 'Months', value: `${plural(d.years * 12 + d.months, 'month')}, ${plural(d.days, 'day')}` }, { label: 'Weeks', value: `${plural(Math.floor(d.totalDays / 7), 'week')}, ${plural(d.totalDays % 7, 'day')}` },
          { label: 'Days', value: count(d.totalDays) }, { label: 'Hours', value: count(d.totalDays * 24) },
          { label: 'Born on a', value: WEEKDAYS[b.getUTCDay()] },
          { label: 'Next birthday', value: to === 0 ? 'Today' : `In ${plural(to, 'day')}`, hint: `${longDay(next)}, turning ${to === 0 ? d.years : d.years + 1}` }]);
      } },

    { id: 'duration-calculator', name: 'Duration sum',
      help: {
        summary: 'Adds and subtracts lengths of time written in almost any form and gives the total. Use it to total a timesheet, add up video or track lengths, or convert a duration to ISO 8601 (the machine-readable form such as PT1H30M).',
        steps: [
          'Type the durations joined by + or -, or put one on each line to add them.',
          'Read the total as a clock time, in words, and as seconds, minutes, hours or days.',
          'Open "Each term" to check how every entry was read.',
        ],
        example: { input: '1h 30m + 2:20:00 + 45 min - 90s', output: 'Total 4:33:30\nISO 8601 PT4H33M30S' },
        notes: [
          'Two numbers with a colon are read as hours:minutes, so 1:45 is 1 hour 45 minutes. Three are hours:minutes:seconds and four are days:hours:minutes:seconds.',
          'A number on its own is seconds.',
          'Units understood: weeks, days, hours, minutes, seconds and milliseconds, with common short forms (w, d, h, m, s, ms, min, hr, sec). Months and years are not accepted because their length varies.',
          'The total can be negative when more is taken away than added.',
        ],
      },
      description: 'Add and subtract durations written in any common form, and get the total as a clock time and as ISO 8601.', keywords: ['add durations', 'iso 8601 duration', 'timesheet', 'hours and minutes'],
      options: [{ id: 'expr', label: 'Durations', kind: 'text', multiline: true, default: '1h 30m + 2:20:00 + 45 min - 90s',
        help: 'Join with + or -, or put one per line. Forms: 1h 30m, 2:20:00, 1:45 (hours:minutes), 90 min, PT1H30M. A bare number is seconds.' }],
      run: ({ opt }) => {
        if (!String(opt.expr ?? '').trim()) throw new Idle('Enter one or more durations');
        const r = sumDurations(opt.expr), t = r.total, a = Math.abs(t);
        return { kind: 'multi', parts: [
          { title: 'Total', output: kv([{ label: 'Total', value: clockText(t), hint: durationWords(t) }, { label: 'ISO 8601', value: isoDuration(t) }, { label: 'In words', value: durationWords(t) },
            { label: 'Seconds', value: sig(t) }, { label: 'Minutes', value: sig(t / 60) }, { label: 'Hours', value: sig(t / 3600) }, { label: 'Days', value: sig(t / 86400) },
            { label: 'Work days of 8 hours', value: sig(a / 28800, 4) }, { label: 'Terms', value: String(r.terms.length) }]) },
          { title: 'Each term', output: { kind: 'table', columns: ['Term', 'Seconds', 'As a clock time'], rows: r.terms.map((x) => [x.text, x.seconds, clockText(x.seconds)]) } },
        ] };
      } },

    { id: 'time-calculator', name: 'Time arithmetic',
      help: {
        summary: 'Adds or subtracts two amounts of hours, minutes and seconds. The result is shown as a duration and as a time of day, so it answers both "how long in total?" and "what time will it be?".',
        example: { input: '9 h 45 min 0 s, add 2 h 30 min 15 s', output: 'Result 12:15:15\nHours as a decimal 12.254167' },
        notes: [
          'To find a clock time, enter the starting time as the first value and the length as the second. Past midnight, "As a time of day" wraps round and shows how many days it moved, for example 01:30:00 (+1 day).',
          'Minutes and seconds may be above 59, and decimals are accepted; they are carried over for you.',
          '"Repeat the second value" multiplies it before adding or subtracting.',
        ],
      },
      description: 'Add or subtract hours, minutes and seconds, as a duration and as a time of day.', keywords: ['add time', 'subtract time', 'hours minutes seconds', 'clock'],
      options: [{ id: 'h1', label: 'Hours', kind: 'number', default: 9, unit: 'h' }, { id: 'm1', label: 'Minutes', kind: 'number', default: 45, unit: 'min' }, { id: 's1', label: 'Seconds', kind: 'number', default: 0, unit: 's' },
        { id: 'op', label: 'Operation', kind: 'select', default: 'add', choices: [{ value: 'add', label: 'Add' }, { value: 'sub', label: 'Subtract' }] },
        { id: 'h2', label: 'Hours', kind: 'number', default: 2, unit: 'h' }, { id: 'm2', label: 'Minutes', kind: 'number', default: 30, unit: 'min' }, { id: 's2', label: 'Seconds', kind: 'number', default: 15, unit: 's' },
        { id: 'times', label: 'Repeat the second value', kind: 'number', default: 1, min: 0, unit: 'times', help: 'For example 5 to add it five times.' }],
      run: ({ opt }) => {
        const a = need(opt, 'h1', 'the hours') * 3600 + need(opt, 'm1', 'the minutes') * 60 + need(opt, 's1', 'the seconds');
        const b = (need(opt, 'h2', 'the hours') * 3600 + need(opt, 'm2', 'the minutes') * 60 + need(opt, 's2', 'the seconds')) * need(opt, 'times', 'the repeat count');
        const t = opt.op === 'sub' ? a - b : a + b;
        const dayShift = Math.floor(t / 86400), tod = t - dayShift * 86400;
        const h = Math.floor(tod / 3600), h12 = `${h % 12 || 12}:${pad(Math.floor(tod / 60) % 60)}:${pad(Math.floor(tod % 60))} ${h < 12 ? 'am' : 'pm'}`;
        return kv([{ label: 'Result', value: clockText(t), hint: durationWords(t) },
          { label: 'As a time of day', value: `${clockText(tod).padStart(8, '0')}${dayShift ? ` (${dayShift > 0 ? '+' : ''}${plural(dayShift, 'day')})` : ''}`, hint: h12 },
          { label: 'Hours as a decimal', value: sig(t / 3600, 8) }, { label: 'Minutes', value: sig(t / 60, 10) }, { label: 'Seconds', value: sig(t) },
          { label: 'First value', value: clockText(a) }, { label: 'Second value', value: clockText(b) }]);
      } },

    { id: 'relative-time', name: 'Relative time',
      help: {
        summary: 'Turns a date and time into a phrase such as "3 days ago" or "in 2 hours", in 14 languages. Use it to check wording for an app or message, or to see how far away a date is.',
        example: { input: 'A date three days before now, language English', output: '3 days ago' },
        notes: [
          'The phrase uses the largest unit that fits and drops the remainder, so 47 hours reads as "yesterday" or "1 day ago". The Exact gap row gives the full difference.',
          'A month is counted as 30.44 days and a year as 365.2425 days, the averages.',
          'The wording comes from your browser\'s language data, so it can differ slightly between browsers.',
          'Dates are read in this device\'s time zone.',
        ],
      },
      description: 'Phrases such as "3 days ago" or "in 2 hours" for any date, in several languages.', keywords: ['time ago', 'from now', 'humanize date'],
      options: [{ id: 'when', label: 'Date and time', kind: 'date', withTime: true, default: `${plusDays(-3)}T09:00`, docDefault: '3 days ago, 09:00' },
        { id: 'ref', label: 'Compared with (blank for now)', kind: 'date', withTime: true, help: 'The moment the phrase is measured from. Leave it empty to compare with the current time.' },
        { id: 'locale', label: 'Language', kind: 'select', default: 'en', choices: [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['it', 'Italian'], ['nl', 'Dutch'], ['hi', 'Hindi'], ['ta', 'Tamil'], ['ar', 'Arabic'], ['ja', 'Japanese'], ['zh', 'Chinese'], ['ko', 'Korean'], ['ru', 'Russian']].map(([value, label]) => ({ value, label })) },
        { id: 'style', label: 'Length', kind: 'select', default: 'long', choices: [{ value: 'long', label: 'Long' }, { value: 'short', label: 'Short' }, { value: 'narrow', label: 'Narrow' }] },
        { id: 'numeric', label: 'Always use numbers', kind: 'toggle', help: 'Off gives words such as "yesterday" where the language has them.' }],
      run: ({ opt }) => {
        if (!String(opt.when ?? '').trim()) throw new Idle('Choose a date');
        const d = parseLocal(opt.when), ref = parseLocal(opt.ref, 'The comparison date'), s = Math.round((d.getTime() - ref.getTime()) / 1000);
        const num = opt.numeric ? 'always' : 'auto';
        const f = new Intl.RelativeTimeFormat(opt.locale, { style: opt.style, numeric: 'always' });
        return kv([{ label: 'Relative time', value: relativeText(s, opt.locale, opt.style, num) },
          ...UNITS.map(([unit, size]) => ({ label: `In ${unit}s`, value: f.format(Math.trunc(s / size), unit) })),
          { label: 'Date', value: d.toLocaleString(opt.locale, { dateStyle: 'full', timeStyle: 'short' }) }, { label: 'Exact gap', value: durationWords(s).replace(/^minus /, '') + (s < 0 ? ' ago' : ' from then') }]);
      } },

    { id: 'iso-8601-formatter', name: 'ISO 8601 and formats',
      help: {
        summary: 'Shows one moment in the standard machine-readable forms: ISO 8601 (the international format, 2026-03-09T14:30:00Z), RFC 2822 (email headers), the HTTP date form, and Unix time (seconds since 1 January 1970 UTC). Use it when an API, log or config file needs a particular format.',
        example: { input: '2026-03-09T14:30:00Z, time zone UTC', output: 'ISO 8601 (UTC) 2026-03-09T14:30:00.000Z\nDate only 2026-03-09\nWeek date 2026-W11-1\nOrdinal date 2026-068\nUnix time (seconds) 1773066600', note: 'With the zone set to Asia/Tokyo and the input 2026-03-09T22:30:00Z, Date only is 2026-03-10, because it is already the next day there.' },
        notes: [
          'Leave the input empty for the current moment.',
          'A number of up to 11 digits is read as Unix seconds, and one of 12 to 16 digits as milliseconds.',
          'Other text is read by the browser\'s date parser. ISO-style input is reliable; informal forms such as "9 March 2026 14:30" usually work but can differ between browsers.',
          'Date only, Week date, Ordinal date and the form with an offset are worked out in the time zone you choose, which starts as this device\'s zone. Each of those rows names the zone it used. The same moment can fall on a different calendar day in another zone, so the UTC date is shown beside Date only whenever it differs.',
          'ISO-style text with no zone, such as 2026-03-09 or 2026-03-09T14:30, is read as a time in the chosen zone; a date on its own means midnight there. Add Z or an offset such as +05:30 to fix the moment yourself. Informal text with no zone is read in this device\'s zone.',
          'The UTC, Basic, RFC 2822, HTTP and Unix forms are always in UTC and do not change with the zone.',
        ],
      },
      description: 'One date in ISO 8601, RFC 2822, Unix time and other standard forms.', keywords: ['iso date', 'rfc 2822', 'rfc 3339', 'unix timestamp', 'epoch', 'date format'],
      options: [{ id: 'src', label: 'Date, or Unix time (blank for now)', kind: 'text', placeholder: '2026-03-09 14:30, 9 March 2026, 1773066600' },
        { id: 'zone', label: 'Time zone', kind: 'select', default: localZone(), choices: zoneChoices, help: 'Used for Date only, Week date, Ordinal date and the form with an offset, and to read input that has no zone of its own. Starts as this device\'s zone.' }],
      run: ({ opt }) => {
        let zone = localZone();
        try { if (String(opt.zone ?? '').trim()) zone = resolveZone(String(opt.zone), ZONES); } catch { /* keep the device zone */ }
        const d = parseAnyDate(opt.src, zone), f = isoForms(d, zone);
        const where = `In ${zone.replace(/_/g, ' ')} (UTC${f.offset})`;
        return kv([{ label: 'ISO 8601 (UTC)', value: f.utc }, { label: 'ISO 8601 without milliseconds', value: f.utcSeconds }, { label: 'ISO 8601 (local, RFC 3339)', value: f.local, hint: where },
          { label: 'Date only', value: f.date, hint: f.utcDate === f.date ? where : `${where}. The UTC date is ${f.utcDate}.` }, { label: 'Basic format', value: f.basic, hint: 'In UTC' },
          { label: 'Week date', value: f.week, hint: where }, { label: 'Ordinal date', value: f.ordinal, hint: where },
          { label: 'RFC 2822', value: f.rfc2822 }, { label: 'HTTP date', value: f.http }, { label: 'Unix time (seconds)', value: String(f.unix) }, { label: 'Unix time (milliseconds)', value: String(f.unixMs) },
          { label: 'Local, written out', value: d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long', timeZone: zone }), hint: where }, { label: 'From now', value: relativeText(Math.round((d.getTime() - Date.now()) / 1000)) }], false);
      } },

    { id: 'timezone-converter', name: 'Time zones',
      help: {
        summary: 'Converts a date and time from one time zone to another and lists the same moment in major cities. A meeting planner then lines up the whole day across your zones and finds the hours when everyone is inside working hours.',
        steps: [
          'Enter the date and time and choose the zone it is in.',
          'Choose the zone to convert to. The first result is the converted time.',
          'To plan a meeting across more places, type them under "More zones for the planner", separated by commas.',
          'Read "Best meeting window" in the results, or open Meeting planner for the full day, slot by slot.',
        ],
        notes: [
          'Daylight saving time is applied for the date you choose, using the time zone data on this device.',
          'An abbreviation is taken as its region, so EST in July gives New York time, which is on daylight time then. Abbreviations shared by several countries can be ambiguous (IST is read as India), so a city name is safer.',
          'The planner covers the chosen calendar day in the first zone. Working hours are the same local hours in every zone, Monday to Friday unless you count weekends.',
          'When no hour suits everyone, the planner shows the longest stretch that suits the most zones.',
        ],
      },
      description: 'A date and time in one zone shown in any other zones, plus a meeting planner that lines up the whole day across every zone and finds the hours when everyone is at work. Uses the device’s IANA time zone data, so daylight saving is applied for the chosen date.',
      keywords: ['time zone', 'utc', 'gmt', 'meeting time', 'world time', 'meeting planner', 'overlap', 'working hours', 'ist to est', 'pst'],
      options: [{ id: 'when', label: 'Date and time', kind: 'date', withTime: true, default: nowText() },
        { id: 'from', label: 'In this zone', kind: 'select', default: localZone(), choices: zoneChoices },
        { id: 'to', label: 'Convert to', kind: 'select', default: localZone() === 'UTC' ? 'America/New_York' : 'UTC', choices: zoneChoices, help: 'Zones are listed by their IANA name, a region and a city such as Europe/Paris. Pick the city nearest to the place you mean.' },
        { id: 'extra', label: 'More zones for the planner (optional)', kind: 'text', placeholder: 'Madrid, Mumbai, PST, Asia/Dhaka', help: 'Cities, abbreviations or IANA names, separated by commas.' },
        { id: 'workStart', label: 'Working day starts', kind: 'number', default: 9, min: 0, max: 23.5, step: 0.5, unit: 'h', help: 'On the 24-hour clock, in each zone\'s own local time. 9.5 means 09:30.' },
        { id: 'workEnd', label: 'Working day ends', kind: 'number', default: 18, min: 0.5, max: 24, step: 0.5, unit: 'h' },
        { id: 'step', label: 'Planner step', kind: 'select', default: '60', help: 'The length of each row in the Meeting planner table.', choices: [{ value: '60', label: '1 hour' }, { value: '30', label: '30 minutes' }, { value: '15', label: '15 minutes' }] },
        { id: 'weekends', label: 'Count weekends as working days', kind: 'toggle' },
        { id: 'h12', label: '12-hour clock in the planner', kind: 'toggle', help: 'In the planner table, "(off)" marks a time outside working hours and "(+1d)" a time on the next day.' }],
      run: ({ opt }) => {
        const m = String(opt.when || nowText()).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
        if (!m) throw new Error('Choose a date and a time.');
        const ts = zonedToInstant(+m[1], +m[2], +m[3], +m[4], +m[5], opt.from);
        const extra = String(opt.extra ?? '').split(/[,\n;]+/).map((s) => s.trim()).filter(Boolean).map((z) => resolveZone(z, ZONES));
        const gap = (zoneOffset(opt.to, ts) - zoneOffset(opt.from, ts)) / 3600000;
        const name = (z: string) => z.replace(/_/g, ' ');
        const row = (z: string) => ({ label: name(z), value: inZone(ts, z), hint: `UTC${offsetText(zoneOffset(z, ts))}` });
        const list = [...new Set([...extra, ...COMMON])].filter((z) => z !== opt.to && z !== opt.from);

        // Meeting planner: the chosen day in the source zone, against the target and any extra zones.
        const zones = [...new Set([opt.from as string, opt.to as string, ...extra])];
        const ws = Number(opt.workStart ?? 9), we = Number(opt.workEnd ?? 18), step = Number(opt.step) || 60;
        if (!(ws >= 0 && ws < 24 && we > 0 && we <= 24) || ws === we) throw new Error('Working hours must be two different times between 0 and 24.');
        const slots = meetingSlots(+m[1], +m[2], +m[3], zones, ws, we, step, !!opt.weekends);
        const clock = (h: number, mi: number) => (opt.h12 ? `${h % 12 || 12}:${pad(mi)} ${h < 12 ? 'am' : 'pm'}` : `${pad(h)}:${pad(mi)}`);
        const cell = (l: { hour: number; minute: number; dayShift: number; working: boolean }) => `${clock(l.hour, l.minute)}${l.dayShift ? ` (${l.dayShift > 0 ? '+' : ''}${l.dayShift}d)` : ''}${l.working ? '' : ' (off)'}`;
        const span = (r: { from: number; to: number }, zi: number) => {
          const a = slots[r.from].local[zi], endTs = slots[r.to].ts + step * 60000, wall = new Date(endTs + zoneOffset(zones[zi], endTs));
          return `${clock(a.hour, a.minute)} to ${clock(wall.getUTCHours(), wall.getUTCMinutes())}`;
        };
        const all = meetingWindows(slots, zones.length);
        const best = Math.max(...slots.map((s) => s.workingCount));
        const windows = all.length ? all : best > 0 ? meetingWindows(slots, best) : [];
        const hours = (r: { from: number; to: number }) => sig(((r.to - r.from + 1) * step) / 60, 4);
        const planRows = [
          { label: 'Best meeting window', value: windows.length ? `${span(windows[0], 0)} in ${name(zones[0])}` : 'No working hours on this day',
            hint: !windows.length ? 'The day is a weekend in every zone. Turn on "Count weekends" to plan anyway.' : all.length ? `${hours(windows[0])} h when ${zones.length === 1 ? 'the zone is' : `all ${zones.length} zones are`} inside working hours` : `No hour suits everyone. This is the longest stretch that suits ${best} of ${plural(zones.length, 'zone')}.` },
          ...(windows.length ? zones.slice(1).map((z, i) => ({ label: `That window in ${name(z)}`, value: span(windows[0], i + 1) + (slots[windows[0].from].local[i + 1].dayShift ? ` (${slots[windows[0].from].local[i + 1].dayShift > 0 ? 'next' : 'previous'} day)` : '') })) : []),
          ...(all.length > 1 ? [{ label: 'Other windows that suit everyone', value: all.slice(1, 4).map((r) => span(r, 0)).join('; '), hint: name(zones[0]) }] : []),
        ];
        return { kind: 'multi', parts: [
          { title: 'Converted', output: kv([{ ...row(opt.to), hint: `UTC${offsetText(zoneOffset(opt.to, ts))}. ${gap === 0 ? 'Same time as' : `${sig(Math.abs(gap), 4)} h ${gap > 0 ? 'ahead of' : 'behind'}`} ${name(String(opt.from))}` },
            row(opt.from), ...planRows, ...list.map(row), { label: 'ISO 8601 (UTC)', value: new Date(ts).toISOString() }, { label: 'Unix time', value: String(Math.floor(ts / 1000)) }]) },
          { title: 'Meeting planner', output: { kind: 'table', filename: 'meeting-planner.csv',
            columns: [...zones.map((z) => `${name(z)} (UTC${offsetText(zoneOffset(z, ts))})`), 'In working hours', 'Fit'],
            rows: slots.map((s) => [...s.local.map(cell), `${s.workingCount} of ${zones.length}`, s.workingCount === zones.length ? 'Everyone' : s.workingCount === 0 ? 'Nobody' : s.workingCount >= zones.length - 1 && zones.length > 2 ? 'All but one' : 'Some']) } },
        ] };
      } },
  ],
});
