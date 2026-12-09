# Business

6 screens, 45 tools. [Back to the index](README.md)

- [Bank and Tax ID Validator](#bank-and-tax-id-validator)
- [Business Calculators](#business-calculators)
- [Business Documents](#business-documents)
- [Marketing Calculators](#marketing-calculators)
- [Salary and Payroll](#salary-and-payroll)
- [TDS Calculator (India)](#tds-calculator-india)

## Bank and Tax ID Validator

Check IBAN, BIC/SWIFT, EU VAT numbers, UK sort codes, US routing numbers, Canadian transit numbers, Australian BSB and ABN, and India's GSTIN, PAN and IFSC, one at a time or in bulk. Also looks up HSN and SAC codes.

### IBAN

Search name: `iban-validator` · runs on the device · updates as you type

Checks International Bank Account Numbers for every country in the SWIFT IBAN Registry: the country code, the length for that country and the mod-97 check digits (ISO 13616). Paste one or thousands, one per line.

Example:

```
in:  GB82 WEST 1234 5698 7654 32
out: Valid: GB82 WEST 1234 5698 7654 32
```

- Spaces and the word IBAN are ignored. The result is grouped in fours, as printed on statements.
- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- IBANs, one per line: text. Type, paste, drop a file or open one.

### BIC / SWIFT code

Search name: `bic-validator` · runs on the device · updates as you type

Checks that a BIC (SWIFT code) has the right shape: 4 characters for the bank, a 2-letter ISO country code, 2 for the location and an optional 3-character branch. BICs have no check digit.

- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- BIC or SWIFT codes, one per line: text. Type, paste, drop a file or open one.

### EU VAT number

Search name: `eu-vat-number` · runs on the device · updates as you type

Checks a VAT identification number against the format of its country: the 27 EU states (EL for Greece), XI for Northern Ireland, GB, Switzerland (CHE) and Norway. For Germany, Belgium, France, Italy and the UK it also tests the check digit.

- Whether a number is registered and active can only be confirmed with the EU's VIES service or HMRC; this tool does not go online.
- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- VAT numbers, one per line: text. Type, paste, drop a file or open one.

### UK sort code

Search name: `uk-sort-code` · runs on the device · updates as you type

Checks that a UK sort code has 6 digits and writes it as 12-34-56.

- Banks validate the sort code and account number together with Pay.UK's modulus tables, which are not built in, so this is a format check only.
- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- sort codes, one per line: text. Type, paste, drop a file or open one.

### US routing number (ABA)

Search name: `aba-routing` · runs on the device · updates as you type

Checks a 9-digit US ABA routing transit number: the Federal Reserve prefix and the check digit (weights 3, 7 and 1, modulus 10).

Example:

```
in:  011000015
out: Valid check digit. Federal Reserve district 1.
```

- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- routing numbers, one per line: text. Type, paste, drop a file or open one.

### Canadian transit number

Search name: `canada-transit` · runs on the device · updates as you type

Reads a Canadian bank routing number in cheque form (5-digit transit, 3-digit institution) or the 9-digit electronic form, names the major institutions and converts between the two.

- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- routing numbers, one per line: text. Type, paste, drop a file or open one.

### Australian BSB

Search name: `au-bsb` · runs on the device · updates as you type

Checks that an Australian BSB (bank-state-branch) has 6 digits, writes it as 123-456 and names the major banks from the first two digits.

- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- BSB numbers, one per line: text. Type, paste, drop a file or open one.

### Australian ABN

Search name: `abn-validator` · runs on the device · updates as you type

Checks an 11-digit Australian Business Number with the ATO's check-digit rule: subtract 1 from the first digit, weight the digits 10, 1, 3, 5 ... 19, and the total must divide by 89.

Example:

```
in:  51 824 753 556
out: Valid ABN check digits.
```

- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- ABNs, one per line: text. Type, paste, drop a file or open one.

### GSTIN (India)

Search name: `gstin-validator` · runs on the device · updates as you type

Checks India's 15-character GST identification number: the state code, the PAN inside it and the mod-36 check character, and shows the state and the type of business. Paste a whole column to check a vendor list.

Example:

```
in:  27AAPFU0939F1ZV
out: Valid check character. State: Maharashtra (27). PAN AAPFU0939F (Firm or LLP).
```

- A GSTIN with a valid check character can still be cancelled or suspended. Check its status on the GST portal (services.gst.gov.in) before claiming input tax credit.
- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- GSTINs, one per line: text. Type, paste, drop a file or open one.

### PAN (India)

Search name: `pan-validator` · runs on the device · updates as you type

Checks the format of an Indian Permanent Account Number (5 letters, 4 digits, a letter) and reads the holder type from the 4th letter: P individual, C company, H HUF, F firm or LLP, A AOP, T trust, B BOI, L local authority, J artificial juridical person, G government.

- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- PANs, one per line: text. Type, paste, drop a file or open one.

### IFSC (India)

Search name: `ifsc-validator` · runs on the device · updates as you type

Checks the format of an Indian Financial System Code (4-letter bank code, a zero, 6-character branch code) and names the bank for the common bank codes.

- Runs on your device. It checks the structure and the check digits only; it cannot tell whether the number is registered, active or belongs to who you think. Use the official lookup for that.

Input:

- IFSC codes, one per line: text. Type, paste, drop a file or open one.

### HSN / SAC code lookup

Search name: `hsn-sac-lookup` · runs on the device · updates as you type

Looks up the chapter of an HSN code (goods) or the heading of a SAC code (services) used on Indian GST invoices, or searches the chapter and heading names by words. Enter one code or search per line.

Example:

```
in:  8471
998314
furniture
out: 84 HSN chapter: Machinery, boilers, mechanical appliances, computers
9983 SAC heading: Other professional, technical and business services
94 HSN chapter: Furniture, bedding, lamps, prefabricated buildings
```

- This is a small bundled list at chapter (2-digit HSN) and heading (4-digit SAC) level only. It is not the full tariff schedule and does not give GST rates, which depend on the full 6 or 8-digit code. Use the CBIC rate schedules for those.

Input:

- Codes or words, one per line: text. Type, paste, drop a file or open one.

## Business Calculators

Profit margin, markup, break-even point, sales commission and revenue growth.

### Profit margin

Search name: `profit-margin` · runs on the device · updates as you type

Works out how much of a selling price is profit. Enter what an item costs you and what you sell it for; the result gives the profit, the margin and the markup. Use it to check whether a price leaves enough room, or to find the price that reaches a margin you are aiming for.

Example:

```
in:  Cost 60, Selling price 100, Target margin 50%
out: Profit margin 40.00% · Profit per unit 40.00 · Markup 66.67% · Price for a 50% margin 120.00
```

- Margin and markup describe the same profit in two ways. Margin is profit divided by the selling price; markup is profit divided by the cost. A 50% markup is a 33.33% margin, so make sure you know which one a supplier or colleague means.
- Cost here is whatever you count as the cost of the item. If it covers only what you paid for the goods, the result is gross margin. Include overheads and other costs to get closer to net margin.
- A selling price below cost gives a negative margin, which is a loss.
- A target margin of 100% or more cannot be reached at any price.
- Amounts have no currency. Enter every figure in the same currency and read the results in it.

| Option | What it does | Default |
|---|---|---|
| Cost | Number, from 0 | 60 |
| Selling price | Number, from 0 | 100 |
| Units sold | Number, from 0 | 1 |
| Target margin | Shows the price needed to reach this margin. Number (%) | 50 % |

### Markup

Search name: `markup-calculator` · runs on the device · updates as you type

Sets a selling price by adding a percentage to what an item costs you. That percentage is the markup. Use it when you price by a rule such as "cost plus 50%".

Example:

```
in:  Cost 40, Markup 50%
out: Selling price 60.00 · Profit 20.00 · Profit margin 33.33%
```

- Markup is not the same as margin. A 50% markup gives a 33.33% margin, and a 100% markup gives a 50% margin. Use the Profit margin tool to work from a target margin.
- Sales tax is added on top of the selling price and is not part of your profit.
- A negative markup gives a price below cost.
- Amounts have no currency. Enter every figure in the same currency and read the results in it.

| Option | What it does | Default |
|---|---|---|
| Cost | Number, from 0 | 40 |
| Markup | Number (%) | 50 % |
| Sales tax | Added on top of the selling price. Number, from 0 (%) | 0 % |

### Break-even

Search name: `break-even-calculator` · runs on the device · updates as you type

Finds how many units you must sell before a product or business stops losing money. That point is called break-even. Use it to test a price, a new product or a business plan.

1. Enter the fixed costs for a period: what you pay whatever you sell, such as rent, salaries and software.
2. Enter the price per unit and the variable cost per unit: what each extra sale costs you, such as materials, packaging and payment fees.
3. Enter a target profit to see how many units reach it.

Example:

```
in:  Fixed costs 12000, Price 50, Variable cost 20, Target profit 5000
out: Break-even units 400 · Break-even revenue 20,000.00 · Contribution per unit 30.00 · Units for target profit 567
```

- Use the same period for the fixed costs and for the units you compare the result with, for example one month.
- Units are rounded up to a whole number, because part of a unit cannot be sold. The exact figure is shown beside it.
- The price must be higher than the variable cost, otherwise every sale adds to the loss and there is no break-even point.
- The model assumes one product at one price, with costs that stay the same at any volume. Discounts, several products and step changes in cost are not covered.
- Amounts have no currency. Enter every figure in the same currency and read the results in it.

| Option | What it does | Default |
|---|---|---|
| Fixed costs per period | Number, from 0 | 12000 |
| Price per unit | Number, from 0 | 50 |
| Variable cost per unit | Number, from 0 | 20 |
| Target profit | Number, from 0 | 5000 |

### Commission

Search name: `commission-calculator` · runs on the device · updates as you type

Works out the commission on a sales amount and the total pay with a base salary. It can apply a higher rate to sales above a quota (a sales target), which is a common way to reward exceeding the target.

Example:

```
in:  Sales 50000, Rate 5%, Base salary 3000, Quota 40000, Rate above quota 8%
out: Commission 2,800.00 · Total earnings 5,800.00 · Effective rate 5.60%
```

With "Higher rate above quota" off, the commission is 2,500.00.

- With a quota, the standard rate applies to sales up to the quota and the higher rate only to the part above it. It is not applied to the whole amount once the quota is passed.
- Effective rate is the total commission as a percentage of all sales.
- Use the same period for the sales amount and the base salary, for example one month.
- Tax and other deductions are not included.

| Option | What it does | Default |
|---|---|---|
| Sales amount | Number, from 0 | 50000 |
| Commission rate | Number, from 0 (%) | 5 % |
| Base salary | Number, from 0 | 3000 |
| Higher rate above quota | On or off | Off |
| Quota | Number, from 0 | 40000 |
| Rate above quota | Number, from 0 (%) | 8 % |

### Revenue

Search name: `revenue-calculator` · runs on the device · updates as you type

Multiplies units or customers by the average price to give monthly revenue, then projects it forward at a steady monthly growth rate. Use it for a quick forecast of sales or subscription income.

Example:

```
in:  200 customers, Average price 49, Monthly growth 5%, 12 months ahead
out: Monthly revenue now 9,800.00 · Monthly revenue in 12 months 17,599.39 · Change 79.59%
```

- Growth compounds: each month grows on the month before. 5% a month is about 80% over a year, not 60%.
- "Total over the next months" adds up the months after the current one and does not include the current month.
- Annual run rate at the end is the final month multiplied by 12. It is a snapshot of pace, not a forecast of the year.
- A negative growth rate projects a decline.
- Real growth is rarely steady. Customers leaving, seasons and price changes are not modelled.

| Option | What it does | Default |
|---|---|---|
| Units or customers per month | Number, from 0 | 200 |
| Average price | Number, from 0 | 49 |
| Monthly growth | Number (%) | 5 % |
| Months ahead | Number, from 1 to 120 | 12 |

## Business Documents

Invoices, quotes, purchase orders, receipts, credit notes, packing slips, bills and expense reports with several taxes, GST and VAT fields, discounts, payment QR codes, four templates, saved clients and items, and automatic numbering. The PDF is printed by the backend browser engine (every script, selectable text); without the backend it is drawn on the device with a font covering Latin, Greek and Cyrillic.

Makes business documents as PDF files: you fill in a form on the left and see the finished page on the right. One screen covers ten kinds of document, chosen at the top. Invoice: a request for payment for goods or services. Invoice from hours: an invoice where each line is hours worked at an hourly rate. Proforma invoice: an advance estimate sent before the real invoice, not a demand for payment. Quote: a price offer that is valid until a date. Purchase order: your order to a supplier. Receipt: proof that a payment was received. Credit note: a document that cancels or reduces an earlier invoice. Packing slip: a list of what is in a shipment, with quantities and no prices. Bill: a short, simple invoice. Expense report: a claim for money an employee spent, line by line with categories.

1. Pick the kind of document at the top. Each kind keeps its own draft.
2. Fill in your details and the customer details. Save a client or a line item to reuse it later, and save your own business details as the default for new documents.
3. Add the lines: description, quantity and price (or hours and rate, or expense date and category).
4. Set tax, discounts and shipping under "Tax, discount and payments". On invoices and bills you can enter an amount already paid, or mark the document as paid in full.
5. Choose a template, accent colour, logo and paper size under Design.
6. Press Download PDF, or Print. Press New to save the document and start the next one with the next number.

- The tool does the arithmetic and the layout. It does not check that a document meets the tax or invoicing rules of your country, so confirm the required wording, tax rates and registration numbers yourself or with an accountant.
- Order of calculation: line discounts are taken first, then the discount on the whole document, and tax is worked out on what remains, line by line.
- Several taxes can be applied. An additional tax on the whole document can have a negative rate, for tax withheld by the customer. For Indian GST the tax can be split into CGST and SGST (same state) or shown as IGST (other state).
- Payment details can include bank details, a payment link and a UPI ID. A QR code is printed for the UPI ID, with the amount due when the currency is INR, or for the payment link when there is no UPI ID.
- Document numbers continue automatically from the last one of each kind. You can set the next free number yourself.
- The PDF is printed by the Devvy backend when it is running, which sends the document contents to it. Without the backend the PDF is drawn on this device and covers Latin, Greek and Cyrillic letters only; for other scripts start the backend or use Print.
- Drafts, saved documents, clients, items and your business details are kept in the storage of this browser on this device. They are not backed up or shared between devices, and clearing browser data removes them. Save important documents as files: a document can be saved and reopened as a .json file.
- A logo can be a PNG, JPEG, WebP or SVG picture.
- Amounts are shown in the currency you choose, but nothing is converted between currencies.

Also found by searching for: Invoice generator (`invoice-generator`), Invoice from hours (`invoice-hours`), Proforma invoice generator (`proforma-invoice`), Quote generator (`quote-generator`), Purchase order generator (`purchase-order`), Receipt generator (`receipt-generator`), Credit note generator (`credit-note`), Packing slip generator (`packing-slip`), Bill generator (`bill-generator`), Expense report generator (`expense-report`).

## Marketing Calculators

ROAS, cost per click, CPM, click-through rate and conversion rate.

### ROAS

Search name: `roas-calculator` · runs on the device · updates as you type

Works out ROAS, return on ad spend: how much revenue each unit of money spent on advertising brought in. A ROAS of 4x means 4 earned for every 1 spent. Use it to judge whether a campaign pays for itself.

Example:

```
in:  Revenue from ads 12000, Ad spend 3000, Gross margin 40%
out: ROAS 4.00x · Break-even ROAS 2.50x · Profit after ad spend 1,800.00 · ROI on ad spend 60.00%
```

- ROAS looks at revenue, not profit. A campaign can have a ROAS above 1 and still lose money once the cost of the goods is counted, which is what break-even ROAS shows.
- Gross margin is the share of revenue left after the direct cost of what you sold. Break-even ROAS is 100 divided by that margin.
- ROI here is profit after ad spend divided by ad spend. Other costs, such as agency fees and salaries, are not included.
- The result is only as good as the revenue figure. Ad platforms differ in which sales they credit to an ad.

| Option | What it does | Default |
|---|---|---|
| Revenue from ads | Number, from 0 | 12000 |
| Ad spend | Number, from 0 | 3000 |
| Gross margin | Used for profit and the break-even ROAS. Number, from 0 to 100 (%) | 40 % |

### CPC

Search name: `cpc-calculator` · runs on the device · updates as you type

Works out CPC, cost per click: what you paid on average each time someone clicked an ad. Use it to compare campaigns or keywords, and to estimate how many clicks a budget will buy.

Example:

```
in:  Ad spend 500, Clicks 1250, Impressions 50000, Planned budget 2000
out: Cost per click 0.4000 · Click-through rate 2.50% · CPM 10.00 · Clicks for the planned budget 5,000
```

- An impression is one showing of the ad. Enter impressions to also get the click-through rate and CPM (cost per thousand impressions). Set it to 0 to leave them out.
- The estimate for a planned budget assumes the same cost per click. In practice the cost usually rises as spend increases.
- A cost per click below 1 is shown with four decimal places.

| Option | What it does | Default |
|---|---|---|
| Ad spend | Number, from 0 | 500 |
| Clicks | Number, from 0 | 1250 |
| Impressions (optional) | Number, from 0 | 50000 |
| Planned budget (optional) | Estimates clicks at the same cost per click. Number, from 0 | 2000 |

### CPM

Search name: `cpm-calculator` · runs on the device · updates as you type

Works with CPM, the cost of 1,000 impressions of an ad (the M stands for mille, Latin for thousand). An impression is one showing of the ad. Give any two of cost, impressions and CPM, and the tool finds the third.

1. Choose what to solve for: the CPM, the total cost or the number of impressions.
2. Fill in the two values that remain.

Example:

```
in:  Solve for CPM, Total cost 750, Impressions 150000
out: CPM 5.00 · Cost per impression 0.00500
```

- Solving for cost answers "what will 150,000 impressions cost at this CPM?". Solving for impressions answers "how many impressions does this budget buy?", rounded down.
- CPM measures the cost of being seen, not of being clicked. Use CPC or ROAS to judge results.

| Option | What it does | Default |
|---|---|---|
| Solve for | One of: CPM, Cost, Impressions | CPM |
| Total cost | Number, from 0 | 750 |
| Impressions | Number, from 0 | 150000 |
| CPM | Number, from 0 | 5 |

### CTR

Search name: `ctr-calculator` · runs on the device · updates as you type

Works out CTR, click-through rate: the percentage of times an ad or link was shown that led to a click. Use it to compare how well different ads, subject lines or search listings attract attention.

Example:

```
in:  Clicks 420, Impressions 18000
out: Click-through rate 2.33%
```

- The 95% confidence range shows how far the true rate could plausibly be from the measured one. With few impressions the range is wide, so do not read much into small differences between two ads.
- Clicks cannot be higher than impressions.
- What counts as a good rate varies a great deal between channels, so compare like with like.

| Option | What it does | Default |
|---|---|---|
| Clicks | Number, from 0 | 420 |
| Impressions | Number, from 0 | 18000 |

### Conversion rate

Search name: `conversion-rate` · runs on the device · updates as you type

Works out the conversion rate: the percentage of visitors who did what you wanted, such as buying, signing up or filling in a form. Add an order value and a spend to see the revenue per visitor and the cost of each conversion.

Example:

```
in:  Conversions 130, Visitors 5200, Average order value 60, Spend 1500
out: Conversion rate 2.50% · Revenue 7,800.00 · Revenue per visitor 1.50 · Cost per conversion 11.54 · Cost per visitor 0.29
```

- The 95% confidence range shows how uncertain the rate is for this number of visitors. Before deciding that one page beats another, check that their ranges do not overlap heavily.
- Count visitors and conversions the same way and over the same period. Mixing visits with unique visitors gives a misleading rate.
- Cost per conversion is also called cost per acquisition (CPA).
- Set the order value or the spend to 0 to leave those rows out.

| Option | What it does | Default |
|---|---|---|
| Conversions | Number, from 0 | 130 |
| Visitors | Number, from 0 | 5200 |
| Average order value (optional) | Number, from 0 | 60 |
| Spend (optional) | Number, from 0 | 1500 |

## Salary and Payroll

Take-home pay from a salary or CTC by country, with India in full (CTC breakup, PF, ESI, professional tax, old or new regime), plus gratuity and UAE end-of-service pay, HRA exemption, full and final settlement and pro-rata pay.

### Take-home pay

Search name: `take-home-pay` · runs on the device · updates as you type

Works out monthly take-home pay with the taxes and contributions of the chosen country, and what the employer pays on top. For India it splits a CTC into basic, HRA and special allowance, takes off employee PF, ESI, professional tax and income tax under the new or old regime, and compares the two regimes.

1. Pick the region. It starts on the one you used last, or the one in your browser's language settings.
2. Enter the CTC (India) or the gross salary, and the options that apply to you.
3. Read the breakdown tab for every component per month and per year, and the sources tab for where each rate comes from.

Example:

```
in:  India, CTC 12,00,000, new regime, basic 50%, HRA 40% of basic, PF on the 25,000 ceiling, gratuity in CTC, Maharashtra
out: Take-home pay per month ₹91,388
Gross pay per month ₹94,596
Tax for the year ₹0
Tax under the old regime instead ₹1,31,556
```

Gross = 1,00,000 a month − employer PF 3,000 (12% of 25,000) − gratuity 2,404 (4.81% of 50,000 basic). Taxable income 10,60,154 is under 12 lakh, so the 87A rebate takes the tax to nil. In hand = gross − employee PF 3,000 − professional tax 208.

- India: rates for FY 2026-27. The PF wage ceiling is 25,000 a month from 17 September 2026 (choose 15,000 for earlier months). Employer PF up to 7.5 lakh a year is not taxed and is not counted in taxable salary.
- Countries are added only once their official rates have been checked. Every result lists its sources and the date the rates were checked.
- An estimate for a typical employee. It is not tax advice and does not replace a payslip.

| Option | What it does | Default |
|---|---|---|
| Region | The country whose tax and contribution rules apply. Starts on the region you picked last time, or the one in your browser's language settings. One of: Automatic (last used, or from your language settings), India | Automatic (last used, or from your language settings) |
| CTC (cost to company) | Everything the employer spends on you in a year: salary, employer PF, gratuity and any bonus. Number, from 0 (₹/yr) | 1200000 ₹/yr |
| Income tax regime | One of: New regime (FY 2026-27), Old regime (FY 2026-27) | New regime (FY 2026-27) |
| Basic pay | Under the Code on Wages, basic + DA should be at least half of total pay, so 50% is now the common choice. Number, from 1 to 100 (% of CTC) | 50 % of CTC |
| HRA | Often 50% in the eight largest cities and 40% elsewhere. Number, from 0 to 100 (% of basic) | 40 % of basic |
| Provident fund | One of: 12% of basic up to the wage ceiling, 12% of the whole basic, Not a PF member | 12% of basic up to the wage ceiling |
| PF wage ceiling | One of: ₹25,000 a month (from 17 September 2026), ₹15,000 a month (before 17 September 2026) | ₹25,000 a month (from 17 September 2026) |
| Employer PF is part of the CTC | On or off | On |
| Gratuity is part of the CTC | 4.81% of basic (15/26 of a month a year), set aside by the employer and paid when you leave. On or off | On |
| Bonus or variable pay in the CTC | Paid separately (often once a year), so it is left out of the monthly in-hand figure. Number, from 0 (₹/yr) | 0 ₹/yr |
| Professional tax state | One of: None (Delhi, Haryana, Uttar Pradesh, Rajasthan and others), Maharashtra, Karnataka, West Bengal, Tamil Nadu, Gujarat, Andhra Pradesh, Telangana, Kerala, Madhya Pradesh | Maharashtra |
| Woman employee (Maharashtra professional tax) | On or off | Off |
| Rent paid | Old regime: used for the HRA exemption. Number, from 0 (₹/month) | 0 ₹/month |
| Living in one of the eight 50% cities | Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune, Ahmedabad (Income-tax Rules, 2026). On or off | On |
| 80C investments besides PF | ELSS, PPF, life insurance, tuition fees. Capped with PF at 1.5 lakh. Number, from 0 (₹/yr) | 0 ₹/yr |
| Other deductions | 80D health insurance, home-loan interest, 80CCD(1B) NPS and similar. Number, from 0 (₹/yr) | 0 ₹/yr |

### Gratuity and end-of-service pay

Search name: `gratuity-calculator` · runs on the device · updates as you type

India: gratuity = 15 × last monthly basic + DA × years of service ÷ 26, for employees with five years of service, or one year on a fixed-term contract (Code on Social Security, from 21 November 2025). UAE: 21 days' basic pay for each of the first five years and 30 days for each year after, for at least one year of service.

Example:

```
in:  India, last basic + DA 60,000 a month, 20 years 7 months, covered by the Act
out: Gratuity ₹7,26,923
```

15 × 60,000 × 21 ÷ 26. The 7 months count as a full year because they are more than six.

- India, covered by the Act: a part year of more than six months counts as a year. Not covered: completed years only, at 15 days out of 30 (half a month's average salary of the last ten months).
- India: at most 20 lakh, which is also the income tax exemption limit for non-government employees.
- Gratuity is paid on death or disablement whatever the length of service.
- UAE: for foreign workers; Emirati nationals are covered by pension law instead. Unpaid absence does not count as service.

| Option | What it does | Default |
|---|---|---|
| Region | Starts on the region you picked last time, or the one in your browser's language settings. Your choice is remembered for the other regional calculators. One of: Automatic (last used, or from your language settings), India, United Arab Emirates | Automatic (last used, or from your language settings) |
| Last monthly wage | India: basic + dearness allowance. UAE: basic wage only, without allowances. Number, from 0 | 60000 |
| Years of service | Number, from 0 | 20 |
| And months | Number, from 0 to 11 | 7 |
| Employer is covered by the Gratuity Act / Code | Establishments with 10 or more employees. On or off | On |
| Fixed-term employee | Eligible after one year; paid pro rata for the time served. On or off | Off |
| Leaving because of death or disablement | On or off | Off |

### HRA exemption (India)

Search name: `hra-exemption` · runs on the device · updates as you type

Works out how much of the house rent allowance is free of income tax under the old regime: the least of the HRA received, the rent paid minus 10% of salary, and 50% of salary in Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune or Ahmedabad (40% elsewhere). Salary here means basic + DA.

Example:

```
in:  Basic 50,000, HRA 20,000, rent 25,000 a month, Bengaluru
out: Exempt HRA ₹2,40,000 a year
Taxable HRA ₹0
```

- The new regime gives no HRA exemption.
- Bengaluru, Hyderabad, Pune and Ahmedabad moved to 50% from 1 April 2026 under the Income-tax Rules, 2026.
- Rent above 1 lakh a year needs the landlord's PAN.

| Option | What it does | Default |
|---|---|---|
| Basic + DA | Number, from 0 (₹/month) | 50000 ₹/month |
| HRA received | Number, from 0 (₹/month) | 20000 ₹/month |
| Rent paid | Number, from 0 (₹/month) | 25000 ₹/month |
| City | One of: Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune, Ahmedabad (50%), Anywhere else (40%) | Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune, Ahmedabad (50%) |
| Months | Number, from 1 to 12 | 12 |

### Full and final settlement

Search name: `full-final-settlement` · runs on the device · updates as you type

Builds a full and final settlement: salary for the days worked in the last month, leave encashment, notice pay (paid by the employer, or recovered when you leave without serving it), gratuity, bonus and reimbursements, minus recoveries and TDS.

1. Enter the monthly gross and the days worked in the last month.
2. Enter the leave balance and the pay it is encashed on (often basic), with the days that make a month (26 or 30).
3. Enter any notice days not served, and who pays for them.
4. Add gratuity (from the gratuity calculator), bonus, reimbursements, recoveries and TDS.

Example:

```
in:  Gross 80,000, 15 of 30 days, 12 leave days on basic 40,000 ÷ 26, gratuity 1,50,000
out: Net settlement ₹2,08,461.54
```

- Leave encashment on leaving is tax-free up to ₹25,00,000 for non-government employees (the limit since 1 April 2023).
- Labour Codes: the full and final settlement must be paid within two working days of the last working day.
- Works for any country: the leave cap note applies to India only.

| Option | What it does | Default |
|---|---|---|
| Monthly gross pay | Number, from 0 | 80000 |
| Days in the last month | Number, from 1 to 31 | 30 |
| Days worked in the last month | Number, from 0 to 31 | 15 |
| Leave days to encash | Number, from 0 | 12 |
| Monthly pay leave is encashed on | Often basic, or basic + DA. Number, from 0 | 40000 |
| Days in a month for leave | 26 working days or 30 calendar days, as your policy says. Number, from 1 to 31 | 26 |
| Notice days not served | Number, from 0 | 0 |
| Notice pay | One of: Recovered from the employee, Paid by the employer (in lieu of notice) | Recovered from the employee |
| Gratuity | Number, from 0 | 150000 |
| Bonus or incentive due | Number, from 0 | 0 |
| Reimbursements due | Number, from 0 | 0 |
| Recoveries (loans, advances, assets) | Number, from 0 | 0 |
| TDS on the settlement | Number, from 0 | 0 |

### Pro-rata salary

Search name: `pro-rata-salary` · runs on the device · updates as you type

Works out the pay for part of a month: monthly pay ÷ days in the basis × days paid. Use it for a joiner or leaver in the middle of a month, or to take off unpaid leave (loss of pay).

Example:

```
in:  Monthly pay 60,000, 30 calendar days, joined on the 12th (19 days paid)
out: Pay for the month 38,000.00
Per day 2,000.00
```

- Employers use one of three bases: calendar days in that month (28 to 31), a fixed 30 days, or working days (often 26). Check your policy or contract; the result changes with it.
- Deductions such as PF and tax are worked out on the pro-rata pay, not on the full month.

| Option | What it does | Default |
|---|---|---|
| Monthly pay | Number, from 0 | 60000 |
| Days in the basis | Calendar days in the month, 30, or working days (26). Number, from 1 to 31 | 30 |
| Days paid | Days from joining to the month end, or days in the month minus unpaid leave. Number, from 0 to 31 | 19 |

## TDS Calculator (India)

Tax deducted at source in India by section (194C, 194J, 194H, 194I, 194Q, 192 salary and more): threshold check, rate with or without PAN, and the rate chart for tax year 2026-27.

### TDS on a payment

Search name: `tds-calculator` · runs on the device · updates as you type

Works out the tax to deduct at source on a payment in India: whether the threshold is crossed, the rate for the payee type, and the higher rate when the payee has no valid PAN. For salary (section 192) it spreads the year's income tax over the remaining months.

1. Pick the section (the old 1961 Act number, which is still how people refer to them; the 2025 Act reference is shown).
2. Enter this payment and what you have already paid the same payee this financial year.
3. Say whether the payee is an individual or HUF, and whether they gave a valid PAN.

Example:

```
in:  194C, payment 40,000 to a company, nothing paid before, PAN given
out: TDS 800 (2% of 40,000; the payment is above 30,000)
```

- From 1 April 2026 TDS is in section 393 of the Income-tax Act, 2025 (salary in section 392). The CBDT says the rates and thresholds were carried over unchanged.
- Without a valid PAN, TDS is the higher of the normal rate and 20% (5% for 194Q and 194O).
- For 194C, once payments in the year pass 1 lakh, TDS is due on the earlier payments too if none was deducted. The result covers this payment; add the earlier ones yourself.
- Lower or nil deduction certificates, DTAA rates for non-residents, and the higher rate for non-filers are not covered.

| Option | What it does | Default |
|---|---|---|
| Section | One of: 192 Salary (392 in the 2025 Act), 194C Payment to a contractor or sub-contractor, 194J Professional fees, royalty, non-compete fees, 194J Fees for technical services, film royalty, call centre, 194J Director's fees, commission or remuneration (not salary), 194H Commission or brokerage, 194I Rent of plant, machinery or equipment, 194I Rent of land, building or furniture, 194IB Rent paid by an individual or HUF not liable to audit, 194IA Purchase of immovable property (other than farm land), 194Q Purchase of goods (buyer turnover above 10 crore), 194O Sale of goods or services through an e-commerce operator, 194A Interest other than on securities (non-bank payer), 194 Dividend, 194D Insurance commission, 194R Benefit or perquisite of a business or profession, 194T Salary, interest or commission paid by a firm to a partner, 194S Transfer of a virtual digital asset, 194B Winnings from lottery, crossword puzzle or game show | 194C Payment to a contractor or sub-contractor |
| This payment | For rent, the rent for the month. Number, from 0 (₹) | 40000 ₹ |
| Already paid to this payee this year | Number, from 0 (₹) | 0 ₹ |
| Payee | One of: Individual or HUF, Company, firm or other | Company, firm or other |
| Payee gave a valid PAN | On or off | On |
| Estimated salary for the year | Number, from 0 (₹/yr) | 1800000 ₹/yr |
| Regime | One of: New regime, Old regime | New regime |
| Declared deductions (old regime) | Number, from 0 (₹/yr) | 0 ₹/yr |
| TDS already deducted this year | Number, from 0 (₹) | 0 ₹ |
| Months left in the year, this one included | Number, from 1 to 12 | 12 |

### TDS rate chart

Search name: `tds-rate-chart` · runs on the device · updates as you type

The common TDS sections with their 2025 Act reference, threshold and rates for individuals and others, as built into the calculator, and how each figure was checked.

- Rates as of 9 December 2026. Re-check after each Union Budget.
