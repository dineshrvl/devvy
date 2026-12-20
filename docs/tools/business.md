# Business

15 screens, 95 tools. [Back to the index](README.md)

- [AR & AP Ageing](#ar--ap-ageing)
- [Business Calculators](#business-calculators)
- [Business Documents](#business-documents)
- [Contact List Cleaner](#contact-list-cleaner)
- [Depreciation](#depreciation)
- [Email Signature Generator](#email-signature-generator)
- [ID Validator](#id-validator)
- [Inventory and Shipping Calculators](#inventory-and-shipping-calculators)
- [Marketing Calculators](#marketing-calculators)
- [Property Calculators](#property-calculators)
- [Quality and SPC](#quality-and-spc)
- [Salary and Payroll](#salary-and-payroll)
- [Survey Scores (NPS, CSAT, CES)](#survey-scores-nps-csat-ces)
- [TDS Calculator (India)](#tds-calculator-india)
- [Visiting Cards and Menus](#visiting-cards-and-menus)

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

### Margin and markup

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
- Markup percentage: Markup is not the same as margin. A 50% markup gives a 33.33% margin, and a 100% markup gives a 50% margin. Use the Profit margin tool to work from a target margin.
- Markup percentage: Sales tax is added on top of the selling price and is not part of your profit.
- Markup percentage: A negative markup gives a price below cost.
- Markup percentage: Amounts have no currency. Enter every figure in the same currency and read the results in it.

| Option | What it does | Default |
|---|---|---|
| Work from | Selling price: enter cost and price to get margin and markup. Markup: enter cost and a markup to get the price. One of: Selling price, Markup percentage | Selling price |
| Cost | Number, from 0 | 60 |
| Selling price | Number, from 0 | 100 |
| Units sold | Number, from 0 | 1 |
| Target margin | Shows the price needed to reach this margin. Number (%) | 50 % |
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

Also found by searching for: Markup calculator (`markup-calculator`).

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

## Contact List Cleaner

Clean a contact CSV on this device: phone numbers to E.164, email checks (syntax, typo domains, role and disposable addresses), first and last name split, company domain from email, duplicate merging and SHA-256 hashing for ad audiences.

### Clean a contact list

Search name: `contact-list-cleaner` · runs on the device · updates as you type

Paste or open a contact CSV. Phone numbers become E.164 (+14155552671), emails are lower-cased and checked, names are split into first, middle and last, and rows with the same email or phone are merged (blanks in the first row are filled from the later ones). The original columns are kept; status columns are added.

1. Paste the CSV or choose the export.
2. Pick the country most numbers without a +code belong to.
3. Check the Issues list, then copy or download the cleaned CSV.

Example:

```
in:  "Smith, John", John.Smith@Acme.com, (415) 555-2671 and "john smith", john.smith@acme.com, 415-555-2671 (US)
out: One row: John Smith, john.smith@acme.com, +14155552671, company domain acme.com
```

- Email checks are offline: syntax, likely typos of popular providers (gmial.com), role addresses (info@, sales@) and a short list of disposable services. They cannot tell whether a mailbox exists.
- Phone numbers are checked with libphonenumber-js (Google's numbering data, minimal set): it knows each country's lengths and prefixes but not whether a number is in service.
- Everything runs on this device: no address or number is sent anywhere, and nothing is checked against a mail server.

Input:

- Contacts (CSV): text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .txt, text/csv, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Default country for phone numbers | Used for numbers written without a + country code. Starts on the region you picked last time, or the one in your browser's language settings. One of: Automatic (last used, or from your language settings), Australia, Austria, Belgium, Brazil, Bulgaria, Canada, Croatia, Cyprus, Czechia, Denmark, Estonia, Finland, France, Germany, Greece, Hungary, India, Indonesia, Ireland, Italy, Japan, Latvia, Lithuania, Luxembourg, Malaysia, Malta, Mexico, Netherlands, New Zealand, Norway, Philippines, Poland, Portugal, Romania, Saudi Arabia, Singapore, Slovakia, Slovenia, South Africa, South Korea, Spain, Sweden, Switzerland, Thailand, United Arab Emirates, United Kingdom, United States, Vietnam, Other (enter the code) | Automatic (last used, or from your language settings) |
| Country code (2 letters) | Text. Accepts {{variables}}. |  |
| Merge duplicates | One of: Same email or same phone, Same email, Same phone, Keep every row | Same email or same phone |
| Add first, middle and last name | On or off | On |
| Add company domain from work emails | On or off | On |
| Remove rows with an invalid email | On or off | Off |
| Email column | Text. Accepts {{variables}}. |  |
| Phone columns | Names or numbers, separated by commas. Text. Accepts {{variables}}. |  |
| Full name column | Text. Accepts {{variables}}. |  |

### Phone numbers to E.164

Search name: `phone-to-e164` · runs on the device · updates as you type

E.164 is the international format used by SMS, WhatsApp and ad platforms: a + then the country code and number, with no spaces (+14155552671). Numbers without a + use the default country.

Example:

```
in:  (415) 555-2671 with country United States
out: +14155552671
```

- A leading 00 is read as the international prefix (0044... becomes +44...).
- Valid means the number fits the country's numbering plan, not that it is in service.
- Everything runs on this device: no address or number is sent anywhere, and nothing is checked against a mail server.

Input:

- Phone numbers, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Default country for phone numbers | Used for numbers written without a + country code. Starts on the region you picked last time, or the one in your browser's language settings. One of: Automatic (last used, or from your language settings), Australia, Austria, Belgium, Brazil, Bulgaria, Canada, Croatia, Cyprus, Czechia, Denmark, Estonia, Finland, France, Germany, Greece, Hungary, India, Indonesia, Ireland, Italy, Japan, Latvia, Lithuania, Luxembourg, Malaysia, Malta, Mexico, Netherlands, New Zealand, Norway, Philippines, Poland, Portugal, Romania, Saudi Arabia, Singapore, Slovakia, Slovenia, South Africa, South Korea, Spain, Sweden, Switzerland, Thailand, United Arab Emirates, United Kingdom, United States, Vietnam, Other (enter the code) | Automatic (last used, or from your language settings) |
| Country code (2 letters) | Text. Accepts {{variables}}. |  |

### Email list checker

Search name: `email-list-checker` · runs on the device · updates as you type

Checks each address on this device: syntax, likely typos of popular domains (gmial.com, hotmail.con), role addresses (info@, sales@) that reach a team rather than a person, and well-known disposable services.

Example:

```
in:  raj@gmial.com
out: Possible typo (did you mean raj@gmail.com?)
```

- This cannot tell whether a mailbox exists; that needs a mail server check, which would send the addresses elsewhere.
- The disposable list is short and built in; new services appear all the time.
- Everything runs on this device: no address or number is sent anywhere, and nothing is checked against a mail server.

Input:

- Email addresses, one per line: text. Type, paste, drop a file or open one.

### Split full names

Search name: `name-splitter` · runs on the device · updates as you type

Splits each name into title, first, middle, last and suffix. "Last, First" is turned round, titles (Dr, Mrs, Shri) and suffixes (Jr, PhD) are set apart, and surname particles stay with the surname (van der Berg, de la Cruz, bin Ahmad).

Example:

```
in:  MARIA VAN DER BERG
out: First Maria, Last van der Berg
```

- Names do not always follow a first-last order (for example many East Asian names are written family name first). Check the result for names from cultures with other conventions.

Input:

- Full names, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Fix ALL CAPS and lower-case names | On or off | On |

### Hash a column (SHA-256)

Search name: `hash-column-sha256` · runs on the device · updates as you type

Replaces each value in the chosen columns with its SHA-256 hash (64 hex characters), after normalising it the way ad platforms ask, so that the hashes match theirs. Empty cells stay empty.

Example:

```
in:   John.Smith@Acme.com (email normalising)
out: SHA-256 of "john.smith@acme.com"
```

- Hashing is not anonymisation: a known address can be hashed and matched. Upload only lists you have consent to use.
- Google Ads Customer Match: emails lower case and trimmed; phones in E.164 with +. Meta: emails the same; phones digits only with the country code. Check each platform's current guide.
- Everything runs on this device: no address or number is sent anywhere, and nothing is checked against a mail server.

Input:

- Contacts (CSV): text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .txt, text/csv, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Columns to hash | Names or numbers, separated by commas. Text. Accepts {{variables}}. | Email |
| Normalise before hashing | One of: Email: trim and lower case, Phone: E.164 with + (Google Ads), Phone: digits with country code, no + (Meta), Trim spaces only, Nothing: hash exactly as written | Email: trim and lower case |
| Default country for phone numbers | Used for numbers written without a + country code. Starts on the region you picked last time, or the one in your browser's language settings. One of: Automatic (last used, or from your language settings), Australia, Austria, Belgium, Brazil, Bulgaria, Canada, Croatia, Cyprus, Czechia, Denmark, Estonia, Finland, France, Germany, Greece, Hungary, India, Indonesia, Ireland, Italy, Japan, Latvia, Lithuania, Luxembourg, Malaysia, Malta, Mexico, Netherlands, New Zealand, Norway, Philippines, Poland, Portugal, Romania, Saudi Arabia, Singapore, Slovakia, Slovenia, South Africa, South Korea, Spain, Sweden, Switzerland, Thailand, United Arab Emirates, United Kingdom, United States, Vietnam, Other (enter the code) | Automatic (last used, or from your language settings) |
| Country code (2 letters) | Text. Accepts {{variables}}. |  |
| Keep the original columns | Off: the values are replaced by their hashes, so the file can be uploaded as it is. On or off | Off |

## Depreciation

Depreciation schedules: straight-line, declining balance, double-declining, sum-of-years' digits and units of production; US MACRS tables; India Income-tax Act block WDV and Companies Act useful lives.

### Depreciation schedule

Search name: `depreciation-schedule` · runs on the device · updates as you type

Builds a depreciation schedule for one asset: opening value, depreciation, accumulated depreciation and closing book value for every year.

Example:

```
in:  Cost 100,000, salvage 10,000, 5 years
out: Straight line 18,000 a year · double-declining 40,000, 24,000, 14,400, 8,640, 2,960 · sum-of-years 30,000, 24,000, 18,000, 12,000, 6,000
```

- Straight line: (cost − salvage) ÷ life. Declining balance: book value × factor ÷ life (factor 2 is double-declining), never below salvage. Sum-of-years' digits: (cost − salvage) × remaining life ÷ (1 + 2 + … + life).
- Declining balance does not reach the salvage value by itself; "Switch to straight line" moves to straight line when that gives more, so the asset ends at its salvage value.
- When the asset is bought part way through a year, each asset year is split across two financial years in proportion. Tax rules often use their own conventions instead (see MACRS and the India modes).

| Option | What it does | Default |
|---|---|---|
| Cost | Number, from 0 | 100000 |
| Salvage (residual) value | Number, from 0 | 10000 |
| Useful life | Number, from 1 (years) | 5 years |
| Method | One of: Straight line, Double-declining balance, Declining balance (other factor), Sum-of-years' digits, Units of production | Straight line |
| Declining balance factor | 1.5 is 150% declining balance. Number, from 0.1 | 1.5 |
| Switch to straight line | On or off | On |
| Units made each year | Comma-separated, one figure per year. Text. Accepts {{variables}}. | 12000, 15000, 10000, 8000, 5000 |
| Total units over the life | Number, from 0 | 50000 |
| Months used in the first year | Number, from 1 to 12 | 12 |

### MACRS depreciation (US)

Search name: `macrs-depreciation` · runs on the device · updates as you type

Applies the IRS percentage table for the General Depreciation System with the half-year convention (Publication 946, Table A-1) to the depreciable basis. The deduction runs one year longer than the class life because the first and last years count as half years.

Example:

```
in:  7-year property, basis 10,000, 100% business use
out: 1,429, 2,449, 1,749, 1,249, 893, 892, 893, 446
```

The worked example in Publication 946.

- Not applied: the mid-quarter convention (required when over 40% of the year's property is placed in service in the last quarter), residential (27.5-year) and non-residential (39-year) real property, bonus depreciation and section 179. Land is not depreciable.
- Not tax advice: check the current Publication 946 and your tax adviser.

| Option | What it does | Default |
|---|---|---|
| Depreciable basis | Cost plus improvements, less any section 179 or bonus amount claimed. Number, from 0 | 10000 |
| Property class | One of: 3-year (tractor units, some tools), 5-year (cars, trucks, computers, office machines), 7-year (office furniture, most machinery), 10-year (vessels, some agricultural structures), 15-year (land improvements, 150% DB), 20-year (farm buildings, utilities, 150% DB) | 7-year (office furniture, most machinery) |
| Business use | Number, from 0 to 100 (%) | 100 % |
| First tax year | Number | 2026 |

### Depreciation for India (IT Act and Companies Act)

Search name: `india-depreciation` · runs on the device · updates as you type

Income-tax Act: depreciation on a block of assets at its written-down-value rate. Assets put to use for less than 180 days in the year of purchase get half the rate that year. Companies Act: depreciation over the Schedule II useful life with a 5% residual value, by straight line (SLM) or written-down value (WDV).

Example:

```
in:  IT Act, plant and machinery 15%, opening WDV 10,00,000, additions 2,00,000 (over 180 days) and 1,00,000 (under 180 days)
out: Depreciation 1,87,500 · closing WDV 11,12,500
```

15% of 12,00,000 = 1,80,000, plus 7.5% of 1,00,000 = 7,500.

- If sales of the block are more than its value, the block ends and the excess is a short-term capital gain.
- Companies Act WDV rate = 1 − (residual ÷ cost)^(1 ÷ life). SLM = (cost − residual) ÷ life. Additional depreciation for manufacturers is not applied.

| Option | What it does | Default |
|---|---|---|
| Rules | One of: Income-tax Act (block WDV), Companies Act, Schedule II | Income-tax Act (block WDV) |
| Block of assets | One of: Buildings, mainly residential: 5%, Buildings, other (offices, factories, hotels): 10%, Temporary wooden structures: 40%, Furniture and fittings: 10%, Plant and machinery, general: 15%, Motor cars, not used in a hire business: 15%, Motor vehicles used in a hire business: 30%, Computers and computer software: 40%, Books for a profession, annual publications: 40%, Intangible assets (know-how, patents, copyrights, trademarks, licences): 25%, Other rate | Plant and machinery, general: 15% |
| Rate | Number, from 0 to 100 (%) | 15 % |
| Opening WDV of the block | Number, from 0 | 1000000 |
| Additions used 180 days or more | Number, from 0 | 200000 |
| Additions used under 180 days | Number, from 0 | 100000 |
| Sale proceeds in the year | Number, from 0 | 0 |
| Asset | One of: Buildings (other than factory), RCC frame: 60 years, Factory buildings: 30 years, Plant and machinery, general: 15 years, Plant and machinery, continuous process plant: 25 years, Furniture and fittings: 10 years, Motor cars, other than for hire: 8 years, Motor buses, lorries and cars for hire: 6 years, Office equipment: 5 years, Computers: end-user devices (desktops, laptops): 3 years, Computers: servers and networks: 6 years, Electrical installations: 10 years, Other life | Plant and machinery, general: 15 years |
| Useful life | Number, from 1 (years) | 15 years |
| Cost | Number, from 0 | 1000000 |
| Residual value | Number, from 0 to 100 (% of cost) | 5 % of cost |
| Method | One of: Straight line (SLM), Written-down value (WDV) | Straight line (SLM) |
| Years to show | Number, from 1 to 60 | 5 |

## Email Signature Generator

Make an HTML email signature with logo, contact details, social links and a booking button that keeps its layout in Gmail, Outlook and Apple Mail. Copy it as rich text and paste it in.

Search name: `email-signature-generator` · runs on the device · updates as you type

Fills a signature layout with your name, role, contact details, logo, links and an optional booking button. The HTML uses tables and inline styles only, which is what Gmail, Outlook and Apple Mail all display the same way.

1. Fill in the fields. Leave any you do not need empty.
2. For a logo, give the address of an image that is already online (your website or a public file link). Email programs cannot use an image on your computer.
3. Choose a style and an accent colour, then press Copy on the Preview tab and paste into your email program (see the Install steps tab).

- Links are limited to web addresses, email addresses and phone numbers; anything else is left out.
- Outlook ignores rounded corners, so the booking button is square there. Web fonts are not used because Outlook replaces them.
- Some email programs block images until the reader allows them; the name and details still show as text.
- Use the HTML tab to paste the code into tools that take HTML (HubSpot, Zendesk, Google Workspace admin signatures).

| Option | What it does | Default |
|---|---|---|
| Name | Text. Accepts {{variables}}. | Asha Rao |
| Job title | Text. Accepts {{variables}}. | Head of Sales |
| Company | Text. Accepts {{variables}}. | Example Ltd |
| Phone | Text. Accepts {{variables}}. | +44 20 7946 0000 |
| Mobile | Text. Accepts {{variables}}. |  |
| Email | Text. Accepts {{variables}}. | asha@example.com |
| Website | Text. Accepts {{variables}}. | example.com |
| Address | Text. Accepts {{variables}}. |  |
| Logo or photo URL | An image that is already online. PNG or JPG, about twice the shown width for sharp screens. Text. Accepts {{variables}}. |  |
| Logo width | Number, from 32 to 240 (px) | 96 px |
| Links | One per line: a label, a colon and the address. Text. Accepts {{variables}}. | LinkedIn: https://www.linkedin.com/company/example |
| Booking link | Adds a "Book a meeting" button. Text. Accepts {{variables}}. |  |
| Button text | Text. Accepts {{variables}}. | Book a meeting |
| Style | One of: Logo left, coloured divider, Logo on top, Text only | Logo left, coloured divider |
| Accent colour | Colour | #2563eb |
| Font | One of: Arial, Verdana, Trebuchet MS, Georgia, Tahoma | Arial |
| Disclaimer (optional) | Text. Accepts {{variables}}. |  |

## ID Validator

Check payment card numbers (Luhn and network), national ID numbers from many countries, IBAN, BIC/SWIFT, EU VAT numbers, UK sort codes, US routing numbers, Canadian transit numbers, Australian BSB and ABN, and India's GSTIN, PAN and IFSC, one at a time or in bulk; mask card, account and ID numbers; and look up HSN and SAC codes.

### Check card numbers

Search name: `card-number-checker` · runs on the device · updates as you type

Checks payment card numbers: the Luhn check digit, the card network from the first digits (Visa, Mastercard, American Express, RuPay, Discover, JCB, UnionPay, Diners Club, Mir, Maestro, Verve) and whether the length suits that network. Use it to catch typing mistakes before a number goes into a form or a file.

1. Paste card numbers, one per line. Spaces and dashes are fine.
2. Read the Valid column; the Problem column says what is wrong.

Example:

```
in:  4111 1111 1111 1111
out: Visa, 16 digits, Luhn passes: valid. Shown as 411111••••••1111.
```

- A valid number is one that could exist. It does not mean the card is real, active or has funds: only the issuer can say that.
- Numbers are shown with the first 6 and last 4 digits, the most PCI DSS allows on screen, unless "Show full numbers" is on.
- Networks are told apart by their published number ranges. Co-branded cards (RuPay with JCB, Discover with UnionPay) are named after the range they fall in.
- Nothing is uploaded or stored.

Input:

- Card numbers, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Show full numbers | On or off | Off |

### Check national ID numbers

Search name: `national-id-checker` · runs on the device · updates as you type

Checks national ID and tax numbers from 28 countries against their published rules: the check digit where one is published, and the exact format otherwise. Leave the type on "Any country" to find which formats a number fits, or pick one to see why a number fails.

1. Paste numbers, one per line. Spaces, dots and dashes are fine.
2. Pick the ID type, or leave "Any country".
3. The Formats tab lists every supported type, its rule and where the rule comes from.

Example:

```
in:  2341 2341 2346
out: India, Aadhaar number: valid (check digit verified). Shown masked as ••••••••2346.
```

- A valid number is one that could have been issued. It does not mean it was issued, or to whom.
- Some formats have no published check digit (US SSN and ITIN, UK National Insurance number, India PAN, South Korea since 2020, UAE): only the format is checked, so many mistyped numbers still look valid.
- With "Any country" a short number can fit several formats (9 digits can be a Canadian SIN and a Dutch BSN); each one it fits is listed.
- Left out because no public rule could be confirmed: Australia TFN and Medicare, Saudi national ID and Iqama, Nigeria NIN, Indonesia NIK, Philippines, passport numbers and driving licences.
- Numbers are shown masked unless "Show full numbers" is on. Nothing is uploaded or stored.

Input:

- ID numbers, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| ID type | One of: Any country (find the type), Argentina: CUIT / CUIL, Belgium: National register number, Brazil: CPF, Brazil: CNPJ (company number), Canada: Social Insurance Number (SIN), Chile: RUT / RUN, China: Resident identity card number, Finland: Personal identity code (HETU), France: Social security number (NIR), Germany: Tax ID (Steuer-ID), India: Aadhaar number, India: PAN (Permanent Account Number), Ireland: PPS number, Israel: Identity number (Teudat Zehut), Italy: Codice fiscale, Japan: Individual Number (My Number), Mexico: CURP, Netherlands: BSN (citizen service number), Norway: Fødselsnummer, Poland: PESEL, Portugal: NIF (tax number), Singapore: NRIC or FIN, South Africa: ID number, South Korea: Resident registration number, Spain: DNI, Spain: NIE (foreigner number), Sweden: Personnummer, Türkiye: T.C. Kimlik No, United Arab Emirates: Emirates ID number, United Kingdom: National Insurance number, United Kingdom: NHS number, United States: Social Security number (SSN), United States: Individual Taxpayer Identification Number (ITIN) | Any country (find the type) |
| Show full numbers | On or off | Off |

### Mask card, account and ID numbers

Search name: `mask-account-numbers` · runs on the device · updates as you type

Masks card numbers, IBANs, national ID numbers and other account numbers in a text so only the last few characters show, the way banks and UIDAI's masked Aadhaar show them: XXXX XXXX 2346. Use it before sharing statements, tickets or exports.

1. Paste the text or choose a file.
2. Choose a preset: the last 4, the first 6 and last 4 (cards), or your own counts.
3. Check the result: only numbers that pass their checks are masked, except under "Other long numbers".

Example:

```
in:  Card: 4111 1111 1111 1111, Aadhaar: 2341 2341 2346
out: Card: XXXX XXXX XXXX 1111, Aadhaar: XXXX XXXX 2346
```

- Spaces and dashes stay where they were, so a masked number keeps its familiar shape.
- Short values are never shown in full: at least half of the characters are always hidden.
- "Other long numbers" masks any run of 8 or more digits (account numbers, policy numbers). It does not check them, so dates written without separators and order numbers are masked too.
- For names, emails and phone numbers as well, use Redact private details. Nothing is uploaded.

Input:

- Text: text. Type, paste, drop a file or open one.
- Or a log or text file: one file (.log, .txt, .text, .out, .csv, .tsv, .json, .jsonl, .ndjson, .xml, .yaml, .yml, .env, .ini, .conf, .cfg, .properties, .md, .sql, .har, text/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Show | One of: The last 4 (masked Aadhaar, SSN, accounts), The first 6 and last 4 (cards, PCI DSS), The last 2, Nothing, My own counts | The last 4 (masked Aadhaar, SSN, accounts) |
| Keep first | Number, from 0 to 12 | 0 |
| Keep last | Number, from 0 to 12 | 4 |
| Mask character | Text. Accepts {{variables}}. | X |
| Card numbers | On or off | On |
| IBANs | On or off | On |
| National ID numbers | One of: None, All countries (distinctive formats), Argentina, Belgium, Brazil, Canada, Chile, China, Finland, France, Germany, India, Ireland, Israel, Italy, Japan, Mexico, Netherlands, Norway, Poland, Portugal, Singapore, South Africa, South Korea, Spain, Sweden, Türkiye, United Arab Emirates, United Kingdom, United States | All countries (distinctive formats) |
| Other long numbers | Any run of 8 or more digits, checked or not. On or off | Off |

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

## Inventory and Shipping Calculators

Reorder point, safety stock, economic order quantity (EOQ), volumetric and chargeable weight for courier divisors, UPS and FedEx billable weight with handling triggers, an LTL freight class estimate from density, the EU packaging empty-space check, and CBM with a container fill estimate for 20 ft, 40 ft and 40 ft high cube.

### Reorder point

Search name: `reorder-point` · runs on the device · updates as you type

Reorder point = average daily demand × lead time in days + safety stock. When stock on hand (plus anything already on order) falls to this level, place the next order.

Example:

```
in:  Demand 20 a day, lead time 5 days, safety stock 33
out: Reorder point 133 units
```

- Use the Safety stock mode to work out the safety stock from a service level.
- Use the same unit of time for demand and lead time.

| Option | What it does | Default |
|---|---|---|
| Average demand per day | Number, from 0 (units) | 20 units |
| Lead time | Number, from 0 (days) | 5 days |
| Safety stock | Number, from 0 (units) | 33 units |
| Stock on hand and on order (optional) | Number, from 0 (units) |  |

### Safety stock

Search name: `safety-stock` · runs on the device · updates as you type

Safety stock covers demand above average during the lead time. With demand variability only: z × σ(daily demand) × √(lead time). With lead time variability too: z × √(lead time × σd² + average demand² × σL²). The z-score comes from the service level: the chance of not running out in a cycle (95% is z = 1.645).

Example:

```
in:  95% service level, σ of daily demand 10, lead time 4 days
out: Safety stock 33 units (z 1.645 × 10 × √4 = 32.9)
```

- The formulas assume demand is roughly normally distributed and days are independent. For lumpy or seasonal demand, treat the result as a starting point.
- The max-minus-average method needs no statistics: (maximum daily demand × longest lead time) − (average daily demand × average lead time).

| Option | What it does | Default |
|---|---|---|
| Method | One of: Demand varies (z × σd × √L), Demand and lead time vary, Max minus average (no statistics) | Demand varies (z × σd × √L) |
| Service level | One of: 90%, 95%, 97.5%, 98%, 99%, 99.5%, 99.9% | 95% |
| Average demand per day | Number, from 0 (units) | 20 units |
| Standard deviation of daily demand | Number, from 0 (units) | 10 units |
| Average lead time | Number, from 0 (days) | 4 days |
| Standard deviation of lead time | Number, from 0 (days) | 1 days |
| Maximum daily demand | Number, from 0 (units) | 35 units |
| Longest lead time | Number, from 0 (days) | 6 days |

### Economic order quantity (EOQ)

Search name: `eoq-calculator` · runs on the device · updates as you type

EOQ = √(2 × annual demand × cost per order ÷ holding cost per unit per year). At this order size the yearly cost of placing orders equals the yearly cost of holding stock, and their total is lowest.

Example:

```
in:  Annual demand 1000, cost per order 10, holding cost 0.50 per unit a year
out: EOQ 200 units, 5 orders a year, total cost 100.00
```

- Holding cost can be entered as a percentage of the unit cost (often 20 to 30% a year: storage, capital, insurance, shrinkage).
- EOQ assumes steady demand, a fixed cost per order and no quantity discounts.

| Option | What it does | Default |
|---|---|---|
| Annual demand | Number, from 0 (units) | 1000 units |
| Cost per order | Number, from 0 | 10 |
| Holding cost given as | One of: Amount per unit per year, Percentage of unit cost per year | Amount per unit per year |
| Holding cost per unit per year | Number, from 0 | 0.5 |
| Unit cost | Number, from 0 | 2.5 |
| Holding cost | Number, from 0 (% a year) | 20 % a year |

### Volumetric and chargeable weight

Search name: `volumetric-weight` · runs on the device · updates as you type

Couriers charge for the greater of the actual weight and the volumetric (dimensional) weight. Volumetric weight = length × width × height ÷ divisor. Express services use 5000 cm³/kg, air freight 6000, and US domestic services 139 or 166 in³/lb. Choose UPS or FedEx to round the sides as the carrier does, see every handling and size trigger the package trips with the measured value against the limit, and apply the minimum billable weight a size trigger brings.

Example:

```
in:  60 × 40 × 40 cm, 12 kg, divisor 5000
out: Chargeable weight 19.5 kg (volumetric 19.2 kg, rounded up to the next 0.5 kg)
```

- Divisors differ by carrier, service and contract. Check your rate card; choose Custom to enter yours.
- Measure the longest points of the box, including bulges. Carriers round each dimension up to the next whole cm or inch.
- The divisor works in its own units: dimensions in inches with a cm divisor (or the reverse) are converted first.
- UPS and FedEx (U.S. domestic package services): a 50 × 10 × 8 in box of 12 lb with UPS on 20 December 2026 has dimensional weight 29 lb (4,000 in³ ÷ 139). Its longest side, 50 in over the 48 in limit, trips Additional Handling, so the 40 lb minimum billable weight applies: billable weight 40 lb. Trimming the longest side by 2 in avoids it.
- The carrier rules are dated tables: the ship date picks the version in force that day, so an older quote still gives the same answer. Each result names the version, its source and how it was checked. A change that could not be read on the carrier's own page is shown as reported and not applied.
- It shows triggers and billable weight, not prices: surcharge amounts, zones and contract terms are in your rate card. Not affiliated with UPS or FedEx.

| Option | What it does | Default |
|---|---|---|
| Carrier rules | One of: Any carrier: divisor only, UPS, U.S. domestic: with handling and size triggers, FedEx, U.S. domestic: with handling and size triggers | Any carrier: divisor only |
| Dimensions in | One of: cm, inches | cm |
| Length | Number, from 0 | 60 |
| Width | Number, from 0 | 40 |
| Height | Number, from 0 | 40 |
| Weight in | One of: kg, lb | kg |
| Actual weight per box | Number, from 0 | 12 |
| Ship date | Picks the rule version in force that day. Blank means today. Date | today |
| Dimensional divisor | 139 is the published divisor of both carriers. Change it only if your contract has another. Number, from 1 (in³/lb) | 139 in³/lb |
| Boxes | Number, from 1 | 1 |
| Divisor | One of: 5000 cm³/kg: express (DHL Express, FedEx, UPS international), 6000 cm³/kg: air freight (IATA) and many domestic couriers, 4000 cm³/kg: some road and economy services, 139 in³/lb: FedEx and UPS in the US (daily rates), 166 in³/lb: UPS retail rates, USPS, Custom | 5000 cm³/kg: express (DHL Express, FedEx, UPS international) |
| Custom divisor | In cm³ per kg when dimensions are in cm, in³ per lb when in inches. Number, from 1 | 5000 |
| Round up to | One of: No rounding, Next 0.5 (kg or lb), Next whole kg or lb | Next 0.5 (kg or lb) |

### Freight class (density estimate)

Search name: `freight-class-density` · runs on the device · updates as you type

Density = weight ÷ cubic feet, where cubic feet = length × width × height in inches ÷ 1,728. The density is looked up, unrounded, on the NMFC density scale in force on the ship date (13 subs from 19 July 2025). The result is a density-based estimate, not the shipment's NMFC class.

Example:

```
in:  48 × 40 × 45 in, 450 lb, one handling unit
out: Density 9 lb/ft³, class 100 (density-based estimate)
```

- The density scale settles the class only for commodities whose NMFC item uses that scale. Handling, stowability, liability or provisions of the commodity's own item can give a different class, so this does not replace an NMFC item lookup.
- Measure the finished handling unit as tendered: greatest length, width and height including the pallet, packaging and anything that sticks out, and weight including the pallet and packaging.
- A density exactly on a breakpoint takes the denser sub: 10 lb/ft³ is class 92.5, 35 is class 55 and 50 is class 50.
- The scale is a dated table with its source; a ship date before 19 July 2025 uses the earlier 11-sub scale. Not affiliated with NMFTA.

| Option | What it does | Default |
|---|---|---|
| Dimensions in | One of: inches, cm | inches |
| Weight in | One of: lb, kg | lb |
| Handling units | One per line: length x width x height, weight of one unit, count. Include the pallet, packaging and projections. Text. Accepts {{variables}}. | 48 x 40 x 45, 450, 1 |
| Ship date | Picks the version of the scale in force that day. Blank means today. Date | today |

### EU packaging empty space (PPWR)

Search name: `packaging-empty-space` · runs on the device · updates as you type

Empty space = total volume of the packaging − volume of the sales packaging inside it. Empty space ratio = empty space ÷ total volume of the packaging. Article 24(1) of Regulation (EU) 2025/40 sets a maximum of 50% for grouped, transport and e-commerce packaging.

Example:

```
in:  Box 40 × 30 × 20 cm holding two items of 20 × 15 × 10 cm
out: Empty space ratio 75%: fail against the 50% maximum
```

- Void fill counts as empty space (Article 24(3)): paper cuttings, air cushions, bubble wraps, sponge and foam fillers, wood wool, polystyrene or Styrofoam chips. List only the sales packaging, not the fill.
- The maximum applies by 1 January 2030, or 3 years after the implementing act on the calculation method enters into force, whichever is the latest. The Commission is to adopt that act by 12 February 2028.
- Sales packaging used as e-commerce packaging and reusable packaging within a system of re-use are exempt (Article 24(5)).
- A calculation aid, not legal advice: the implementing act may define how the volumes are measured, with allowances for irregular shapes, several items, liquids, fragile contents and label space.

| Option | What it does | Default |
|---|---|---|
| Dimensions in | One of: cm, inches, mm | cm |
| Packaging length | Number, from 0 | 40 |
| Packaging width | Number, from 0 | 30 |
| Packaging height | Number, from 0 | 20 |
| Sales packaging inside | One per line: length x width x height, quantity. Leave out void fill: it counts as empty space. Text. Accepts {{variables}}. | 20 x 15 x 10, 2 |

### CBM and container load

Search name: `cbm-calculator` · runs on the device · updates as you type

CBM (cubic metres) = length × width × height in metres × number of cartons. The container estimate shows how full a 20 ft, 40 ft and 40 ft high cube would be, and how many of these cartons fit by straight stacking in the best orientation.

Example:

```
in:  500 cartons of 60 × 40 × 40 cm, 12 kg each
out: Total 48 CBM, 6,000 kg. 20 ft: does not fit (33.2 m³). 40 ft: 71% full by volume
```

- Container sizes are typical inside dimensions of ISO dry containers; each shipping line's spec differs slightly. Payload limits vary too, and road weight limits can be lower.
- Real loads rarely use more than 85 to 90% of the volume because of gaps, pallets and dunnage; the fill estimate shows the volume share and the stacking count side by side.
- Sea freight LCL is charged per revenue ton: the greater of CBM and tonnes (1 CBM = 1,000 kg).

| Option | What it does | Default |
|---|---|---|
| Dimensions in | One of: cm, inches, metres | cm |
| Carton length | Number, from 0 | 60 |
| Carton width | Number, from 0 | 40 |
| Carton height | Number, from 0 | 40 |
| Cartons | Number, from 1 | 500 |
| Weight in | One of: kg, lb | kg |
| Weight per carton | Number, from 0 | 12 |
| Keep cartons upright (this side up) | On or off | Off |

## Marketing Calculators

Ad metrics in one place (ROAS, cost per click, CPM, click-through rate, conversion rate), and A/B test sample size and significance.

### Ad metrics

Search name: `ad-metrics` · runs on the device · updates as you type

One calculator for ad campaigns. Enter any of spend, impressions, clicks, conversions and revenue, and it shows every metric those numbers allow: ROAS (revenue per unit of ad spend) with break-even ROAS and profit, CPC (cost per click), CPM (cost per 1,000 impressions), CTR (click-through rate) and conversion rate with cost per conversion. Leave a value at 0 when you do not have it.

1. Enter the numbers you have. Leave the others at 0.
2. Read every metric that can be worked out. A hint under each says how it was calculated.
3. To get one metric on its own (to save it or use it in a workflow), pick it under Show. CPM can then also be solved for the cost or the impressions.

Example:

```
in:  Spend 3000, Impressions 150000, Clicks 3000, Conversions 120, Revenue 12000, Gross margin 40%
out: ROAS 4.00x · Break-even ROAS 2.50x · CPC 1.00 · CPM 20.00 · CTR 2.00% · Conversion rate 4.00% · Cost per conversion 25.00
```

- ROAS looks at revenue, not profit. A campaign can have a ROAS above 1 and still lose money once the cost of the goods is counted, which is what break-even ROAS shows. Gross margin is the share of revenue left after the direct cost of what you sold; break-even ROAS is 100 divided by it.
- ROI here is profit after ad spend divided by ad spend. Other costs, such as agency fees and salaries, are not included.
- An impression is one showing of the ad. CPM measures the cost of being seen, not of being clicked.
- Conversion rate uses Visitors when you enter them, and otherwise the clicks. Count visitors and conversions the same way and over the same period. Cost per conversion is also called cost per acquisition (CPA).
- The 95% confidence ranges (Wilson intervals) show how far the true rate could plausibly be from the measured one. With few impressions or visitors the range is wide, so do not read much into small differences.
- Clicks for a planned budget assume the same cost per click; in practice the cost usually rises as spend increases. A cost per click below 1 is shown with four decimal places.
- The result is only as good as the revenue figure. Ad platforms differ in which sales they credit to an ad.

| Option | What it does | Default |
|---|---|---|
| Show | One of: Every metric, ROAS, CPC, CPM, CTR, Conversion rate | Every metric |
| Solve for | One of: CPM, Cost, Impressions | CPM |
| Ad spend | Number, from 0 | 3000 |
| Impressions | Number, from 0 | 150000 |
| CPM | A known CPM: gives the cost of the impressions, or the impressions the spend buys, when one of them is 0. Number, from 0 | 0 |
| Clicks | Number, from 0 | 3000 |
| Conversions | Number, from 0 | 120 |
| Visitors (optional) | For the conversion rate. 0 uses the clicks. Number, from 0 | 0 |
| Revenue from ads | 0 works it out from the conversions and the average order value, when you give one. Number, from 0 | 12000 |
| Average order value (optional) | Number, from 0 | 0 |
| Gross margin | Used for profit and the break-even ROAS. Number, from 0 to 100 (%) | 40 % |
| Planned budget (optional) | Estimates clicks at the same cost per click. Number, from 0 | 0 |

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

Also found by searching for: ROAS calculator (`roas-calculator`), CPC calculator (`cpc-calculator`), CPM calculator (`cpm-calculator`), CTR calculator (`ctr-calculator`), Conversion rate (`conversion-rate`).

## Property Calculators

Rental deal analyser (yield, cap rate, cash-on-cash, DSCR, GRM), home-loan affordability with DTI, FOIR and income-multiple rules by country, seller net sheet, construction cost and materials estimate, and stamp duty for England, Delhi, New South Wales and Victoria.

### Rental deal analyser

Search name: `rental-property-calculator` · runs on the device · updates as you type

Works out whether a rental property pays: net operating income (NOI), yields, cap rate, cash-on-cash return, debt service coverage (DSCR), gross rent multiplier (GRM) and the monthly cash flow after the loan.

1. Enter the price, closing costs and any repairs before letting.
2. Enter the loan: deposit share, rate and term. A 100% deposit means a cash purchase.
3. Enter the rent and the running costs. Percentages are of the rent.

Example:

```
in:  Price 200,000, closing 5,000, 25% down at 7% for 30 years, rent 1,800 a month, vacancy 5%, maintenance 5%, capex 5%, management 8%, tax 2,400, insurance 1,200
out: Cap rate 6.56% · NOI 13,118.40 · cash flow about 1,143 a year · DSCR 1.10 · GRM 9.26
```

- Formulas: gross yield = yearly rent ÷ price. NOI = rent collected − operating costs (not the loan). Cap rate = NOI ÷ price. Net yield = NOI ÷ (price + closing + repairs). Cash-on-cash = (NOI − loan payments) ÷ cash put in. DSCR = NOI ÷ loan payments. GRM = price ÷ yearly gross rent.
- Vacancy, maintenance and capital reserves are taken as shares of the gross rent; management as a share of the rent collected.
- Lenders on rental loans often ask for a DSCR of 1.20 to 1.25 or more. The 1% rule (monthly rent at least 1% of the price) is a quick screen, not a verdict.
- Before tax and before any rise in value. Amounts have no currency: enter all in the same one.

| Option | What it does | Default |
|---|---|---|
| Purchase price | Number, from 0 | 200000 |
| Closing costs | Stamp duty, legal and lender fees paid at purchase. Number, from 0 | 5000 |
| Repairs before letting | Number, from 0 | 0 |
| Deposit (down payment) | Number, from 0 to 100 (%) | 25 % |
| Interest rate | Number, from 0 (%/yr) | 7 %/yr |
| Loan term | Number, from 0 (years) | 30 years |
| Rent | Number, from 0 (/month) | 1800 /month |
| Other income | Parking, laundry, storage. Number, from 0 (/month) | 0 /month |
| Vacancy | Number, from 0 (% of rent) | 5 % of rent |
| Maintenance and repairs | Number, from 0 (% of rent) | 5 % of rent |
| Capital reserves (roof, boiler) | Number, from 0 (% of rent) | 5 % of rent |
| Property management | Number, from 0 (% of rent collected) | 8 % of rent collected |
| Property tax | Number, from 0 (/yr) | 2400 /yr |
| Insurance | Number, from 0 (/yr) | 1200 /yr |
| Service charge or HOA | Number, from 0 (/month) | 0 /month |
| Utilities paid by the owner | Number, from 0 (/month) | 0 /month |

### Home loan affordability

Search name: `home-loan-affordability` · runs on the device · updates as you type

Estimates the largest loan a lender is likely to offer, and the home price it buys with your deposit. Pick the region for its usual rule: debt-to-income in the US (28/36), GDS and TDS with the stress test in Canada (39/44), an income multiple in the UK (4.5 times), repayments as a share of income with a 3-point buffer in Australia, and FOIR with the RBI loan-to-value limits in India.

Example:

```
in:  United States, gross income 8,000 a month, other debts 500, tax and insurance 400, 6.5% for 30 years, deposit 60,000
out: Largest loan about 291,000 · Home price about 351,000
```

28% of 8,000 = 2,240 for housing; 36% = 2,880 less 500 of debts = 2,380. The lower, 2,240, less 400 of tax and insurance leaves 1,840 for the loan payment.

- These are typical lender rules, not law. Every lender sets its own limits; change any limit to match an offer you have.
- US, Canada and Australia use gross (before-tax) income. India's FOIR uses net take-home income.
- The result is an estimate before credit score, employment checks and fees.

| Option | What it does | Default |
|---|---|---|
| Region | Picks the lender rule usually used there. Starts on the region you picked last time, or the one in your browser's language settings. One of: Automatic (last used, or from your language settings), United States, Canada, United Kingdom, Australia, India | Automatic (last used, or from your language settings) |
| Monthly income | Gross (before tax) for the US, Canada, UK and Australia; net take-home pay for India. Add co-borrowers' income. Number, from 0 | 8000 |
| Other monthly debt payments | Car loans, card minimums, student loans, other EMIs. Number, from 0 | 500 |
| Property tax, insurance and heating | Counted with the loan payment in housing-cost ratios. Leave at 0 for India and the UK. Number, from 0 (/month) | 400 /month |
| Interest rate | Number, from 0 (%/yr) | 6.5 %/yr |
| Loan term | Number, from 0 (years) | 30 years |
| Deposit (down payment) | Number, from 0 | 60000 |
| Housing costs at most | Front-end ratio (GDS in Canada). Defaults to the region's usual figure when you change region. Number, from 0 (% of income) | 28 % of income |
| All debts at most | Back-end ratio (TDS in Canada). Number, from 0 (% of income) | 36 % of income |
| Income multiple | Number, from 0 (× yearly income) | 4.5 × yearly income |
| FOIR | Number, from 0 (% of net income) | 50 % of net income |
| Use my own limits | Off: the region's usual limits are used, whatever the fields above say. On: the figures above are used. On or off | Off |

### Seller net sheet

Search name: `seller-net-sheet` · runs on the device · updates as you type

Takes the sale price and subtracts every cost of selling: agent commission, closing or conveyancing costs, any transfer tax the seller pays, credits and repairs agreed with the buyer, and the mortgage and other loans paid off at completion.

Example:

```
in:  Price 450,000, commission 5%, closing 1%, title and legal 1,500, payoff 260,000
out: Net to seller 161,500 · Selling costs 28,500 (6.33% of the price)
```

- Who pays transfer tax and closing costs differs by country, state and contract. Enter only what you pay.
- Capital gains tax on the sale is not included.

| Option | What it does | Default |
|---|---|---|
| Sale price | Number, from 0 | 450000 |
| Agent commission | Number, from 0 (%) | 5 % |
| Closing costs | Number, from 0 (% of price) | 1 % of price |
| Fixed fees (title, escrow, legal) | Number, from 0 | 1500 |
| Transfer tax paid by the seller | Number, from 0 (%) | 0 % |
| Mortgage payoff | Number, from 0 | 260000 |
| Other loans and liens | Number, from 0 | 0 |
| Credits to the buyer | Number, from 0 | 0 |
| Repairs before sale | Number, from 0 | 0 |
| Prorated tax and charges owed | Number, from 0 | 0 |

### Construction cost and materials

Search name: `construction-cost-estimator` · runs on the device · updates as you type

Multiplies the built-up area by a cost rate for a first budget, then estimates the main materials: concrete for a slab with cement bags, sand and aggregate; bricks for the walls; floor tiles; and wall paint. Every rate, size and price can be changed.

1. Choose metric or imperial units.
2. Enter the built-up area and your local cost per square metre or foot.
3. Enter the slab, wall, floor and paint areas, and the price of each material. Leave an area at 0 to skip that material.

Example:

```
in:  Metric: slab 100 m² × 0.15 m, 1:1.5:3 mix; walls 120 m² of 190 × 90 mm bricks with 10 mm joints; 80 m² of 600 × 600 mm tiles; 300 m² painted twice at 10 m²/L; 5% waste
out: Concrete 15.75 m³ · cement 128 bags · bricks 6,300 · tiles 234 · paint 63 L
```

- Concrete: dry volume = wet volume × 1.54, split by the mix (1:1.5:3 by default, about M20). A 50 kg cement bag is 0.0347 m³. In imperial units the slab volume is shown in cubic yards and the same mix is used.
- Bricks: wall face area ÷ ((brick length + joint) × (brick height + joint)), times the number of leaves (1 for a half-brick wall, 2 for a full-brick wall).
- Tiles: floor area ÷ tile area. Paint: area × coats ÷ coverage (about 10 m² per litre or 350 to 400 sq ft per US gallon a coat).
- Waste is added to every material. A first estimate, not a quantity survey: openings, lintels, reinforcement steel and finishes are not included.

| Option | What it does | Default |
|---|---|---|
| Units | One of: Metric (m, m², mm), Imperial (ft, sq ft, in) | Metric (m, m², mm) |
| Built-up area | In m² or sq ft. Number, from 0 | 100 |
| Building cost per m² or sq ft | Your local rate for the finish you want. Number, from 0 | 1500 |
| Waste allowance | Number, from 0 (%) | 5 % |
| Slab area | In m² or sq ft. 0 skips concrete. Number, from 0 | 100 |
| Slab thickness | In mm or inches. Number, from 0 | 150 |
| Slab thickness (inches) | Number, from 0 | 6 |
| Concrete mix (cement:sand:aggregate) | One of: 1:1:2 (about M25), 1:1.5:3 (about M20), 1:2:4 (about M15), 1:3:6 (lean concrete) | 1:1.5:3 (about M20) |
| Cement price per 50 kg bag | Number, from 0 | 8 |
| Ready-mix price per m³ or yd³ (optional) | Shows the cost if you buy ready-mixed concrete instead. Number, from 0 | 0 |
| Brick wall area (one face) | In m² or sq ft. 0 skips bricks. Number, from 0 | 120 |
| Brick length | mm in metric (190 Indian modular, 215 UK), inches in imperial (7.625 US modular). Number, from 0 | 190 |
| Brick height | mm in metric (90 Indian modular, 65 UK), inches in imperial (2.25 US modular). Number, from 0 | 90 |
| Mortar joint | mm in metric, inches in imperial (0.375). Number, from 0 | 10 |
| Leaves (wall thickness in bricks) | Number, from 1 | 1 |
| Price per brick | Number, from 0 | 0.15 |
| Tiled floor area | In m² or sq ft. 0 skips tiles. Number, from 0 | 80 |
| Tile length | mm or inches. Number, from 0 | 600 |
| Tile width | mm or inches. Number, from 0 | 600 |
| Price per tile | Number, from 0 | 4 |
| Painted area | In m² or sq ft. 0 skips paint. Number, from 0 | 300 |
| Coats | Number, from 1 | 2 |
| Coverage per coat | m² per litre in metric, sq ft per US gallon in imperial (about 350 to 400). Number, from 0 | 10 |
| Paint price per litre or gallon | Number, from 0 | 6 |

### Stamp duty and transfer tax

Search name: `stamp-duty-calculator` · runs on the device · updates as you type

Works out the tax a buyer pays on a property purchase from the official rate tables: Stamp Duty Land Tax in England and Northern Ireland (first-time buyer relief, the 5% surcharge on additional homes and the 2% non-resident surcharge), stamp duty and registration fee in Delhi, and transfer duty in New South Wales and Victoria.

Example:

```
in:  United Kingdom, £295,000, standard purchase
out: SDLT £4,750
```

0% on the first £125,000, 2% on the next £125,000 (£2,500) and 5% on the last £45,000 (£2,250).

- Covered so far: England and Northern Ireland, Delhi, New South Wales and Victoria. Other Indian states, Scotland, Wales, other Australian states and US transfer taxes are not included because their official rate tables could not be checked.
- Residential purchases by individuals. Company purchases, exemptions, first home buyer grants and foreign buyer surcharges in Australia are not applied.
- Every result shows the date the rates were checked and the official source. Check it before you exchange contracts.

| Option | What it does | Default |
|---|---|---|
| Region | Starts on the region you picked last time, or the one in your browser's language settings. Your choice is remembered for the other regional calculators. One of: Automatic (last used, or from your language settings), United Kingdom, India, Australia | Automatic (last used, or from your language settings) |
| Purchase price | Number, from 0 | 295000 |
| Buyer | One of: Moving home or other purchase, First-time buyer, Additional property (second home, buy-to-let) | Moving home or other purchase |
| Buyer is not a UK resident | Not in the UK for at least 183 days in the 12 months before buying. On or off | Off |
| State | Other states are added once their official rates are checked. One of: Delhi | Delhi |
| Buyer | One of: Man, Woman | Man |
| Circle rate value | The government value of the property. Duty is charged on the higher of this and the price. Number, from 0 | 0 |
| State | One of: New South Wales, Victoria | New South Wales |
| Principal place of residence (Victoria) | The concession applies to homes up to $550,000 that you will live in. On or off | Off |
| Residential land | Premium property duty above $3.87 million applies to residential land only. On or off | On |

## Quality and SPC

AQL sampling plans (ISO 2859-1 / ANSI Z1.4 code letters, normal and tightened), process capability Cp, Cpk, Pp and Ppk with a histogram, Pareto chart from a CSV column, OEE, SPC control charts (X-bar R, X-bar S, I-MR, p, np, c, u) with Western Electric and Nelson rules, and an 8D report to Word and PDF.

### AQL sampling plan

Search name: `aql-sampling-plan` · runs on the device · updates as you type

Looks up a single sampling plan: the code letter from the lot size and inspection level, then the sample size, acceptance number (Ac) and rejection number (Re) for the AQL, following the table's arrows to the nearest plan.

Example:

```
in:  Lot 1,000, level II, AQL 2.5, normal
out: Code letter J · inspect 80 · accept on 5 or fewer defectives, reject on 6 or more
```

- Tables reproduced from MIL-STD-105D (public domain): Table I, Table II-A (normal) and Table II-B (tightened). ANSI/ASQ Z1.4 and ISO 2859-1 use the same code letters and single sampling plans for normal and tightened inspection. Check a plan that goes into a contract against your copy of the standard named in it.
- Reduced inspection is not offered: its table changed in later editions of the standards and could not be checked against a public copy.
- AQL values above 10 are for nonconformities per 100 units, not percent defective.
- When the sample size is as large as the lot, inspect every item.

| Option | What it does | Default |
|---|---|---|
| Lot size | Number, from 2 | 1000 |
| Inspection level | One of: Special S-1, Special S-2, Special S-3, Special S-4, General I, General II (usual), General III | General II (usual) |
| AQL | One of: 0.01, 0.015, 0.025, 0.04, 0.065, 0.1, 0.15, 0.25, 0.4, 0.65, 1, 1.5, 2.5, 4, 6.5, 10, 15, 25, 40, 65, 100, 150, 250, 400, 650, 1000 | 2.5 |
| Inspection | One of: Normal, Tightened | Normal |
| Also show other AQLs | Comma-separated AQL values for a comparison table, for example for critical, major and minor defects. Text. Accepts {{variables}}. | 0.65, 1.0, 4.0 |

### Process capability (Cpk)

Search name: `process-capability` · runs on the device · updates as you type

Works out how well a process fits its specification. Cp and Cpk use the short-term (within-subgroup) variation, Pp and Ppk the overall standard deviation. A value of 1.33 or more is the usual minimum; 1.67 for new processes and safety characteristics.

Example:

```
in:  30 measurements in subgroups of 5, LSL 9.9, USL 10.1
out: Cp 1.11, Cpk 1.00, Pp 1.29, Ppk 1.16 (mean 10.0097, σ within 0.0301 from R-bar 0.07 ÷ 2.326)
```

- Formulas: Cp = (USL − LSL) ÷ 6σ within; Cpk = min(USL − mean, mean − LSL) ÷ 3σ within. Pp and Ppk are the same with the overall sample standard deviation. Cpm uses the distance from the target.
- σ within is R-bar ÷ d2 for subgroups (2 to 10 values, taken in the order given), or the average moving range ÷ 1.128 for individual values.
- The expected parts per million out of specification assume a normal distribution. Check the histogram: a skewed or two-peaked shape makes these indices misleading.
- A process should be in statistical control (see the control charts) before its capability means anything.

Input:

- Measurements: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Lower specification limit (LSL) | Text. Accepts {{variables}}. | 9.9 |
| Upper specification limit (USL) | Text. Accepts {{variables}}. | 10.1 |
| Target (optional) | Text. Accepts {{variables}}. |  |
| Subgroup size | One of: Individual values (moving range), 2, 3, 4, 5, 6, 7, 8, 9, 10 | 5 |

### Pareto chart

Search name: `pareto-chart` · runs on the device · updates as you type

Groups the rows of a CSV by one column (a defect type, a cause, a machine) and draws the categories from largest to smallest, with a line for the running share of the total. The categories left of the 80% mark are the vital few to work on first.

1. Paste a CSV with a header row.
2. Name the category column, or give its number (1 is the first column).
3. Optionally name a column to add up (cost, minutes) instead of counting rows.

Example:

```
in:  Defect column of the sample
out: Scratch 7 (50%), Dent 3 (71.4%), Burr 1, Colour off 1, Misaligned label 1, Short shot 1
```

- Categories are matched exactly after trimming spaces; "Scratch" and "scratch" are different.
- The chart shows the 30 largest categories; the table has them all.

Input:

- CSV: text (csv). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Category column | Header name or column number. Text. Accepts {{variables}}. | Defect |
| Value column (optional) | Add up this column instead of counting rows. Text. Accepts {{variables}}. |  |

### OEE

Search name: `oee-calculator` · runs on the device · updates as you type

OEE is the share of planned production time that was truly productive: making good parts, as fast as possible, with no stops. Availability = run time ÷ planned time; performance = ideal cycle time × total count ÷ run time; quality = good count ÷ total count.

Example:

```
in:  480 min shift, 60 min breaks (planned 420), 47 min down, ideal cycle 1.0 s, 19,271 made, 18,848 good
out: OEE 74.8% · availability 88.8% · performance 86.1% · quality 97.8%
```

The worked example on OEE.com ("Calculating OEE").

- World-class OEE is often quoted as 85%; 60% is typical for discrete manufacturing.
- Use the ideal (fastest possible) cycle time, not the standard or average one. A performance above 100% means the ideal cycle time is set too slow.

| Option | What it does | Default |
|---|---|---|
| Shift length | Number, from 0 (min) | 480 min |
| Planned stops (breaks, meals, no orders) | Number, from 0 (min) | 60 min |
| Unplanned and changeover downtime | Number, from 0 (min) | 47 min |
| Ideal cycle time | Number, from 0 (s per part) | 1 s per part |
| Total count | Number, from 0 | 19271 |
| Good count | Right first time, without rework. Number, from 0 | 18848 |

### SPC control chart

Search name: `control-chart` · runs on the device · updates as you type

Draws a control chart with its centre line and 3-sigma limits, and marks the points that break a run rule. Variables charts: X-bar R and X-bar S (one subgroup of 2 to 10 measurements per line) and I-MR (one value per line). Attribute charts: p (defectives and sample size per line), np (defectives per line, fixed sample size), c (defects per line) and u (defects and number of units per line).

Example:

```
in:  X-bar R, the 10 subgroups of 5 in the sample (ring diameters in mm)
out: X-bar centre 74.00198, limits 73.98825 to 74.01571; R-bar 0.0238, UCL 0.05031
```

UCL = 74.00198 + 0.577 × 0.0238; the range UCL = 2.114 × 0.0238.

- Constants (A2, A3, D3, D4, B3, B4, d2) are the standard table values for subgroups of 2 to 10. I-MR uses 2.66 and 3.267 (moving range of 2).
- Western Electric rules: 1 point beyond 3σ; 2 of 3 beyond 2σ on one side; 4 of 5 beyond 1σ on one side; 8 in a row on one side. Nelson rules add trends of 6, 14 alternating, 15 hugging the centre and 8 avoiding it. Rules are checked on the X-bar, individuals or attribute chart; the range, S and moving-range charts are checked for points beyond their limits only.
- p and u charts have limits that change with each sample's size; rules use each point's own sigma.
- Limits computed from the data are trial limits. Remove points with known special causes and recompute before using them for ongoing control.

Input:

- Data: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Chart | One of: X-bar and R, X-bar and S, Individuals and moving range (I-MR), p (proportion defective), np (number defective), c (defects), u (defects per unit) | X-bar and R |
| Sample size | For np, and for p or u lines that give only the count. Number, from 1 | 200 |
| Run rules | One of: Western Electric (4 rules), Nelson (8 rules), Limits only | Western Electric (4 rules) |
| Use the example data for this chart | Replaces empty input with a worked example for the chosen chart. On or off | Off |

### 8D report

Search name: `8d-report` · runs on the device · press Run

A structured form for an 8D problem-solving report: team, problem description, containment, root cause, corrective actions, validation, prevention and closure. Press Run to get a Word document and a PDF, made on this device.

- Each box keeps line breaks. The example text shows what each discipline usually holds; replace it with yours.
- The PDF is drawn on this device with an embedded Latin, Greek and Cyrillic font.

| Option | What it does | Default |
|---|---|---|
| Problem title | Text. Accepts {{variables}}. | Cracked housings at screw boss |
| Report number | Text. Accepts {{variables}}. | 8D-2026-014 |
| Customer | Text. Accepts {{variables}}. |  |
| Part number and name | Text. Accepts {{variables}}. | 2210-B housing |
| Date opened | Text. Accepts {{variables}}. |  |
| Date closed | Text. Accepts {{variables}}. |  |
| Status | One of: Open, Containment in place, Root cause found, Corrective action verified, Closed | Open |
| D0 Prepare and emergency response | Symptom, and the containment actions taken at once. Text. Accepts {{variables}}. | Customer reported cracked housings on lot 4471. Shipments on hold; customer stock sorted 100%. |
| D1 Team | Names and roles: champion, leader, members. Text. Accepts {{variables}}. | Champion: plant manager Leader: quality engineer Members: moulding supervisor, process engineer, maintenance technician |
| D2 Problem description | What, where, when, how many (5W2H, is / is not). Text. Accepts {{variables}}. | What: hairline cracks at the screw boss of housing P/N 2210-B. Where: found at customer incoming inspection. When: lots produced 3 to 5 November. How many: 37 of 2,000 parts (1.85%). |
| D3 Interim containment | Actions that protect the customer until the fix is in, and how they were verified. Text. Accepts {{variables}}. | Sorting of all stock at the plant and the customer; 100% visual check of the boss under magnification before packing. |
| D4 Root cause | Root cause of occurrence and of escape, with the evidence (5 Whys, fishbone). Text. Accepts {{variables}}. | Occurrence: mould temperature controller drifted 15 °C low after a sensor fault, raising residual stress. Escape: the visual check did not cover the inside of the boss. |
| D5 Permanent corrective actions | Chosen actions and how they were proven to remove the cause. Text. Accepts {{variables}}. | Replace the sensor; add an alarm on mould temperature deviation above 5 °C; add the boss to the inspection standard. |
| D6 Implement and validate | When the actions went in, and the data that shows they work. Text. Accepts {{variables}}. | Implemented 12 November. 3 production lots, 0 cracks in 6,000 parts; Cpk of mould temperature 1.67. |
| D7 Prevent recurrence | Updates to PFMEA, control plan, work instructions and similar processes. Text. Accepts {{variables}}. | PFMEA and control plan updated; alarm added to the other 4 moulding cells. |
| D8 Recognise the team | Closure and thanks. Text. Accepts {{variables}}. | Closed with the customer on 20 November. Team recognised at the monthly quality review. |

## Salary and Payroll

Take-home pay from a salary or CTC for India (CTC breakup, PF, ESI, professional tax, old or new regime), the US (federal, FICA, states without income tax, Illinois), the UK (PAYE, NI, student loans), Canada (federal, CPP, EI, BC), Australia (tax, Medicare, super), the UAE and Singapore (CPF), plus gratuity and UAE end-of-service pay, HRA exemption, full and final settlement and pro-rata pay.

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
- Countries are added only once their official rates have been checked: India, the United States, the United Kingdom, Canada, Australia, the UAE and Singapore so far. Every result lists its sources and the date the rates were checked.
- An estimate for a typical employee. It is not tax advice and does not replace a payslip.

| Option | What it does | Default |
|---|---|---|
| Region | The country whose tax and contribution rules apply. Starts on the region you picked last time, or the one in your browser's language settings. One of: Automatic (last used, or from your language settings), India, United States, United Kingdom, Canada, Australia, United Arab Emirates, Singapore | Automatic (last used, or from your language settings) |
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
| Salary per year | Number, from 0 ($) | 75000 $ |
| Filing status | One of: Single, Married filing jointly (one earner) | Single |
| State | States with no tax on wages, and Illinois. California, New York and other states are not offered yet. One of: Alaska (no income tax), Florida (no income tax), Illinois, Nevada (no income tax), New Hampshire (no income tax), South Dakota (no income tax), Tennessee (no income tax), Texas (no income tax), Washington (no income tax), Wyoming (no income tax) | Texas (no income tax) |
| 401(k) contribution | Traditional (pre-tax). Lowers federal and most state income tax, but not Social Security or Medicare. Number, from 0 to 100 (% of salary) | 5 % of salary |
| Other pre-tax deductions per year (health insurance, HSA) | Section 125 deductions, which also lower Social Security and Medicare wages. Number, from 0 ($) | 0 $ |
| Salary per year | Number, from 0 (£) | 40000 £ |
| Income tax | One of: England, Wales or Northern Ireland, Scotland (Scottish rates) | England, Wales or Northern Ireland |
| Student loan | One of: None, Plan 1, Plan 2, Plan 4 (Scotland), Plan 5 | None |
| Postgraduate loan | On or off | Off |
| Your pension contribution | Number, from 0 to 100 (% of salary) | 5 % of salary |
| Pension is paid by | One of: Relief at source (from take-home pay, +20% from HMRC), Net pay arrangement (before tax), Salary sacrifice (before tax and NI) | Relief at source (from take-home pay, +20% from HMRC) |
| Employer pension contribution | Number, from 0 to 100 (% of salary) | 3 % of salary |
| Salary per year | Number, from 0 (C$) | 70000 C$ |
| Province | Only British Columbia so far: other provinces' 2026 credits and surtaxes are still being checked. One of: British Columbia | British Columbia |
| RRSP contributions through payroll per year | Lowers income tax; CPP and EI are still worked out on the full salary. Number, from 0 (C$) | 0 C$ |
| Salary per year | Number, from 0 (A$) | 80000 A$ |
| The salary includes super (total package) | On or off | Off |
| Salary sacrifice into super per year | Taxed at 15% in the fund instead of your marginal rate; concessional contributions are capped at $30,000 a year including the employer's. Number, from 0 (A$) | 0 A$ |
| Basic salary per month | Number, from 0 (AED) | 15000 AED |
| Allowances per month (housing, transport, other) | Number, from 0 (AED) | 10000 AED |
| UAE national (GPSSA pension applies) | On or off | Off |
| Pension law | One of: Joined from 31 October 2023 (11% employee), Insured before then (5% employee) | Joined from 31 October 2023 (11% employee) |
| Contribution salary per month (if different) | The salary GPSSA contributions are worked out on, as registered with GPSSA (set each January in the private sector). Left empty, basic plus allowances is used. Number, from 0 (AED) |  |
| Years of service so far | For the end-of-service gratuity accrual: 21 days of basic pay a year for the first five years, 30 days after. Number, from 0 | 2 |
| Monthly salary (ordinary wages) | Number, from 0 (S$) | 6000 S$ |
| Bonus for the year (additional wages) | Number, from 0 (S$) | 6000 S$ |
| CPF | One of: Citizen, or PR from the third year, Foreigner (no CPF) | Citizen, or PR from the third year |
| Age | One of: 55 and below, Above 55 to 60, Above 60 to 65, Above 65 to 70, Above 70 | 55 and below |
| Other tax reliefs for the year | Spouse, child, parent, SRS and other reliefs. The total of all reliefs is capped at $80,000. Number, from 0 (S$) | 0 S$ |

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

## Survey Scores (NPS, CSAT, CES)

Net Promoter Score, employee NPS, CSAT and Customer Effort Score from a CSV export, with segment breakdowns, a distribution chart and NPS margin of error.

### Net Promoter Score (NPS)

Search name: `nps-calculator` · runs on the device · updates as you type

Paste or open a CSV of survey answers. NPS = % promoters (9-10) − % detractors (0-6), from −100 to +100. The margin of error shows how much the score could move by chance with this many answers.

1. Paste the CSV or choose the export file.
2. Check the score column it found, or type the column name.
3. Optionally enter a column to break the score down by (plan, region, team).

Example:

```
in:  The sample: 12 answers, 6 promoters, 3 passives, 3 detractors
out: NPS 25, margin of error ±46.9 points
```

- Passives count in the total but in neither group, so they pull the score towards zero.
- With fewer than about 100 answers the margin of error is wide; compare segments with care.
- Set Asked to Employees for an employee NPS (eNPS) from a staff survey, broken down by team. Report eNPS only for groups large enough that people cannot be identified (often at least 5 to 10 answers).
- Answers are read on this device and are not uploaded.

Input:

- Survey answers (CSV): text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .txt, text/csv, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Asked | Customers give the Net Promoter Score; staff asked about the company as a place to work give the employee NPS (eNPS). The groups are the same; the column found and the labels differ. One of: Customers (NPS), Employees (eNPS) | Customers (NPS) |
| Score column | Column name or number. Left empty, a column named for the score (NPS, CSAT, effort...) or the first column of scores is used. Text. Accepts {{variables}}. |  |
| Break down by column (optional) | Shows the score for each value in this column, such as plan, region or team. Text. Accepts {{variables}}. |  |

### Customer satisfaction (CSAT)

Search name: `csat-calculator` · runs on the device · updates as you type

CSAT = satisfied answers ÷ all answers × 100. Satisfied usually means the top two points of the scale (4 and 5 on 1-5). The average score is shown too.

Example:

```
in:  The sample CSAT column (1-5), satisfied from 4
out: CSAT 75%, average 4 of 5
```

- Some teams report the average instead of the top-box share; say which one you use when comparing.
- Answers are read on this device and are not uploaded.

Input:

- Survey answers (CSV): text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .txt, text/csv, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Score column | Column name or number. Left empty, a column named for the score (NPS, CSAT, effort...) or the first column of scores is used. Text. Accepts {{variables}}. |  |
| Break down by column (optional) | Shows the score for each value in this column, such as plan, region or team. Text. Accepts {{variables}}. |  |
| Scale | One of: 1 to 5, 1 to 7, 1 to 10 | 1 to 5 |
| Satisfied from | Answers at or above this count as satisfied. The usual choice is the top two points: 4 on a 5-point scale. Number, from 1 to 10 | 4 |

### Customer Effort Score (CES)

Search name: `ces-calculator` · runs on the device · updates as you type

CES asks how much the customer agrees that "the company made it easy to handle my issue". The score is the average answer; higher means less effort. The share who agree (5-7 on a 7-point scale, 4-5 on a 5-point scale) is shown too.

Example:

```
in:  The sample CES column (1-7)
out: Average 5.25, 75% agree
```

- If your survey asks "how much effort" with 1 as the least effort, lower is better: reverse the scale before comparing with CES 2.0 benchmarks.
- Answers are read on this device and are not uploaded.

Input:

- Survey answers (CSV): text (csv). Type, paste, drop a file or open one.
- Or a CSV file: one file (.csv, .tsv, .txt, text/csv, text/plain). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Score column | Column name or number. Left empty, a column named for the score (NPS, CSAT, effort...) or the first column of scores is used. Text. Accepts {{variables}}. |  |
| Break down by column (optional) | Shows the score for each value in this column, such as plan, region or team. Text. Accepts {{variables}}. |  |
| Scale | One of: 1 to 7 (CES 2.0: strongly disagree to strongly agree), 1 to 5 | 1 to 7 (CES 2.0: strongly disagree to strongly agree) |

Also found by searching for: Employee NPS (eNPS) (`employee-nps`).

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

## Visiting Cards and Menus

Make a visiting card with a QR code that saves your contact, ready to print on an A4 sheet, and a menu card or price list for a shop, cafe or salon, as a picture to share and a PDF to print.

### Visiting card

Search name: `visiting-card` · runs on the device · updates as you type

Makes a visiting card at print resolution (300 dpi) with an optional QR code: scanning it saves your contact on the other person's phone, or opens your website.

1. Type your details.
2. Pick a design, a colour and the card size used where you live.
3. Share the Front picture on WhatsApp, or download the print sheet: an A4 PDF of cards with thin cut lines.

- For double-sided cards, turn on Back side: page 2 of the sheet has the backs mirrored so they line up when printed on both sides.
- Made on this device; nothing is uploaded.

| Option | What it does | Default |
|---|---|---|
| Name | Text. Accepts {{variables}}. | Ravi Kumar |
| Job title | Text. Accepts {{variables}}. | Owner |
| Business name | Text. Accepts {{variables}}. | Kumar Electricals |
| Phone | Text. Accepts {{variables}}. | +91 98765 43210 |
| Email | Text. Accepts {{variables}}. | ravi@example.com |
| Website | Text. Accepts {{variables}}. | kumarelectricals.example.com |
| Address | Text. Accepts {{variables}}. | Shop 12, MG Road, Pune |
| Design | One of: Clean, Colour band, Centred, Dark | Clean |
| Colour | Colour | #0e7490 |
| QR code | One of: Save my contact, Open my website, No QR code | Save my contact |
| Card size | One of: 3.5 x 2 in (US, India, Canada), 85 x 55 mm (Europe), 91 x 55 mm (Japan) | 3.5 x 2 in (US, India, Canada) |
| Back side | Your business name on your colour, on page 2 of the print sheet. On or off | Off |
| Tagline on the back | Text. Accepts {{variables}}. |  |

### Menu card or price list

Search name: `menu-card` · runs on the device · updates as you type

Turns a simple list into a printable menu card or price list with section headings, dotted leaders and prices lined up.

1. Write one item per line as "Name | price | note" (the note is optional). Start a section with "# Starters".
2. Set the title, currency and design.
3. Share the picture, or print the PDF.

- A price that is only a number gets the currency symbol; anything else ("Market price") is shown as typed.
- Long menus continue on more pages; Two columns fits more on a page.

Input:

- Items: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Title | Text. Accepts {{variables}}. | Chai & Bites |
| Subtitle | Text. Accepts {{variables}}. | Fresh every day |
| Currency symbol | Text. Accepts {{variables}}. | ₹ |
| Design | One of: Classic, Modern, Chalkboard | Classic |
| Colour | Colour | #b45309 |
| Columns | One of: One, Two | One |
| Paper | One of: A4, A5, Letter | A4 |
| Footer | Text. Accepts {{variables}}. | Prices include GST · Call 98765 43210 to order |
