import { defineTool, Idle, type KvRow, type Output } from '~/core/types';
import { formatNumber, NUMBER_STYLES, styleOf } from './_format';
import { CURRENCY_NAMES, RATES_SOURCE, crossRate, currencyDecimals, getRates, rateText, type RatesResult } from './_rates';

const CHOICES = Object.entries(CURRENCY_NAMES).map(([value, name]) => ({ value, label: `${value}  ${name}` }));
const VIA: Record<RatesResult['via'], string> = {
  backend: 'Fetched just now through the Devvy backend', direct: 'Fetched just now, directly from this browser',
  cache: 'From the copy saved on this device', 'stale cache': 'From an older copy saved on this device, because the service could not be reached',
};
const ago = (ms: number) => { const m = Math.round(ms / 60000); return m < 1 ? 'less than a minute ago' : m < 60 ? `${m} minute${m === 1 ? '' : 's'} ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };

export default defineTool({
  id: 'currency-tools', name: 'Currency Converter', category: 'utilities', icon: 'ArrowLeftRight',
  description: 'Convert an amount between 31 currencies with the European Central Bank reference rates of the day, or of any past date since 1999, or with a rate you type in. The date of the rates is always shown, and the last rates are kept for use offline.',
  keywords: ['currency', 'exchange rate', 'forex', 'fx', 'usd', 'eur', 'inr', 'gbp', 'convert money', 'ecb', 'dollar to euro', 'rupee'],
  modes: [
    { id: 'currency-converter', name: 'Convert currency',
      // The request for rates goes through the backend's HTTP proxy when it is running. Only the date travels, never the amount.
      usesBackendWhenAvailable: true,
      description: 'Live reference rates from the European Central Bank (through Frankfurter, a free public service), with the date shown. Works offline from the last saved rates or a rate you type.',
      keywords: ['exchange rate', 'forex', 'fx', 'ecb rates', 'historical exchange rate', 'usd to inr', 'eur to usd', 'gbp to eur', 'manual rate', 'offline'],
      help: {
        summary: 'Converts an amount of money from one currency to another. By default it uses the reference rates the European Central Bank (ECB) publishes each working day; you can also ask for the rates of a past date, or type a rate yourself, for example the one your bank or card actually charged.',
        steps: [
          'Enter the amount and choose the two currencies.',
          'Read the result and, under it, the rate and the date the rates are from.',
          'For a past date, fill in "Rates of date". For your own rate, set "Rate" to "A rate I type in" and enter how much of the second currency one unit of the first buys.',
          'Open "All currencies" to see the same amount in every currency at once.',
        ],
        example: { input: 'Amount 100, from USD, to EUR, on a day when 1 EUR = 1.0850 USD', output: '100.00 USD = 92.17 EUR\nRate: 1 USD = 0.92166 EUR', note: 'The figures depend on the day; this shows the form of the answer.' },
        notes: [
          'Where the rates come from: the euro foreign exchange reference rates of the European Central Bank, fetched from Frankfurter (api.frankfurter.dev), a free public service that needs no key or account. The ECB sets them once each working day at about 16:00 Central European Time, so "latest" can be up to a day old, and up to three days after a weekend or holiday. The "Rates date" row says which day you are looking at.',
          'These are reference rates for information: a mid-market figure, not a price anyone will trade at. A bank, card or exchange office adds a margin, typically 0.5 to 4 %. To see what you will really pay or get, type their rate in.',
          'Rates between two non-euro currencies are worked out through the euro (for example USD to INR is the EUR/INR rate divided by the EUR/USD rate), which is how the ECB figures are meant to be used.',
          'How the request travels: when the Devvy backend is running, the app asks the backend to fetch the rates and the "Fetched" row says so; otherwise the browser asks the service directly. Either way only the date is sent. Your amount and the currencies you chose stay on this device.',
          'The last rates are saved on this device and reused for six hours before a new copy is asked for; rates of past dates are saved permanently, since they never change. Turn on "Fetch again now" to bypass the saved copy once.',
          'Offline: if the service cannot be reached, the saved copy is used and a row says how old it is. If there is no saved copy yet, choose "A rate I type in".',
          'Covered: EUR, USD, GBP, JPY, CHF, AUD, CAD, CNY, INR, HKD, SGD, NZD, SEK, NOK, DKK, PLN, CZK, HUF, RON, BGN, ISK, TRY, ILS, ZAR, BRL, MXN, KRW, IDR, MYR, PHP and THB. The ECB publishes no rate for others (for example AED, SAR, RUB, VND or cryptocurrencies); use a typed rate for those. A currency has no rate on dates before the ECB started or after it stopped listing it (the Bulgarian lev ends with 2025, when Bulgaria adopted the euro).',
          'Past dates go back to 4 January 1999. For a weekend or holiday the service gives the rates of the last working day before it, and the "Rates date" row shows that day.',
        ],
      },
      options: [
        { id: 'amount', label: 'Amount', kind: 'number', default: 100, min: 0 },
        { id: 'from', label: 'From', kind: 'select', default: 'USD', choices: CHOICES },
        { id: 'to', label: 'To', kind: 'select', default: 'EUR', choices: CHOICES },
        { id: 'source', label: 'Rate', kind: 'select', default: 'live', choices: [{ value: 'live', label: 'ECB reference rate (fetched)' }, { value: 'manual', label: 'A rate I type in' }],
          help: 'The fetched rate is a published reference figure. Type in your own to use the rate a bank or card gave you, or when there is no connection.' },
        { id: 'rate', label: 'Rate: 1 unit of "From" buys', kind: 'number', default: 0.92, min: 0, step: 0.0001, help: 'How many units of the "To" currency one unit of the "From" currency buys.', showIf: (o) => o.source === 'manual' },
        { id: 'date', label: 'Rates of date (optional)', kind: 'date', help: 'Leave empty for the latest rates. Any date from 4 January 1999.', showIf: (o) => o.source !== 'manual' },
        { id: 'fee', label: 'Fee or margin taken (optional)', kind: 'number', default: 0, min: 0, max: 100, step: 0.1, unit: '%', help: 'A percentage that the bank, card or exchange office keeps. The result shows what is left after it.' },
        { id: 'refresh', label: 'Fetch again now', kind: 'toggle', help: 'Ignores the copy saved on this device for this run and asks the service again.', showIf: (o) => o.source !== 'manual' },
        { id: 'numfmt', label: 'Number format', kind: 'select', default: 'intl', choices: NUMBER_STYLES },
      ],
      run: async ({ opt, api, signal }): Promise<Output> => {
        const amount = Number(opt.amount);
        if (!isFinite(amount) || opt.amount === '' || opt.amount === undefined || opt.amount === null) throw new Idle('Enter an amount');
        if (amount < 0) throw new Error('The amount cannot be negative.');
        const from = String(opt.from), to = String(opt.to), style = styleOf(opt);
        if (!CURRENCY_NAMES[from] || !CURRENCY_NAMES[to]) throw new Error('Choose both currencies from the list.');
        const fee = Math.min(100, Math.max(0, Number(opt.fee) || 0));
        const show = (n: number, code: string) => `${formatNumber(n, currencyDecimals(code), style)} ${code}`;
        const details: KvRow[] = [];
        let rate: number, all: RatesResult | null = null;
        if (opt.source === 'manual') {
          rate = Number(opt.rate);
          if (!(rate > 0)) throw new Error('Enter the rate: how many units of the "To" currency one unit of the "From" currency buys.');
          details.push({ label: 'Rate source', value: 'Typed in by you', hint: 'No rates were fetched' });
        } else {
          all = await getRates(api ?? null, String(opt.date ?? '').slice(0, 10), { signal, force: !!opt.refresh });
          rate = from === to ? 1 : crossRate(all.rates, from, to);
          details.push(
            { label: 'Rates date', value: all.date, hint: opt.date && String(opt.date).slice(0, 10) !== all.date ? 'The last working day on or before the date you asked for' : 'The day the European Central Bank set these rates' },
            { label: 'Rate source', value: RATES_SOURCE, hint: 'Reference rates for information, not a rate you can trade at' },
            { label: 'Fetched', value: `${VIA[all.via]} (${ago(Date.now() - all.fetched)})`, hint: all.problem ? `The service could not be reached: ${all.problem}` : undefined },
          );
        }
        const gross = amount * rate, net = gross * (1 - fee / 100);
        const rows: KvRow[] = [
          { label: `${show(amount, from)} =`, value: show(net, to), hint: fee ? `After the ${fee} % fee. Before the fee: ${show(gross, to)}` : `${CURRENCY_NAMES[from]} to ${CURRENCY_NAMES[to]}` },
          { label: 'Rate', value: `1 ${from} = ${rateText(rate)} ${to}` },
          { label: 'Inverse rate', value: `1 ${to} = ${rateText(1 / rate)} ${from}` },
          ...(fee ? [{ label: 'Fee', value: show(gross - net, to), hint: `${fee} % of ${show(gross, to)}` }, { label: 'Rate after the fee', value: `1 ${from} = ${rateText(rate * (1 - fee / 100))} ${to}` }] : []),
          ...details,
        ];
        const parts: { title: string; output: Output }[] = [{ title: 'Result', output: { kind: 'kv', hero: true, rows } }];
        if (all) {
          const base = all.rates[from];
          if (base) parts.push({ title: 'All currencies', output: { kind: 'table', filename: `rates-${from}-${all.date}.csv`, columns: ['Currency', 'Name', `1 ${from} =`, `${formatNumber(amount, currencyDecimals(from), 'plain')} ${from} =`],
            rows: Object.keys(CURRENCY_NAMES).filter((c) => all!.rates[c] && c !== from).map((c) => [c, CURRENCY_NAMES[c], rateText(all!.rates[c] / base), formatNumber(amount * (all!.rates[c] / base), currencyDecimals(c), 'plain')]) } });
        }
        return parts.length > 1 ? { kind: 'multi', parts } : parts[0].output;
      } },
  ],
});
