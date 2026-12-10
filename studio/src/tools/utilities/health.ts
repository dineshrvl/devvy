import { defineTool } from '~/core/types';
import { kv, need, positive, sig } from './_util';
import { clockText } from './_dates';

export const bmi = (kg: number, cm: number) => kg / (cm / 100) ** 2;
export function bmiBand(v: number): string {
  return v < 16 ? 'Severely underweight' : v < 18.5 ? 'Underweight' : v < 25 ? 'Healthy weight' : v < 30 ? 'Overweight' : v < 35 ? 'Obese (class 1)' : v < 40 ? 'Obese (class 2)' : 'Obese (class 3)';
}
/** WHO cut-offs suggested for Asian populations (WHO expert consultation, Lancet 2004): action points at 23 and 27.5. */
export function bmiBandAsian(v: number): string {
  return v < 16 ? 'Severely underweight' : v < 18.5 ? 'Underweight' : v < 23 ? 'Healthy weight' : v < 27.5 ? 'Overweight (increased risk)' : 'Obese (high risk)';
}
/** Resting energy use per day by the Mifflin-St Jeor equation (1990), in kcal. */
export const bmr = (sex: string, kg: number, cm: number, age: number) => 10 * kg + 6.25 * cm - 5 * age + (sex === 'female' ? -161 : 5);
/** Harris-Benedict equation as revised by Roza and Shizgal (1984), in kcal. */
export const bmrHarris = (sex: string, kg: number, cm: number, age: number) =>
  sex === 'female' ? 447.593 + 9.247 * kg + 3.098 * cm - 4.330 * age : 88.362 + 13.397 * kg + 4.799 * cm - 5.677 * age;
/** Katch-McArdle equation from lean body mass, in kcal. `fatPct` is body fat as a percentage. */
export const bmrKatch = (kg: number, fatPct: number) => 370 + 21.6 * kg * (1 - fatPct / 100);

const mmss = (sec: number) => { const s = Math.round(sec); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/**
 * Riegel's race-time prediction (1977): T2 = T1 x (D2 / D1)^1.06. The exponent above 1 is the slowing
 * that comes with distance; with an exponent of exactly 1 it would be the same pace throughout.
 */
export const riegel = (seconds: number, km: number, targetKm: number, exponent = 1.06) => seconds * (targetKm / km) ** exponent;

const RACES: [string, number][] = [['1 km', 1], ['1 mile', 1.609344], ['5 km', 5], ['10 km', 10], ['Half marathon', 21.0975], ['Marathon', 42.195], ['50 km', 50]];

const heightWeight = [
  { id: 'units', label: 'Units', kind: 'select' as const, default: 'metric', choices: [{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }] },
  { id: 'cm', label: 'Height', kind: 'number' as const, default: 175, min: 0, unit: 'cm', showIf: (o: any) => o.units !== 'imperial' },
  { id: 'kg', label: 'Weight', kind: 'number' as const, default: 70, min: 0, unit: 'kg', showIf: (o: any) => o.units !== 'imperial' },
  { id: 'ft', label: 'Height', kind: 'number' as const, default: 5, min: 0, step: 1, unit: 'ft', showIf: (o: any) => o.units === 'imperial' },
  { id: 'in', label: 'and', kind: 'number' as const, default: 9, min: 0, unit: 'in', showIf: (o: any) => o.units === 'imperial' },
  { id: 'lb', label: 'Weight', kind: 'number' as const, default: 154, min: 0, unit: 'lb', showIf: (o: any) => o.units === 'imperial' },
];
function body(opt: Record<string, any>) {
  const imperial = opt.units === 'imperial';
  const cm = imperial ? (need(opt, 'ft', 'the height') * 12 + need(opt, 'in', 'the height')) * 2.54 : positive(opt, 'cm', 'the height');
  const kg = imperial ? positive(opt, 'lb', 'the weight') * 0.45359237 : positive(opt, 'kg', 'the weight');
  if (cm <= 0) throw new Error('The height must be greater than zero.');
  const w = (k: number) => (imperial ? `${sig(k / 0.45359237, 4)} lb` : `${sig(k, 4)} kg`);
  return { cm, kg, imperial, w };
}

export default defineTool({
  id: 'body-fitness', name: 'Body and Fitness', category: 'utilities', icon: 'HeartPulse',
  // Phone-sized everyday tools: on the mobile edition only. Elsewhere the id still opens it.
  mobileOnly: true,
  description: 'Running pace, body mass index and daily calorie needs.',
  keywords: ['health', 'fitness', 'running', 'diet'],
  modes: [
    { id: 'pace-calculator', name: 'Pace',
      help: {
        summary: 'Turns a distance and a time into pace (time per kilometre or mile) and speed, for running, cycling or walking. Pace = time ÷ distance; speed = distance ÷ time.',
        example: { input: 'Distance 10 km, time 0 h 52 min 30 s', output: 'Pace 5:15 /km\nPace per mile 8:27 /mi\nSpeed 11.43 km/h' },
        notes: [
          'The Race times table has two time columns. "Time at this pace" is your pace multiplied by the distance, with no slowing: it is not a prediction.',
          '"Riegel prediction" estimates a race time from the one you entered with Riegel\'s formula, T2 = T1 × (D2 ÷ D1)^1.06, which allows for slowing down as the distance grows (and for going faster over a shorter one). A 52:30 10 km predicts a marathon of about 4:01:31, against 3:41:31 at the same pace.',
          'The Riegel formula assumes you are trained for the target distance. It is most reliable between about 1,500 m and the marathon and when the two distances are not far apart; it tends to be optimistic for a first marathon predicted from a short race.',
          'A mile is taken as 1.609344 km, a half marathon as 21.0975 km and a marathon as 42.195 km.',
        ],
      },
      description: 'Pace and speed for a run, ride or walk, with the time for common race distances at the same pace and a Riegel prediction beside it.', keywords: ['running', 'min per km', 'min per mile', 'race time', 'marathon', 'riegel', 'race predictor'],
      options: [
        { id: 'dist', label: 'Distance', kind: 'number', default: 10, min: 0 },
        { id: 'unit', label: 'Distance unit', kind: 'select', default: 'km', choices: [{ value: 'km', label: 'km' }, { value: 'mi', label: 'miles' }, { value: 'm', label: 'metres' }] },
        { id: 'h', label: 'Time: hours', kind: 'number', default: 0, min: 0, step: 1, unit: 'h' }, { id: 'm', label: 'Minutes', kind: 'number', default: 52, min: 0, step: 1, unit: 'min' }, { id: 's', label: 'Seconds', kind: 'number', default: 30, min: 0, unit: 's' },
      ],
      run: ({ opt }) => {
        const km = positive(opt, 'dist', 'the distance') * (opt.unit === 'mi' ? 1.609344 : opt.unit === 'm' ? 0.001 : 1);
        const sec = need(opt, 'h', 'the hours') * 3600 + need(opt, 'm', 'the minutes') * 60 + need(opt, 's', 'the seconds');
        if (sec <= 0) throw new Error('The time must be greater than zero.');
        const perKm = sec / km;
        return { kind: 'multi', parts: [
          { title: 'Pace', output: kv([{ label: 'Pace', value: `${mmss(perKm)} /km`, hint: `${mmss(perKm * 1.609344)} per mile` }, { label: 'Pace per mile', value: `${mmss(perKm * 1.609344)} /mi` },
            { label: 'Speed', value: `${sig(3600 / perKm, 4)} km/h`, hint: `${sig(3600 / perKm / 1.609344, 4)} mph` }, { label: 'Speed in metres per second', value: `${sig(1000 / perKm, 4)} m/s` },
            { label: 'Time per 400 m lap', value: mmss(perKm * 0.4) }, { label: 'Distance', value: `${sig(km, 6)} km`, hint: `${sig(km / 1.609344, 6)} miles` }, { label: 'Time', value: clockText(sec) }]) },
          { title: 'Race times', output: { kind: 'table', columns: ['Distance', 'Time at this pace', 'Riegel prediction', 'Predicted pace /km', 'km'], filename: 'race-times.csv',
            rows: RACES.map(([n, d]) => { const p = riegel(sec, km, d); return [n, clockText(Math.round(perKm * d)), clockText(Math.round(p)), mmss(p / d), d]; }) } },
        ] };
      } },

    { id: 'bmi-calculator', name: 'BMI',
      help: {
        summary: 'Works out BMI (body mass index), a screening figure that relates weight to height: BMI = weight in kilograms ÷ (height in metres)². It also shows the weight band and the healthy weight range for your height.',
        example: { input: 'Height 175 cm, weight 70 kg', output: 'BMI 22.9, Healthy weight\nHealthy weight for this height 56.66 kg to 76.26 kg' },
        notes: [
          'WHO standard bands: under 18.5 underweight, 18.5 to under 25 healthy, 25 to under 30 overweight, 30 and above obese. The Asian cut-offs move overweight to 23 and obese to 27.5.',
          'Imperial entries are converted first: 1 lb = 0.45359237 kg and 1 in = 2.54 cm.',
          'The healthy range is the weight at BMI 18.5 up to BMI 24.9 (22.9 with the Asian cut-offs). "To reach the healthy range" follows the bands, so it asks for a loss only from BMI 25 (or 23), where overweight begins.',
          'BMI is meant for adults. It cannot tell muscle from fat, so it misleads for athletes, and it does not apply to children or during pregnancy. It is not a diagnosis.',
        ],
      },
      description: 'Body mass index with its weight band and the healthy weight range for your height.', keywords: ['body mass index', 'healthy weight'],
      options: [...heightWeight,
        { id: 'scale', label: 'Weight bands', kind: 'select' as const, default: 'who', help: 'The numbers are the BMI values where overweight and obese begin. The Asian cut-offs are lower because health risks rise at a lower BMI in many Asian populations.', choices: [{ value: 'who', label: 'WHO standard (25 and 30)' }, { value: 'asian', label: 'WHO Asian cut-offs (23 and 27.5)' }] }],
      run: ({ opt }) => {
        const { cm, kg, w } = body(opt), v = bmi(kg, cm), m2 = (cm / 100) ** 2;
        const asian = opt.scale === 'asian', top = asian ? 22.9 : 24.9, band = asian ? bmiBandAsian(v) : bmiBand(v);
        const lo = 18.5 * m2, hi = top * m2, limit = asian ? 23 : 25;
        return kv([{ label: 'BMI', value: sig(v, 3), hint: band }, { label: 'Band', value: band }, { label: 'Healthy weight for this height', value: `${w(lo)} to ${w(hi)}`, hint: `BMI 18.5 to ${top}` },
          { label: 'To reach the healthy range', value: v < 18.5 ? `Gain ${w(lo - kg)}` : v >= limit ? `Lose ${w(kg - hi)}` : 'Already in range', hint: v >= 18.5 && v < limit && kg > hi ? `Between BMI ${top} and ${limit}, where the next band begins` : undefined },
          { label: 'BMI Prime', value: sig(v / (asian ? 23 : 25), 3), hint: 'BMI divided by the upper healthy limit; 1.00 or less is within range' },
          { label: 'Ponderal index', value: `${sig(kg / (cm / 100) ** 3, 3)} kg/m³` },
          { label: 'Note', value: 'BMI is a screening figure for adults. It does not tell muscle from fat and is not a diagnosis.' }]);
      } },

    { id: 'calorie-calculator', name: 'Calories',
      help: {
        summary: 'Estimates how many calories you use in a day. It first works out BMR (basal metabolic rate, the energy your body uses at rest) and multiplies it by an activity factor to get the calories that keep your weight steady. The default Mifflin-St Jeor equation is BMR = 10 × weight in kg + 6.25 × height in cm − 5 × age, plus 5 for men or minus 161 for women.',
        steps: [
          'Enter your sex, age, height and weight.',
          'Choose the activity level that matches a typical week.',
          'Read the calories to maintain weight, then the lower and higher targets for losing or gaining.',
        ],
        example: { input: 'Male, 30 years, 175 cm, 70 kg, moderate activity, Mifflin-St Jeor', output: 'To maintain weight 2,556 kcal a day\nAt rest (BMR) 1,649 kcal' },
        notes: [
          'Other formulas: Harris-Benedict (1984 revision) uses the same inputs with different weightings. Katch-McArdle is 370 + 21.6 × lean mass in kg, where lean mass is weight less body fat; it ignores sex and age.',
          'Loss and gain targets take 275 or 550 kcal a day off or onto the maintenance figure, roughly 0.25 or 0.5 kg a week. Loss targets are never shown below 1,200 kcal for women or 1,500 kcal for men.',
          'Macros are grams of protein, carbohydrate and fat for the maintenance calories, at 4, 4 and 9 kcal per gram.',
          'These are averages for healthy adults, and a real person can differ noticeably. Not for children or during pregnancy. Ask a doctor or dietitian before a large change in diet.',
        ],
      },
      description: 'Estimated daily calories to maintain, lose or gain weight, from the Mifflin-St Jeor, Harris-Benedict or Katch-McArdle equation, with a macro split.', keywords: ['tdee', 'bmr', 'maintenance calories', 'diet', 'kcal'],
      options: [
        { id: 'sex', label: 'Sex', kind: 'select', default: 'male', choices: [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }] },
        { id: 'age', label: 'Age', kind: 'number', default: 30, min: 15, max: 100, step: 1, unit: 'years' },
        ...heightWeight,
        { id: 'activity', label: 'Activity', kind: 'select', default: '1.55', help: 'How much you exercise in a typical week. Resting energy is multiplied by 1.2 for the first choice, rising to 1.9 for the last.', choices: [{ value: '1.2', label: 'Little or no exercise' }, { value: '1.375', label: 'Light: 1 to 3 days a week' }, { value: '1.55', label: 'Moderate: 3 to 5 days a week' }, { value: '1.725', label: 'Hard: 6 to 7 days a week' }, { value: '1.9', label: 'Very hard, or a physical job' }] },
        { id: 'formula', label: 'Formula', kind: 'select', default: 'mifflin', help: 'Mifflin-St Jeor suits most people. Katch-McArdle works from lean body mass, so use it only if you know your body fat percentage.', choices: [{ value: 'mifflin', label: 'Mifflin-St Jeor (recommended)' }, { value: 'harris', label: 'Harris-Benedict, revised 1984' }, { value: 'katch', label: 'Katch-McArdle (needs body fat)' }] },
        { id: 'fat', label: 'Body fat', kind: 'number', default: 20, min: 2, max: 70, unit: '%', showIf: (o) => o.formula === 'katch' },
        { id: 'macro', label: 'Macro split', kind: 'select', default: '30-40-30', choices: [{ value: '30-40-30', label: 'Balanced: 30 % protein, 40 % carbs, 30 % fat' }, { value: '40-30-30', label: 'Higher protein: 40 / 30 / 30' }, { value: '20-55-25', label: 'Higher carb: 20 / 55 / 25' }, { value: '25-5-70', label: 'Keto: 25 / 5 / 70' }] },
      ],
      run: ({ opt }) => {
        const { cm, kg } = body(opt), age = positive(opt, 'age', 'the age');
        const fat = Number(opt.fat);
        if (opt.formula === 'katch' && !(fat >= 2 && fat <= 70)) throw new Error('Enter body fat between 2 % and 70 %.');
        const base = opt.formula === 'harris' ? bmrHarris(opt.sex, kg, cm, age) : opt.formula === 'katch' ? bmrKatch(kg, fat) : bmr(opt.sex, kg, cm, age), tdee = base * Number(opt.activity);
        const [mp, mc, mf] = String(opt.macro || '30-40-30').split('-').map(Number);
        const k = (n: number) => `${Math.round(n).toLocaleString('en-US')} kcal`;
        const floor = opt.sex === 'female' ? 1200 : 1500;
        const cut = (n: number) => ({ value: k(Math.max(n, floor)), hint: n < floor ? `Held at ${floor} kcal, a common lower limit` : undefined });
        return kv([{ label: 'To maintain weight', value: `${k(tdee)} a day` }, { label: 'At rest (BMR)', value: k(base), hint: 'Energy used with no activity' },
          { label: 'Slow loss, about 0.25 kg a week', ...cut(tdee - 275) }, { label: 'Loss, about 0.5 kg a week', ...cut(tdee - 550) },
          { label: 'Slow gain, about 0.25 kg a week', value: k(tdee + 275) }, { label: 'Gain, about 0.5 kg a week', value: k(tdee + 550) },
          { label: 'In kilojoules', value: `${Math.round(tdee * 4.184).toLocaleString('en-US')} kJ a day` },
          { label: 'Macros to maintain weight', value: `${Math.round((tdee * mp) / 400)} g protein, ${Math.round((tdee * mc) / 400)} g carbs, ${Math.round((tdee * mf) / 900)} g fat`, hint: `${mp} / ${mc} / ${mf} % of energy at 4, 4 and 9 kcal per gram` },
          { label: 'Other formulas', value: `Mifflin ${Math.round(bmr(opt.sex, kg, cm, age))}, Harris-Benedict ${Math.round(bmrHarris(opt.sex, kg, cm, age))} kcal at rest` },
          { label: 'Protein guide', value: `${Math.round(kg * 1.2)} to ${Math.round(kg * 2)} g a day`, hint: '1.2 to 2 g per kg of body weight' },
          { label: 'Note', value: 'These are estimates for healthy adults. Ask a doctor or dietitian before a large change in diet.' }]);
      } },
  ],
});
