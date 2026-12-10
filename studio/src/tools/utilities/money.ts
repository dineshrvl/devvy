import { defineTool, type Mode } from '~/core/types';
import { formatNumber, formatOptions, styleOf, type NumberStyle } from './_format';
import { salesTaxModes } from './_salesTaxModes';
import { INDIA_TAX } from '~/tools/_shared/regions/india';

export let F: { style: NumberStyle; cur: string } = { style: 'intl', cur: '' };
/** Money in the number format and currency symbol chosen for the mode that is running. */
export const money = (n: number, digits = 2) => (isFinite(n) ? `${F.cur}${formatNumber(n, digits, F.style)}` : '-');
/** Adds the number format options to a mode and applies them while it runs. */
export function formatted(mode: Mode): Mode {
  return { ...mode, options: [...(mode.options ?? []), ...formatOptions],
    run: (ctx) => { F = { style: styleOf(ctx.opt), cur: String(ctx.opt.cur ?? '').trim().slice(0, 6) }; return mode.run(ctx); } };
}


export const PERIODS = [{ value: 'hour', label: 'Hour' }, { value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'fortnight', label: 'Two weeks' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }];

export default defineTool({
  id: 'everyday-money', name: 'Everyday Money', category: 'utilities', icon: 'Wallet',
  description: 'Tips, bill splitting, discounts, VAT, GST and sales tax for many countries, pay rates with take-home pay (flat rate or Indian income tax regimes) and running costs. Amounts in international or Indian grouping.',
  keywords: ['money', 'shopping', 'bill', 'cost'],
  modes: ([
    { id: 'tip-calculator', name: 'Tip',
      help: {
        summary: 'Works out the tip and the total for a bill, and what each person pays when it is shared. Tip = bill × tip percentage; each person pays (bill + tip) ÷ people.',
        example: { input: 'Bill 80, tip 15 %, 2 people', output: 'Total 92.00\nTip 12.00\nEach person pays 46.00' },
        notes: [
          'With "Round each share up" on, each share is rounded up to a whole number and the extra is added to the tip.',
          'The tip is worked out on the bill as entered. If the bill includes tax and you tip on the amount before tax, enter that amount instead.',
        ],
      },
      description: 'Tip and total for a bill, per person if shared.', keywords: ['gratuity', 'restaurant'],
      options: [
        { id: 'bill', label: 'Bill', kind: 'number', default: 80, min: 0 },
        { id: 'pct', label: 'Tip', kind: 'range', default: 15, min: 0, max: 40, unit: '%' },
        { id: 'people', label: 'People', kind: 'number', default: 2, min: 1, step: 1 },
        { id: 'round', label: 'Round each share up', kind: 'toggle', help: 'Rounds the amount per person up to a whole number.' },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runTipCalculator(ctx) },

    { id: 'split-bill', name: 'Split bill',
      help: {
        summary: 'Divides a bill between people, either evenly or by shares, after adding tax and tip. Total = bill + bill × tax % + bill × tip %. Use shares when some people owe more, for example a couple paying two parts.',
        steps: [
          'Enter the bill, and the tax and tip percentages if they are not already in it.',
          'For an even split, enter the number of people.',
          'For an uneven split, list names one per line and add a colon and a number for anyone who pays more or less than one share.',
        ],
        example: { input: 'Bill 120, tip 10 %, names and shares:\nAsha: 2\nBen\nChloe', output: 'Total 132.00\nAsha 66.00\nBen 33.00\nChloe 33.00' },
        notes: [
          'Tax and tip are both percentages of the bill as entered. The tip is not charged on the tax.',
          'Amounts are rounded to two decimals in a way that always adds up to the total, so one person may pay a cent more than another.',
          'Once names are entered, the People option is hidden and the names decide how many are sharing. An even split takes up to 500 people.',
        ],
      },
      description: 'Divide a bill evenly or by shares, with tax and tip. Shares always add up to the total.', keywords: ['share', 'divide', 'group'],
      options: [
        { id: 'bill', label: 'Bill before tip', kind: 'number', default: 126.5, min: 0 },
        { id: 'tax', label: 'Tax added on top', kind: 'number', default: 0, min: 0, unit: '%', help: 'Leave at 0 when the bill already includes tax.' },
        { id: 'tip', label: 'Tip', kind: 'number', default: 10, min: 0, unit: '%' },
        { id: 'people', label: 'People', kind: 'number', default: 4, min: 1, step: 1, showIf: (o) => !String(o.shares ?? '').trim() },
        { id: 'shares', label: 'Names and shares (optional)', kind: 'text', multiline: true, placeholder: 'Asha: 2\nBen\nChloe: 1.5', help: 'One person per line. A number after a colon is that person’s share; without it the share is 1.' },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runSplitBill(ctx) },

    { id: 'discount-calculator', name: 'Discount',
      help: {
        summary: 'Works out the price after a discount, what you save, and the amount to pay once tax is added. Sale price = price × (1 − discount) × (1 − second discount); tax is then added on the sale price.',
        example: { input: 'Original price 120, discount 25 %', output: 'You pay 90.00\nYou save 30.00' },
        notes: [
          'Two discounts do not add up. The second is taken off the already reduced price, so 20 % then 10 % is 28 % in total, shown as Combined discount.',
          'Leave Tax at 0 when the price already includes tax.',
        ],
      },
      description: 'Sale price after one or two discounts and sales tax.', keywords: ['sale', 'percent off', 'coupon'],
      options: [
        { id: 'price', label: 'Original price', kind: 'number', default: 120, min: 0 },
        { id: 'pct', label: 'Discount', kind: 'number', default: 25, min: 0, max: 100, unit: '%' },
        { id: 'pct2', label: 'Second discount', kind: 'number', default: 0, min: 0, max: 100, unit: '%', help: 'Applied to the already reduced price.' },
        { id: 'tax', label: 'Tax added at checkout', kind: 'number', default: 0, min: 0, unit: '%' },
        { id: 'qty', label: 'Quantity', kind: 'number', default: 1, min: 1, step: 1 },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runDiscountCalculator(ctx) },

    ...salesTaxModes(money),

    { id: 'unit-price', name: 'Unit price',
      help: {
        summary: 'Compares two or three packs of the same product and shows which costs least per unit. Unit price = pack price ÷ pack size. Use it in a shop when a bigger pack is not obviously cheaper.',
        example: { input: 'Unit g. Pack A: 3.49 for 500. Pack B: 5.99 for 1000', output: 'Better value: Pack B\nPack A per 100 g 0.6980\nPack B per 100 g 0.5990', note: 'Pack B is 14.2 % cheaper per g.' },
        notes: [
          'Every size must be in the same unit. Convert first if one pack is in kilograms and another in grams.',
          'When the unit price is very small it is shown per 100 units so the figures are easier to read.',
          'A pack is left out until both its price and a size above zero are filled in.',
        ],
      },
      description: 'Compare two or three packs and see which is the better value per unit.', keywords: ['price per', 'best value', 'compare packs', 'grocery'],
      options: [
        { id: 'unit', label: 'Unit', kind: 'text', default: 'g', placeholder: 'g, ml, piece', help: 'Only a label for the results. Enter every pack size in this same unit.' },
        { id: 'p1', label: 'Pack A price', kind: 'number', default: 3.49, min: 0 }, { id: 'q1', label: 'Pack A size', kind: 'number', default: 500, min: 0 },
        { id: 'p2', label: 'Pack B price', kind: 'number', default: 5.99, min: 0 }, { id: 'q2', label: 'Pack B size', kind: 'number', default: 1000, min: 0 },
        { id: 'p3', label: 'Pack C price (optional)', kind: 'number', min: 0 }, { id: 'q3', label: 'Pack C size (optional)', kind: 'number', min: 0 },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runUnitPrice(ctx) },

    { id: 'salary-calculator', name: 'Salary',
      help: {
        summary: 'Converts pay between hourly, daily, weekly, fortnightly, monthly and yearly rates, and estimates take-home pay. Yearly pay is hourly × hours per week × paid weeks, daily × days per week × paid weeks, weekly × paid weeks, or monthly × 12; every other figure is that yearly amount divided back down.',
        steps: [
          'Enter the pay and the period it is for.',
          'Set the hours per week, days per week and paid weeks per year that apply to you.',
          'For take-home pay, either enter one overall percentage under Flat rate, or choose an India regime to have income tax worked out from the slabs.',
        ],
        example: { input: 'Pay 1500000 per year, tax: India, new regime', output: 'Income tax for the year 97,500.00\nTake-home pay per month 116,875.00', note: 'Taxable income is 1,425,000 after the 75,000 standard deduction. Slab tax is 93,750, plus 4 % cess.' },
        notes: [
          'Flat rate: take-home = pay × (1 − rate). It is a rough figure, because real tax is charged in bands.',
          'India: income tax on salary for FY 2026-27, for a resident under 60 with no other income. It applies the standard deduction (75,000 new regime, 50,000 old), the slab rates, the section 87A rebate (no tax up to a taxable income of 12 lakh in the new regime and 5 lakh in the old, with marginal relief just above 12 lakh), surcharge above 50 lakh with marginal relief, and 4 % health and education cess.',
          'In the old regime, enter the total of your deductions and exemptions (80C, 80D, HRA and so on). The new regime ignores them. The result also shows the tax under the other regime so you can compare.',
          'Not included for India: the employer\'s provident fund and gratuity inside CTC, perquisites, other income and senior-citizen slabs. The slabs are fixed in the app and need checking after each Union Budget.',
          'Per month is yearly pay ÷ 12. Per week, day and hour use the paid weeks, days and hours you entered. An estimate, not tax advice.',
        ],
      },
      description: 'Convert pay between hourly, daily, weekly, monthly and yearly, with take-home pay from a flat rate or from Indian income tax under the new or old regime.', keywords: ['wage', 'hourly', 'annual', 'pay', 'take home', 'in hand', 'ctc', 'income tax', 'new regime', 'old regime'],
      options: [
        { id: 'amount', label: 'Pay', kind: 'number', default: 60000, min: 0 },
        { id: 'period', label: 'Per', kind: 'select', default: 'year', choices: PERIODS },
        { id: 'hours', label: 'Hours per week', kind: 'number', default: 40, min: 1, unit: 'h' },
        { id: 'days', label: 'Days per week', kind: 'number', default: 5, min: 1, max: 7, unit: 'days' },
        { id: 'weeks', label: 'Paid weeks per year', kind: 'number', default: 52, min: 1, max: 52, unit: 'weeks', help: 'Use 52 when holidays are paid. Lower it by the number of unpaid weeks off.' },
        { id: 'regime', label: 'Tax', kind: 'select', default: 'flat', choices: [{ value: 'flat', label: 'Flat rate' }, { value: 'in-new', label: `India, new regime (${INDIA_TAX.year})` }, { value: 'in-old', label: `India, old regime (${INDIA_TAX.year})` }],
          help: 'The India choices work out income tax on salary for a resident under 60. Other countries: enter your own overall rate as a flat rate.' },
        { id: 'tax', label: 'Tax and deductions', kind: 'number', default: 0, min: 0, max: 100, unit: '%', help: 'A flat rate for a rough take-home figure.', showIf: (o) => !String(o.regime ?? 'flat').startsWith('in-') },
        { id: 'deductions', label: 'Deductions and exemptions (old regime)', kind: 'number', default: 150000, min: 0, unit: '/yr', help: 'Total of 80C, 80D, HRA exemption, home-loan interest and similar. The standard deduction is added automatically.', showIf: (o) => String(o.regime ?? '').startsWith('in-') },
        { id: 'pf', label: 'Other yearly deductions from pay', kind: 'number', default: 0, min: 0, unit: '/yr', help: 'For example employee provident fund or professional tax. Taken off take-home pay; not treated as a tax deduction.', showIf: (o) => String(o.regime ?? '').startsWith('in-') },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runSalaryCalculator(ctx) },

    { id: 'freelance-rate-calculator', name: 'Freelance rate',
      help: {
        summary: 'Works out the hourly and day rate a freelancer needs to charge to take home a target income. Yearly cost = income wanted ÷ (1 − tax rate) + business costs; yearly revenue = cost ÷ (1 − profit margin); hourly rate = revenue ÷ (billable hours per week × working weeks).',
        example: { input: 'Income 70000, costs 8000, tax 25 %, margin 10 %, 25 billable hours a week, 6 weeks off', output: 'Hourly rate 97.91\nYearly revenue needed 112,592.59\nProfit 11,259.26', note: 'Cost is 70,000 ÷ 0.75 + 8,000 = 101,333.33. Dividing by 0.9 gives the revenue, and the profit is 10 % of it.' },
        notes: [
          'Working weeks are 52 minus the weeks off. Count holidays, sick days and time between projects.',
          'Billable hours are the hours a client pays for. Admin, sales and travel time are not billable, so this is usually well below a full working week.',
          'Tax is applied to the income only; business costs are added on top untaxed, which assumes they are fully deductible.',
          'Profit margin is profit as a share of the price charged: margin = (revenue − cost) ÷ revenue, so revenue = cost ÷ (1 − margin). A 10 % margin means 10 % of everything you bill is profit.',
          'A margin is not the same as a mark-up, which is profit as a share of cost. The result shows the equivalent mark-up: a 10 % margin is an 11.11 % mark-up, and a 50 % margin is a 100 % mark-up. The margin must be below 100 %.',
        ],
      },
      description: 'The hourly and day rate needed to reach an income target after costs, tax and time off.', keywords: ['contractor', 'hourly rate', 'day rate', 'consulting'],
      options: [
        { id: 'income', label: 'Take-home income wanted', kind: 'number', default: 70000, min: 0, unit: '/yr' },
        { id: 'costs', label: 'Business costs', kind: 'number', default: 8000, min: 0, unit: '/yr' },
        { id: 'tax', label: 'Tax rate', kind: 'number', default: 25, min: 0, max: 95, unit: '%', help: 'Your overall tax rate on income. It is applied to the income you want, not to the business costs.' },
        { id: 'margin', label: 'Profit margin', kind: 'number', default: 10, min: 0, max: 99, unit: '%', help: 'The share of your revenue left as profit after your income, tax and costs, as a buffer for quiet months and growth. It is a share of the price, not a mark-up on cost, and must be below 100 %.' },
        { id: 'hours', label: 'Billable hours per week', kind: 'number', default: 25, min: 1, unit: 'h' },
        { id: 'off', label: 'Weeks off per year', kind: 'number', default: 6, min: 0, max: 51, unit: 'weeks' },
        { id: 'day', label: 'Hours in a billed day', kind: 'number', default: 8, min: 1, unit: 'h' },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runFreelanceRateCalculator(ctx) },

    { id: 'fuel-cost-calculator', name: 'Fuel cost', mobileOnly: true,
      help: {
        summary: 'Works out how much fuel a trip needs and what it costs, in total and per person. Fuel = distance × consumption; cost = fuel × price. Distance, efficiency and price can each be in metric, US or UK units.',
        steps: [
          'Enter the distance and its unit, and turn on Round trip to count the way back.',
          'Enter the vehicle\'s fuel efficiency and choose its unit.',
          'Enter the fuel price and whether it is per litre or per gallon.',
        ],
        example: { input: 'Distance 350 km, efficiency 6.5 L/100 km, price 1.75 per litre', output: 'Trip cost 39.81\nFuel needed 22.75 L' },
        notes: [
          'With L/100 km a lower number is better; with km/L and mpg a higher number is better.',
          'A US gallon is 3.785 litres and a UK gallon is 4.546 litres, so US and UK mpg are not the same.',
          'Real consumption changes with speed, load, traffic and weather. Tolls and parking are not included.',
        ],
      },
      description: 'Fuel needed and cost for a trip, with a per-person share.', keywords: ['petrol', 'gas', 'mileage', 'trip', 'diesel'],
      options: [
        { id: 'distance', label: 'Distance', kind: 'number', default: 350, min: 0 },
        { id: 'dunit', label: 'Distance unit', kind: 'select', default: 'km', choices: [{ value: 'km', label: 'km' }, { value: 'mi', label: 'miles' }] },
        { id: 'eff', label: 'Fuel efficiency', kind: 'number', default: 6.5, min: 0, help: 'How much fuel the vehicle uses, in the unit chosen below.' },
        { id: 'eunit', label: 'Efficiency unit', kind: 'select', default: 'l100', choices: [{ value: 'l100', label: 'L/100 km' }, { value: 'kml', label: 'km/L' }, { value: 'mpg-us', label: 'mpg (US)' }, { value: 'mpg-uk', label: 'mpg (UK)' }] },
        { id: 'price', label: 'Fuel price', kind: 'number', default: 1.75, min: 0 },
        { id: 'punit', label: 'Price is per', kind: 'select', default: 'l', choices: [{ value: 'l', label: 'Litre' }, { value: 'gal-us', label: 'US gallon' }, { value: 'gal-uk', label: 'UK gallon' }] },
        { id: 'people', label: 'People sharing', kind: 'number', default: 1, min: 1, step: 1 },
        { id: 'round', label: 'Round trip', kind: 'toggle' },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runFuelCostCalculator(ctx) },

    { id: 'electricity-cost-calculator', name: 'Electricity cost', mobileOnly: true,
      help: {
        summary: 'Estimates what an appliance costs to run. Energy in kWh (kilowatt hours, the unit on an electricity bill) = power in watts × hours of use ÷ 1000; cost = energy × price per kWh.',
        example: { input: 'Power 1500 W, 3 hours a day, 7 days a week, price 0.30 per kWh', output: 'Cost per month 41.09\nCost per year 493.09' },
        notes: [
          'A year is taken as 365.25 days and a month as one twelfth of a year.',
          'Assumes the appliance draws its rated power for the whole time it is on. Fridges, heaters and air conditioners switch on and off by thermostat, so they usually cost less than this.',
          'Standby power is counted for every hour of the week the appliance is not in use, and is included in all the figures.',
          'Uses one flat price. Standing charges and peak or off-peak tariffs are not included.',
        ],
      },
      description: 'Running cost of an appliance from its power and hours of use.', keywords: ['kwh', 'power', 'appliance', 'energy bill', 'watt'],
      options: [
        { id: 'power', label: 'Power', kind: 'number', default: 1500, min: 0, unit: 'W' },
        { id: 'hours', label: 'Use per day', kind: 'number', default: 3, min: 0, max: 24, unit: 'h' },
        { id: 'days', label: 'Days used per week', kind: 'number', default: 7, min: 0, max: 7, unit: 'days' },
        { id: 'price', label: 'Electricity price', kind: 'number', default: 0.3, min: 0, step: 0.01, unit: '/kWh' },
        { id: 'standby', label: 'Standby power', kind: 'number', default: 0, min: 0, unit: 'W', help: 'Drawn during the hours it is not in use.' },
      ],
      run: async (ctx) => (await import('./_moneyRun')).runElectricityCostCalculator(ctx) },
  ] as Mode[]).map(formatted),
});
