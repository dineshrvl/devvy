import { describe, expect, it } from 'vitest';
import tool from './cron';
import { convertFlavour, dayMatches, detectFlavour, explainCron, fieldShape, nearestWeekday, nextRuns, parseCron, setField, shapeToField } from './_cron';

const from = new Date('2026-01-01T00:00:00Z'); // a Thursday
const iso = (ds: Date[]) => ds.map((d) => d.toISOString().replace('.000Z', 'Z'));
const runs = (expr: string, n = 3, tz = 'UTC', start = from) => iso(nextRuns(parseCron(expr), { tz, count: n, from: start }));

describe('cron flavours', () => {
  it('stays reachable under its catalogue slug', () => {
    expect(tool.aliases?.map((a) => a.id)).toEqual(['cron-helper']);
    expect(tool.view).toBeTypeOf('function');
  });
  it('detects the flavour from the fields', () => {
    expect(detectFlavour('* * * * *'.split(' '))).toBe('unix');
    expect(detectFlavour('0 * * * * *'.split(' '))).toBe('seconds');
    expect(detectFlavour('0 0 12 * * ?'.split(' '))).toBe('quartz');
    expect(detectFlavour('0 0 12 ? * MON'.split(' '))).toBe('quartz');
    expect(detectFlavour('0 12 * * ? *'.split(' '))).toBe('aws');
    expect(detectFlavour('0 0 12 * * ? 2027'.split(' '))).toBe('quartz');
    expect(parseCron('cron(0 12 * * ? *)').flavour).toBe('aws');
  });
  it('Unix: lists, ranges, steps and names', () => {
    expect(runs('*/15 9-17 * * 1-5')).toEqual(['2026-01-01T09:00:00Z', '2026-01-01T09:15:00Z', '2026-01-01T09:30:00Z']);
    expect(runs('0 0 * * SUN,7', 2)).toEqual(['2026-01-04T00:00:00Z', '2026-01-11T00:00:00Z']);
    expect(runs('0 12 1 JAN,jul *', 2)).toEqual(['2026-01-01T12:00:00Z', '2026-07-01T12:00:00Z']);
    expect(runs('5/20 0 * * *', 3)).toEqual(['2026-01-01T00:05:00Z', '2026-01-01T00:25:00Z', '2026-01-01T00:45:00Z']);
  });
  it('Unix: both day fields set means either', () => {
    // The 13th, or any Friday.
    expect(runs('0 0 13 * 5', 4)).toEqual(['2026-01-02T00:00:00Z', '2026-01-09T00:00:00Z', '2026-01-13T00:00:00Z', '2026-01-16T00:00:00Z']);
  });
  it('seconds-first six fields', () => {
    expect(runs('*/30 * * * * *', 2)).toEqual(['2026-01-01T00:00:30Z', '2026-01-01T00:01:00Z']);
  });
  it('Quartz: Sunday is 1, ? is required, and the year is optional', () => {
    expect(runs('0 0 12 ? * 2', 2)).toEqual(['2026-01-05T12:00:00Z', '2026-01-12T12:00:00Z']); // 2 = Monday
    expect(runs('0 0 9 ? * MON-FRI', 2)).toEqual(['2026-01-01T09:00:00Z', '2026-01-02T09:00:00Z']);
    expect(runs('0 0 12 1 1 ? 2027-2028', 5)).toEqual(['2027-01-01T12:00:00Z', '2028-01-01T12:00:00Z']);
    expect(() => parseCron('0 0 12 * * *', 'quartz')).toThrow(/needs "\?"/);
    expect(() => parseCron('0 0 12 ? * ?')).toThrow(/Only one/);
  });
  it('L, L-n, W, LW, nL and n#k', () => {
    expect(runs('0 0 L * *', 3)).toEqual(['2026-01-31T00:00:00Z', '2026-02-28T00:00:00Z', '2026-03-31T00:00:00Z']);
    expect(runs('0 0 0 L-3 * ?', 2)).toEqual(['2026-01-28T00:00:00Z', '2026-02-25T00:00:00Z']);
    // 15 Feb 2026 is a Sunday, so the nearest weekday is Monday the 16th. 15 Aug 2026 is a Saturday, so Friday the 14th.
    expect(runs('0 0 12 15W * ?', 2)).toEqual(['2026-01-15T12:00:00Z', '2026-02-16T12:00:00Z']);
    expect(nearestWeekday(2026, 7, 15)).toBe(14);
    // 1 Aug 2026 is a Saturday: 1W must not go back into July.
    expect(nearestWeekday(2026, 7, 1)).toBe(3);
    // 31 Jan 2026 is a Saturday, so the last weekday is Friday the 30th.
    expect(runs('0 0 12 LW * ?', 2)).toEqual(['2026-01-30T12:00:00Z', '2026-02-27T12:00:00Z']);
    expect(runs('0 15 10 ? * 6L', 2)).toEqual(['2026-01-30T10:15:00Z', '2026-02-27T10:15:00Z']); // last Friday
    expect(runs('0 15 10 ? * 6#3', 2)).toEqual(['2026-01-16T10:15:00Z', '2026-02-20T10:15:00Z']); // third Friday
    expect(runs('0 9 * * 1#2', 2)).toEqual(['2026-01-12T09:00:00Z', '2026-02-09T09:00:00Z']); // Unix: second Monday
    expect(runs('0 9 * * 5L', 1)).toEqual(['2026-01-30T09:00:00Z']);
  });
  it('AWS EventBridge puts the year last', () => {
    expect(runs('0 8 ? * MON-FRI *', 2)).toEqual(['2026-01-01T08:00:00Z', '2026-01-02T08:00:00Z']);
    expect(runs('cron(0 12 1 1 ? 2030)', 3)).toEqual(['2030-01-01T12:00:00Z']);
  });
  it('skips days a month does not have', () => {
    expect(runs('0 0 31 * *', 3)).toEqual(['2026-01-31T00:00:00Z', '2026-03-31T00:00:00Z', '2026-05-31T00:00:00Z']);
    expect(runs('0 0 29 2 *', 2)).toEqual(['2028-02-29T00:00:00Z', '2032-02-29T00:00:00Z']);
    expect(runs('0 0 30 2 *', 2)).toEqual([]);
  });
  it('works in time zones, including clock changes', () => {
    expect(runs('0 9 * * 1', 1, 'America/New_York')).toEqual(['2026-01-05T14:00:00Z']);
    expect(runs('30 5 * * *', 1, 'Asia/Kolkata')).toEqual(['2026-01-02T00:00:00Z']); // 05:30 IST on the 1st is the start instant itself, which is excluded
    // US clocks go forward on 8 March 2026: 02:30 does not exist, so a fixed-time job runs at 03:00 EDT (07:00Z), once.
    const spring = new Date('2026-03-07T12:00:00Z');
    expect(runs('30 2 * * *', 3, 'America/New_York', spring)).toEqual(['2026-03-08T07:00:00Z', '2026-03-09T06:30:00Z', '2026-03-10T06:30:00Z']);
    // A wildcard job simply carries on in real time.
    expect(runs('*/30 * * * *', 3, 'America/New_York', new Date('2026-03-08T06:20:00Z'))).toEqual(['2026-03-08T06:30:00Z', '2026-03-08T07:00:00Z', '2026-03-08T07:30:00Z']);
    // Clocks go back on 1 November 2026: 01:30 happens twice; a fixed-time job runs once, a wildcard job in both hours.
    const autumn = new Date('2026-11-01T04:00:00Z');
    expect(runs('30 1 * * *', 2, 'America/New_York', autumn)).toEqual(['2026-11-01T05:30:00Z', '2026-11-02T06:30:00Z']);
    expect(runs('30 * * * *', 3, 'America/New_York', autumn)).toEqual(['2026-11-01T04:30:00Z', '2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z']);
    expect(() => runs('* * * * *', 1, 'Mars/Olympus')).toThrow(/not a known time zone/);
  });
  it('gives clear errors', () => {
    expect(() => parseCron('61 * * * *')).toThrow(/Minute: 61 is out of range/);
    expect(() => parseCron('* * * * 8')).toThrow(/Day of week/);
    expect(() => parseCron('* * * 13 *')).toThrow(/Month/);
    expect(() => parseCron('*/0 * * * *')).toThrow(/step/);
    expect(() => parseCron('5-1 * * * *')).toThrow(/backwards/);
    expect(() => parseCron('* * *')).toThrow(/5 fields/);
    expect(() => parseCron('@reboot')).toThrow(/once when the system starts/);
    expect(() => parseCron('rate(5 minutes)')).toThrow(/rate/);
  });
  it('describes each flavour in words', async () => {
    expect((await explainCron('0 0 12 ? * 2', { tz: 'UTC', from })).description).toBe('At 12:00, only on Monday');
    expect((await explainCron('0 9 * * 1', { tz: 'UTC', from })).description).toBe('At 09:00, only on Monday');
    const aws = await explainCron('cron(0 8 ? * MON-FRI *)', { tz: 'UTC', from, count: 10 });
    expect(aws).toMatchObject({ flavour: 'aws', expression: '0 8 ? * MON-FRI *', description: 'At 08:00, Monday through Friday' });
    expect(aws.next).toHaveLength(10);
    expect((await explainCron('0 0 13 * 5', { tz: 'UTC', from })).notes[0]).toMatch(/either one matches/);
  });
  it('day matching follows the calendar', () => {
    const s = parseCron('0 0 ? * 1#5', 'unix');
    expect(dayMatches(s, 2026, 2, 30)).toBe(true); // 30 March 2026 is the fifth Monday
    expect(dayMatches(s, 2026, 2, 23)).toBe(false);
  });
});

describe('cron builder helpers', () => {
  it('reads fields into shapes and back', () => {
    expect(fieldShape('*', 'minute', 'unix')).toEqual({ kind: 'every' });
    expect(fieldShape('*/15', 'minute', 'unix')).toEqual({ kind: 'step', start: null, step: 15 });
    expect(fieldShape('5/20', 'minute', 'quartz')).toEqual({ kind: 'step', start: 5, step: 20 });
    expect(fieldShape('9-17', 'hour', 'unix')).toEqual({ kind: 'range', from: 9, to: 17 });
    expect(fieldShape('1,3,5', 'dow', 'unix')).toEqual({ kind: 'list', values: [1, 3, 5] });
    expect(fieldShape('7', 'dow', 'unix')).toEqual({ kind: 'list', values: [0] });
    expect(fieldShape('MON-FRI', 'dow', 'unix')).toEqual({ kind: 'custom' });
    expect(fieldShape('15W', 'dom', 'quartz')).toEqual({ kind: 'custom' });
    expect(shapeToField({ kind: 'list', values: [5, 1] }, 'dow', 'unix')).toBe('1,5');
    expect(shapeToField({ kind: 'step', start: null, step: 10 }, 'minute', 'unix')).toBe('*/10');
  });
  it('edits one field and keeps Quartz day fields consistent', () => {
    expect(setField('*/15 9-17 * * 1-5', 'unix', 'hour', '8')).toBe('*/15 8 * * 1-5');
    expect(setField('0 0 12 * * ?', 'quartz', 'dow', '2,4')).toBe('0 0 12 ? * 2,4');
    expect(setField('0 0 12 ? * 2,4', 'quartz', 'dom', '15')).toBe('0 0 12 15 * ?');
    expect(setField('0 0 12 15 * ?', 'quartz', 'dom', '*')).toBe('0 0 12 * * ?');
    expect(setField('0 0 12 * * ?', 'quartz', 'year', '2030')).toBe('0 0 12 * * ? 2030');
    expect(setField('0 0 12 * * ? 2030', 'quartz', 'year', '*')).toBe('0 0 12 * * ?');
    expect(setField('', 'unix', 'minute', '5')).toBe('5 * * * *');
  });
  it('converts between flavours, renumbering weekdays', () => {
    expect(convertFlavour('30 8 * * 1-5', 'quartz')).toBe('0 30 8 ? * 2-6');
    expect(convertFlavour('0 30 8 ? * 2-6', 'unix')).toBe('30 8 * * 1-5');
    expect(convertFlavour('0 9 * * 1#2', 'aws')).toBe('0 9 ? * 2#2 *');
    expect(convertFlavour('0 0 * * 0', 'quartz')).toBe('0 0 0 ? * 1');
    expect(convertFlavour('0 0 1 * *', 'aws')).toBe('0 0 1 * ? *');
    expect(convertFlavour('*/5 * * * *', 'seconds')).toBe('0 */5 * * * *');
    expect(() => convertFlavour('*/10 * * * * *', 'unix')).toThrow(/seconds/);
    expect(() => convertFlavour('0 0 13 * 5', 'quartz')).toThrow(/either/);
    // The converted schedule runs at the same times.
    expect(runs(convertFlavour('30 8 * * 1-5', 'quartz'), 6)).toEqual(runs('30 8 * * 1-5', 6));
    // Unix Sunday is 0 or 7: a range ending on 7 is not collapsed to one day.
    expect(convertFlavour('0 9 * * 0-7', 'quartz')).toBe('0 0 9 ? * 1-7');
    expect(convertFlavour('0 9 * * 5-7', 'quartz')).toBe('0 0 9 ? * 6-7,1');
    expect(convertFlavour('0 9 * * 6-7', 'aws')).toBe('0 9 ? * 7,1 *');
    expect(convertFlavour('0 9 * * 1-7/2', 'quartz')).toBe('0 0 9 ? * 1,2,4,6');
    for (const e of ['0 9 * * 0-7', '0 9 * * 5-7', '0 9 * * 6-7', '0 9 * * 1-7/2', '0 9 * * 7'])
      expect(runs(convertFlavour(e, 'quartz'), 9), e).toEqual(runs(e, 9));
  });
});
