import { defineTool } from '~/core/types';
import { AQLS, LEVELS } from './_aql';
import type { ChartKind } from './_quality';

export const CAP_SAMPLE = '10.02 9.98 10.05 10.01 9.97\n10.03 10.00 9.99 10.04 10.02\n9.96 10.01 10.03 9.99 10.00\n10.06 10.02 9.98 10.01 10.03\n9.99 10.00 10.04 9.97 10.02\n10.01 10.03 9.98 10.00 10.05';
export const PARETO_SAMPLE = 'Date,Line,Defect\n2026-11-02,A,Scratch\n2026-11-02,A,Dent\n2026-11-02,B,Scratch\n2026-11-03,A,Misaligned label\n2026-11-03,B,Scratch\n2026-11-03,B,Short shot\n2026-11-04,A,Scratch\n2026-11-04,A,Dent\n2026-11-04,B,Burr\n2026-11-05,A,Scratch\n2026-11-05,B,Dent\n2026-11-05,B,Scratch\n2026-11-06,A,Colour off\n2026-11-06,B,Scratch';
export const SPC_SAMPLES: Record<ChartKind, string> = {
  'xbar-r': '74.030 74.002 74.019 73.992 74.008\n73.995 73.992 74.001 74.011 74.004\n73.988 74.024 74.021 74.005 74.002\n74.002 73.996 73.993 74.015 74.009\n73.992 74.007 74.015 73.989 74.014\n74.009 73.994 73.997 73.985 73.993\n73.995 74.006 73.994 74.000 74.005\n73.985 74.003 73.993 74.015 73.988\n74.008 73.995 74.009 74.005 74.004\n73.998 74.000 73.990 74.007 73.995',
  'xbar-s': '74.030 74.002 74.019 73.992 74.008\n73.995 73.992 74.001 74.011 74.004\n73.988 74.024 74.021 74.005 74.002\n74.002 73.996 73.993 74.015 74.009\n73.992 74.007 74.015 73.989 74.014\n74.009 73.994 73.997 73.985 73.993\n73.995 74.006 73.994 74.000 74.005\n73.985 74.003 73.993 74.015 73.988\n74.008 73.995 74.009 74.005 74.004\n73.998 74.000 73.990 74.007 73.995',
  'i-mr': '39.4\n40.1\n39.8\n40.6\n39.9\n40.3\n41.2\n40.0\n39.7\n40.4\n40.8\n39.6\n40.2\n43.4\n40.1',
  p: '12, 200\n15, 200\n8, 200\n10, 200\n4, 200\n7, 200\n16, 200\n9, 200\n14, 200\n10, 200\n5, 200\n6, 200',
  np: '12\n15\n8\n10\n4\n7\n16\n9\n14\n10\n5\n6',
  c: '21\n24\n16\n12\n15\n5\n28\n20\n31\n25\n20\n24\n16\n19\n10\n17',
  u: '14, 10\n12, 8\n20, 13\n11, 10\n7, 9.5\n10, 10\n21, 12\n16, 10.5\n19, 12\n23, 12.5',
};

export const EIGHT_D: { id: string; label: string; help: string; def: string }[] = [
  { id: 'd0', label: 'D0 Prepare and emergency response', help: 'Symptom, and the containment actions taken at once.', def: 'Customer reported cracked housings on lot 4471. Shipments on hold; customer stock sorted 100%.' },
  { id: 'd1', label: 'D1 Team', help: 'Names and roles: champion, leader, members.', def: 'Champion: plant manager\nLeader: quality engineer\nMembers: moulding supervisor, process engineer, maintenance technician' },
  { id: 'd2', label: 'D2 Problem description', help: 'What, where, when, how many (5W2H, is / is not).', def: 'What: hairline cracks at the screw boss of housing P/N 2210-B.\nWhere: found at customer incoming inspection.\nWhen: lots produced 3 to 5 November.\nHow many: 37 of 2,000 parts (1.85%).' },
  { id: 'd3', label: 'D3 Interim containment', help: 'Actions that protect the customer until the fix is in, and how they were verified.', def: 'Sorting of all stock at the plant and the customer; 100% visual check of the boss under magnification before packing.' },
  { id: 'd4', label: 'D4 Root cause', help: 'Root cause of occurrence and of escape, with the evidence (5 Whys, fishbone).', def: 'Occurrence: mould temperature controller drifted 15 °C low after a sensor fault, raising residual stress.\nEscape: the visual check did not cover the inside of the boss.' },
  { id: 'd5', label: 'D5 Permanent corrective actions', help: 'Chosen actions and how they were proven to remove the cause.', def: 'Replace the sensor; add an alarm on mould temperature deviation above 5 °C; add the boss to the inspection standard.' },
  { id: 'd6', label: 'D6 Implement and validate', help: 'When the actions went in, and the data that shows they work.', def: 'Implemented 12 November. 3 production lots, 0 cracks in 6,000 parts; Cpk of mould temperature 1.67.' },
  { id: 'd7', label: 'D7 Prevent recurrence', help: 'Updates to PFMEA, control plan, work instructions and similar processes.', def: 'PFMEA and control plan updated; alarm added to the other 4 moulding cells.' },
  { id: 'd8', label: 'D8 Recognise the team', help: 'Closure and thanks.', def: 'Closed with the customer on 20 November. Team recognised at the monthly quality review.' },
];

export default defineTool({
  id: 'quality-tools', name: 'Quality and SPC', category: 'business', icon: 'ChartSpline',
  description: 'AQL sampling plans (ISO 2859-1 / ANSI Z1.4 code letters, normal and tightened), process capability Cp, Cpk, Pp and Ppk with a histogram, Pareto chart from a CSV column, OEE, SPC control charts (X-bar R, X-bar S, I-MR, p, np, c, u) with Western Electric and Nelson rules, and an 8D report to Word and PDF.',
  keywords: ['quality', 'manufacturing', 'spc', 'six sigma', 'lean', 'qa', 'qc', 'inspection'],
  modes: [
    { id: 'aql-sampling-plan', name: 'AQL sampling plan', description: 'Sample size and accept/reject numbers from the lot size, inspection level and AQL.',
      keywords: ['aql table', 'aql calculator', 'iso 2859', 'ansi z1.4', 'mil-std-105', 'acceptance sampling', 'sample size code letter', 'inspection level ii'],
      help: {
        summary: 'Looks up a single sampling plan: the code letter from the lot size and inspection level, then the sample size, acceptance number (Ac) and rejection number (Re) for the AQL, following the table\'s arrows to the nearest plan.',
        example: { input: 'Lot 1,000, level II, AQL 2.5, normal', output: 'Code letter J · inspect 80 · accept on 5 or fewer defectives, reject on 6 or more' },
        notes: [
          'Tables reproduced from MIL-STD-105D (public domain): Table I, Table II-A (normal) and Table II-B (tightened). ANSI/ASQ Z1.4 and ISO 2859-1 use the same code letters and single sampling plans for normal and tightened inspection. Check a plan that goes into a contract against your copy of the standard named in it.',
          'Reduced inspection is not offered: its table changed in later editions of the standards and could not be checked against a public copy.',
          'AQL values above 10 are for nonconformities per 100 units, not percent defective.',
          'When the sample size is as large as the lot, inspect every item.',
        ] },
      options: [
        { id: 'lot', label: 'Lot size', kind: 'number', default: 1000, min: 2, step: 1 },
        { id: 'level', label: 'Inspection level', kind: 'select', default: 'II', choices: LEVELS.map((l) => ({ value: l, label: l.startsWith('S') ? `Special ${l}` : `General ${l}${l === 'II' ? ' (usual)' : ''}` })) },
        { id: 'aql', label: 'AQL', kind: 'select', default: '2.5', choices: AQLS.map((a) => ({ value: String(a), label: String(a) })) },
        { id: 'severity', label: 'Inspection', kind: 'select', default: 'normal', choices: [{ value: 'normal', label: 'Normal' }, { value: 'tightened', label: 'Tightened' }] },
        { id: 'compare', label: 'Also show other AQLs', kind: 'text', default: '0.65, 1.0, 4.0', help: 'Comma-separated AQL values for a comparison table, for example for critical, major and minor defects.' },
      ],
      run: async (ctx) => (await import('./_qualityRun')).runAqlSamplingPlan(ctx) },

    { id: 'process-capability', name: 'Process capability (Cpk)', description: 'Cp, Cpk, Pp and Ppk from measurements and specification limits, with a histogram and the normal curve.',
      keywords: ['cpk calculator', 'cp cpk', 'ppk', 'process capability index', 'capability study', 'ppap', 'sigma level', 'ppm defective'],
      inputs: [{ id: 'src', kind: 'code', label: 'Measurements', sample: CAP_SAMPLE, placeholder: 'One value per line, or one subgroup per line' }],
      help: {
        summary: 'Works out how well a process fits its specification. Cp and Cpk use the short-term (within-subgroup) variation, Pp and Ppk the overall standard deviation. A value of 1.33 or more is the usual minimum; 1.67 for new processes and safety characteristics.',
        example: { input: '30 measurements in subgroups of 5, LSL 9.9, USL 10.1', output: 'Cp 1.11, Cpk 1.00, Pp 1.29, Ppk 1.16 (mean 10.0097, σ within 0.0301 from R-bar 0.07 ÷ 2.326)' },
        notes: [
          'Formulas: Cp = (USL − LSL) ÷ 6σ within; Cpk = min(USL − mean, mean − LSL) ÷ 3σ within. Pp and Ppk are the same with the overall sample standard deviation. Cpm uses the distance from the target.',
          'σ within is R-bar ÷ d2 for subgroups (2 to 10 values, taken in the order given), or the average moving range ÷ 1.128 for individual values.',
          'The expected parts per million out of specification assume a normal distribution. Check the histogram: a skewed or two-peaked shape makes these indices misleading.',
          'A process should be in statistical control (see the control charts) before its capability means anything.',
        ] },
      options: [
        { id: 'lsl', label: 'Lower specification limit (LSL)', kind: 'text', default: '9.9', placeholder: 'Leave empty for a one-sided limit' },
        { id: 'usl', label: 'Upper specification limit (USL)', kind: 'text', default: '10.1', placeholder: 'Leave empty for a one-sided limit' },
        { id: 'target', label: 'Target (optional)', kind: 'text', default: '', placeholder: 'For Cpm' },
        { id: 'subgroup', label: 'Subgroup size', kind: 'select', default: '5', choices: [{ value: '1', label: 'Individual values (moving range)' }, ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: String(n) }))] },
      ],
      run: async (ctx) => (await import('./_qualityRun')).runProcessCapability(ctx) },

    { id: 'pareto-chart', name: 'Pareto chart', description: 'Counts or totals per category from a CSV column, sorted, with the cumulative percentage and the 80% line.',
      keywords: ['pareto analysis', '80/20', 'defect pareto', 'pareto diagram', 'vital few'],
      inputs: [{ id: 'src', kind: 'code', label: 'CSV', language: 'csv', sample: PARETO_SAMPLE }],
      help: {
        summary: 'Groups the rows of a CSV by one column (a defect type, a cause, a machine) and draws the categories from largest to smallest, with a line for the running share of the total. The categories left of the 80% mark are the vital few to work on first.',
        steps: ['Paste a CSV with a header row.', 'Name the category column, or give its number (1 is the first column).', 'Optionally name a column to add up (cost, minutes) instead of counting rows.'],
        example: { input: 'Defect column of the sample', output: 'Scratch 7 (50%), Dent 3 (71.4%), Burr 1, Colour off 1, Misaligned label 1, Short shot 1' },
        notes: ['Categories are matched exactly after trimming spaces; "Scratch" and "scratch" are different.', 'The chart shows the 30 largest categories; the table has them all.'],
      },
      options: [
        { id: 'column', label: 'Category column', kind: 'text', default: 'Defect', help: 'Header name or column number.' },
        { id: 'valueColumn', label: 'Value column (optional)', kind: 'text', default: '', help: 'Add up this column instead of counting rows.' },
      ],
      run: async (ctx) => (await import('./_qualityRun')).runParetoChart(ctx) },

    { id: 'oee-calculator', name: 'OEE', description: 'Overall equipment effectiveness: availability × performance × quality, with the time lost to each.',
      keywords: ['oee calculator', 'overall equipment effectiveness', 'availability performance quality', 'machine efficiency', 'six big losses', 'teep'],
      help: {
        summary: 'OEE is the share of planned production time that was truly productive: making good parts, as fast as possible, with no stops. Availability = run time ÷ planned time; performance = ideal cycle time × total count ÷ run time; quality = good count ÷ total count.',
        example: { input: '480 min shift, 60 min breaks (planned 420), 47 min down, ideal cycle 1.0 s, 19,271 made, 18,848 good', output: 'OEE 74.8% · availability 88.8% · performance 86.1% · quality 97.8%', note: 'The worked example on OEE.com ("Calculating OEE").' },
        notes: ['World-class OEE is often quoted as 85%; 60% is typical for discrete manufacturing.', 'Use the ideal (fastest possible) cycle time, not the standard or average one. A performance above 100% means the ideal cycle time is set too slow.'],
      },
      options: [
        { id: 'shift', label: 'Shift length', kind: 'number', default: 480, min: 0, unit: 'min' },
        { id: 'breaks', label: 'Planned stops (breaks, meals, no orders)', kind: 'number', default: 60, min: 0, unit: 'min' },
        { id: 'downtime', label: 'Unplanned and changeover downtime', kind: 'number', default: 47, min: 0, unit: 'min' },
        { id: 'cycle', label: 'Ideal cycle time', kind: 'number', default: 1, min: 0, step: 0.1, unit: 's per part' },
        { id: 'total', label: 'Total count', kind: 'number', default: 19271, min: 0, step: 1 },
        { id: 'good', label: 'Good count', kind: 'number', default: 18848, min: 0, step: 1, help: 'Right first time, without rework.' },
      ],
      run: async (ctx) => (await import('./_qualityRun')).runOeeCalculator(ctx) },

    { id: 'control-chart', name: 'SPC control chart', description: 'X-bar R, X-bar S, I-MR, p, np, c and u control charts with limits and Western Electric or Nelson rule violations flagged.',
      keywords: ['control chart', 'spc chart', 'xbar r chart', 'x bar r', 'xbar s', 'i-mr chart', 'individuals chart', 'p chart', 'np chart', 'c chart', 'u chart', 'western electric rules', 'nelson rules', 'statistical process control'],
      inputs: [{ id: 'src', kind: 'code', label: 'Data', sample: SPC_SAMPLES['xbar-r'], placeholder: 'One subgroup or sample per line' }],
      help: {
        summary: 'Draws a control chart with its centre line and 3-sigma limits, and marks the points that break a run rule. Variables charts: X-bar R and X-bar S (one subgroup of 2 to 10 measurements per line) and I-MR (one value per line). Attribute charts: p (defectives and sample size per line), np (defectives per line, fixed sample size), c (defects per line) and u (defects and number of units per line).',
        example: { input: 'X-bar R, the 10 subgroups of 5 in the sample (ring diameters in mm)', output: 'X-bar centre 74.00198, limits 73.98825 to 74.01571; R-bar 0.0238, UCL 0.05031', note: 'UCL = 74.00198 + 0.577 × 0.0238; the range UCL = 2.114 × 0.0238.' },
        notes: [
          'Constants (A2, A3, D3, D4, B3, B4, d2) are the standard table values for subgroups of 2 to 10. I-MR uses 2.66 and 3.267 (moving range of 2).',
          'Western Electric rules: 1 point beyond 3σ; 2 of 3 beyond 2σ on one side; 4 of 5 beyond 1σ on one side; 8 in a row on one side. Nelson rules add trends of 6, 14 alternating, 15 hugging the centre and 8 avoiding it. Rules are checked on the X-bar, individuals or attribute chart; the range, S and moving-range charts are checked for points beyond their limits only.',
          'p and u charts have limits that change with each sample\'s size; rules use each point\'s own sigma.',
          'Limits computed from the data are trial limits. Remove points with known special causes and recompute before using them for ongoing control.',
        ] },
      options: [
        { id: 'chart', label: 'Chart', kind: 'select', default: 'xbar-r', choices: [
          { value: 'xbar-r', label: 'X-bar and R' }, { value: 'xbar-s', label: 'X-bar and S' }, { value: 'i-mr', label: 'Individuals and moving range (I-MR)' },
          { value: 'p', label: 'p (proportion defective)' }, { value: 'np', label: 'np (number defective)' }, { value: 'c', label: 'c (defects)' }, { value: 'u', label: 'u (defects per unit)' }] },
        { id: 'n', label: 'Sample size', kind: 'number', default: 200, min: 1, step: 1, showIf: (o) => ['np', 'p', 'u'].includes(o.chart), help: 'For np, and for p or u lines that give only the count.' },
        { id: 'rules', label: 'Run rules', kind: 'select', default: 'western-electric', choices: [{ value: 'western-electric', label: 'Western Electric (4 rules)' }, { value: 'nelson', label: 'Nelson (8 rules)' }, { value: 'none', label: 'Limits only' }] },
        { id: 'useSample', label: 'Use the example data for this chart', kind: 'toggle', help: 'Replaces empty input with a worked example for the chosen chart.' },
      ],
      run: async (ctx) => (await import('./_qualityRun')).runControlChart(ctx) },

    { id: '8d-report', name: '8D report', description: 'Fill in the eight disciplines (D0 to D8) and get the report as Word and PDF.',
      keywords: ['8d report template', '8d problem solving', 'eight disciplines', 'corrective action report', 'capa', 'root cause analysis', 'customer complaint report'],
      live: false,
      help: {
        summary: 'A structured form for an 8D problem-solving report: team, problem description, containment, root cause, corrective actions, validation, prevention and closure. Press Run to get a Word document and a PDF, made on this device.',
        notes: ['Each box keeps line breaks. The example text shows what each discipline usually holds; replace it with yours.', 'The PDF is drawn on this device with an embedded Latin, Greek and Cyrillic font.'],
      },
      options: [
        { id: 'title', label: 'Problem title', kind: 'text', default: 'Cracked housings at screw boss' },
        { id: 'number', label: 'Report number', kind: 'text', default: '8D-2026-014' },
        { id: 'customer', label: 'Customer', kind: 'text', default: '' },
        { id: 'part', label: 'Part number and name', kind: 'text', default: '2210-B housing' },
        { id: 'opened', label: 'Date opened', kind: 'text', default: '' },
        { id: 'closed', label: 'Date closed', kind: 'text', default: '' },
        { id: 'status', label: 'Status', kind: 'select', default: 'Open', choices: ['Open', 'Containment in place', 'Root cause found', 'Corrective action verified', 'Closed'].map((s) => ({ value: s, label: s })) },
        ...EIGHT_D.map((d) => ({ id: d.id, label: d.label, kind: 'text' as const, multiline: true, default: d.def, help: d.help })),
      ],
      run: async (ctx) => (await import('./_qualityRun')).run8dReport(ctx) },
  ],
});
