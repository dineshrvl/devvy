import { defineTool, type OptionSpec, type RunContext } from '~/core/types';

type Fn = 'runFromOutages' | 'runBudget' | 'runMtbf' | 'runCombine' | 'runFleet' | 'runCredit';
const run = (name: Fn) => async (ctx: RunContext) => (await import('./_availabilityRun'))[name](ctx);

const OFFLINE_NOTE = 'Arithmetic on figures you already have. Nothing is measured, nothing is sent anywhere, and it works with no engine and no network.';
const DEFINITION_NOTE = 'The sums are easy; the definitions are where SLA arguments come from. A month here is 30 days unless you type a number of hours instead, excluded time is taken out of the period rather than counted as uptime, and two outages that overlap in time count once.';

const PERIOD: OptionSpec[] = [
  { id: 'period', label: 'Over', kind: 'select', default: 'month',
    choices: [
      { value: 'day', label: 'a day' },
      { value: 'week', label: 'a week' },
      { value: 'month', label: 'a month (30 days)' },
      { value: 'quarter', label: 'a quarter (91 days)' },
      { value: 'year', label: 'a year (365 days)' },
    ] },
  { id: 'customHours', label: 'or this many hours', kind: 'number', default: 0, min: 0, unit: 'h',
    help: 'Use this for a period that is not on the list: a 31-day month, a maintenance window, or the hours actually flown rather than the hours on the calendar. Leave at 0 to use the choice above.' },
];

const TARGET: OptionSpec = { id: 'target', label: 'Target', kind: 'number', default: 99.5, min: 0, max: 100, step: 0.001, unit: '%',
  help: 'The availability the contract promises. 99.5% allows about 3 h 36 m a month; 99.9% allows about 43 minutes.' };

export default defineTool({
  id: 'availability', name: 'Availability', category: 'devops', icon: 'Activity',
  description: 'Availability, nines and downtime budgets: from an outage list, from MTBF and MTTR, across parts in a chain or a fleet, and what an SLA credit comes to.',
  keywords: ['availability', 'uptime', 'downtime', 'nines', 'five nines', 'three nines', 'sla', 'slo',
    'service level', 'mtbf', 'mttr', 'mean time between failures', 'mean time to repair', 'reliability',
    'redundancy', 'failover', 'k of n', 'error budget', 'downtime budget', 'sla credit', 'outage report',
    'fleet availability', 'link availability'],
  help: {
    summary: 'Everything that turns outages into a number and a number into an argument. Work out availability from a list of outages, see what downtime a target allows over any period, go between MTBF, MTTR and availability, put parts together in a chain or behind a spare, ask how much of a fleet is up at once, and work out the credit an SLA owes.',
    steps: [
      'Pick the mode that matches what you already have: an outage list, a pair of MTBF and MTTR figures, a target, a set of parts, or a contract.',
      'Type the figures in. Lengths of time are read as you would write them: 90m, 2h 15m, 1:30, 4h.',
      'Read the downtime in hours and minutes next to the percentage. Nobody can feel the difference between 99.9% and 99.95%; everybody can feel the difference between 43 minutes and 21.',
    ],
    notes: [OFFLINE_NOTE, DEFINITION_NOTE,
      'Availability is a share of time, not a promise about any particular hour. Five nines across a year still allows a five-minute outage in the middle of the one call that mattered.',
      'Every figure assumes the parts fail independently of each other. A shared teleport, a shared beam or one bad software release breaks that assumption, and the real figure is then worse than the arithmetic says. Anything shared belongs in the chain, not in the spares.',
    ],
  },
  modes: [
    { id: 'uptime-from-outages', name: 'From an outage list', live: true,
      description: 'Paste the outages: availability, nines, MTBF, MTTR and whether the target was met.',
      keywords: ['uptime from outages', 'calculate availability', 'monthly uptime', 'outage report', 'how much downtime', 'did we meet the sla'],
      help: {
        summary: 'The month-end calculation. One outage a line, as a length or as a start and an end, and out comes the availability, how it sits against the target, how much of the downtime allowance is left, and the mean time to repair.',
        steps: [
          'Paste the outages. A line is either a length (90m) or a start and an end (2026-01-03 14:00 to 2026-01-03 15:30). Anything after a # is a label.',
          'Set the period, and put any agreed maintenance window in "Excluded" so it is taken out of the period rather than counted against you.',
          'Set the target to whatever the contract says.',
        ],
        example: { input: '2026-01-03 14:00 to 2026-01-03 15:30 # modem swap\n45m # beam handover\n2h', output: '99.41% over a 30-day month: 4h 15m down against a 3h 36m allowance, so a 99.5% target is missed by 39 minutes.' },
        notes: [OFFLINE_NOTE,
          'A line that cannot be read is listed rather than skipped quietly. A dropped row makes the availability look better than it was, which is the one error nobody catches.',
          'Outages written as a start and an end are merged where they overlap, so two systems failing in the same hour count as one hour. Rows written only as a length cannot be checked for overlap and are added as written.',
          'MTBF and MTTR from one period are rough. With three outages in a month the mean time between failures is an average of three numbers, and it will move a lot next month.'],
      },
      inputs: [{ id: 'outages', kind: 'code', label: 'Outages, one a line',
        placeholder: '2026-01-03 14:00 to 2026-01-03 15:30 # modem swap\n45m # beam handover\n2h',
        sample: '# One outage a line: a length, or a start and an end.\n2026-01-03 14:00 to 2026-01-03 15:30 # modem swap\n45m # beam handover\n2h 10m # power at the hub\n1:05 # software upgrade overran' }],
      options: [...PERIOD, TARGET,
        { id: 'excluded', label: 'Excluded from the period', kind: 'text', default: '', placeholder: '4h',
          help: 'Agreed maintenance windows and anything else the contract says does not count. It comes out of the period, so it is neither uptime nor downtime.' }],
      run: run('runFromOutages') },

    { id: 'downtime-budget', name: 'What a target allows', live: true,
      description: 'Turn a target into minutes: how much downtime it allows per day, week, month, quarter and year.',
      keywords: ['nines table', 'downtime allowed', 'how much downtime is 99.9', 'error budget', 'budget left', 'sla minutes', 'five nines minutes'],
      help: {
        summary: 'The table everybody looks up, with the budget arithmetic attached. Gives the downtime a target allows over every period, how much of it is left after what has already gone wrong, and where the period lands if nothing else happens.',
        example: { input: '99.9%, a month, 20m used', output: '43m 12s allowed, 23m 12s left — 46% of the budget gone.' },
        notes: [OFFLINE_NOTE,
          'A month is 30 days and a quarter is 91. A contract that says "calendar month" allows a few more minutes in a 31-day month: type the hours in to be exact.'],
      },
      options: [TARGET, ...PERIOD,
        { id: 'used', label: 'Downtime already used', kind: 'text', default: '', placeholder: '20m',
          help: 'Optional. What has gone wrong so far this period, to see what is left.' }],
      run: run('runBudget') },

    { id: 'mtbf-mttr', name: 'From MTBF and MTTR', live: true,
      description: 'Availability from how often it breaks and how long a fix takes, and what each would have to be to hit a target.',
      keywords: ['mtbf', 'mttr', 'mean time between failures', 'mean time to repair', 'reliability', 'failure rate', 'repair time', 'spares'],
      help: {
        summary: 'For designing rather than reporting. Put in how long something runs between failures and how long a repair takes, and get the availability, the downtime a year and the number of failures to expect. It then says what you would have to change to reach a target: break less often, or repair faster.',
        example: { input: 'MTBF 2000h, MTTR 4h, target 99.9%', output: '99.80%, about 17h 29m down a year. To reach 99.9% either repair within 2 hours, or run 166 days between failures instead of 83.' },
        notes: [OFFLINE_NOTE,
          'Repair time means the whole outage, not the time with a spanner in hand: noticing, raising it, getting someone there, and the part arriving. On a vessel or an aircraft that last one is usually most of it, which is what makes a spare on board worth more than a more reliable box.',
          'A figure built from MTBF and MTTR is a long-run average. It says nothing about when the failures fall.'],
      },
      options: [
        { id: 'mtbf', label: 'Mean time between failures', kind: 'text', default: '2000h', placeholder: '2000h',
          help: 'How long it runs before it stops. Written as 2000h, 90d or 1y.' },
        { id: 'mttr', label: 'Mean time to repair', kind: 'text', default: '4h', placeholder: '4h',
          help: 'How long an outage lasts, start to finish: noticing it, getting to it, and fixing it.' },
        TARGET,
      ],
      run: run('runMtbf') },

    { id: 'combine-parts', name: 'Parts in a chain, or a spare', live: true,
      description: 'Put several parts together: all must work, or any one will do, with a realistic changeover.',
      keywords: ['series availability', 'parallel availability', 'redundancy', 'failover', 'dual modem', 'end to end availability', 'chain', 'hot standby', 'combine availability'],
      help: {
        summary: 'What a whole path comes to. In a chain every part has to work at once, so the answer is always worse than the worst part — which is why an end-to-end figure disappoints people who only ever looked at the satellite. Behind a spare any one will do, so the answer is better than the best part, but only as far as the changeover is reliable.',
        steps: [
          'One part a line: a name, a comma, then the availability. 99.9%, 0.999 and 2000h / 4h all work, the last meaning that MTBF and that repair time.',
          'Choose whether they all have to work (a chain) or any one will do (a spare).',
          'For a spare, set how often the changeover actually catches a failure. Leave it at 100% only if you have tested it.',
        ],
        example: { input: 'Antenna, 99.95%\nModem, 99.9%\nSatellite, 99.99%\nTeleport, 99.95%\nBackhaul, 99.9%', output: 'Chained: 99.69%, about 27 hours a year. The two 99.9% parts account for most of it.' },
        notes: [OFFLINE_NOTE,
          'The changeover figure is an approximation, and it is stated as one: the gain a spare gives over the best single part is scaled by it. At 100% you get the textbook answer, at 0% the spare might as well not be there. A paper five nines becomes a real three nines on exactly this.',
          'Two parts that share a power supply, a beam or a software release do not fail independently, so a spare behind them buys less than this says. Put anything shared in the chain.'],
      },
      inputs: [{ id: 'parts', kind: 'code', label: 'Parts, one a line',
        placeholder: 'Antenna, 99.95%\nModem, 99.9%\nSatellite, 99.99%',
        sample: '# A name, a comma, then the availability.\n# 99.9%, 0.999 or 2000h / 4h all work.\nAntenna, 99.95%\nModem, 2000h / 4h\nSatellite link, 99.99%\nTeleport, 99.95%\nBackhaul, 99.9%' }],
      options: [
        { id: 'shape', label: 'How they are put together', kind: 'select', default: 'series',
          choices: [
            { value: 'series', label: 'A chain: all of them have to work' },
            { value: 'parallel', label: 'A spare: any one of them will do' },
          ] },
        { id: 'coverage', label: 'Changeover catches', kind: 'number', default: 95, min: 0, max: 100, step: 1, unit: '%',
          showIf: (o) => o.shape === 'parallel',
          help: 'The share of failures the switch to the spare actually notices and handles. The failures it misses take everything down however many spares there are, which is why tested failover is worth more than another spare.' },
      ],
      run: run('runCombine') },

    { id: 'fleet-k-of-n', name: 'How much of a fleet is up', live: true,
      description: 'With this many units at this availability, how often are at least k of them working.',
      keywords: ['fleet availability', 'k of n', 'how many aircraft online', 'how many vessels online', 'at least n working', 'fleet uptime', 'quorum'],
      help: {
        summary: 'A per-unit figure and a fleet figure sound nothing alike, and the gap catches people out. At 99.5% each, one aircraft is down about 44 hours a year — but across 50 aircraft, all 50 being up at once happens less than 78% of the time. This works out the whole distribution: how often at least k of n are working.',
        steps: ['Put in the availability of one unit.', 'Put in how many there are, and how many have to be working.', 'Read the table for every other value of k.'],
        example: { input: '99.5% each, 50 units, at least 48 working', output: 'At least 48 of 50 up about 99.8% of the time; all 50 at once only about 78% of the time.' },
        notes: [OFFLINE_NOTE,
          'This assumes the units fail independently. A shared teleport, a shared beam, one bad software release or one weather system breaks that assumption badly, and the real figure is then much worse. Model the shared part as a chain in front of the fleet.',
          'Useful the other way round too: it says how many spares a quorum needs, and how many units can be in maintenance at once before the service promise breaks.'],
      },
      options: [
        { id: 'each', label: 'Availability of one', kind: 'text', default: '99.5%', placeholder: '99.5%',
          help: '99.5%, 0.995, or a pair like 2000h / 4h.' },
        { id: 'n', label: 'How many there are', kind: 'number', default: 50, min: 1, max: 200 },
        { id: 'k', label: 'How many must be working', kind: 'number', default: 48, min: 0, max: 200 },
      ],
      run: run('runFleet') },

    { id: 'sla-credit', name: 'What the SLA owes', live: true,
      description: 'Measured availability against a table of credit tiers: the credit owed, and in money.',
      keywords: ['sla credit', 'service credit', 'penalty', 'rebate', 'contract credit', 'breach', 'what do we owe'],
      help: {
        summary: 'Put the contract\'s credit table in, put the measured availability in, and get the credit owed — with the money if you give the charge for the period. It also says how far off the next tier up you were, which is the number that decides whether an argument is worth having.',
        steps: [
          'One tier a line: the availability, a comma, then the credit. "99.9, 10" reads as "below 99.9%, 10% of the fee back".',
          'Put in the availability actually achieved, and the charge for the period if you want the money.',
        ],
        example: { input: '99.9, 10\n99.0, 25\n95.0, 100\nmeasured 99.4%', output: '10% credit: below the 99.9% tier but above 99.0%. On a 12,500 charge that is 1,250.' },
        notes: [OFFLINE_NOTE,
          'Where more than one tier applies the largest credit is the one owed. Adding them together is reading the table wrong, and it is a common mistake.',
          'Most contracts cap the credit at the charge for the period and require the customer to claim it within a set window. Neither is worked out here: check the wording.'],
      },
      inputs: [{ id: 'tiers', kind: 'code', label: 'Credit tiers, one a line',
        placeholder: '99.9, 10\n99.0, 25\n95.0, 100',
        sample: '# Below this availability, this much credit.\n99.9, 10\n99.0, 25\n95.0, 50\n90.0, 100' }],
      options: [
        { id: 'measured', label: 'Availability achieved', kind: 'text', default: '99.4%', placeholder: '99.4%' },
        { id: 'fee', label: 'Charge for the period', kind: 'number', default: 0, min: 0,
          help: 'Optional. Leave at 0 for the percentage alone.' },
        { id: 'currency', label: 'Currency', kind: 'text', default: 'USD', placeholder: 'USD' },
      ],
      run: run('runCredit') },
  ],
});
