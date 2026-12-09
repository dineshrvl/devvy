# Business

4 screens, 26 tools. [Back to the index](README.md)

- [AR & AP Ageing](#ar--ap-ageing)
- [Business Calculators](#business-calculators)
- [Business Documents](#business-documents)
- [Marketing Calculators](#marketing-calculators)

## AR & AP Ageing

Receivables or payables ageing from an invoice list: 0-30, 31-60, 61-90 and over 90 days (or your own buckets) per customer or vendor, as of any date.

Search name: `ageing-report` · runs on the device · updates as you type

Turns a list of open invoices into an ageing report: how much each customer (or vendor) owes, split into buckets by days past due or since the invoice date, as of the date you choose. Use it for collections priority, month-end reporting and bad-debt reviews.

1. Paste or choose the open invoice list (CSV or Excel) with customer, invoice date, due date and open amount. Columns are found from their names.
2. If there is no open-amount column, name it as "Amount - Paid".
3. Choose the as-of date (empty is today) and whether to age from the due date or the invoice date.
4. Change the bucket edges if you use others (30, 60, 90, 120). Download the workbook.

Example:

```
in:  Acme Ltd, due 100 days ago, 4200.00
out: Acme Ltd: Over 90 = 4200.00
```

- Without a due date column, the due date is the invoice date plus the credit days you enter.
- Credit notes (negative amounts) reduce the bucket they fall in. Rows with a zero amount are left out.
- Amounts with a decimal comma or point, currency signs and brackets, and dates day first, month first or ISO are all read; set them if detection guesses wrong.
- Read on this device; nothing is uploaded.

Input:

- Invoices (CSV): text (csv). Type, paste, drop a file or open one.
- Or a CSV or Excel file: one file (.csv, .tsv, .tab, .txt, .xlsx, .xlsm, .xlsb, .xls, .ods, text/csv). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| As of | Empty: today. Date |  |
| Age from | One of: Due date (days overdue), Invoice date (age of the invoice) | Due date (days overdue) |
| Bucket edges | Upper edge of each bucket in days. 30, 60, 90 gives 0-30, 31-60, 61-90 and Over 90. Text. Accepts {{variables}}. | 30, 60, 90 |
| Customer or vendor column | Text. Accepts {{variables}}. |  |
| Open amount column | One column, or several with spaces around + and -. Empty: found from the headers. Text. Accepts {{variables}}. | Amount - Paid |
| Invoice date column | Text. Accepts {{variables}}. |  |
| Due date column | "-" to use the invoice date plus the credit days below. Text. Accepts {{variables}}. |  |
| Credit days when there is no due date | Number, from 0 to 365 (days) | 30 days |
| Invoice number column | Text. Accepts {{variables}}. |  |
| Decimal separator | One of: Detect, Point (1,234.56), Comma (1.234,56) | Detect |
| Dates with slashes or dots | One of: Detect, Day first (31/03/2024), Month first (03/31/2024) | Detect |
| Sheet in an Excel file | Text. Accepts {{variables}}. |  |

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

ROAS, cost per click, CPM, click-through rate, conversion rate, and A/B test sample size and significance.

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

### A/B test sample size

Search name: `ab-test-sample-size` · runs on the device · updates as you type

Works out how many visitors each version of a page needs before an A/B test can reliably show a change of the size you care about, and how long that takes with your traffic. Stopping a test before this point is the most common way to "find" a winner that is not real.

1. Enter the current conversion rate (the baseline).
2. Enter the smallest change worth detecting: a relative lift such as 10% means 5% becomes 5.5%.
3. Keep 95% significance and 80% power unless you have a reason to change them, and enter your daily visitors to get the duration.

Example:

```
in:  Baseline 5%, lift 10% (relative), 95% significance, 80% power
out: About 31,200 visitors per variant
```

- Smaller effects need far more visitors: halving the effect roughly quadruples the sample size.
- Run the test for whole weeks, even if the sample is reached sooner, so weekday and weekend visitors are both counted.
- Uses the normal approximation for two proportions, two-sided unless you choose one-sided, as most testing tools do.

| Option | What it does | Default |
|---|---|---|
| Baseline conversion rate | Number, from 0 to 100 (%) | 5 % |
| Minimum detectable effect | Number, from 0 (%) | 10 % |
| Effect is | One of: Relative (10% of the baseline), Absolute (percentage points) | Relative (10% of the baseline) |
| Significance level | One of: 90%, 95%, 99% | 95% |
| Statistical power | One of: 80%, 90%, 95% | 80% |
| Test | One of: Two-sided (B better or worse), One-sided (only B better) | Two-sided (B better or worse) |
| Variants, including the control | Number, from 2 to 10 | 2 |
| Visitors per day in the test | Leave at 0 to skip the duration. Number, from 0 | 2000 |

### A/B test significance

Search name: `ab-test-significance` · runs on the device · updates as you type

Checks whether the difference between two versions in an A/B test is likely to be real or just chance. Enter the visitors and conversions of each; the result shows the lift, the p-value and a range for the true difference.

1. Enter visitors and conversions for A (the control) and B (the variant).
2. Read Result: significant means the difference is unlikely to be chance at the level you chose.
3. Check the sample ratio row: a lopsided split between A and B points to a bug in the test setup.

Example:

```
in:  A: 10,000 visitors, 500 conversions. B: 10,000 visitors, 580 conversions
out: Lift +16.00%, p-value 0.0123: significant at 95%
```

- Decide the sample size before the test (A/B test sample size) and check significance once it is reached. Checking every day and stopping at the first significant result finds winners that are not real.
- Uses a two-proportion z-test with a pooled standard error; the confidence interval for B minus A uses unpooled errors.
- The sample ratio check assumes traffic was meant to be split evenly between A and B.

| Option | What it does | Default |
|---|---|---|
| Visitors A (control) | Number, from 0 | 10000 |
| Conversions A | Number, from 0 | 500 |
| Visitors B (variant) | Number, from 0 | 10000 |
| Conversions B | Number, from 0 | 580 |
| Significance level | One of: 90%, 95%, 99% | 95% |
| Test | One of: Two-sided, One-sided (B better) | Two-sided |
