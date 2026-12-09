# Utilities

16 screens, 106 tools. [Back to the index](README.md)

- [Body and Fitness](#body-and-fitness)
- [Clocks and Timers](#clocks-and-timers)
- [Currency Converter](#currency-converter)
- [Dates and Time](#dates-and-time)
- [Everyday Money](#everyday-money)
- [GPA and CGPA](#gpa-and-cgpa)
- [Loans and Interest](#loans-and-interest)
- [Maths](#maths)
- [Percentages and Ratios](#percentages-and-ratios)
- [QR and Barcodes](#qr-and-barcodes)
- [QR Scanner](#qr-scanner)
- [Random](#random)
- [Repayment Calculator](#repayment-calculator)
- [Scientific Calculator](#scientific-calculator)
- [Tone and Noise](#tone-and-noise)
- [Unit Converter](#unit-converter)

## Body and Fitness

Running pace, body mass index and daily calorie needs.

### Pace

Search name: `pace-calculator` · runs on the device · updates as you type

Turns a distance and a time into pace (time per kilometre or mile) and speed, for running, cycling or walking. Pace = time ÷ distance; speed = distance ÷ time.

Example:

```
in:  Distance 10 km, time 0 h 52 min 30 s
out: Pace 5:15 /km
Pace per mile 8:27 /mi
Speed 11.43 km/h
```

- The Race times table has two time columns. "Time at this pace" is your pace multiplied by the distance, with no slowing: it is not a prediction.
- "Riegel prediction" estimates a race time from the one you entered with Riegel's formula, T2 = T1 × (D2 ÷ D1)^1.06, which allows for slowing down as the distance grows (and for going faster over a shorter one). A 52:30 10 km predicts a marathon of about 4:01:31, against 3:41:31 at the same pace.
- The Riegel formula assumes you are trained for the target distance. It is most reliable between about 1,500 m and the marathon and when the two distances are not far apart; it tends to be optimistic for a first marathon predicted from a short race.
- A mile is taken as 1.609344 km, a half marathon as 21.0975 km and a marathon as 42.195 km.

| Option | What it does | Default |
|---|---|---|
| Distance | Number, from 0 | 10 |
| Distance unit | One of: km, miles, metres | km |
| Time: hours | Number, from 0 (h) | 0 h |
| Minutes | Number, from 0 (min) | 52 min |
| Seconds | Number, from 0 (s) | 30 s |

### BMI

Search name: `bmi-calculator` · runs on the device · updates as you type

Works out BMI (body mass index), a screening figure that relates weight to height: BMI = weight in kilograms ÷ (height in metres)². It also shows the weight band and the healthy weight range for your height.

Example:

```
in:  Height 175 cm, weight 70 kg
out: BMI 22.9, Healthy weight
Healthy weight for this height 56.66 kg to 76.26 kg
```

- WHO standard bands: under 18.5 underweight, 18.5 to under 25 healthy, 25 to under 30 overweight, 30 and above obese. The Asian cut-offs move overweight to 23 and obese to 27.5.
- Imperial entries are converted first: 1 lb = 0.45359237 kg and 1 in = 2.54 cm.
- The healthy range is the weight at BMI 18.5 up to BMI 24.9 (22.9 with the Asian cut-offs). "To reach the healthy range" follows the bands, so it asks for a loss only from BMI 25 (or 23), where overweight begins.
- BMI is meant for adults. It cannot tell muscle from fat, so it misleads for athletes, and it does not apply to children or during pregnancy. It is not a diagnosis.

| Option | What it does | Default |
|---|---|---|
| Units | One of: Metric, Imperial | Metric |
| Height | Number, from 0 (cm) | 175 cm |
| Weight | Number, from 0 (kg) | 70 kg |
| Height | Number, from 0 (ft) | 5 ft |
| and | Number, from 0 (in) | 9 in |
| Weight | Number, from 0 (lb) | 154 lb |
| Weight bands | The numbers are the BMI values where overweight and obese begin. The Asian cut-offs are lower because health risks rise at a lower BMI in many Asian populations. One of: WHO standard (25 and 30), WHO Asian cut-offs (23 and 27.5) | WHO standard (25 and 30) |

### Calories

Search name: `calorie-calculator` · runs on the device · updates as you type

Estimates how many calories you use in a day. It first works out BMR (basal metabolic rate, the energy your body uses at rest) and multiplies it by an activity factor to get the calories that keep your weight steady. The default Mifflin-St Jeor equation is BMR = 10 × weight in kg + 6.25 × height in cm − 5 × age, plus 5 for men or minus 161 for women.

1. Enter your sex, age, height and weight.
2. Choose the activity level that matches a typical week.
3. Read the calories to maintain weight, then the lower and higher targets for losing or gaining.

Example:

```
in:  Male, 30 years, 175 cm, 70 kg, moderate activity, Mifflin-St Jeor
out: To maintain weight 2,556 kcal a day
At rest (BMR) 1,649 kcal
```

- Other formulas: Harris-Benedict (1984 revision) uses the same inputs with different weightings. Katch-McArdle is 370 + 21.6 × lean mass in kg, where lean mass is weight less body fat; it ignores sex and age.
- Loss and gain targets take 275 or 550 kcal a day off or onto the maintenance figure, roughly 0.25 or 0.5 kg a week. Loss targets are never shown below 1,200 kcal for women or 1,500 kcal for men.
- Macros are grams of protein, carbohydrate and fat for the maintenance calories, at 4, 4 and 9 kcal per gram.
- These are averages for healthy adults, and a real person can differ noticeably. Not for children or during pregnancy. Ask a doctor or dietitian before a large change in diet.

| Option | What it does | Default |
|---|---|---|
| Sex | One of: Male, Female | Male |
| Age | Number, from 15 to 100 (years) | 30 years |
| Units | One of: Metric, Imperial | Metric |
| Height | Number, from 0 (cm) | 175 cm |
| Weight | Number, from 0 (kg) | 70 kg |
| Height | Number, from 0 (ft) | 5 ft |
| and | Number, from 0 (in) | 9 in |
| Weight | Number, from 0 (lb) | 154 lb |
| Activity | How much you exercise in a typical week. Resting energy is multiplied by 1.2 for the first choice, rising to 1.9 for the last. One of: Little or no exercise, Light: 1 to 3 days a week, Moderate: 3 to 5 days a week, Hard: 6 to 7 days a week, Very hard, or a physical job | Moderate: 3 to 5 days a week |
| Formula | Mifflin-St Jeor suits most people. Katch-McArdle works from lean body mass, so use it only if you know your body fat percentage. One of: Mifflin-St Jeor (recommended), Harris-Benedict, revised 1984, Katch-McArdle (needs body fat) | Mifflin-St Jeor (recommended) |
| Body fat | Number, from 2 to 70 (%) | 20 % |
| Macro split | One of: Balanced: 30 % protein, 40 % carbs, 30 % fat, Higher protein: 40 / 30 / 30, Higher carb: 20 / 55 / 25, Keto: 25 / 5 / 70 | Balanced: 30 % protein, 40 % carbs, 30 % fat |

## Clocks and Timers

Stopwatch with laps, timer, countdown to a date, pomodoro, world clock with city search and a meeting planner, and metronome. Timers keep correct time in a background tab and can notify you when they end.

Six time tools on one screen, chosen with the tabs at the top: a stopwatch with laps, a timer, a countdown to a date, a pomodoro timer, a world clock with a meeting planner, and a metronome.

1. Stopwatch: press Start, then Lap to mark split times. The fastest and slowest laps are marked, and laps can be copied or downloaded as CSV.
2. Timer: set hours, minutes and seconds or pick a preset, add a label if you like, and press Start. "+1 min" adds a minute while it runs.
3. Countdown: give the event a name and a date and time to see the days, hours, minutes and seconds until it, or since it once it has passed.
4. Pomodoro: press Start to begin a focus session. Focus and break periods follow each other, with a long break after every few sessions; the lengths can be changed.
5. World clock: search for a city, country or zone to add a clock. Open Meeting planner to see the working hours of every place side by side and pick a time; the top city is the one the day is planned from.
6. Metronome: set the tempo in BPM (beats per minute) with the slider or by tapping "Tap tempo" in time, then press Start.

- Timers keep correct time when this tab is in the background or the device sleeps, because they work from the clock and not from counting ticks. Closing the app does not lose a running stopwatch, timer or pomodoro.
- Turn on Notify (top right) for a system notification when a timer, pomodoro phase or countdown ends. Your browser asks for permission the first time. If notifications are blocked, the tab title flashes instead.
- Sound (top right) plays an alarm at the end. Browsers allow sound only after you have clicked something on the page, so an alarm may be silent if the timer was restored without a click.
- A notification can only appear while the app is open somewhere, even in a background tab. It is not an alarm clock that wakes a closed app.
- The pomodoro method splits work into focus sessions (25 minutes by default) with short breaks, and a longer break after every fourth session. Turn on automatic start to run the cycle hands-free.
- The timer runs for up to just under 100 hours. The metronome covers 20 to 300 BPM with 1 to 12 beats in a bar, and can accent the first beat.
- World clock times use the time zone data on this device, including daylight saving. All settings are saved on this device.

Also found by searching for: Stopwatch (`stopwatch`), Timer (`timer`), Countdown to a date (`countdown-timer`), Pomodoro timer (`pomodoro-timer`), World clock (`world-clock`), Metronome (`metronome`).

## Currency Converter

Convert an amount between 31 currencies with the European Central Bank reference rates of the day, or of any past date since 1999, or with a rate you type in. The date of the rates is always shown, and the last rates are kept for use offline.

Search name: `currency-converter` · runs on the device, or on the Devvy engine when it is running · updates as you type

Converts an amount of money from one currency to another. By default it uses the reference rates the European Central Bank (ECB) publishes each working day; you can also ask for the rates of a past date, or type a rate yourself, for example the one your bank or card actually charged.

1. Enter the amount and choose the two currencies.
2. Read the result and, under it, the rate and the date the rates are from.
3. For a past date, fill in "Rates of date". For your own rate, set "Rate" to "A rate I type in" and enter how much of the second currency one unit of the first buys.
4. Open "All currencies" to see the same amount in every currency at once.

Example:

```
in:  Amount 100, from USD, to EUR, on a day when 1 EUR = 1.0850 USD
out: 100.00 USD = 92.17 EUR
Rate: 1 USD = 0.92166 EUR
```

The figures depend on the day; this shows the form of the answer.

- Where the rates come from: the euro foreign exchange reference rates of the European Central Bank, fetched from Frankfurter (api.frankfurter.dev), a free public service that needs no key or account. The ECB sets them once each working day at about 16:00 Central European Time, so "latest" can be up to a day old, and up to three days after a weekend or holiday. The "Rates date" row says which day you are looking at.
- These are reference rates for information: a mid-market figure, not a price anyone will trade at. A bank, card or exchange office adds a margin, typically 0.5 to 4 %. To see what you will really pay or get, type their rate in.
- Rates between two non-euro currencies are worked out through the euro (for example USD to INR is the EUR/INR rate divided by the EUR/USD rate), which is how the ECB figures are meant to be used.
- How the request travels: when the Devvy backend is running, the app asks the backend to fetch the rates and the "Fetched" row says so; otherwise the browser asks the service directly. Either way only the date is sent. Your amount and the currencies you chose stay on this device.
- The last rates are saved on this device and reused for six hours before a new copy is asked for; rates of past dates are saved permanently, since they never change. Turn on "Fetch again now" to bypass the saved copy once.
- Offline: if the service cannot be reached, the saved copy is used and a row says how old it is. If there is no saved copy yet, choose "A rate I type in".
- Covered: EUR, USD, GBP, JPY, CHF, AUD, CAD, CNY, INR, HKD, SGD, NZD, SEK, NOK, DKK, PLN, CZK, HUF, RON, BGN, ISK, TRY, ILS, ZAR, BRL, MXN, KRW, IDR, MYR, PHP and THB. The ECB publishes no rate for others (for example AED, SAR, RUB, VND or cryptocurrencies); use a typed rate for those. A currency has no rate on dates before the ECB started or after it stopped listing it (the Bulgarian lev ends with 2025, when Bulgaria adopted the euro).
- Past dates go back to 4 January 1999. For a weekend or holiday the service gives the rates of the last working day before it, and the "Rates date" row shows that day.

| Option | What it does | Default |
|---|---|---|
| Amount | Number, from 0 | 100 |
| From | One of: EUR  Euro, USD  US dollar, GBP  British pound, JPY  Japanese yen, CHF  Swiss franc, AUD  Australian dollar, CAD  Canadian dollar, CNY  Chinese yuan, INR  Indian rupee, HKD  Hong Kong dollar, SGD  Singapore dollar, NZD  New Zealand dollar, SEK  Swedish krona, NOK  Norwegian krone, DKK  Danish krone, PLN  Polish zloty, CZK  Czech koruna, HUF  Hungarian forint, RON  Romanian leu, BGN  Bulgarian lev, ISK  Icelandic krona, TRY  Turkish lira, ILS  Israeli shekel, ZAR  South African rand, BRL  Brazilian real, MXN  Mexican peso, KRW  South Korean won, IDR  Indonesian rupiah, MYR  Malaysian ringgit, PHP  Philippine peso, THB  Thai baht | USD  US dollar |
| To | One of: EUR  Euro, USD  US dollar, GBP  British pound, JPY  Japanese yen, CHF  Swiss franc, AUD  Australian dollar, CAD  Canadian dollar, CNY  Chinese yuan, INR  Indian rupee, HKD  Hong Kong dollar, SGD  Singapore dollar, NZD  New Zealand dollar, SEK  Swedish krona, NOK  Norwegian krone, DKK  Danish krone, PLN  Polish zloty, CZK  Czech koruna, HUF  Hungarian forint, RON  Romanian leu, BGN  Bulgarian lev, ISK  Icelandic krona, TRY  Turkish lira, ILS  Israeli shekel, ZAR  South African rand, BRL  Brazilian real, MXN  Mexican peso, KRW  South Korean won, IDR  Indonesian rupiah, MYR  Malaysian ringgit, PHP  Philippine peso, THB  Thai baht | EUR  Euro |
| Rate | The fetched rate is a published reference figure. Type in your own to use the rate a bank or card gave you, or when there is no connection. One of: ECB reference rate (fetched), A rate I type in | ECB reference rate (fetched) |
| Rate: 1 unit of "From" buys | How many units of the "To" currency one unit of the "From" currency buys. Number, from 0 | 0.92 |
| Rates of date (optional) | Leave empty for the latest rates. Any date from 4 January 1999. Date |  |
| Fee or margin taken (optional) | A percentage that the bank, card or exchange office keeps. The result shows what is left after it. Number, from 0 to 100 (%) | 0 % |
| Fetch again now | Ignores the copy saved on this device for this run and asks the service again. On or off | Off |
| Number format | One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |

## Dates and Time

Differences between dates, working days, week numbers, ages, durations, formats and time zones.

### Date difference

Search name: `date-difference` · runs on the device · updates as you type

Counts the time between two dates as years, months and days, and as total days, weeks, weekdays and hours. It counts whole calendar months first and then the days left over. A month runs to the same day number in the next month, or to that month's last day when it is shorter, so 31 January to the last day of February is one month. Use it for the length of a project, a notice period or the days left until an event.

Example:

```
in:  From 2026-01-01 to 2026-12-25
out: Difference 11 months, 24 days
Days 358
```

- The last day is not counted unless you turn on "Count the last day too".
- The order of the dates does not matter. An empty date means today.
- Weekdays here are Monday to Friday with no holidays taken out. Use Working days for other weekends or to skip holidays.
- Hours, minutes and seconds are the day count multiplied up. They do not allow for a time of day or for clocks changing.

| Option | What it does | Default |
|---|---|---|
| From | Date | today |
| To | Date | 2027-03-19 |
| Count the last day too | Off counts the nights between the dates (Monday to Friday is 4 days). On counts both end days (5 days). On or off | Off |

### Add or subtract days

Search name: `add-days` · runs on the device · updates as you type

Finds the date a number of days, working days, weeks, months or years before or after a starting date. Use it for deadlines, due dates and "90 days from today".

Example:

```
in:  Start 2026-01-31, add 1 month
out: ISO date 2026-02-28
```

February has no 31st, so the result is its last day.

- Adding months or years keeps the day of the month where it can, and falls back to the last day of a shorter month.
- Working days skip the weekend you choose and any holidays you list. The start date itself is not counted, so 1 working day after a Friday is the following Monday.
- No public holidays are built in. Add your own, one date per line as YYYY-MM-DD.
- The amount is rounded to a whole number.

| Option | What it does | Default |
|---|---|---|
| Start date | Date | today |
| Direction | One of: Add, Subtract | Add |
| Amount | Number, from 0 | 90 |
| Unit | One of: Days, Working days, Weeks, Months, Years | Days |
| Weekend | One of: Saturday and Sunday, Friday and Saturday, Sunday only, Friday only | Saturday and Sunday |
| Holidays to skip (optional) | One date per line, as YYYY-MM-DD. Text. Accepts {{variables}}. |  |

### Working days

Search name: `working-days` · runs on the device · updates as you type

Counts the working (business) days between two dates, leaving out weekends and any holidays you list. Use it for delivery estimates, leave requests and project plans.

1. Choose the two dates.
2. Choose which days are the weekend where you work.
3. List public holidays and other days off, one per line as YYYY-MM-DD.

Example:

```
in:  From 2026-12-21 to 2026-12-31, weekend Saturday and Sunday, last day counted, holiday 2026-12-25
out: Working days 8
```

- No public holidays are built in, because they differ by country and region.
- A holiday that falls on a weekend is not taken off twice.
- Both end dates are counted by default. Turn off "Count the last day too" to leave the last one out.
- The range must be under 400 years.

| Option | What it does | Default |
|---|---|---|
| From | Date | today |
| To | Date | 2027-01-08 |
| Weekend | One of: Saturday and Sunday, Friday and Saturday, Sunday only, Friday only, No weekend | Saturday and Sunday |
| Count the last day too | On counts both the first and the last date when they are working days. On or off | On |
| Holidays to skip (optional) | One date per line, as YYYY-MM-DD. Text. Accepts {{variables}}. |  |

### Week number

Search name: `week-number` · runs on the device · updates as you type

Gives the week number of a date under ISO 8601, the international standard used in most of Europe and in business calendars, along with the day of the year, the quarter and whether it is a leap year.

Example:

```
in:  2026-03-09
out: ISO week: Week 11
ISO week date 2026-W11-1
Day of the year 68 of 365
```

- ISO weeks start on Monday, and week 1 is the week that contains the first Thursday of the year. So the first days of January can belong to week 52 or 53 of the previous year, and the last days of December to week 1 of the next.
- The US week number follows a different rule: weeks start on Sunday and week 1 is the week containing 1 January. Check which one the other person means.
- In the ISO week date, the last digit is the day of the week, from 1 for Monday to 7 for Sunday.

| Option | What it does | Default |
|---|---|---|
| Date | Date | today |

### Age

Search name: `age-calculator` · runs on the device · updates as you type

Works out an exact age in years, months and days from a date of birth, on today's date or any other date, and counts the days to the next birthday. It counts whole calendar years and months since the birth date, then the days left over.

Example:

```
in:  Date of birth 1990-06-15, age on 2026-12-06
out: Age 36 years
Exact age 36 years, 5 months, 21 days
```

- Change "Age on" to find an age on a past or future date, for example on a school or retirement cut-off date.
- Someone born on 29 February has their birthday counted on 28 February in years that are not leap years.
- Hours are the day count times 24. The time of birth is not taken into account.

| Option | What it does | Default |
|---|---|---|
| Date of birth | Date | 1990-06-15 |
| Age on | Date | today |

### Duration sum

Search name: `duration-calculator` · runs on the device · updates as you type

Adds and subtracts lengths of time written in almost any form and gives the total. Use it to total a timesheet, add up video or track lengths, or convert a duration to ISO 8601 (the machine-readable form such as PT1H30M).

1. Type the durations joined by + or -, or put one on each line to add them.
2. Read the total as a clock time, in words, and as seconds, minutes, hours or days.
3. Open "Each term" to check how every entry was read.

Example:

```
in:  1h 30m + 2:20:00 + 45 min - 90s
out: Total 4:33:30
ISO 8601 PT4H33M30S
```

- Two numbers with a colon are read as hours:minutes, so 1:45 is 1 hour 45 minutes. Three are hours:minutes:seconds and four are days:hours:minutes:seconds.
- A number on its own is seconds.
- Units understood: weeks, days, hours, minutes, seconds and milliseconds, with common short forms (w, d, h, m, s, ms, min, hr, sec). Months and years are not accepted because their length varies.
- The total can be negative when more is taken away than added.

| Option | What it does | Default |
|---|---|---|
| Durations | Join with + or -, or put one per line. Forms: 1h 30m, 2:20:00, 1:45 (hours:minutes), 90 min, PT1H30M. A bare number is seconds. Text. Accepts {{variables}}. | 1h 30m + 2:20:00 + 45 min - 90s |

### Time arithmetic

Search name: `time-calculator` · runs on the device · updates as you type

Adds or subtracts two amounts of hours, minutes and seconds. The result is shown as a duration and as a time of day, so it answers both "how long in total?" and "what time will it be?".

Example:

```
in:  9 h 45 min 0 s, add 2 h 30 min 15 s
out: Result 12:15:15
Hours as a decimal 12.254167
```

- To find a clock time, enter the starting time as the first value and the length as the second. Past midnight, "As a time of day" wraps round and shows how many days it moved, for example 01:30:00 (+1 day).
- Minutes and seconds may be above 59, and decimals are accepted; they are carried over for you.
- "Repeat the second value" multiplies it before adding or subtracting.

| Option | What it does | Default |
|---|---|---|
| Hours | Number (h) | 9 h |
| Minutes | Number (min) | 45 min |
| Seconds | Number (s) | 0 s |
| Operation | One of: Add, Subtract | Add |
| Hours | Number (h) | 2 h |
| Minutes | Number (min) | 30 min |
| Seconds | Number (s) | 15 s |
| Repeat the second value | For example 5 to add it five times. Number, from 0 (times) | 1 times |

### Relative time

Search name: `relative-time` · runs on the device · updates as you type

Turns a date and time into a phrase such as "3 days ago" or "in 2 hours", in 14 languages. Use it to check wording for an app or message, or to see how far away a date is.

Example:

```
in:  A date three days before now, language English
out: 3 days ago
```

- The phrase uses the largest unit that fits and drops the remainder, so 47 hours reads as "yesterday" or "1 day ago". The Exact gap row gives the full difference.
- A month is counted as 30.44 days and a year as 365.2425 days, the averages.
- The wording comes from your browser's language data, so it can differ slightly between browsers.
- Dates are read in this device's time zone.

| Option | What it does | Default |
|---|---|---|
| Date and time | Date and time | 2026-12-06T09:00 |
| Compared with (blank for now) | The moment the phrase is measured from. Leave it empty to compare with the current time. Date and time |  |
| Language | One of: English, Spanish, French, German, Portuguese, Italian, Dutch, Hindi, Tamil, Arabic, Japanese, Chinese, Korean, Russian | English |
| Length | One of: Long, Short, Narrow | Long |
| Always use numbers | Off gives words such as "yesterday" where the language has them. On or off | Off |

### ISO 8601 and formats

Search name: `iso-8601-formatter` · runs on the device · updates as you type

Shows one moment in the standard machine-readable forms: ISO 8601 (the international format, 2026-03-09T14:30:00Z), RFC 2822 (email headers), the HTTP date form, and Unix time (seconds since 1 January 1970 UTC). Use it when an API, log or config file needs a particular format.

Example:

```
in:  2026-03-09T14:30:00Z, time zone UTC
out: ISO 8601 (UTC) 2026-03-09T14:30:00.000Z
Date only 2026-03-09
Week date 2026-W11-1
Ordinal date 2026-068
Unix time (seconds) 1773066600
```

With the zone set to Asia/Tokyo and the input 2026-03-09T22:30:00Z, Date only is 2026-03-10, because it is already the next day there.

- Leave the input empty for the current moment.
- A number of up to 11 digits is read as Unix seconds, and one of 12 to 16 digits as milliseconds.
- Other text is read by the browser's date parser. ISO-style input is reliable; informal forms such as "9 March 2026 14:30" usually work but can differ between browsers.
- Date only, Week date, Ordinal date and the form with an offset are worked out in the time zone you choose, which starts as this device's zone. Each of those rows names the zone it used. The same moment can fall on a different calendar day in another zone, so the UTC date is shown beside Date only whenever it differs.
- ISO-style text with no zone, such as 2026-03-09 or 2026-03-09T14:30, is read as a time in the chosen zone; a date on its own means midnight there. Add Z or an offset such as +05:30 to fix the moment yourself. Informal text with no zone is read in this device's zone.
- The UTC, Basic, RFC 2822, HTTP and Unix forms are always in UTC and do not change with the zone.

| Option | What it does | Default |
|---|---|---|
| Date, or Unix time (blank for now) | Text. Accepts {{variables}}. |  |
| Time zone | Used for Date only, Week date, Ordinal date and the form with an offset, and to read input that has no zone of its own. Starts as this device's zone. One of: UTC, Africa/Abidjan, Africa/Accra, Africa/Addis Ababa, Africa/Algiers, Africa/Asmera, Africa/Bamako, Africa/Bangui, Africa/Banjul, Africa/Bissau, Africa/Blantyre, Africa/Brazzaville, Africa/Bujumbura, Africa/Cairo, Africa/Casablanca, Africa/Ceuta, Africa/Conakry, Africa/Dakar, Africa/Dar es Salaam, Africa/Djibouti, Africa/Douala, Africa/El Aaiun, Africa/Freetown, Africa/Gaborone, Africa/Harare, Africa/Johannesburg, Africa/Juba, Africa/Kampala, Africa/Khartoum, Africa/Kigali, Africa/Kinshasa, Africa/Lagos, Africa/Libreville, Africa/Lome, Africa/Luanda, Africa/Lubumbashi, Africa/Lusaka, Africa/Malabo, Africa/Maputo, Africa/Maseru, Africa/Mbabane, Africa/Mogadishu, Africa/Monrovia, Africa/Nairobi, Africa/Ndjamena, Africa/Niamey, Africa/Nouakchott, Africa/Ouagadougou, Africa/Porto-Novo, Africa/Sao Tome, Africa/Tripoli, Africa/Tunis, Africa/Windhoek, America/Adak, America/Anchorage, America/Anguilla, America/Antigua, America/Araguaina, America/Argentina/La Rioja, America/Argentina/Rio Gallegos, America/Argentina/Salta, America/Argentina/San Juan, America/Argentina/San Luis, America/Argentina/Tucuman, America/Argentina/Ushuaia, America/Aruba, America/Asuncion, America/Bahia, America/Bahia Banderas, America/Barbados, America/Belem, America/Belize, America/Blanc-Sablon, America/Boa Vista, America/Bogota, America/Boise, America/Buenos Aires, America/Cambridge Bay, America/Campo Grande, America/Cancun, America/Caracas, America/Catamarca, America/Cayenne, America/Cayman, America/Chicago, America/Chihuahua, America/Ciudad Juarez, America/Coral Harbour, America/Cordoba, America/Costa Rica, America/Coyhaique, America/Creston, America/Cuiaba, America/Curacao, America/Danmarkshavn, America/Dawson, America/Dawson Creek, America/Denver, America/Detroit, America/Dominica, America/Edmonton, America/Eirunepe, America/El Salvador, America/Fort Nelson, America/Fortaleza, America/Glace Bay, America/Godthab, America/Goose Bay, America/Grand Turk, America/Grenada, America/Guadeloupe, America/Guatemala, America/Guayaquil, America/Guyana, America/Halifax, America/Havana, America/Hermosillo, America/Indiana/Knox, America/Indiana/Marengo, America/Indiana/Petersburg, America/Indiana/Tell City, America/Indiana/Vevay, America/Indiana/Vincennes, America/Indiana/Winamac, America/Indianapolis, America/Inuvik, America/Iqaluit, America/Jamaica, America/Jujuy, America/Juneau, America/Kentucky/Monticello, America/Kralendijk, America/La Paz, America/Lima, America/Los Angeles, America/Louisville, America/Lower Princes, America/Maceio, America/Managua, America/Manaus, America/Marigot, America/Martinique, America/Matamoros, America/Mazatlan, America/Mendoza, America/Menominee, America/Merida, America/Metlakatla, America/Mexico City, America/Miquelon, America/Moncton, America/Monterrey, America/Montevideo, America/Montserrat, America/Nassau, America/New York, America/Nome, America/Noronha, America/North Dakota/Beulah, America/North Dakota/Center, America/North Dakota/New Salem, America/Ojinaga, America/Panama, America/Paramaribo, America/Phoenix, America/Port-au-Prince, America/Port of Spain, America/Porto Velho, America/Puerto Rico, America/Punta Arenas, America/Rankin Inlet, America/Recife, America/Regina, America/Resolute, America/Rio Branco, America/Santarem, America/Santiago, America/Santo Domingo, America/Sao Paulo, America/Scoresbysund, America/Sitka, America/St Barthelemy, America/St Johns, America/St Kitts, America/St Lucia, America/St Thomas, America/St Vincent, America/Swift Current, America/Tegucigalpa, America/Thule, America/Tijuana, America/Toronto, America/Tortola, America/Vancouver, America/Whitehorse, America/Winnipeg, America/Yakutat, Antarctica/Casey, Antarctica/Davis, Antarctica/DumontDUrville, Antarctica/Macquarie, Antarctica/Mawson, Antarctica/McMurdo, Antarctica/Palmer, Antarctica/Rothera, Antarctica/Syowa, Antarctica/Troll, Antarctica/Vostok, Arctic/Longyearbyen, Asia/Aden, Asia/Almaty, Asia/Amman, Asia/Anadyr, Asia/Aqtau, Asia/Aqtobe, Asia/Ashgabat, Asia/Atyrau, Asia/Baghdad, Asia/Bahrain, Asia/Baku, Asia/Bangkok, Asia/Barnaul, Asia/Beirut, Asia/Bishkek, Asia/Brunei, Asia/Calcutta, Asia/Chita, Asia/Colombo, Asia/Damascus, Asia/Dhaka, Asia/Dili, Asia/Dubai, Asia/Dushanbe, Asia/Famagusta, Asia/Gaza, Asia/Hebron, Asia/Hong Kong, Asia/Hovd, Asia/Irkutsk, Asia/Jakarta, Asia/Jayapura, Asia/Jerusalem, Asia/Kabul, Asia/Kamchatka, Asia/Karachi, Asia/Katmandu, Asia/Khandyga, Asia/Krasnoyarsk, Asia/Kuala Lumpur, Asia/Kuching, Asia/Kuwait, Asia/Macau, Asia/Magadan, Asia/Makassar, Asia/Manila, Asia/Muscat, Asia/Nicosia, Asia/Novokuznetsk, Asia/Novosibirsk, Asia/Omsk, Asia/Oral, Asia/Phnom Penh, Asia/Pontianak, Asia/Pyongyang, Asia/Qatar, Asia/Qostanay, Asia/Qyzylorda, Asia/Rangoon, Asia/Riyadh, Asia/Saigon, Asia/Sakhalin, Asia/Samarkand, Asia/Seoul, Asia/Shanghai, Asia/Singapore, Asia/Srednekolymsk, Asia/Taipei, Asia/Tashkent, Asia/Tbilisi, Asia/Tehran, Asia/Thimphu, Asia/Tokyo, Asia/Tomsk, Asia/Ulaanbaatar, Asia/Urumqi, Asia/Ust-Nera, Asia/Vientiane, Asia/Vladivostok, Asia/Yakutsk, Asia/Yekaterinburg, Asia/Yerevan, Atlantic/Azores, Atlantic/Bermuda, Atlantic/Canary, Atlantic/Cape Verde, Atlantic/Faeroe, Atlantic/Madeira, Atlantic/Reykjavik, Atlantic/South Georgia, Atlantic/St Helena, Atlantic/Stanley, Australia/Adelaide, Australia/Brisbane, Australia/Broken Hill, Australia/Darwin, Australia/Eucla, Australia/Hobart, Australia/Lindeman, Australia/Lord Howe, Australia/Melbourne, Australia/Perth, Australia/Sydney, Europe/Amsterdam, Europe/Andorra, Europe/Astrakhan, Europe/Athens, Europe/Belgrade, Europe/Berlin, Europe/Bratislava, Europe/Brussels, Europe/Bucharest, Europe/Budapest, Europe/Busingen, Europe/Chisinau, Europe/Copenhagen, Europe/Dublin, Europe/Gibraltar, Europe/Guernsey, Europe/Helsinki, Europe/Isle of Man, Europe/Istanbul, Europe/Jersey, Europe/Kaliningrad, Europe/Kiev, Europe/Kirov, Europe/Lisbon, Europe/Ljubljana, Europe/London, Europe/Luxembourg, Europe/Madrid, Europe/Malta, Europe/Mariehamn, Europe/Minsk, Europe/Monaco, Europe/Moscow, Europe/Oslo, Europe/Paris, Europe/Podgorica, Europe/Prague, Europe/Riga, Europe/Rome, Europe/Samara, Europe/San Marino, Europe/Sarajevo, Europe/Saratov, Europe/Simferopol, Europe/Skopje, Europe/Sofia, Europe/Stockholm, Europe/Tallinn, Europe/Tirane, Europe/Ulyanovsk, Europe/Vaduz, Europe/Vatican, Europe/Vienna, Europe/Vilnius, Europe/Volgograd, Europe/Warsaw, Europe/Zagreb, Europe/Zurich, Indian/Antananarivo, Indian/Chagos, Indian/Christmas, Indian/Cocos, Indian/Comoro, Indian/Kerguelen, Indian/Mahe, Indian/Maldives, Indian/Mauritius, Indian/Mayotte, Indian/Reunion, Pacific/Apia, Pacific/Auckland, Pacific/Bougainville, Pacific/Chatham, Pacific/Easter, Pacific/Efate, Pacific/Enderbury, Pacific/Fakaofo, Pacific/Fiji, Pacific/Funafuti, Pacific/Galapagos, Pacific/Gambier, Pacific/Guadalcanal, Pacific/Guam, Pacific/Honolulu, Pacific/Kiritimati, Pacific/Kosrae, Pacific/Kwajalein, Pacific/Majuro, Pacific/Marquesas, Pacific/Midway, Pacific/Nauru, Pacific/Niue, Pacific/Norfolk, Pacific/Noumea, Pacific/Pago Pago, Pacific/Palau, Pacific/Pitcairn, Pacific/Ponape, Pacific/Port Moresby, Pacific/Rarotonga, Pacific/Saipan, Pacific/Tahiti, Pacific/Tarawa, Pacific/Tongatapu, Pacific/Truk, Pacific/Wake, Pacific/Wallis | UTC |

### Time zones

Search name: `timezone-converter` · runs on the device · updates as you type

Converts a date and time from one time zone to another and lists the same moment in major cities. A meeting planner then lines up the whole day across your zones and finds the hours when everyone is inside working hours.

1. Enter the date and time and choose the zone it is in.
2. Choose the zone to convert to. The first result is the converted time.
3. To plan a meeting across more places, type them under "More zones for the planner", separated by commas.
4. Read "Best meeting window" in the results, or open Meeting planner for the full day, slot by slot.

- Daylight saving time is applied for the date you choose, using the time zone data on this device.
- An abbreviation is taken as its region, so EST in July gives New York time, which is on daylight time then. Abbreviations shared by several countries can be ambiguous (IST is read as India), so a city name is safer.
- The planner covers the chosen calendar day in the first zone. Working hours are the same local hours in every zone, Monday to Friday unless you count weekends.
- When no hour suits everyone, the planner shows the longest stretch that suits the most zones.

| Option | What it does | Default |
|---|---|---|
| Date and time | Date and time | now |
| In this zone | One of: UTC, Africa/Abidjan, Africa/Accra, Africa/Addis Ababa, Africa/Algiers, Africa/Asmera, Africa/Bamako, Africa/Bangui, Africa/Banjul, Africa/Bissau, Africa/Blantyre, Africa/Brazzaville, Africa/Bujumbura, Africa/Cairo, Africa/Casablanca, Africa/Ceuta, Africa/Conakry, Africa/Dakar, Africa/Dar es Salaam, Africa/Djibouti, Africa/Douala, Africa/El Aaiun, Africa/Freetown, Africa/Gaborone, Africa/Harare, Africa/Johannesburg, Africa/Juba, Africa/Kampala, Africa/Khartoum, Africa/Kigali, Africa/Kinshasa, Africa/Lagos, Africa/Libreville, Africa/Lome, Africa/Luanda, Africa/Lubumbashi, Africa/Lusaka, Africa/Malabo, Africa/Maputo, Africa/Maseru, Africa/Mbabane, Africa/Mogadishu, Africa/Monrovia, Africa/Nairobi, Africa/Ndjamena, Africa/Niamey, Africa/Nouakchott, Africa/Ouagadougou, Africa/Porto-Novo, Africa/Sao Tome, Africa/Tripoli, Africa/Tunis, Africa/Windhoek, America/Adak, America/Anchorage, America/Anguilla, America/Antigua, America/Araguaina, America/Argentina/La Rioja, America/Argentina/Rio Gallegos, America/Argentina/Salta, America/Argentina/San Juan, America/Argentina/San Luis, America/Argentina/Tucuman, America/Argentina/Ushuaia, America/Aruba, America/Asuncion, America/Bahia, America/Bahia Banderas, America/Barbados, America/Belem, America/Belize, America/Blanc-Sablon, America/Boa Vista, America/Bogota, America/Boise, America/Buenos Aires, America/Cambridge Bay, America/Campo Grande, America/Cancun, America/Caracas, America/Catamarca, America/Cayenne, America/Cayman, America/Chicago, America/Chihuahua, America/Ciudad Juarez, America/Coral Harbour, America/Cordoba, America/Costa Rica, America/Coyhaique, America/Creston, America/Cuiaba, America/Curacao, America/Danmarkshavn, America/Dawson, America/Dawson Creek, America/Denver, America/Detroit, America/Dominica, America/Edmonton, America/Eirunepe, America/El Salvador, America/Fort Nelson, America/Fortaleza, America/Glace Bay, America/Godthab, America/Goose Bay, America/Grand Turk, America/Grenada, America/Guadeloupe, America/Guatemala, America/Guayaquil, America/Guyana, America/Halifax, America/Havana, America/Hermosillo, America/Indiana/Knox, America/Indiana/Marengo, America/Indiana/Petersburg, America/Indiana/Tell City, America/Indiana/Vevay, America/Indiana/Vincennes, America/Indiana/Winamac, America/Indianapolis, America/Inuvik, America/Iqaluit, America/Jamaica, America/Jujuy, America/Juneau, America/Kentucky/Monticello, America/Kralendijk, America/La Paz, America/Lima, America/Los Angeles, America/Louisville, America/Lower Princes, America/Maceio, America/Managua, America/Manaus, America/Marigot, America/Martinique, America/Matamoros, America/Mazatlan, America/Mendoza, America/Menominee, America/Merida, America/Metlakatla, America/Mexico City, America/Miquelon, America/Moncton, America/Monterrey, America/Montevideo, America/Montserrat, America/Nassau, America/New York, America/Nome, America/Noronha, America/North Dakota/Beulah, America/North Dakota/Center, America/North Dakota/New Salem, America/Ojinaga, America/Panama, America/Paramaribo, America/Phoenix, America/Port-au-Prince, America/Port of Spain, America/Porto Velho, America/Puerto Rico, America/Punta Arenas, America/Rankin Inlet, America/Recife, America/Regina, America/Resolute, America/Rio Branco, America/Santarem, America/Santiago, America/Santo Domingo, America/Sao Paulo, America/Scoresbysund, America/Sitka, America/St Barthelemy, America/St Johns, America/St Kitts, America/St Lucia, America/St Thomas, America/St Vincent, America/Swift Current, America/Tegucigalpa, America/Thule, America/Tijuana, America/Toronto, America/Tortola, America/Vancouver, America/Whitehorse, America/Winnipeg, America/Yakutat, Antarctica/Casey, Antarctica/Davis, Antarctica/DumontDUrville, Antarctica/Macquarie, Antarctica/Mawson, Antarctica/McMurdo, Antarctica/Palmer, Antarctica/Rothera, Antarctica/Syowa, Antarctica/Troll, Antarctica/Vostok, Arctic/Longyearbyen, Asia/Aden, Asia/Almaty, Asia/Amman, Asia/Anadyr, Asia/Aqtau, Asia/Aqtobe, Asia/Ashgabat, Asia/Atyrau, Asia/Baghdad, Asia/Bahrain, Asia/Baku, Asia/Bangkok, Asia/Barnaul, Asia/Beirut, Asia/Bishkek, Asia/Brunei, Asia/Calcutta, Asia/Chita, Asia/Colombo, Asia/Damascus, Asia/Dhaka, Asia/Dili, Asia/Dubai, Asia/Dushanbe, Asia/Famagusta, Asia/Gaza, Asia/Hebron, Asia/Hong Kong, Asia/Hovd, Asia/Irkutsk, Asia/Jakarta, Asia/Jayapura, Asia/Jerusalem, Asia/Kabul, Asia/Kamchatka, Asia/Karachi, Asia/Katmandu, Asia/Khandyga, Asia/Krasnoyarsk, Asia/Kuala Lumpur, Asia/Kuching, Asia/Kuwait, Asia/Macau, Asia/Magadan, Asia/Makassar, Asia/Manila, Asia/Muscat, Asia/Nicosia, Asia/Novokuznetsk, Asia/Novosibirsk, Asia/Omsk, Asia/Oral, Asia/Phnom Penh, Asia/Pontianak, Asia/Pyongyang, Asia/Qatar, Asia/Qostanay, Asia/Qyzylorda, Asia/Rangoon, Asia/Riyadh, Asia/Saigon, Asia/Sakhalin, Asia/Samarkand, Asia/Seoul, Asia/Shanghai, Asia/Singapore, Asia/Srednekolymsk, Asia/Taipei, Asia/Tashkent, Asia/Tbilisi, Asia/Tehran, Asia/Thimphu, Asia/Tokyo, Asia/Tomsk, Asia/Ulaanbaatar, Asia/Urumqi, Asia/Ust-Nera, Asia/Vientiane, Asia/Vladivostok, Asia/Yakutsk, Asia/Yekaterinburg, Asia/Yerevan, Atlantic/Azores, Atlantic/Bermuda, Atlantic/Canary, Atlantic/Cape Verde, Atlantic/Faeroe, Atlantic/Madeira, Atlantic/Reykjavik, Atlantic/South Georgia, Atlantic/St Helena, Atlantic/Stanley, Australia/Adelaide, Australia/Brisbane, Australia/Broken Hill, Australia/Darwin, Australia/Eucla, Australia/Hobart, Australia/Lindeman, Australia/Lord Howe, Australia/Melbourne, Australia/Perth, Australia/Sydney, Europe/Amsterdam, Europe/Andorra, Europe/Astrakhan, Europe/Athens, Europe/Belgrade, Europe/Berlin, Europe/Bratislava, Europe/Brussels, Europe/Bucharest, Europe/Budapest, Europe/Busingen, Europe/Chisinau, Europe/Copenhagen, Europe/Dublin, Europe/Gibraltar, Europe/Guernsey, Europe/Helsinki, Europe/Isle of Man, Europe/Istanbul, Europe/Jersey, Europe/Kaliningrad, Europe/Kiev, Europe/Kirov, Europe/Lisbon, Europe/Ljubljana, Europe/London, Europe/Luxembourg, Europe/Madrid, Europe/Malta, Europe/Mariehamn, Europe/Minsk, Europe/Monaco, Europe/Moscow, Europe/Oslo, Europe/Paris, Europe/Podgorica, Europe/Prague, Europe/Riga, Europe/Rome, Europe/Samara, Europe/San Marino, Europe/Sarajevo, Europe/Saratov, Europe/Simferopol, Europe/Skopje, Europe/Sofia, Europe/Stockholm, Europe/Tallinn, Europe/Tirane, Europe/Ulyanovsk, Europe/Vaduz, Europe/Vatican, Europe/Vienna, Europe/Vilnius, Europe/Volgograd, Europe/Warsaw, Europe/Zagreb, Europe/Zurich, Indian/Antananarivo, Indian/Chagos, Indian/Christmas, Indian/Cocos, Indian/Comoro, Indian/Kerguelen, Indian/Mahe, Indian/Maldives, Indian/Mauritius, Indian/Mayotte, Indian/Reunion, Pacific/Apia, Pacific/Auckland, Pacific/Bougainville, Pacific/Chatham, Pacific/Easter, Pacific/Efate, Pacific/Enderbury, Pacific/Fakaofo, Pacific/Fiji, Pacific/Funafuti, Pacific/Galapagos, Pacific/Gambier, Pacific/Guadalcanal, Pacific/Guam, Pacific/Honolulu, Pacific/Kiritimati, Pacific/Kosrae, Pacific/Kwajalein, Pacific/Majuro, Pacific/Marquesas, Pacific/Midway, Pacific/Nauru, Pacific/Niue, Pacific/Norfolk, Pacific/Noumea, Pacific/Pago Pago, Pacific/Palau, Pacific/Pitcairn, Pacific/Ponape, Pacific/Port Moresby, Pacific/Rarotonga, Pacific/Saipan, Pacific/Tahiti, Pacific/Tarawa, Pacific/Tongatapu, Pacific/Truk, Pacific/Wake, Pacific/Wallis | UTC |
| Convert to | Zones are listed by their IANA name, a region and a city such as Europe/Paris. Pick the city nearest to the place you mean. One of: UTC, Africa/Abidjan, Africa/Accra, Africa/Addis Ababa, Africa/Algiers, Africa/Asmera, Africa/Bamako, Africa/Bangui, Africa/Banjul, Africa/Bissau, Africa/Blantyre, Africa/Brazzaville, Africa/Bujumbura, Africa/Cairo, Africa/Casablanca, Africa/Ceuta, Africa/Conakry, Africa/Dakar, Africa/Dar es Salaam, Africa/Djibouti, Africa/Douala, Africa/El Aaiun, Africa/Freetown, Africa/Gaborone, Africa/Harare, Africa/Johannesburg, Africa/Juba, Africa/Kampala, Africa/Khartoum, Africa/Kigali, Africa/Kinshasa, Africa/Lagos, Africa/Libreville, Africa/Lome, Africa/Luanda, Africa/Lubumbashi, Africa/Lusaka, Africa/Malabo, Africa/Maputo, Africa/Maseru, Africa/Mbabane, Africa/Mogadishu, Africa/Monrovia, Africa/Nairobi, Africa/Ndjamena, Africa/Niamey, Africa/Nouakchott, Africa/Ouagadougou, Africa/Porto-Novo, Africa/Sao Tome, Africa/Tripoli, Africa/Tunis, Africa/Windhoek, America/Adak, America/Anchorage, America/Anguilla, America/Antigua, America/Araguaina, America/Argentina/La Rioja, America/Argentina/Rio Gallegos, America/Argentina/Salta, America/Argentina/San Juan, America/Argentina/San Luis, America/Argentina/Tucuman, America/Argentina/Ushuaia, America/Aruba, America/Asuncion, America/Bahia, America/Bahia Banderas, America/Barbados, America/Belem, America/Belize, America/Blanc-Sablon, America/Boa Vista, America/Bogota, America/Boise, America/Buenos Aires, America/Cambridge Bay, America/Campo Grande, America/Cancun, America/Caracas, America/Catamarca, America/Cayenne, America/Cayman, America/Chicago, America/Chihuahua, America/Ciudad Juarez, America/Coral Harbour, America/Cordoba, America/Costa Rica, America/Coyhaique, America/Creston, America/Cuiaba, America/Curacao, America/Danmarkshavn, America/Dawson, America/Dawson Creek, America/Denver, America/Detroit, America/Dominica, America/Edmonton, America/Eirunepe, America/El Salvador, America/Fort Nelson, America/Fortaleza, America/Glace Bay, America/Godthab, America/Goose Bay, America/Grand Turk, America/Grenada, America/Guadeloupe, America/Guatemala, America/Guayaquil, America/Guyana, America/Halifax, America/Havana, America/Hermosillo, America/Indiana/Knox, America/Indiana/Marengo, America/Indiana/Petersburg, America/Indiana/Tell City, America/Indiana/Vevay, America/Indiana/Vincennes, America/Indiana/Winamac, America/Indianapolis, America/Inuvik, America/Iqaluit, America/Jamaica, America/Jujuy, America/Juneau, America/Kentucky/Monticello, America/Kralendijk, America/La Paz, America/Lima, America/Los Angeles, America/Louisville, America/Lower Princes, America/Maceio, America/Managua, America/Manaus, America/Marigot, America/Martinique, America/Matamoros, America/Mazatlan, America/Mendoza, America/Menominee, America/Merida, America/Metlakatla, America/Mexico City, America/Miquelon, America/Moncton, America/Monterrey, America/Montevideo, America/Montserrat, America/Nassau, America/New York, America/Nome, America/Noronha, America/North Dakota/Beulah, America/North Dakota/Center, America/North Dakota/New Salem, America/Ojinaga, America/Panama, America/Paramaribo, America/Phoenix, America/Port-au-Prince, America/Port of Spain, America/Porto Velho, America/Puerto Rico, America/Punta Arenas, America/Rankin Inlet, America/Recife, America/Regina, America/Resolute, America/Rio Branco, America/Santarem, America/Santiago, America/Santo Domingo, America/Sao Paulo, America/Scoresbysund, America/Sitka, America/St Barthelemy, America/St Johns, America/St Kitts, America/St Lucia, America/St Thomas, America/St Vincent, America/Swift Current, America/Tegucigalpa, America/Thule, America/Tijuana, America/Toronto, America/Tortola, America/Vancouver, America/Whitehorse, America/Winnipeg, America/Yakutat, Antarctica/Casey, Antarctica/Davis, Antarctica/DumontDUrville, Antarctica/Macquarie, Antarctica/Mawson, Antarctica/McMurdo, Antarctica/Palmer, Antarctica/Rothera, Antarctica/Syowa, Antarctica/Troll, Antarctica/Vostok, Arctic/Longyearbyen, Asia/Aden, Asia/Almaty, Asia/Amman, Asia/Anadyr, Asia/Aqtau, Asia/Aqtobe, Asia/Ashgabat, Asia/Atyrau, Asia/Baghdad, Asia/Bahrain, Asia/Baku, Asia/Bangkok, Asia/Barnaul, Asia/Beirut, Asia/Bishkek, Asia/Brunei, Asia/Calcutta, Asia/Chita, Asia/Colombo, Asia/Damascus, Asia/Dhaka, Asia/Dili, Asia/Dubai, Asia/Dushanbe, Asia/Famagusta, Asia/Gaza, Asia/Hebron, Asia/Hong Kong, Asia/Hovd, Asia/Irkutsk, Asia/Jakarta, Asia/Jayapura, Asia/Jerusalem, Asia/Kabul, Asia/Kamchatka, Asia/Karachi, Asia/Katmandu, Asia/Khandyga, Asia/Krasnoyarsk, Asia/Kuala Lumpur, Asia/Kuching, Asia/Kuwait, Asia/Macau, Asia/Magadan, Asia/Makassar, Asia/Manila, Asia/Muscat, Asia/Nicosia, Asia/Novokuznetsk, Asia/Novosibirsk, Asia/Omsk, Asia/Oral, Asia/Phnom Penh, Asia/Pontianak, Asia/Pyongyang, Asia/Qatar, Asia/Qostanay, Asia/Qyzylorda, Asia/Rangoon, Asia/Riyadh, Asia/Saigon, Asia/Sakhalin, Asia/Samarkand, Asia/Seoul, Asia/Shanghai, Asia/Singapore, Asia/Srednekolymsk, Asia/Taipei, Asia/Tashkent, Asia/Tbilisi, Asia/Tehran, Asia/Thimphu, Asia/Tokyo, Asia/Tomsk, Asia/Ulaanbaatar, Asia/Urumqi, Asia/Ust-Nera, Asia/Vientiane, Asia/Vladivostok, Asia/Yakutsk, Asia/Yekaterinburg, Asia/Yerevan, Atlantic/Azores, Atlantic/Bermuda, Atlantic/Canary, Atlantic/Cape Verde, Atlantic/Faeroe, Atlantic/Madeira, Atlantic/Reykjavik, Atlantic/South Georgia, Atlantic/St Helena, Atlantic/Stanley, Australia/Adelaide, Australia/Brisbane, Australia/Broken Hill, Australia/Darwin, Australia/Eucla, Australia/Hobart, Australia/Lindeman, Australia/Lord Howe, Australia/Melbourne, Australia/Perth, Australia/Sydney, Europe/Amsterdam, Europe/Andorra, Europe/Astrakhan, Europe/Athens, Europe/Belgrade, Europe/Berlin, Europe/Bratislava, Europe/Brussels, Europe/Bucharest, Europe/Budapest, Europe/Busingen, Europe/Chisinau, Europe/Copenhagen, Europe/Dublin, Europe/Gibraltar, Europe/Guernsey, Europe/Helsinki, Europe/Isle of Man, Europe/Istanbul, Europe/Jersey, Europe/Kaliningrad, Europe/Kiev, Europe/Kirov, Europe/Lisbon, Europe/Ljubljana, Europe/London, Europe/Luxembourg, Europe/Madrid, Europe/Malta, Europe/Mariehamn, Europe/Minsk, Europe/Monaco, Europe/Moscow, Europe/Oslo, Europe/Paris, Europe/Podgorica, Europe/Prague, Europe/Riga, Europe/Rome, Europe/Samara, Europe/San Marino, Europe/Sarajevo, Europe/Saratov, Europe/Simferopol, Europe/Skopje, Europe/Sofia, Europe/Stockholm, Europe/Tallinn, Europe/Tirane, Europe/Ulyanovsk, Europe/Vaduz, Europe/Vatican, Europe/Vienna, Europe/Vilnius, Europe/Volgograd, Europe/Warsaw, Europe/Zagreb, Europe/Zurich, Indian/Antananarivo, Indian/Chagos, Indian/Christmas, Indian/Cocos, Indian/Comoro, Indian/Kerguelen, Indian/Mahe, Indian/Maldives, Indian/Mauritius, Indian/Mayotte, Indian/Reunion, Pacific/Apia, Pacific/Auckland, Pacific/Bougainville, Pacific/Chatham, Pacific/Easter, Pacific/Efate, Pacific/Enderbury, Pacific/Fakaofo, Pacific/Fiji, Pacific/Funafuti, Pacific/Galapagos, Pacific/Gambier, Pacific/Guadalcanal, Pacific/Guam, Pacific/Honolulu, Pacific/Kiritimati, Pacific/Kosrae, Pacific/Kwajalein, Pacific/Majuro, Pacific/Marquesas, Pacific/Midway, Pacific/Nauru, Pacific/Niue, Pacific/Norfolk, Pacific/Noumea, Pacific/Pago Pago, Pacific/Palau, Pacific/Pitcairn, Pacific/Ponape, Pacific/Port Moresby, Pacific/Rarotonga, Pacific/Saipan, Pacific/Tahiti, Pacific/Tarawa, Pacific/Tongatapu, Pacific/Truk, Pacific/Wake, Pacific/Wallis | America/New York |
| More zones for the planner (optional) | Cities, abbreviations or IANA names, separated by commas. Text. Accepts {{variables}}. |  |
| Working day starts | On the 24-hour clock, in each zone's own local time. 9.5 means 09:30. Number, from 0 to 23.5 (h) | 9 h |
| Working day ends | Number, from 0.5 to 24 (h) | 18 h |
| Planner step | The length of each row in the Meeting planner table. One of: 1 hour, 30 minutes, 15 minutes | 1 hour |
| Count weekends as working days | On or off | Off |
| 12-hour clock in the planner | In the planner table, "(off)" marks a time outside working hours and "(+1d)" a time on the next day. On or off | Off |

## Everyday Money

Tips, bill splitting, discounts, VAT, GST and sales tax for many countries, pay rates with take-home pay (flat rate or Indian income tax regimes) and running costs. Amounts in international or Indian grouping.

### Tip

Search name: `tip-calculator` · runs on the device · updates as you type

Works out the tip and the total for a bill, and what each person pays when it is shared. Tip = bill × tip percentage; each person pays (bill + tip) ÷ people.

Example:

```
in:  Bill 80, tip 15 %, 2 people
out: Total 92.00
Tip 12.00
Each person pays 46.00
```

- With "Round each share up" on, each share is rounded up to a whole number and the extra is added to the tip.
- The tip is worked out on the bill as entered. If the bill includes tax and you tip on the amount before tax, enter that amount instead.

| Option | What it does | Default |
|---|---|---|
| Bill | Number, from 0 | 80 |
| Tip | Slider from 0 to 40 % | 15 % |
| People | Number, from 1 | 2 |
| Round each share up | Rounds the amount per person up to a whole number. On or off | Off |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Split bill

Search name: `split-bill` · runs on the device · updates as you type

Divides a bill between people, either evenly or by shares, after adding tax and tip. Total = bill + bill × tax % + bill × tip %. Use shares when some people owe more, for example a couple paying two parts.

1. Enter the bill, and the tax and tip percentages if they are not already in it.
2. For an even split, enter the number of people.
3. For an uneven split, list names one per line and add a colon and a number for anyone who pays more or less than one share.

Example:

```
in:  Bill 120, tip 10 %, names and shares:
Asha: 2
Ben
Chloe
out: Total 132.00
Asha 66.00
Ben 33.00
Chloe 33.00
```

- Tax and tip are both percentages of the bill as entered. The tip is not charged on the tax.
- Amounts are rounded to two decimals in a way that always adds up to the total, so one person may pay a cent more than another.
- Once names are entered, the People option is hidden and the names decide how many are sharing. An even split takes up to 500 people.

| Option | What it does | Default |
|---|---|---|
| Bill before tip | Number, from 0 | 126.5 |
| Tax added on top | Leave at 0 when the bill already includes tax. Number, from 0 (%) | 0 % |
| Tip | Number, from 0 (%) | 10 % |
| People | Number, from 1 | 4 |
| Names and shares (optional) | One person per line. A number after a colon is that person’s share; without it the share is 1. Text. Accepts {{variables}}. |  |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Discount

Search name: `discount-calculator` · runs on the device · updates as you type

Works out the price after a discount, what you save, and the amount to pay once tax is added. Sale price = price × (1 − discount) × (1 − second discount); tax is then added on the sale price.

Example:

```
in:  Original price 120, discount 25 %
out: You pay 90.00
You save 30.00
```

- Two discounts do not add up. The second is taken off the already reduced price, so 20 % then 10 % is 28 % in total, shown as Combined discount.
- Leave Tax at 0 when the price already includes tax.

| Option | What it does | Default |
|---|---|---|
| Original price | Number, from 0 | 120 |
| Discount | Number, from 0 to 100 (%) | 25 % |
| Second discount | Applied to the already reduced price. Number, from 0 to 100 (%) | 0 % |
| Tax added at checkout | Number, from 0 (%) | 0 % |
| Quantity | Number, from 1 | 1 |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### VAT / GST / Sales tax

Search name: `vat-calculator` · runs on the device · updates as you type

Adds VAT, GST or sales tax to a price, takes it out of a price that includes it, or works back from the tax amount. The rates of India, the EU-27, the UK, Switzerland, Norway, Canada (GST, HST and provincial tax), the US states, Australia, New Zealand, Singapore and 14 more countries are built in, each with its source and the date it was checked. Adding: tax = amount × rate. Removing (reverse): price before tax = amount ÷ (1 + rate).

1. Pick the region. It starts on the one you used last, or the one in your browser's language settings, and is remembered for next time.
2. Pick the rate (or the state or province). Choose "Another rate" to type any rate.
3. Set "The amount is" to Before tax to add tax, With tax to take it out (reverse calculation), or The tax to find both prices from a tax amount.
4. For India, choose whether the supply is within one state (CGST + SGST) or between states (IGST).

Example:

```
in:  India, 18%, amount 1180 with tax, within the state
out: Price before tax 1,000.00
Tax included 180.00
CGST (9%) 90.00
SGST (9%) 90.00
```

- Taking 20% off a price that includes 20% tax gives the wrong answer (96, not 100). That is why removing tax divides by 1.2 instead.
- US: only the state rate is built in. Counties and cities add their own sales tax, so local rates vary: choose "Enter the full rate" and type the rate for the address.
- Canada: provincial sales tax (PST, RST, QST) is worked out on the price before GST, and the combined rate is shown split into its parts.
- Brazil is simplified: its taxes stack and vary by state and product, so pick one tax at a time.
- The rate for a product depends on how it is classified (HSN code in India, commodity code in the EU). The built-in list is the headline rates only.

| Option | What it does | Default |
|---|---|---|
| Amount | Number, from 0 | 100 |
| The amount is | One of: Before tax (add tax), With tax (take tax out), The tax (find the prices) | Before tax (add tax) |
| Region | Starts on the region you picked last time, or the one in your browser's language settings. Your choice is remembered for the other regional calculators. One of: Automatic (last used, or from your language settings), India, United States, United Kingdom, Germany, France, Canada, Australia, Austria, Belgium, Brazil, Bulgaria, Croatia, Cyprus, Czechia, Denmark, Estonia, Finland, Greece, Hungary, Indonesia, Ireland, Italy, Japan, Latvia, Lithuania, Luxembourg, Malaysia, Malta, Mexico, Netherlands, New Zealand, Norway, Philippines, Poland, Portugal, Romania, Saudi Arabia, Singapore, Slovakia, Slovenia, South Africa, South Korea, Spain, Sweden, Switzerland, Thailand, United Arab Emirates, Vietnam | Automatic (last used, or from your language settings) |
| GST rate | One of: 18% Standard, 5% Merit, 40% Special (luxury and sin goods), 3% Gold, silver and jewellery, 0.25% Rough precious stones, 0% Nil, Another rate (enter it) | 18% Standard |
| VAT rate | One of: 20% Standard, 5% Reduced, 0% Zero, Another rate (enter it) | 20% Standard |
| Mehrwertsteuer (VAT) rate | One of: 19% Standard, 7% Reduced, Another rate (enter it) | 19% Standard |
| TVA (VAT) rate | One of: 20% Standard, 5.5% Reduced, 10% Reduced, 2.1% Super-reduced, Another rate (enter it) | 20% Standard |
| GST rate | One of: 10% Standard, 0% GST-free, Another rate (enter it) | 10% Standard |
| USt (VAT) rate | One of: 20% Standard, 10% Reduced, 13% Reduced, Another rate (enter it) | 20% Standard |
| TVA / BTW (VAT) rate | One of: 21% Standard, 6% Reduced, 12% Reduced, Another rate (enter it) | 21% Standard |
| Indirect taxes (simplified) rate | One of: 18% ICMS, a typical state rate, 9.25% PIS + COFINS, non-cumulative, 3.65% PIS + COFINS, cumulative, 5% ISS, a typical municipal rate, Another rate (enter it) | 18% ICMS, a typical state rate |
| ДДС (VAT) rate | One of: 20% Standard, 9% Reduced, Another rate (enter it) | 20% Standard |
| PDV (VAT) rate | One of: 25% Standard, 5% Reduced, 13% Reduced, Another rate (enter it) | 25% Standard |
| ΦΠΑ (VAT) rate | One of: 19% Standard, 5% Reduced, 9% Reduced, 3% Super-reduced, Another rate (enter it) | 19% Standard |
| DPH (VAT) rate | One of: 21% Standard, 12% Reduced, 0% Zero, Another rate (enter it) | 21% Standard |
| Moms (VAT) rate | One of: 25% Standard, 0% Zero, Another rate (enter it) | 25% Standard |
| Käibemaks (VAT) rate | One of: 24% Standard, 9% Reduced, Another rate (enter it) | 24% Standard |
| ALV (VAT) rate | One of: 25.5% Standard, 10% Reduced, 13.5% Reduced, Another rate (enter it) | 25.5% Standard |
| ΦΠΑ (VAT) rate | One of: 24% Standard, 6% Reduced, 13% Reduced, 17% Reduced, 4% Super-reduced, Another rate (enter it) | 24% Standard |
| ÁFA (VAT) rate | One of: 27% Standard, 5% Reduced, 18% Reduced, Another rate (enter it) | 27% Standard |
| PPN (VAT) rate | One of: 11% Effective rate on most goods and services (12% × 11/12), 12% Luxury goods, Another rate (enter it) | 11% Effective rate on most goods and services (12% × 11/12) |
| VAT rate | One of: 23% Standard, 9% Reduced, 13.5% Reduced, Another rate (enter it) | 23% Standard |
| IVA (VAT) rate | One of: 22% Standard, 5% Reduced, 10% Reduced, 4% Super-reduced, Another rate (enter it) | 22% Standard |
| Consumption tax rate | One of: 10% Standard, 8% Reduced (food, newspapers), Another rate (enter it) | 10% Standard |
| PVN (VAT) rate | One of: 21% Standard, 5% Reduced, 12% Reduced, Another rate (enter it) | 21% Standard |
| PVM (VAT) rate | One of: 21% Standard, 5% Reduced, 12% Reduced, Another rate (enter it) | 21% Standard |
| TVA (VAT) rate | One of: 17% Standard, 8% Reduced, 3% Super-reduced, 14% Parking, Another rate (enter it) | 17% Standard |
| SST rate | One of: 10% Sales tax, standard, 5% Sales tax, reduced, 8% Service tax, 6% Service tax, reduced (food and beverage, telecoms, parking, logistics), Another rate (enter it) | 10% Sales tax, standard |
| VAT rate | One of: 18% Standard, 5% Reduced, 7% Reduced, 12% Parking, Another rate (enter it) | 18% Standard |
| IVA (VAT) rate | One of: 16% General, 8% Northern and southern border region, 0% Zero, Another rate (enter it) | 16% General |
| BTW (VAT) rate | One of: 21% Standard, 9% Reduced, Another rate (enter it) | 21% Standard |
| GST rate | One of: 15% Standard, 0% Zero-rated, Another rate (enter it) | 15% Standard |
| MVA (VAT) rate | One of: 25% General, 15% Food, 12% Low, 0% Zero, Another rate (enter it) | 25% General |
| VAT rate | One of: 12% Standard, 0% Zero, Another rate (enter it) | 12% Standard |
| VAT (podatek VAT) rate | One of: 23% Standard, 5% Reduced, 8% Reduced, Another rate (enter it) | 23% Standard |
| IVA (VAT) rate | One of: 23% Standard, 6% Reduced, 13% Reduced, Another rate (enter it) | 23% Standard |
| TVA (VAT) rate | One of: 21% Standard, 11% Reduced, Another rate (enter it) | 21% Standard |
| VAT rate | One of: 15% Standard, 0% Zero, Another rate (enter it) | 15% Standard |
| GST rate | One of: 9% Standard, 0% Zero-rated, Another rate (enter it) | 9% Standard |
| DPH (VAT) rate | One of: 23% Standard, 5% Reduced, 19% Reduced, Another rate (enter it) | 23% Standard |
| DDV (VAT) rate | One of: 22% Standard, 5% Reduced, 9.5% Reduced, Another rate (enter it) | 22% Standard |
| VAT rate | One of: 15% Standard, 0% Zero, Another rate (enter it) | 15% Standard |
| VAT rate | One of: 10% Standard, 0% Zero, Another rate (enter it) | 10% Standard |
| IVA (VAT) rate | One of: 21% Standard, 10% Reduced, 4% Super-reduced, Another rate (enter it) | 21% Standard |
| Moms (VAT) rate | One of: 25% Standard, 6% Reduced, 12% Reduced, Another rate (enter it) | 25% Standard |
| MWST / TVA (VAT) rate | One of: 8.1% Normal, 3.8% Accommodation, 2.6% Reduced, Another rate (enter it) | 8.1% Normal |
| VAT rate | One of: 7% Standard (reduced from 10% until 30 September 2027), 0% Zero, Another rate (enter it) | 7% Standard (reduced from 10% until 30 September 2027) |
| VAT rate | One of: 5% Standard, 0% Zero, Another rate (enter it) | 5% Standard |
| VAT rate | One of: 10% Standard, 8% Temporary reduced rate (until 31 December 2026), 5% Reduced, 0% Zero, Another rate (enter it) | 10% Standard |
| State | One of: Alabama: 4%, Alaska: 0%, Arizona: 5.6%, Arkansas: 6.5%, California: 7.25%, Colorado: 2.9%, Connecticut: 6.35%, Delaware: 0%, District of Columbia: 6%, Florida: 6%, Georgia: 4%, Hawaii: 4%, Idaho: 6%, Illinois: 6.25%, Indiana: 7%, Iowa: 6%, Kansas: 6.5%, Kentucky: 6%, Louisiana: 5%, Maine: 5.5%, Maryland: 6%, Massachusetts: 6.25%, Michigan: 6%, Minnesota: 6.875%, Mississippi: 7%, Missouri: 4.225%, Montana: 0%, Nebraska: 5.5%, Nevada: 6.85%, New Hampshire: 0%, New Jersey: 6.625%, New Mexico: 4.875%, New York: 4%, North Carolina: 4.75%, North Dakota: 5%, Ohio: 5.75%, Oklahoma: 4.5%, Oregon: 0%, Pennsylvania: 6%, Rhode Island: 7%, South Carolina: 6%, South Dakota: 4.2%, Tennessee: 7%, Texas: 6.25%, Utah: 6.1%, Vermont: 6%, Virginia: 5.3%, Washington: 6.5%, West Virginia: 6%, Wisconsin: 5%, Wyoming: 4%, Enter the full rate, with local tax | California: 7.25% |
| Province or territory | One of: Alberta: 5% GST, British Columbia: 12% GST + PST, Manitoba: 12% GST + RST, New Brunswick: 15% HST, Newfoundland and Labrador: 15% HST, Northwest Territories: 5% GST, Nova Scotia: 14% HST, Nunavut: 5% GST, Ontario: 13% HST, Prince Edward Island: 15% HST, Quebec: 14.975% GST + QST, Saskatchewan: 11% GST + PST, Yukon: 5% GST, Another rate (enter it) | Ontario: 13% HST |
| Tax rate | Number, from 0 (%) | 20 % |
| Supply | Within one state, GST is split into CGST and SGST. Between states, and on imports, it is IGST. One of: Within the state (CGST + SGST), Between states (IGST), Within a union territory (CGST + UTGST) | Within the state (CGST + SGST) |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Invoice tax (several lines)

Search name: `tax-invoice-calculator` · runs on the device · updates as you type

Works out the tax on an invoice with several lines, each with its own rate, and the summary by rate that a tax invoice needs. For India it splits each line into CGST and SGST, or IGST, as on a GST invoice.

1. Write one line per item: description, quantity, unit price, tax rate, and optionally a discount in percent. Separate with commas, or paste from a spreadsheet (tabs).
2. Leave the rate out to use the rate chosen in the options.
3. Turn on "Prices include tax" when the unit prices already include tax.

Example:

```
in:  Laptop, 1, 50000, 18
Books, 10, 250, 0
Gold coin, 1, 10000, 3
(India, within the state)
out: Taxable value 62,500.00
GST 9,300.00
Invoice total 71,800.00
```

- Tax is worked out on each line and rounded to two decimals per line, which is how most invoicing software does it. Totals add up the rounded lines.
- Amounts are in one currency. The rate-wise summary is the table an Indian GST invoice and a VAT invoice show at the bottom.

Input:

- Lines: description, quantity, unit price, rate %, discount %: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Prices include tax | On or off | Off |
| Region | Starts on the region you picked last time, or the one in your browser's language settings. Your choice is remembered for the other regional calculators. One of: Automatic (last used, or from your language settings), India, United States, United Kingdom, Germany, France, Canada, Australia, Austria, Belgium, Brazil, Bulgaria, Croatia, Cyprus, Czechia, Denmark, Estonia, Finland, Greece, Hungary, Indonesia, Ireland, Italy, Japan, Latvia, Lithuania, Luxembourg, Malaysia, Malta, Mexico, Netherlands, New Zealand, Norway, Philippines, Poland, Portugal, Romania, Saudi Arabia, Singapore, Slovakia, Slovenia, South Africa, South Korea, Spain, Sweden, Switzerland, Thailand, United Arab Emirates, Vietnam | Automatic (last used, or from your language settings) |
| GST rate | One of: 18% Standard, 5% Merit, 40% Special (luxury and sin goods), 3% Gold, silver and jewellery, 0.25% Rough precious stones, 0% Nil, Another rate (enter it) | 18% Standard |
| VAT rate | One of: 20% Standard, 5% Reduced, 0% Zero, Another rate (enter it) | 20% Standard |
| Mehrwertsteuer (VAT) rate | One of: 19% Standard, 7% Reduced, Another rate (enter it) | 19% Standard |
| TVA (VAT) rate | One of: 20% Standard, 5.5% Reduced, 10% Reduced, 2.1% Super-reduced, Another rate (enter it) | 20% Standard |
| GST rate | One of: 10% Standard, 0% GST-free, Another rate (enter it) | 10% Standard |
| USt (VAT) rate | One of: 20% Standard, 10% Reduced, 13% Reduced, Another rate (enter it) | 20% Standard |
| TVA / BTW (VAT) rate | One of: 21% Standard, 6% Reduced, 12% Reduced, Another rate (enter it) | 21% Standard |
| Indirect taxes (simplified) rate | One of: 18% ICMS, a typical state rate, 9.25% PIS + COFINS, non-cumulative, 3.65% PIS + COFINS, cumulative, 5% ISS, a typical municipal rate, Another rate (enter it) | 18% ICMS, a typical state rate |
| ДДС (VAT) rate | One of: 20% Standard, 9% Reduced, Another rate (enter it) | 20% Standard |
| PDV (VAT) rate | One of: 25% Standard, 5% Reduced, 13% Reduced, Another rate (enter it) | 25% Standard |
| ΦΠΑ (VAT) rate | One of: 19% Standard, 5% Reduced, 9% Reduced, 3% Super-reduced, Another rate (enter it) | 19% Standard |
| DPH (VAT) rate | One of: 21% Standard, 12% Reduced, 0% Zero, Another rate (enter it) | 21% Standard |
| Moms (VAT) rate | One of: 25% Standard, 0% Zero, Another rate (enter it) | 25% Standard |
| Käibemaks (VAT) rate | One of: 24% Standard, 9% Reduced, Another rate (enter it) | 24% Standard |
| ALV (VAT) rate | One of: 25.5% Standard, 10% Reduced, 13.5% Reduced, Another rate (enter it) | 25.5% Standard |
| ΦΠΑ (VAT) rate | One of: 24% Standard, 6% Reduced, 13% Reduced, 17% Reduced, 4% Super-reduced, Another rate (enter it) | 24% Standard |
| ÁFA (VAT) rate | One of: 27% Standard, 5% Reduced, 18% Reduced, Another rate (enter it) | 27% Standard |
| PPN (VAT) rate | One of: 11% Effective rate on most goods and services (12% × 11/12), 12% Luxury goods, Another rate (enter it) | 11% Effective rate on most goods and services (12% × 11/12) |
| VAT rate | One of: 23% Standard, 9% Reduced, 13.5% Reduced, Another rate (enter it) | 23% Standard |
| IVA (VAT) rate | One of: 22% Standard, 5% Reduced, 10% Reduced, 4% Super-reduced, Another rate (enter it) | 22% Standard |
| Consumption tax rate | One of: 10% Standard, 8% Reduced (food, newspapers), Another rate (enter it) | 10% Standard |
| PVN (VAT) rate | One of: 21% Standard, 5% Reduced, 12% Reduced, Another rate (enter it) | 21% Standard |
| PVM (VAT) rate | One of: 21% Standard, 5% Reduced, 12% Reduced, Another rate (enter it) | 21% Standard |
| TVA (VAT) rate | One of: 17% Standard, 8% Reduced, 3% Super-reduced, 14% Parking, Another rate (enter it) | 17% Standard |
| SST rate | One of: 10% Sales tax, standard, 5% Sales tax, reduced, 8% Service tax, 6% Service tax, reduced (food and beverage, telecoms, parking, logistics), Another rate (enter it) | 10% Sales tax, standard |
| VAT rate | One of: 18% Standard, 5% Reduced, 7% Reduced, 12% Parking, Another rate (enter it) | 18% Standard |
| IVA (VAT) rate | One of: 16% General, 8% Northern and southern border region, 0% Zero, Another rate (enter it) | 16% General |
| BTW (VAT) rate | One of: 21% Standard, 9% Reduced, Another rate (enter it) | 21% Standard |
| GST rate | One of: 15% Standard, 0% Zero-rated, Another rate (enter it) | 15% Standard |
| MVA (VAT) rate | One of: 25% General, 15% Food, 12% Low, 0% Zero, Another rate (enter it) | 25% General |
| VAT rate | One of: 12% Standard, 0% Zero, Another rate (enter it) | 12% Standard |
| VAT (podatek VAT) rate | One of: 23% Standard, 5% Reduced, 8% Reduced, Another rate (enter it) | 23% Standard |
| IVA (VAT) rate | One of: 23% Standard, 6% Reduced, 13% Reduced, Another rate (enter it) | 23% Standard |
| TVA (VAT) rate | One of: 21% Standard, 11% Reduced, Another rate (enter it) | 21% Standard |
| VAT rate | One of: 15% Standard, 0% Zero, Another rate (enter it) | 15% Standard |
| GST rate | One of: 9% Standard, 0% Zero-rated, Another rate (enter it) | 9% Standard |
| DPH (VAT) rate | One of: 23% Standard, 5% Reduced, 19% Reduced, Another rate (enter it) | 23% Standard |
| DDV (VAT) rate | One of: 22% Standard, 5% Reduced, 9.5% Reduced, Another rate (enter it) | 22% Standard |
| VAT rate | One of: 15% Standard, 0% Zero, Another rate (enter it) | 15% Standard |
| VAT rate | One of: 10% Standard, 0% Zero, Another rate (enter it) | 10% Standard |
| IVA (VAT) rate | One of: 21% Standard, 10% Reduced, 4% Super-reduced, Another rate (enter it) | 21% Standard |
| Moms (VAT) rate | One of: 25% Standard, 6% Reduced, 12% Reduced, Another rate (enter it) | 25% Standard |
| MWST / TVA (VAT) rate | One of: 8.1% Normal, 3.8% Accommodation, 2.6% Reduced, Another rate (enter it) | 8.1% Normal |
| VAT rate | One of: 7% Standard (reduced from 10% until 30 September 2027), 0% Zero, Another rate (enter it) | 7% Standard (reduced from 10% until 30 September 2027) |
| VAT rate | One of: 5% Standard, 0% Zero, Another rate (enter it) | 5% Standard |
| VAT rate | One of: 10% Standard, 8% Temporary reduced rate (until 31 December 2026), 5% Reduced, 0% Zero, Another rate (enter it) | 10% Standard |
| State | One of: Alabama: 4%, Alaska: 0%, Arizona: 5.6%, Arkansas: 6.5%, California: 7.25%, Colorado: 2.9%, Connecticut: 6.35%, Delaware: 0%, District of Columbia: 6%, Florida: 6%, Georgia: 4%, Hawaii: 4%, Idaho: 6%, Illinois: 6.25%, Indiana: 7%, Iowa: 6%, Kansas: 6.5%, Kentucky: 6%, Louisiana: 5%, Maine: 5.5%, Maryland: 6%, Massachusetts: 6.25%, Michigan: 6%, Minnesota: 6.875%, Mississippi: 7%, Missouri: 4.225%, Montana: 0%, Nebraska: 5.5%, Nevada: 6.85%, New Hampshire: 0%, New Jersey: 6.625%, New Mexico: 4.875%, New York: 4%, North Carolina: 4.75%, North Dakota: 5%, Ohio: 5.75%, Oklahoma: 4.5%, Oregon: 0%, Pennsylvania: 6%, Rhode Island: 7%, South Carolina: 6%, South Dakota: 4.2%, Tennessee: 7%, Texas: 6.25%, Utah: 6.1%, Vermont: 6%, Virginia: 5.3%, Washington: 6.5%, West Virginia: 6%, Wisconsin: 5%, Wyoming: 4%, Enter the full rate, with local tax | California: 7.25% |
| Province or territory | One of: Alberta: 5% GST, British Columbia: 12% GST + PST, Manitoba: 12% GST + RST, New Brunswick: 15% HST, Newfoundland and Labrador: 15% HST, Northwest Territories: 5% GST, Nova Scotia: 14% HST, Nunavut: 5% GST, Ontario: 13% HST, Prince Edward Island: 15% HST, Quebec: 14.975% GST + QST, Saskatchewan: 11% GST + PST, Yukon: 5% GST, Another rate (enter it) | Ontario: 13% HST |
| Tax rate | Number, from 0 (%) | 20 % |
| Supply | Within one state, GST is split into CGST and SGST. Between states, and on imports, it is IGST. One of: Within the state (CGST + SGST), Between states (IGST), Within a union territory (CGST + UTGST) | Within the state (CGST + SGST) |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Unit price

Search name: `unit-price` · runs on the device · updates as you type

Compares two or three packs of the same product and shows which costs least per unit. Unit price = pack price ÷ pack size. Use it in a shop when a bigger pack is not obviously cheaper.

Example:

```
in:  Unit g. Pack A: 3.49 for 500. Pack B: 5.99 for 1000
out: Better value: Pack B
Pack A per 100 g 0.6980
Pack B per 100 g 0.5990
```

Pack B is 14.2 % cheaper per g.

- Every size must be in the same unit. Convert first if one pack is in kilograms and another in grams.
- When the unit price is very small it is shown per 100 units so the figures are easier to read.
- A pack is left out until both its price and a size above zero are filled in.

| Option | What it does | Default |
|---|---|---|
| Unit | Only a label for the results. Enter every pack size in this same unit. Text. Accepts {{variables}}. | g |
| Pack A price | Number, from 0 | 3.49 |
| Pack A size | Number, from 0 | 500 |
| Pack B price | Number, from 0 | 5.99 |
| Pack B size | Number, from 0 | 1000 |
| Pack C price (optional) | Number, from 0 |  |
| Pack C size (optional) | Number, from 0 |  |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Salary

Search name: `salary-calculator` · runs on the device · updates as you type

Converts pay between hourly, daily, weekly, fortnightly, monthly and yearly rates, and estimates take-home pay. Yearly pay is hourly × hours per week × paid weeks, daily × days per week × paid weeks, weekly × paid weeks, or monthly × 12; every other figure is that yearly amount divided back down.

1. Enter the pay and the period it is for.
2. Set the hours per week, days per week and paid weeks per year that apply to you.
3. For take-home pay, either enter one overall percentage under Flat rate, or choose an India regime to have income tax worked out from the slabs.

Example:

```
in:  Pay 1500000 per year, tax: India, new regime
out: Income tax for the year 97,500.00
Take-home pay per month 116,875.00
```

Taxable income is 1,425,000 after the 75,000 standard deduction. Slab tax is 93,750, plus 4 % cess.

- Flat rate: take-home = pay × (1 − rate). It is a rough figure, because real tax is charged in bands.
- India: income tax on salary for FY 2026-27, for a resident under 60 with no other income. It applies the standard deduction (75,000 new regime, 50,000 old), the slab rates, the section 87A rebate (no tax up to a taxable income of 12 lakh in the new regime and 5 lakh in the old, with marginal relief just above 12 lakh), surcharge above 50 lakh with marginal relief, and 4 % health and education cess.
- In the old regime, enter the total of your deductions and exemptions (80C, 80D, HRA and so on). The new regime ignores them. The result also shows the tax under the other regime so you can compare.
- Not included for India: the employer's provident fund and gratuity inside CTC, perquisites, other income and senior-citizen slabs. The slabs are fixed in the app and need checking after each Union Budget.
- Per month is yearly pay ÷ 12. Per week, day and hour use the paid weeks, days and hours you entered. An estimate, not tax advice.

| Option | What it does | Default |
|---|---|---|
| Pay | Number, from 0 | 60000 |
| Per | One of: Hour, Day, Week, Two weeks, Month, Year | Year |
| Hours per week | Number, from 1 (h) | 40 h |
| Days per week | Number, from 1 to 7 (days) | 5 days |
| Paid weeks per year | Use 52 when holidays are paid. Lower it by the number of unpaid weeks off. Number, from 1 to 52 (weeks) | 52 weeks |
| Tax | The India choices work out income tax on salary for a resident under 60. Other countries: enter your own overall rate as a flat rate. One of: Flat rate, India, new regime (FY 2026-27), India, old regime (FY 2026-27) | Flat rate |
| Tax and deductions | A flat rate for a rough take-home figure. Number, from 0 to 100 (%) | 0 % |
| Deductions and exemptions (old regime) | Total of 80C, 80D, HRA exemption, home-loan interest and similar. The standard deduction is added automatically. Number, from 0 (/yr) | 150000 /yr |
| Other yearly deductions from pay | For example employee provident fund or professional tax. Taken off take-home pay; not treated as a tax deduction. Number, from 0 (/yr) | 0 /yr |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Freelance rate

Search name: `freelance-rate-calculator` · runs on the device · updates as you type

Works out the hourly and day rate a freelancer needs to charge to take home a target income. Yearly cost = income wanted ÷ (1 − tax rate) + business costs; yearly revenue = cost ÷ (1 − profit margin); hourly rate = revenue ÷ (billable hours per week × working weeks).

Example:

```
in:  Income 70000, costs 8000, tax 25 %, margin 10 %, 25 billable hours a week, 6 weeks off
out: Hourly rate 97.91
Yearly revenue needed 112,592.59
Profit 11,259.26
```

Cost is 70,000 ÷ 0.75 + 8,000 = 101,333.33. Dividing by 0.9 gives the revenue, and the profit is 10 % of it.

- Working weeks are 52 minus the weeks off. Count holidays, sick days and time between projects.
- Billable hours are the hours a client pays for. Admin, sales and travel time are not billable, so this is usually well below a full working week.
- Tax is applied to the income only; business costs are added on top untaxed, which assumes they are fully deductible.
- Profit margin is profit as a share of the price charged: margin = (revenue − cost) ÷ revenue, so revenue = cost ÷ (1 − margin). A 10 % margin means 10 % of everything you bill is profit.
- A margin is not the same as a mark-up, which is profit as a share of cost. The result shows the equivalent mark-up: a 10 % margin is an 11.11 % mark-up, and a 50 % margin is a 100 % mark-up. The margin must be below 100 %.

| Option | What it does | Default |
|---|---|---|
| Take-home income wanted | Number, from 0 (/yr) | 70000 /yr |
| Business costs | Number, from 0 (/yr) | 8000 /yr |
| Tax rate | Your overall tax rate on income. It is applied to the income you want, not to the business costs. Number, from 0 to 95 (%) | 25 % |
| Profit margin | The share of your revenue left as profit after your income, tax and costs, as a buffer for quiet months and growth. It is a share of the price, not a mark-up on cost, and must be below 100 %. Number, from 0 to 99 (%) | 10 % |
| Billable hours per week | Number, from 1 (h) | 25 h |
| Weeks off per year | Number, from 0 to 51 (weeks) | 6 weeks |
| Hours in a billed day | Number, from 1 (h) | 8 h |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Fuel cost

Search name: `fuel-cost-calculator` · runs on the device · updates as you type

Works out how much fuel a trip needs and what it costs, in total and per person. Fuel = distance × consumption; cost = fuel × price. Distance, efficiency and price can each be in metric, US or UK units.

1. Enter the distance and its unit, and turn on Round trip to count the way back.
2. Enter the vehicle's fuel efficiency and choose its unit.
3. Enter the fuel price and whether it is per litre or per gallon.

Example:

```
in:  Distance 350 km, efficiency 6.5 L/100 km, price 1.75 per litre
out: Trip cost 39.81
Fuel needed 22.75 L
```

- With L/100 km a lower number is better; with km/L and mpg a higher number is better.
- A US gallon is 3.785 litres and a UK gallon is 4.546 litres, so US and UK mpg are not the same.
- Real consumption changes with speed, load, traffic and weather. Tolls and parking are not included.

| Option | What it does | Default |
|---|---|---|
| Distance | Number, from 0 | 350 |
| Distance unit | One of: km, miles | km |
| Fuel efficiency | How much fuel the vehicle uses, in the unit chosen below. Number, from 0 | 6.5 |
| Efficiency unit | One of: L/100 km, km/L, mpg (US), mpg (UK) | L/100 km |
| Fuel price | Number, from 0 | 1.75 |
| Price is per | One of: Litre, US gallon, UK gallon | Litre |
| People sharing | Number, from 1 | 1 |
| Round trip | On or off | Off |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Electricity cost

Search name: `electricity-cost-calculator` · runs on the device · updates as you type

Estimates what an appliance costs to run. Energy in kWh (kilowatt hours, the unit on an electricity bill) = power in watts × hours of use ÷ 1000; cost = energy × price per kWh.

Example:

```
in:  Power 1500 W, 3 hours a day, 7 days a week, price 0.30 per kWh
out: Cost per month 41.09
Cost per year 493.09
```

- A year is taken as 365.25 days and a month as one twelfth of a year.
- Assumes the appliance draws its rated power for the whole time it is on. Fridges, heaters and air conditioners switch on and off by thermostat, so they usually cost less than this.
- Standby power is counted for every hour of the week the appliance is not in use, and is included in all the figures.
- Uses one flat price. Standing charges and peak or off-peak tariffs are not included.

| Option | What it does | Default |
|---|---|---|
| Power | Number, from 0 (W) | 1500 W |
| Use per day | Number, from 0 to 24 (h) | 3 h |
| Days used per week | Number, from 0 to 7 (days) | 7 days |
| Electricity price | Number, from 0 (/kWh) | 0.3 /kWh |
| Standby power | Drawn during the hours it is not in use. Number, from 0 (W) | 0 W |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

## GPA and CGPA

Grade point average from grades and credits on the 4.0 or 10-point scale, and CGPA to percentage (CBSE, VTU, × 10) and back.

### GPA calculator

Search name: `gpa-calculator` · runs on the device · updates as you type

GPA = Σ(grade points × credits) ÷ Σ credits. Enter one course per line with its grade and credits; letters (A-, B+) are turned into points on the chosen scale, or type the points.

Example:

```
in:  Calculus, A, 4 · Physics, B+, 4 · English, A-, 3 · Chemistry lab, B, 1
out: GPA 3.61 over 12 credits
```

(4.0×4 + 3.3×4 + 3.7×3 + 3.0×1) ÷ 12 = 43.3 ÷ 12.

- 4.0 scale: A and A+ 4.0, A- 3.7, B+ 3.3, B 3.0, B- 2.7, C+ 2.3, C 2.0, C- 1.7, D+ 1.3, D 1.0, D- 0.7, F 0. Some colleges count A+ as 4.3: type 4.3 as the grade.
- 10-point scale (UGC choice-based credit system): O 10, A+ 9, A 8, B+ 7, B 6, C 5, P 4, F 0.
- Add earlier credits and GPA to get the cumulative GPA (CGPA).

Input:

- Courses: name, grade, credits: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Scale | One of: 4.0 (US letter grades), 10-point (India CBCS) | 4.0 (US letter grades) |
| Credits already completed | Number, from 0 | 0 |
| GPA on those credits | Number, from 0 | 0 |

### CGPA to percentage

Search name: `cgpa-to-percentage` · runs on the device · updates as you type

Converts with the formula your board or university publishes. Each preset names whose rule it is; if yours is not listed, use your own multiplier and offset.

Example:

```
in:  CGPA 8.6, CBSE
out: 81.70%
```

- There is no single national formula: universities publish their own. Use the one on your marksheet or in your regulations.
- Converting to a US 4.0 GPA by proportion is only a rough guide.

| Option | What it does | Default |
|---|---|---|
| Convert | One of: CGPA to percentage, Percentage to CGPA | CGPA to percentage |
| Value | The CGPA, or the percentage when converting back. Number, from 0 | 8.6 |
| Rule | One of: CBSE (class 10, CCE grading): CGPA × 9.5, VTU: (CGPA − 0.75) × 10, CGPA × 10 (Anna University and others), 10-point CGPA to 4.0 GPA: CGPA ÷ 10 × 4 (rough), My own: (CGPA − offset) × multiplier | CBSE (class 10, CCE grading): CGPA × 9.5 |
| Multiplier | Number | 10 |
| Offset | Number | 0 |

## Loans and Interest

Loan repayments with dated schedules, prepayment comparisons and balance charts; interest, investment growth and savings plans. Amounts can be shown in international or Indian (lakh, crore) grouping.

### Loan

Search name: `loan-calculator` · runs on the device · updates as you type

Works out the fixed monthly payment on a loan, the total interest, and a month-by-month repayment schedule. Uses the standard reducing-balance method: each month the interest is the outstanding balance times the yearly rate divided by 12, and the rest of the payment reduces the balance. The payment is P × r × (1 + r)^n ÷ ((1 + r)^n − 1), where P is the loan, r the monthly rate and n the number of months.

1. Enter the loan amount, the yearly interest rate and the term in years.
2. To see what paying extra saves, enter an extra monthly or yearly payment or a one-off lump sum, then choose whether prepayments shorten the loan or lower the instalment.
3. Open By year or By month for the schedule, Chart for the balance over time, and Prepayment comparison for the saving.

Example:

```
in:  Loan amount 25000, interest rate 7.5 %/yr, term 5 years
out: Monthly payment 500.95
Total interest 5,056.92
```

- Assumes a fixed rate for the whole term, one payment a month, and a monthly rate equal to the yearly rate divided by 12. Fees, taxes and insurance are not included.
- The term is rounded to whole months and cannot be longer than 100 years. With a rate of 0 the loan is divided evenly over the months.
- Extra payments go straight to the balance. The yearly extra is paid with every twelfth instalment. The headline payment includes the monthly extra.
- Due dates are shown by month (YYYY-MM). The first instalment falls in the month after the start date.
- This is an estimate. Lenders round and count days in their own ways, so their figures can differ slightly.
- The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.

| Option | What it does | Default |
|---|---|---|
| Loan amount | Number, from 0 | 25000 |
| Interest rate | Number, from 0 (%/yr) | 7.5 %/yr |
| Term | Number, from 0 (years) | 5 years |
| Extra payment each month | Goes straight to the balance. Number, from 0 | 0 |
| Extra payment once a year | Paid with every twelfth instalment, for example from a bonus. Number, from 0 | 0 |
| One-off lump sum | A single extra payment that goes straight to the balance. Number, from 0 | 0 |
| Lump sum paid with instalment | The instalment number, counted from the first. 12 means together with the twelfth monthly payment. Number, from 1 (no.) | 12 no. |
| Prepayments | Shorten the loan keeps the instalment the same and ends the loan sooner. Lower the instalment keeps the end date and works out a smaller instalment after each prepayment. One of: Shorten the loan, Lower the instalment | Shorten the loan |
| Loan start date | The first instalment falls one month later. Blank means today. Date |  |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### EMI

Search name: `emi-calculator` · runs on the device · updates as you type

Works out the EMI (equated monthly instalment), the fixed amount paid every month on a home, car or personal loan, with the term given in months. Uses the standard reducing-balance method: each month the interest is the outstanding balance times the yearly rate divided by 12, and the rest of the payment reduces the balance. EMI = P × r × (1 + r)^n ÷ ((1 + r)^n − 1), where P is the loan, r the monthly rate and n the number of months. It also shows the APR, the true yearly cost once the processing fee is counted.

1. Enter the loan amount, the yearly interest rate and the tenure in months.
2. Enter the processing fee as a percentage of the loan, or 0 if there is none.
3. Add part-prepayments if you plan any, then read the saving in the Summary and in Prepayment comparison.

Example:

```
in:  Loan amount 500000, interest rate 9.5 %/yr, tenure 36 months, processing fee 1 %
out: EMI 16,016.47
Processing fee 5,000.00
APR including the fee 10.190 %
Total interest 76,593.10
```

- The APR is the yearly rate at which your instalments would repay the amount you actually receive (the loan minus the fee). It is found by trial and is higher than the quoted rate whenever there is a fee.
- Assumes a fixed rate, monthly instalments and a fee deducted from the amount paid out. Taxes on the fee, insurance and late charges are not included.
- Floating-rate loans change when the lender changes the rate. Run the calculation again with the new rate and the remaining balance.
- The tenure cannot be longer than 1200 months.
- The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.

| Option | What it does | Default |
|---|---|---|
| Loan amount | Number, from 0 | 500000 |
| Interest rate | Number, from 0 (%/yr) | 9.5 %/yr |
| Tenure | Number, from 1 (months) | 36 months |
| Processing fee | A percentage of the loan amount, assumed to be taken out of the money you receive. Number, from 0 (%) | 1 % |
| Extra payment each month | Goes straight to the balance. Number, from 0 | 0 |
| Extra payment once a year | Paid with every twelfth instalment, for example from a bonus. Number, from 0 | 0 |
| One-off lump sum | A single extra payment that goes straight to the balance. Number, from 0 | 0 |
| Lump sum paid with instalment | The instalment number, counted from the first. 12 means together with the twelfth monthly payment. Number, from 1 (no.) | 12 no. |
| Prepayments | Shorten the loan keeps the instalment the same and ends the loan sooner. Lower the instalment keeps the end date and works out a smaller instalment after each prepayment. One of: Shorten the loan, Lower the instalment | Shorten the loan |
| Loan start date | The first instalment falls one month later. Blank means today. Date |  |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Mortgage

Search name: `mortgage-calculator` · runs on the device · updates as you type

Estimates the full monthly cost of a home loan: the loan payment plus property tax, home insurance, mortgage insurance and other fees. The loan is the home price minus the down payment, and its payment is worked out by the standard reducing-balance formula, P × r × (1 + r)^n ÷ ((1 + r)^n − 1), with r the yearly rate divided by 12 and n the number of months.

1. Enter the home price, the down payment as a percentage, the interest rate and the term.
2. Enter the yearly property tax and insurance, and any monthly fees.
3. If your down payment is under 20 %, enter the mortgage insurance rate your lender quotes. The Summary then shows when it ends and what it costs in all.
4. Add prepayments to see how much sooner the loan ends and how much interest they save.

Example:

```
in:  Home price 400000, down payment 20 %, rate 6.5 %/yr, term 30 years, property tax 4800 /yr, insurance 1500 /yr
out: Monthly cost 2,547.62
Principal and interest 2,022.62
Loan amount 320,000.00
```

- Monthly cost = principal and interest + property tax ÷ 12 + insurance ÷ 12 + other fees + mortgage insurance.
- Mortgage insurance (PMI, private mortgage insurance) is charged as the original loan amount times its yearly rate, divided by 12, and only when the down payment is below 20 %.
- PMI is assumed to stop once the balance has fallen to 80 % of the home price, the level at which a borrower in the United States can ask the lender to remove it. It is charged with every instalment up to and including the one that reaches that level, and not after. The result shows the month it ends, the total paid, and the monthly cost before and after. Prepayments bring that month forward.
- If you do not ask, United States lenders must end PMI automatically when the balance is scheduled to reach 78 % of the original value. That later date is shown too; it follows the original schedule and ignores prepayments. Lenders can refuse the 80 % request after late payments or a fall in the home's value, and FHA loans and other countries follow different rules.
- Total interest and Total repaid cover the loan only, not tax, insurance or fees.
- Assumes a fixed rate and that tax and insurance stay the same every year. Closing costs are not included.
- The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.

| Option | What it does | Default |
|---|---|---|
| Home price | Number, from 0 | 400000 |
| Down payment | The share of the home price you pay yourself. The loan is the rest. Number, from 0 to 100 (%) | 20 % |
| Interest rate | Number, from 0 (%/yr) | 6.5 %/yr |
| Term | Number, from 0 (years) | 30 years |
| Property tax | Number, from 0 (/yr) | 4800 /yr |
| Home insurance | Number, from 0 (/yr) | 1500 /yr |
| Mortgage insurance (PMI) | Private mortgage insurance, charged when the down payment is under 20 %. It is assumed to stop once the balance has fallen to 80 % of the home price. Number, from 0 (% of loan/yr) | 0 % of loan/yr |
| Other fees | For example a homeowner association or service charge. Number, from 0 (/mo) | 0 /mo |
| Extra payment each month | Goes straight to the balance. Number, from 0 | 0 |
| Extra payment once a year | Paid with every twelfth instalment, for example from a bonus. Number, from 0 | 0 |
| One-off lump sum | A single extra payment that goes straight to the balance. Number, from 0 | 0 |
| Lump sum paid with instalment | The instalment number, counted from the first. 12 means together with the twelfth monthly payment. Number, from 1 (no.) | 12 no. |
| Prepayments | Shorten the loan keeps the instalment the same and ends the loan sooner. Lower the instalment keeps the end date and works out a smaller instalment after each prepayment. One of: Shorten the loan, Lower the instalment | Shorten the loan |
| Loan start date | The first instalment falls one month later. Blank means today. Date |  |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Simple interest

Search name: `simple-interest` · runs on the device · updates as you type

Works out interest that is charged on the original amount only, never on earlier interest. Interest = principal × yearly rate × years ÷ 100. Use it for short loans, bonds and deposits that pay simple interest.

Example:

```
in:  Principal 10000, rate 6 %/yr, time 3 years
out: Interest 1,800.00
Final amount 11,800.00
```

- Time can be a part of a year, for example 0.5 for six months.
- Interest per day assumes a 365-day year.
- The last row shows the same money compounded once a year, so you can see the difference compounding makes.

| Option | What it does | Default |
|---|---|---|
| Principal | Number, from 0 | 10000 |
| Interest rate | Number, from 0 (%/yr) | 6 %/yr |
| Time | Number, from 0 (years) | 3 years |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Compound interest

Search name: `compound-interest` · runs on the device · updates as you type

Shows how a deposit grows when interest is added to the balance and then earns interest itself, with optional monthly deposits. For a single deposit the balance is P × (1 + r ÷ n)^(n × t), where P is the starting amount, r the yearly rate, n the number of times interest is added per year and t the years.

1. Enter the starting amount, the yearly rate and the time in years.
2. Choose how often interest is compounded, and enter a monthly deposit if you add money regularly.
3. Enter an inflation rate to also see the final balance in today's money.

Example:

```
in:  Starting amount 10000, rate 7 %/yr, 10 years, compounded monthly, deposit 200 each month
out: Final balance 54,713.58
Total deposited 34,000.00
Interest earned 20,713.58
```

- Monthly deposits are paid in at the end of each month. When interest is not compounded monthly, the rate is converted to the monthly rate that gives the same yearly growth.
- Effective yearly rate (APY) = (1 + r ÷ n)^n − 1. Continuous compounding uses e^r − 1.
- Balance in today's money = final balance ÷ (1 + inflation)^years.
- Assumes the rate never changes and ignores tax on the interest. Time is rounded to whole months and cannot be longer than 100 years.
- The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.

| Option | What it does | Default |
|---|---|---|
| Starting amount | Number, from 0 | 10000 |
| Interest rate | Number, from 0 (%/yr) | 7 %/yr |
| Time | Number, from 0 (years) | 10 years |
| Compounded | How often interest is added to the balance. More often gives slightly more growth at the same rate. One of: Yearly, Half-yearly, Quarterly, Monthly, Daily, Continuously | Monthly |
| Deposit each month | Paid in at the end of each month. Number, from 0 | 200 |
| Inflation (optional) | Shows the final balance in today’s money. Number (%/yr) | 0 %/yr |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### SIP

Search name: `sip-calculator` · runs on the device · updates as you type

Estimates the future value of a SIP (systematic investment plan), a fixed amount invested every month, usually in a mutual fund. Each instalment is paid at the start of the month and grows at a monthly rate equal to the expected yearly return divided by 12.

1. Enter the monthly investment, the yearly return you expect and the number of years.
2. Enter a yearly step-up if you plan to raise the instalment each year.
3. Open By year or Chart to see the value against the amount invested.

Example:

```
in:  Monthly investment 10000, expected return 12 %/yr, period 15 years
out: Value at the end 5,045,760.00
Amount invested 1,800,000.00
```

- The return is assumed to be the same every month. Real market returns go up and down, so treat the result as an illustration, not a promise.
- With a step-up, the instalment rises by that percentage after every 12 instalments.
- Value in today's money = value ÷ (1 + inflation)^years.
- Fund charges, exit loads and tax are not included. The period is in whole years, up to 60.
- The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.

| Option | What it does | Default |
|---|---|---|
| Monthly investment | Number, from 0 | 10000 |
| Expected return | Number, from 0 (%/yr) | 12 %/yr |
| Period | Number, from 1 to 60 (years) | 15 years |
| Yearly step-up | Raise the instalment by this much every year. Number, from 0 (%) | 0 % |
| Inflation (optional) | Shows the final value in today’s money. Number (%/yr) | 0 %/yr |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### CAGR

Search name: `cagr-calculator` · runs on the device · updates as you type

Finds the CAGR (compound annual growth rate): the steady yearly rate that would turn the starting value into the ending value over the period. CAGR = (ending value ÷ starting value)^(1 ÷ years) − 1. Use it to compare investments or growth figures over different lengths of time.

Example:

```
in:  Starting value 10000, ending value 18500, period 5 years
out: CAGR 13.09 %
Total growth 85.00 %
```

- CAGR smooths out the ups and downs in between. It says nothing about how bumpy the path was.
- Both values must be greater than zero. The period can be a part of a year, such as 2.5.

| Option | What it does | Default |
|---|---|---|
| Starting value | Number, from 0 | 10000 |
| Ending value | Number, from 0 | 18500 |
| Period | Number, from 0 (years) | 5 years |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### ROI

Search name: `roi-calculator` · runs on the device · updates as you type

Works out ROI (return on investment): the profit as a percentage of what you put in. ROI = (amount returned − amount invested) ÷ amount invested × 100. The annualised figure is the compound yearly rate, (returned ÷ invested)^(1 ÷ years) − 1.

Example:

```
in:  Amount invested 5000, amount returned 6800, held for 2 years
out: ROI 36.00 %
Net profit 1,800.00
Annualised ROI 16.62 %
```

- Amount returned is everything you got back, including the original money.
- Annualised ROI is shown only when the holding time and the amount returned are above zero.
- Costs, tax and inflation are not taken off unless you include them in the amounts.

| Option | What it does | Default |
|---|---|---|
| Amount invested | Number, from 0 | 5000 |
| Amount returned | Number, from 0 | 6800 |
| Held for | Number, from 0 (years) | 2 years |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Rule of 72

Search name: `rule-of-72` · runs on the device · updates as you type

Shows how long money takes to double at a given yearly rate. The rule of 72 is a mental shortcut: years to double ≈ 72 ÷ rate. The exact answer, ln 2 ÷ ln(1 + rate ÷ 100), is shown beside it.

Example:

```
in:  Yearly rate 8 %
out: Years to double (rule of 72) 9.00
Exact years to double 9.01
```

- Assumes interest is compounded once a year at a rate that never changes.
- The shortcut is closest around 8 % and drifts for very low or very high rates. The error row shows the gap.
- It works the same way for anything that grows by a percentage, including prices under inflation.

| Option | What it does | Default |
|---|---|---|
| Yearly rate | Number, from 0 (%) | 8 % |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Inflation

Search name: `inflation-calculator` · runs on the device · updates as you type

Shows what rising prices do to an amount of money. Future cost = amount × (1 + rate)^years, and the buying power of the same amount later = amount ÷ (1 + rate)^years.

Example:

```
in:  Amount today 1000, inflation rate 4 %/yr, time 10 years
out: Cost after the period 1,480.24
Buying power of the amount 675.56
```

- Assumes the same inflation rate every year. It does not look up real historical inflation.
- A negative rate (falling prices) is accepted, down to just above −100 %.
- The By year table has a row for each whole year and stops at exactly the time you entered. When the time is not a whole number, the last row covers the part year left over and says so in its Period column, so the last row always matches the Summary.
- Time can be a part of a year, such as 2.5, and cannot be longer than 200 years.
- The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.

| Option | What it does | Default |
|---|---|---|
| Amount today | Number, from 0 | 1000 |
| Inflation rate | Number (%/yr) | 4 %/yr |
| Time | Number, from 0 (years) | 10 years |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

### Savings goal

Search name: `savings-goal` · runs on the device · updates as you type

Works out how much to save each month to reach a target by a deadline. Your current savings are grown at the interest rate first; the rest of the target is spread over the months as deposit = gap × r ÷ ((1 + r)^n − 1), where r is the yearly rate divided by 12 and n the number of months.

Example:

```
in:  Target 50000, saved so far 5000, interest rate 4 %/yr, time 5 years
out: Deposit each month 662.08
```

- Deposits are paid in at the end of each month and interest is added monthly.
- With a rate of 0 the gap is divided evenly over the months.
- Deposit each week is the monthly figure × 12 ÷ 52.
- If your savings will already reach the target on interest alone, the deposit is 0.
- Assumes a fixed rate and no tax on interest. The time must be between one month and 100 years.
- The Chart tab is interactive: move the pointer over it to read every series at that point, click a name in the legend to hide or show that series, scroll or pinch to zoom in on a range of years and double-click to reset. "Chart (PNG)" beside it is the same chart as a 2400 x 1200 picture to download; it always shows every series. Copy and Download on the Chart tab give the chart as an SVG. The chart is drawn by ECharts, loaded from the app itself; if it cannot load, a plain SVG chart is shown instead.

| Option | What it does | Default |
|---|---|---|
| Target amount | Number, from 0 | 50000 |
| Saved so far | Number, from 0 | 5000 |
| Interest rate | Number, from 0 (%/yr) | 4 %/yr |
| Time to reach it | Number, from 0 (years) | 5 years |
| Number format | How digits are grouped in the results. The Indian format also describes large amounts in lakh and crore. One of: International: 1,234,567.89, Indian: 12,34,567.89, European: 1.234.567,89, SI: 1 234 567.89, No grouping: 1234567.89 | International: 1,234,567.89 |
| Currency symbol (optional) | Shown in front of every amount, up to 6 characters. It does not convert between currencies. Text. Accepts {{variables}}. |  |

## Maths

Whole-number tools, powers and logs, equations, fractions, Roman numerals and numbers in words.

### GCD and LCM

Search name: `gcd-lcm` · runs on the device · updates as you type

Finds the GCD (greatest common divisor, also called HCF: the largest whole number that divides every number in the list) and the LCM (least common multiple: the smallest number they all divide into). Use them to simplify fractions or find when repeating events line up. The GCD is found by Euclid's method of repeated remainders, and LCM = a × b ÷ GCD.

Example:

```
in:  84, 126, 210
out: GCD 42
LCM 1260
```

- Enter at least two whole numbers. They can be of any length; the arithmetic is exact.
- Decimals and fractions are not accepted.

| Option | What it does | Default |
|---|---|---|
| Whole numbers | Separate with commas or spaces. Any size is fine. Text. Accepts {{variables}}. | 84, 126, 210 |

### Prime check

Search name: `prime-checker` · runs on the device · updates as you type

Tells you whether a whole number is prime (divisible only by 1 and itself) and, if it is not, breaks it into its prime factors. It also lists the divisors and the nearest primes on either side.

1. Type the number. You can also write it as a sum of powers, such as 2^127 - 1.
2. For a large number, wait for the result or press Stop. Raise the time limit if the factors were not all found.

Example:

```
in:  600851475143
out: Not prime
Prime factorisation 71 × 839 × 1471 × 6857
```

- Expressions may use ^ (power), *, +, -, ! (factorial) and brackets.
- For numbers up to about 24 digits the answer is a proof. Above that the verdict reads "Prime (almost certainly)": the number passed tests that no non-prime is known to pass.
- Knowing that a number is not prime is quick; finding its factors can be very slow. When the time limit runs out, the part still unsplit is shown in square brackets. Factors longer than about 30 digits are out of reach.
- Numbers above 20 digits are worked out in the background so the page stays usable. The limit is 20,000 digits, and the neighbouring primes are skipped above 300 digits.
- All divisors are listed only when there are 200 or fewer. 0 and 1 are neither prime nor composite.

| Option | What it does | Default |
|---|---|---|
| Whole number | Any number of digits. You can also write powers and sums, such as 2^127 - 1 or 10^40 + 1. Text. Accepts {{variables}}. | 600851475143 |
| Time limit for factoring | Finding the factors of a large number can take very long. When the time runs out you get the factors found so far. Number, from 1 to 600 (s) | 20 s |

### Factorial

Search name: `factorial-calculator` · runs on the device · updates as you type

Works out n! (n factorial), the product of every whole number from 1 to n, for example 5! = 1 × 2 × 3 × 4 × 5 = 120. Factorials count the ways to arrange n things in order.

Example:

```
in:  n = 25
out: 25! = 15,511,210,043,330,985,984,000,000
Digits 26
Trailing zeros 6
```

- Every digit is given for n up to 1,000,000. Large values take a while and run in the background; press Stop to cancel.
- When the result has more than 60 digits the Summary shows it rounded. Open "All digits" for the exact value; above 200,000 digits it is offered as a text file.
- Above 1,000,000 you get an estimate (leading digits and the power of ten), the number of digits and the exact count of trailing zeros.
- n must be a whole number that is zero or more. 0! is 1.

| Option | What it does | Default |
|---|---|---|
| n | Number, from 0 | 25 |

### Powers and roots

Search name: `exponent-calculator` · runs on the device · updates as you type

Raises a number to a power and, from the same two inputs, takes the root of that degree. With base 2 and exponent 10 it gives 2 to the power 10 and the 10th root of 2. The square root and cube root of the base are always shown too.

Example:

```
in:  Base 2, exponent 10
out: 2 to the power 10: 1,024
Root of degree 10 of 2: 1.07177346254
```

- Decimal and negative exponents work: 0.5 is a square root and −1 is one divided by the base.
- A negative base with a fractional exponent has no real answer and shows "Not a real number". Odd roots of negative numbers do work, for example the cube root of −8 is −2.
- Results carry about 15 significant digits. When base and exponent are whole numbers and the result is longer than that, the exact value is added on its own row.
- Results beyond about 1.8 × 10^308, the largest number the calculator can hold, read "Too large to display". Zero raised to a negative power is a division by zero and reads "Not defined".

| Option | What it does | Default |
|---|---|---|
| Base | Number | 2 |
| Exponent / root degree | Used twice: as the power to raise the base to, and as the degree of the root (2 for a square root, 3 for a cube root). Number | 10 |

### Logarithm

Search name: `logarithm-calculator` · runs on the device · updates as you type

Finds the logarithm of a number: the power the base must be raised to in order to give that number. Log base 10 of 1000 is 3 because 10³ = 1000. For any base, log = ln(number) ÷ ln(base).

Example:

```
in:  Number 10, base 10
out: Log base 10 of 10: 1
Natural log (ln): 2.30258509299
Log base 2: 3.32192809489
10 to the power 10: 10,000,000,000
```

- The number must be greater than zero. The base must be greater than zero and not 1.
- ln is the logarithm in base e (about 2.71828).
- The last row is the reverse operation (the antilog), the base raised to the power of your number: 10 to the power 3 is 1,000. It grows very quickly, and reads "Too large to display" once the result passes about 1.8 × 10^308, the largest number the calculator can hold. That happens for 10 to the power 309.

| Option | What it does | Default |
|---|---|---|
| Number | Number | 10 |
| Base | One of: 10, e, 2, Other | 10 |
| Other base | Number | 5 |

### Modulo

Search name: `modulo-calculator` · runs on the device · updates as you type

Gives the remainder after dividing one number by another, the operation written "mod" or %. For positive numbers there is one answer; for negative numbers programming languages disagree, so all three conventions are shown.

Example:

```
in:  Dividend -17, divisor 5
out: -17 mod 5: 3 (floored, as in Python)
Remainder (truncated): -2 (as in C, Java, JavaScript)
Euclidean remainder: 3
```

- Floored: the result takes the sign of the divisor. Truncated: it takes the sign of the dividend. Euclidean: it is never negative.
- The Check row confirms the answer: quotient × divisor + remainder = dividend.
- The divisor cannot be zero. Decimals are accepted. Whole numbers beyond about 9 quadrillion lose exactness.

| Option | What it does | Default |
|---|---|---|
| Dividend (a) | Number | -17 |
| Divisor (n) | Number | 5 |

### Quadratic equation

Search name: `quadratic-solver` · runs on the device · updates as you type

Solves a quadratic equation ax² + bx + c = 0 for x using the quadratic formula, x = (−b ± √(b² − 4ac)) ÷ 2a. It also gives the discriminant, the vertex of the parabola and its axis of symmetry.

1. Rearrange your equation so that one side is zero.
2. Enter the numbers in front of x² (a), in front of x (b), and the constant (c). Use a minus sign for negative terms.

Example:

```
in:  a = 1, b = -3, c = -10 (x² − 3x − 10 = 0)
out: x = -2 and 5
Discriminant 49
Vertex (1.5, -12.25)
```

- The discriminant b² − 4ac decides the kind of answer: positive gives two real roots, zero gives one repeated root, negative gives two complex roots written as p + qi.
- With a = 0 the equation is a straight line and has one solution, x = −c ÷ b.

| Option | What it does | Default |
|---|---|---|
| a | Number | 1 |
| b | Number | -3 |
| c | Number | -10 |

### Fractions

Search name: `fraction-calculator` · runs on the device · updates as you type

Adds, subtracts, multiplies or divides two fractions and gives the answer in lowest terms, as a mixed number and as a decimal. Leave the second fraction empty to simplify one fraction.

Example:

```
in:  1 1/2 + 2/3
out: 13/6
Mixed number 2 1/6
Decimal 2.1(6)
```

Digits in brackets repeat for ever: 2.1666…

- Write a fraction as 3/4, a mixed number with a space as 1 1/2, a whole number as 5, or a decimal as 0.75.
- The arithmetic is exact, with no rounding. Only the Percent row is rounded.
- The decimal is given to 30 places. A repeating part is put in brackets when it is found within them; otherwise it ends with "...".

| Option | What it does | Default |
|---|---|---|
| First fraction | Text. Accepts {{variables}}. | 1 1/2 |
| Operation | One of: Add (+), Subtract (-), Multiply (×), Divide (÷) | Add (+) |
| Second fraction | Text. Accepts {{variables}}. | 2/3 |

### Roman numerals

Search name: `roman-numerals` · runs on the device · updates as you type

Converts a number to a Roman numeral or a Roman numeral to a number. It detects the direction from what you type.

Example:

```
in:  2026
out: MMXXVI
Built from: M = 1000, M = 1000, X = 10, X = 10, V = 5, I = 1
```

- Covers whole numbers from 1 to 3999. The Romans had no zero, and larger numbers need symbols that cannot be typed.
- Only the standard form is accepted. IIII is rejected, with IV offered as the likely meaning.
- Lower-case letters are fine. Separate several values with spaces or commas to convert them all at once.

| Option | What it does | Default |
|---|---|---|
| Number or Roman numeral | Whole numbers from 1 to 3999. Several values can be separated by spaces. Text. Accepts {{variables}}. | 2026 |

### Number to words

Search name: `number-to-words` · runs on the device · updates as you type

Spells out a number in English words, including decimals and negative numbers, and gives the ordinal form (first, second, twenty-third) for whole numbers.

Example:

```
in:  1234567.89
out: One million two hundred thirty-four thousand five hundred sixty-seven point eight nine
```

- Digits after the decimal point are read one at a time.
- Grouping commas, spaces and underscores in the input are ignored. Exponent forms such as 1e6 are not accepted.
- With million and billion naming, the limit is 66 digits. Billion means a thousand million.
- The result always shows the other naming system as well, so you can compare lakh and crore with million and billion.

| Option | What it does | Default |
|---|---|---|
| Number | Text. Accepts {{variables}}. | 1234567.89 |
| Naming | Lakh (100,000) and crore (10,000,000) are the names used in India and its neighbours. One of: Million, billion, Lakh, crore | Million, billion |
| Letter case | One of: Sentence case, lower case, Title Case, UPPER CASE | Sentence case |
| Use "and" after hundreds | British style: one hundred and five. On or off | Off |

### Amount in words

Search name: `amount-in-words` · runs on the device · updates as you type

Writes a money amount in words with its currency, the way it is written on cheques, invoices and contracts so the figure cannot be altered.

Example:

```
in:  125430.75, currency USD
out: One Hundred Twenty-Five Thousand Four Hundred Thirty Dollars and Seventy-Five Cents Only
```

- The amount is rounded to the currency's smallest unit first: two decimals for most, none for yen, three for Kuwaiti dinar.
- "Usual for the currency" uses lakh and crore for rupees and million and billion for the rest.
- The words are English only, whatever the currency.

| Option | What it does | Default |
|---|---|---|
| Amount | Text. Accepts {{variables}}. | 125430.75 |
| Currency | One of: USD (dollars), EUR (euros), GBP (pounds), INR (rupees), JPY (yen), CNY (yuan), AUD (Australian dollars), CAD (Canadian dollars), SGD (Singapore dollars), CHF (francs), AED (dirhams), SAR (riyals), ZAR (rand), KWD (dinars) | USD (dollars) |
| Naming | One of: Usual for the currency, Million, billion, Lakh, crore | Usual for the currency |
| Letter case | One of: Sentence case, lower case, Title Case, UPPER CASE | Title Case |
| End with "only" | Common on cheques so nothing can be added after the amount. On or off | On |
| Use "and" after hundreds | British style: one hundred and five. On or off | Off |

## Percentages and Ratios

Percentages, percentage change, ratios, proportions, averages and screen resolution.

### Percentage

Search name: `percentage-calculator` · runs on the device · updates as you type

Answers the six common percentage questions: a percentage of a number, one number as a percentage of another, the whole from a part, an increase, a decrease, and the value before a rise. All of them rest on one rule: P % of X = X × P ÷ 100.

1. Choose the question that matches yours.
2. Fill in P (the percentage) and X, and Y when the question asks for it.

Example:

```
in:  What is P % of X? with P = 15, X = 240
out: 15 % of 240: 36
The rest: 204
```

- X as a percentage of Y = X ÷ Y × 100. The whole = X ÷ P × 100. Increase = X × (1 + P ÷ 100) and decrease = X × (1 − P ÷ 100). Value before a rise = X ÷ (1 + P ÷ 100).
- To find a value before a fall, use the last question with a negative P, for example −20.
- Undoing a rise is not the same as taking the same percentage off: 120 after a 20 % rise was 100, but 120 less 20 % is 96.

| Option | What it does | Default |
|---|---|---|
| Question | Pick the sentence that matches what you want to know, then fill in the letters it mentions. One of: What is P % of X?, X is what % of Y?, X is P % of what?, Increase X by P %, Decrease X by P %, X after a P % rise: what was it before? | What is P % of X? |
| P (percent) | Number (%) | 15 % |
| X | Number | 240 |
| Y | Number | 960 |

### Percentage change

Search name: `percentage-change` · runs on the device · updates as you type

Shows by what percentage a value went up or down. Change = (new value − old value) ÷ old value × 100. Use it for price rises, growth figures and comparing results.

Example:

```
in:  From 80 to 100
out: Increase 25 %
Change needed to go back -20 %
```

- The change is measured against the starting value, so going from 80 to 100 is +25 % but going back is −20 %.
- Percentage difference is a separate measure that treats both values equally: the gap divided by their average.
- The starting value cannot be zero.

| Option | What it does | Default |
|---|---|---|
| From | Number | 80 |
| To | Number | 100 |

### Ratio

Search name: `ratio-calculator` · runs on the device · updates as you type

Reduces a ratio to its simplest whole numbers, shows each part as a share of the whole, and divides an amount in that ratio. A ratio is simplified by dividing every part by their greatest common divisor. Use it for recipes, mixes, screen shapes and sharing money.

Example:

```
in:  Ratio 1920 : 1080, amount to divide 600
out: Simplified 16 : 9
600 divided in this ratio 384 : 216
```

- Write the parts with colons, slashes or the word "to". Two or more parts are accepted, and decimals such as 1.5 : 4.5 work.
- Each share of the amount is amount × part ÷ sum of all parts.
- Parts cannot be negative, and at least one must be above zero.

| Option | What it does | Default |
|---|---|---|
| Ratio | Two or more parts separated by colons. Text. Accepts {{variables}}. | 1920 : 1080 |
| Amount to divide (optional) | A total to share out in the ratio, for example 600 between 2 : 1. Number | 600 |

### Proportion

Search name: `proportion-calculator` · runs on the device · updates as you type

Finds the missing number in A / B = C / D when you know the other three, by cross-multiplying (A × D = B × C). Use it to scale a recipe, convert at a known rate or resize something in proportion.

1. Choose which of the four values to solve for.
2. Enter the other three.

Example:

```
in:  Solve for D with A = 3, B = 4, C = 12
out: D = 16
```

3 is to 4 as 12 is to 16.

- Some combinations would divide by zero, for example solving for D when A is 0. Change the values if you see that message.

| Option | What it does | Default |
|---|---|---|
| Solve for | One of: A, B, C, D | D |
| A | Number | 3 |
| B | Number | 4 |
| C | Number | 12 |
| D | Number | 16 |

### Average

Search name: `average-calculator` · runs on the device · updates as you type

Gives the mean, median, mode and measures of spread for a list of numbers. The mean is the sum divided by the count; the median is the middle value when sorted; the mode is the value that appears most often.

Example:

```
in:  12, 15, 15, 18, 21, 24, 30
out: Mean 19.28571429
Median 18
Mode 15
```

- Two standard deviations are shown. Use Population when the list is the whole group, and Sample (which divides by n − 1) when it is a sample from a larger group. The variance shown is the population one.
- Mode says None when no value is repeated. When several values tie for the most appearances, all of them are listed.
- Quartiles are found by linear interpolation between the sorted values, the same method as QUARTILE.INC in spreadsheets.
- The geometric and harmonic means need every number to be above zero.

| Option | What it does | Default |
|---|---|---|
| Numbers | Separate with commas, spaces or new lines. Text. Accepts {{variables}}. | 12, 15, 15, 18, 21, 24, 30 |

### Weighted average

Search name: `weighted-average` · runs on the device · updates as you type

Works out an average where some values count more than others, such as grades weighted by credits or prices weighted by quantity. Weighted average = sum of (value × weight) ÷ sum of weights.

1. Enter one value and its weight per line, separated by a comma or a space.
2. Open Contribution to see how much each line adds to the result.

Example:

```
in:  85, 3
92, 4
78, 2
88, 1
out: Weighted average 86.7
Plain average 85.75
```

- Weights do not need to add up to 1 or 100. Only their sizes relative to each other matter.
- The value and weight can also be separated by a tab, x, * or @. A % sign at the end of a number is ignored.
- Weights cannot be negative and must add up to more than zero.

| Option | What it does | Default |
|---|---|---|
| Value and weight, one pair per line | For example a grade followed by its credits. Text. Accepts {{variables}}. | 85, 3 92, 4 78, 2 88, 1 |

### Screen resolution

Search name: `resolution-calculator` · runs on the device · updates as you type

Describes a screen or image from its pixel size: the aspect ratio (its shape, such as 16 : 9), megapixels (width × height ÷ 1,000,000) and, when you give the diagonal, the pixel density in PPI (pixels per inch), which is the diagonal in pixels ÷ the diagonal in inches.

Example:

```
in:  Width 2560 px, height 1440 px, diagonal 27 in
out: Aspect ratio 16 : 9
Megapixels 3.686 MP
Pixel density 108.79 PPI
```

- The diagonal in pixels is √(width² + height²). Square pixels are assumed.
- The diagonal is the screen measured corner to corner, the size screens are sold by. Set it to 0 for an image, which has no physical size.
- Dot pitch is the distance between the centres of two pixels.

| Option | What it does | Default |
|---|---|---|
| Width | Number, from 1 (px) | 2560 px |
| Height | Number, from 1 (px) | 1440 px |
| Screen diagonal | Leave at 0 if you only need the ratio and megapixels. Number, from 0 (in) | 27 in |
| Resize to width | Shows the height that keeps the same shape at this width. Leave at 0 to skip. Number, from 0 (px) | 1280 px |

## QR and Barcodes

Make styled QR codes for links, Wi-Fi, contacts, email, SMS, calls, locations, calendar events and UPI payments, retail and stock barcodes with their check digits, and print-ready label sheets of codes from a list, as PNG, SVG and PDF. Everything is made on this device.

### QR code

Search name: `qr-generator` · runs on the device · updates as you type

Makes a QR code, the square barcode that phone cameras read. It can hold a web link, plain text, a ready-to-send email or text message, a phone number, a map location, a calendar event or a UPI payment request, and you can style it and put a logo in the centre.

1. Choose the kind of content and fill in its fields.
2. Optional: set the size, colours and dot style, and add a logo picture.
3. Open Details and check that Test read says Passed.
4. Download the PNG for screens, or the SVG or PDF for print.

- The content is stored in the code itself. It does not pass through any server, never expires and cannot be tracked, but it also cannot be changed after printing.
- The more text a code holds, the smaller its squares become. Keep links short for codes that will be printed small.
- Adding a logo raises error correction to High so the covered part can be recovered, which makes the code denser. Keep the logo at 25 % or less.
- Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.
- Web address adds https:// if you leave it off. Event times are read in this device's time zone. UPI payment codes are for Indian payment apps, with the amount in rupees.
- With a gradient, the PDF holds a picture of the code instead of vector shapes.

Input:

- Logo for the centre (optional): one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Content | Wi-Fi and contact cards have their own modes on this screen. One of: Link or text, Web address, Email, Text message (SMS), Phone call, Map location, Calendar event, UPI payment | Link or text |
| Link or text | Text. Accepts {{variables}}. | https://example.com |
| Web address | https:// is added when you leave it off. Text. Accepts {{variables}}. | example.com/menu |
| Send to | Text. Accepts {{variables}}. | hello@example.com |
| Subject | Text. Accepts {{variables}}. | Hello |
| Message | Text. Accepts {{variables}}. |  |
| Phone number | Text. Accepts {{variables}}. | +1 555 010 0199 |
| Message | Text. Accepts {{variables}}. | Hello |
| Phone number | Include the country code so the code works abroad. Text. Accepts {{variables}}. | +1 555 010 0199 |
| Latitude | Text. Accepts {{variables}}. | 48.8584 |
| Longitude | Text. Accepts {{variables}}. | 2.2945 |
| Place name | Text. Accepts {{variables}}. |  |
| Event title | Text. Accepts {{variables}}. | Team offsite |
| Starts | Date and time | 2027-01-15T09:00 |
| Ends | One hour after the start when left empty. Date and time | 2027-01-15T17:00 |
| All day | On or off | Off |
| Location | Text. Accepts {{variables}}. |  |
| Notes | Text. Accepts {{variables}}. |  |
| UPI ID | Text. Accepts {{variables}}. | shop@okhdfcbank |
| Payee name | Text. Accepts {{variables}}. | Example Store |
| Amount | In rupees. Leave empty for an open amount. Text. Accepts {{variables}}. |  |
| Note | Text. Accepts {{variables}}. |  |
| Reference | An order or invoice number, sent as the transaction reference. Text. Accepts {{variables}}. |  |
| Size | Width and height of the PNG. The SVG and PDF stay sharp at any size. Number, from 64 to 4096 (px) | 512 px |
| Error correction | Higher levels survive more damage or a logo on top, but make a denser code. With a logo the level is raised to High. One of: Low (7 %), Medium (15 %), Quartile (25 %), High (30 %) | Medium (15 %) |
| Quiet zone | The blank border around the code. A module is one small square of the code. Scanners need this border; keep 4 unless space is very tight. Number, from 0 to 20 (modules) | 4 modules |
| Dot style | One of: Squares, Rounded, joined, Dots, Small squares | Squares |
| Corner frame | The outline of the three large corner markers that scanners use to find the code. One of: Square, Rounded, Circle | Square |
| Corner centre | The solid shape in the middle of each corner marker. One of: Square, Rounded, Dot | Square |
| Code colour | Colour | #000000 |
| Gradient | One of: None, Linear, Radial | None |
| Gradient end colour | Colour | #1d4ed8 |
| Gradient angle | Slider from 0 to 360 ° | 45 ° |
| Separate colour for the corners | On or off | Off |
| Corner colour | Colour | #000000 |
| Background | Colour | #ffffff |
| Transparent background | On or off | Off |
| Logo size | Share of the code’s width. Applies when a logo picture is added. Above 25 % many scanners struggle. Slider from 10 to 30 % | 22 % |
| Clear the dots behind the logo | On or off | On |

### Wi-Fi QR code

Search name: `wifi-qr` · runs on the device · updates as you type

Makes a QR code that connects a phone to a Wi-Fi network when scanned, so guests do not have to type the password. Print it for a home, office, cafe or rental.

1. Enter the network name exactly as it appears, including capitals and spaces.
2. Enter the password and choose the security type. Most networks use WPA.
3. Download the code and test it with a phone before printing.

Example:

```
in:  Network name Guest Network, password welcome-2026, security WPA
out: WIFI:T:WPA;S:Guest Network;P:welcome-2026;;
```

This is the text stored in the code, shown under Encoded text.

- The password is stored in the code as readable text. Anyone who scans or photographs it can read it, so use it for a guest network and not one you need to keep private.
- A WPA password has 8 to 63 characters. Choose None for an open network with no password.
- Most phone cameras offer to join the network when they see the code. Some older phones need a QR reader app.
- Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.

Input:

- Logo for the centre (optional): one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Network name (SSID) | Text. Accepts {{variables}}. | Guest Network |
| Password | Text. Accepts {{variables}}. | welcome-2026 |
| Security | One of: WPA / WPA2 / WPA3, WEP, None | WPA / WPA2 / WPA3 |
| Hidden network | Turn on only if the router does not broadcast its name. On or off | Off |
| Size | Width and height of the PNG. The SVG and PDF stay sharp at any size. Number, from 64 to 4096 (px) | 512 px |
| Error correction | Higher levels survive more damage or a logo on top, but make a denser code. With a logo the level is raised to High. One of: Low (7 %), Medium (15 %), Quartile (25 %), High (30 %) | Medium (15 %) |
| Quiet zone | The blank border around the code. A module is one small square of the code. Scanners need this border; keep 4 unless space is very tight. Number, from 0 to 20 (modules) | 4 modules |
| Dot style | One of: Squares, Rounded, joined, Dots, Small squares | Squares |
| Corner frame | The outline of the three large corner markers that scanners use to find the code. One of: Square, Rounded, Circle | Square |
| Corner centre | The solid shape in the middle of each corner marker. One of: Square, Rounded, Dot | Square |
| Code colour | Colour | #000000 |
| Gradient | One of: None, Linear, Radial | None |
| Gradient end colour | Colour | #1d4ed8 |
| Gradient angle | Slider from 0 to 360 ° | 45 ° |
| Separate colour for the corners | On or off | Off |
| Corner colour | Colour | #000000 |
| Background | Colour | #ffffff |
| Transparent background | On or off | Off |
| Logo size | Share of the code’s width. Applies when a logo picture is added. Above 25 % many scanners struggle. Slider from 10 to 30 % | 22 % |
| Clear the dots behind the logo | On or off | On |

### Contact QR code

Search name: `vcard-qr` · runs on the device · updates as you type

Makes a QR code that adds a person or business to a phone's contacts when scanned. The details are stored as a vCard, the standard contact card format (.vcf file). Use it on business cards, badges and email signatures.

1. Fill in the details you want to share. A name or an organisation is required.
2. Download the code, or open "vCard file" to save the same contact as contact.vcf for sending by email.

- Every field you fill in makes the code denser. For a small print such as a business card, keep to name, phone, email and website.
- The contact is stored in the code itself, so it cannot be updated after printing.
- A photo cannot be included. The address is saved as a work address.
- Styled dots, pale colours, gradients and logos all make a code harder to read. Check the Test read row under Details, and scan a printed sample with a phone before printing in bulk.

Input:

- Logo for the centre (optional): one file (image/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| First name | Text. Accepts {{variables}}. | Alex |
| Last name | Text. Accepts {{variables}}. | Morgan |
| Organisation | Text. Accepts {{variables}}. | Example Ltd |
| Job title | Text. Accepts {{variables}}. | Product Designer |
| Mobile | Text. Accepts {{variables}}. | +1 555 010 0199 |
| Work phone | Text. Accepts {{variables}}. |  |
| Email | Text. Accepts {{variables}}. | alex@example.com |
| Website | Text. Accepts {{variables}}. | https://example.com |
| Street | Text. Accepts {{variables}}. |  |
| City | Text. Accepts {{variables}}. |  |
| State or region | Text. Accepts {{variables}}. |  |
| Postcode | Text. Accepts {{variables}}. |  |
| Country | Text. Accepts {{variables}}. |  |
| Note | Text. Accepts {{variables}}. |  |
| Size | Width and height of the PNG. The SVG and PDF stay sharp at any size. Number, from 64 to 4096 (px) | 512 px |
| Error correction | Higher levels survive more damage or a logo on top, but make a denser code. With a logo the level is raised to High. One of: Low (7 %), Medium (15 %), Quartile (25 %), High (30 %) | Medium (15 %) |
| Quiet zone | The blank border around the code. A module is one small square of the code. Scanners need this border; keep 4 unless space is very tight. Number, from 0 to 20 (modules) | 4 modules |
| Dot style | One of: Squares, Rounded, joined, Dots, Small squares | Squares |
| Corner frame | The outline of the three large corner markers that scanners use to find the code. One of: Square, Rounded, Circle | Square |
| Corner centre | The solid shape in the middle of each corner marker. One of: Square, Rounded, Dot | Square |
| Code colour | Colour | #000000 |
| Gradient | One of: None, Linear, Radial | None |
| Gradient end colour | Colour | #1d4ed8 |
| Gradient angle | Slider from 0 to 360 ° | 45 ° |
| Separate colour for the corners | On or off | Off |
| Corner colour | Colour | #000000 |
| Background | Colour | #ffffff |
| Transparent background | On or off | Off |
| Logo size | Share of the code’s width. Applies when a logo picture is added. Above 25 % many scanners struggle. Slider from 10 to 30 % | 22 % |
| Clear the dots behind the logo | On or off | On |

### Barcode

Search name: `barcode-generator` · runs on the device · updates as you type

Draws a one-dimensional barcode, the row of bars read by laser and camera scanners, in the format you choose. Use Code 128 for general labels with letters and digits, ITF-14 for shipping cartons, and EAN or UPC for retail products.

1. Enter the value and choose the format. Your scanner or the system you are labelling for decides which one.
2. Read Details to see the check digit that was added or verified.
3. Download the SVG or PDF for print, or the PNG for screens.

Example:

```
in:  Value 590123412345, format EAN-13
out: Encoded value 5901234123457
Check digit 7 (worked out and added for you)
```

- A check digit is an extra character worked out from the others, so a scanner can detect a misread. It is added when you leave it off and verified when you include it.
- Each format takes only certain characters. Code 128: any plain keyboard character, no accented letters. Code 39 and Code 93: capitals, digits, space and - . $ / + %. ITF: an even number of digits. MSI: digits. Codabar: digits and - $ : / . +. Pharmacode: a number from 3 to 131070.
- Codabar gets the start and stop letter A added when you do not give one.
- This draws the bars only. Product numbers for use in shops have to be issued by GS1, the organisation that allocates them.
- Print from the SVG or PDF so the bars stay sharp, and do not crop the blank margin at the sides.

| Option | What it does | Default |
|---|---|---|
| Value | Text. Accepts {{variables}}. | DEVVY-2026-0042 |
| Format | One of: Code 128, Code 39, Code 93, ITF (interleaved 2 of 5), ITF-14, MSI (no check digit), MSI with Mod 10 check, MSI with Mod 11 check, MSI with two Mod 10 checks, MSI with Mod 11 and Mod 10 checks, Codabar, Pharmacode, EAN-13, EAN-8, UPC-A, UPC-E | Code 128 |
| Add a Mod 43 check character | Optional in Code 39. Some industries (health care, defence, automotive labels) require it. On or off | Off |
| The value already ends with its check | Verify the check instead of adding one. On or off | Off |
| Bar width | Width of the narrowest bar in the PNG. The whole barcode gets wider as this goes up. Number, from 1 to 8 (px) | 2 px |
| Bar height | Number, from 20 to 600 (px) | 100 px |
| Margin | Blank space around the bars. Scanners need some on the left and right. Number, from 0 to 100 (px) | 10 px |
| Show the digits below | On or off | On |
| Bar colour | Colour | #000000 |
| Background | Colour | #ffffff |

### 2D barcode

Search name: `barcode-2d` · runs on the device · updates as you type

Draws a two-dimensional barcode: Data Matrix, PDF417, Aztec, MaxiCode, Micro QR, rMQR, Han Xin, DotCode and the stacked codes Code 16K and Codablock F. These hold far more than a row of bars and are what part marking, boarding passes, ID cards, tickets and parcel labels use.

1. Choose the type your scanner or the receiving system asks for, and enter the value.
2. Set the options that appear for that type, such as the Data Matrix shape, PDF417 columns and error correction, or the MaxiCode mode.
3. Download the SVG or PDF for print, or the PNG for screens.

Example:

```
in:  Type Data Matrix, value DEVVY-2026-0042
out: A 16 x 16 module square Data Matrix symbol as PNG, SVG and PDF
```

- Data Matrix: small square or rectangular symbols for parts and electronics. "Rectangle, extended sizes" uses the newer DMRE sizes, which older scanners may not read.
- PDF417: a wide stacked symbol used on boarding passes, driving licences and shipping labels. More columns make it wider and shorter. Error correction 0 to 8: each level doubles the repair data. Compact PDF417 drops the right-hand columns to save width; use it only where the label is clean.
- Aztec: needs no blank border, so it suits tickets and phone screens. Compact holds up to about 90 characters. A rune is a tiny symbol holding a number from 0 to 255.
- MaxiCode: the hexagon code on UPS parcels. Modes 2 (numeric postcode, up to 9 digits) and 3 (letters and digits, up to 6) carry the postcode, 3-digit ISO country number and 3-digit service class in a protected part; mode 4 is free text; mode 5 is free text with stronger error correction; mode 6 programs a scanner. MaxiCode has one fixed size, about 28 x 27 mm, and must be printed at that size.
- Micro QR holds very little (35 digits at most) and has one corner marker. rMQR is a strip-shaped QR code for narrow spaces; pick a size large enough for the value.
- The QR code mode on this screen is the place for ordinary QR codes: it adds content types, colours and a logo.
- A value that does not fit or uses characters the type cannot hold is refused with the reason.
- Check a printed sample with the scanner you will use. The Barcode scanner screen in this app reads Data Matrix, PDF417, Aztec, MaxiCode, Micro QR and rMQR, but not DotCode, Han Xin, Code 16K or Codablock F.

| Option | What it does | Default |
|---|---|---|
| Type | One of: Data Matrix, PDF417, MicroPDF417, Aztec, MaxiCode, QR code (plain), Micro QR code, rMQR (rectangular Micro QR), Han Xin, DotCode, Code 16K (stacked), Codablock F (stacked) | Data Matrix |
| Value | Text. Accepts {{variables}}. | DEVVY-2026-0042 |
| Shape | One of: Square, Rectangle, Rectangle, extended sizes (DMRE) | Square |
| Columns | Data columns across. 0 chooses automatically. PDF417 takes 1 to 30, MicroPDF417 1 to 4. Number, from 0 to 30 | 0 |
| Error correction | One of: Automatic (by amount of data), Level 0 (2 repair codewords), Level 1 (4 repair codewords), Level 2 (8 repair codewords), Level 3 (16 repair codewords), Level 4 (32 repair codewords), Level 5 (64 repair codewords), Level 6 (128 repair codewords), Level 7 (256 repair codewords), Level 8 (512 repair codewords) | Automatic (by amount of data) |
| Row height | Height of each row as a multiple of the module width. 3 is the usual minimum for reliable reading. Number, from 2 to 10 (modules) | 3 modules |
| Compact PDF417 (truncated) | On or off | Off |
| Format | One of: Automatic (compact when it fits), Compact only, Rune (a number 0 to 255) | Automatic (compact when it fits) |
| Error correction | Share of the symbol given to repair data. 23 % is the standard recommendation. Slider from 5 to 95 % | 23 % |
| Mode | One of: 4: free text, 5: free text, stronger error correction, 2: carrier label, numeric postcode, 3: carrier label, letters-and-digits postcode, 6: scanner programming | 4: free text |
| Postcode | Mode 2: up to 9 digits. Mode 3: up to 6 letters and digits. Text. Accepts {{variables}}. | 152382802 |
| Country (ISO 3166 number) | Three digits: 840 is the United States, 826 the United Kingdom, 276 Germany, 356 India. Text. Accepts {{variables}}. | 840 |
| Service class | Three digits set by the carrier. Text. Accepts {{variables}}. | 001 |
| Error correction | Micro QR offers fewer levels at its smallest sizes; a level that does not fit is refused. One of: Low (7 %), Medium (15 %), Quartile (25 %), High (30 %) | Medium (15 %) |
| Size (rows x columns) | One of: 7 x 43, 7 x 59, 7 x 77, 7 x 99, 7 x 139, 9 x 43, 9 x 59, 9 x 77, 9 x 99, 9 x 139, 11 x 27, 11 x 43, 11 x 59, 11 x 77, 11 x 99, 11 x 139, 13 x 27, 13 x 43, 13 x 59, 13 x 77, 13 x 99, 13 x 139, 15 x 43, 15 x 59, 15 x 77, 15 x 99, 15 x 139, 17 x 43, 17 x 59, 17 x 77, 17 x 99, 17 x 139 | 13 x 77 |
| Module size | Width of the narrowest bar or of one dot in the PNG. The SVG and PDF scale to any size. Number, from 1 to 20 (px) | 3 px |
| Margin | Blank space around the symbol, multiplied by the module size. Scanners need a clear border. Number, from 0 to 60 (px) | 4 px |
| Rotation | One of: None, 90° clockwise, 180°, 90° anticlockwise | None |
| Code colour | Colour | #000000 |
| Background | Colour | #ffffff |
| Transparent background | On or off | Off |

### GS1 barcode

Search name: `gs1-barcode` · runs on the device · updates as you type

Draws the barcodes of the GS1 system, which carry labelled data rather than one number: GS1-128 for cartons and pallets, GS1 DataBar for fresh food and coupons, GS1 Data Matrix for medicines and medical devices, and GS1 QR. Each piece of data is introduced by an application identifier (AI), a 2 to 4 digit code that says what follows, such as (01) product number, (10) batch, (17) expiry date.

1. Choose the symbol your trading partner or regulation asks for.
2. Type the data as application identifiers in brackets, each followed by its value: (01)09521234543213(17)271231(10)ABC123.
3. Read Details: each identifier is named and its value shown readably (dates as year-month-day, weights with their decimal point).
4. Download the SVG or PDF for print.

Example:

```
in:  (01)09521234543213(17)271231(10)ABC123
out: (01) GTIN (product number): 09521234543213
(17) Expiry date: 2027-12-31
(10) Batch or lot: ABC123
```

- The data is checked against the GS1 rules before drawing: unknown identifiers, wrong lengths, a wrong GTIN or SSCC check digit, an impossible date and identifiers that may not appear together are refused with the reason.
- Dates are YYMMDD. A day of 00 means the end of the month. Identifiers such as (3103) carry the number of decimal places in their last digit: (3103)000123 is 0.123 kg.
- The brackets are not encoded. Variable-length values are closed with the FNC1 separator automatically where the next identifier needs it.
- GS1 DataBar Omnidirectional, Truncated, Stacked and Limited hold a GTIN only, written as (01) and 14 digits. Limited needs a GTIN that starts with 0 or 1. Expanded and Expanded Stacked take other identifiers too; "Segments per row" sets how wide the stacked form is.
- SSCC-18 takes (00) and 17 digits and adds the check digit, or 18 digits and verifies it.
- Details names about 100 common identifiers. One that is valid but not in that list is still drawn and marked as not in the built-in list.
- Product and company numbers must be issued by GS1. This tool draws the symbol; it does not allocate numbers.

| Option | What it does | Default |
|---|---|---|
| Symbol | One of: GS1-128, SSCC-18 (logistics unit), GS1 DataBar Omnidirectional, GS1 DataBar Stacked, GS1 DataBar Stacked Omnidirectional, GS1 DataBar Truncated, GS1 DataBar Limited, GS1 DataBar Expanded, GS1 DataBar Expanded Stacked, GS1 Data Matrix, GS1 QR code, GS1 DotCode | GS1-128 |
| GS1 data | Application identifiers in brackets, each followed by its value. Text. Accepts {{variables}}. | (01)09521234543213(17)271231(10)ABC123 |
| Bar height | Height of the bars in the PNG. On a printed GS1-128 carton label the bars are normally 32 mm tall. Number, from 20 to 1200 (px) | 100 px |
| Show the data below the bars | On or off | On |
| Segments per row | An even number. Fewer segments make a narrower, taller symbol. Number, from 2 to 22 | 4 |
| Error correction | One of: Low (7 %), Medium (15 %), Quartile (25 %), High (30 %) | Medium (15 %) |
| Module size | Width of the narrowest bar or of one dot in the PNG. The SVG and PDF scale to any size. Number, from 1 to 20 (px) | 3 px |
| Margin | Blank space around the symbol, multiplied by the module size. Scanners need a clear border. Number, from 0 to 60 (px) | 4 px |
| Rotation | One of: None, 90° clockwise, 180°, 90° anticlockwise | None |
| Code colour | Colour | #000000 |
| Background | Colour | #ffffff |
| Transparent background | On or off | Off |

### Postal barcode

Search name: `postal-barcode` · runs on the device · updates as you type

Draws the barcodes that postal services print on envelopes and parcels to sort mail by machine: USPS Intelligent Mail, POSTNET and PLANET, Royal Mail 4-State and Mailmark, PostNL KIX, Australia Post, Japan Post, and Deutsche Post Identcode and Leitcode.

1. Choose the postal code type and enter the value in the form shown under the Value box for that type.
2. Download the SVG or PDF and place it on the mail piece at the size the postal service specifies.

Example:

```
in:  Type USPS POSTNET, value 012345678
out: A POSTNET symbol for ZIP+4 01234-5678 with its check digit added
```

- USPS Intelligent Mail: 20 digits (2-digit barcode identifier whose second digit is 0 to 4, 3-digit service type, 6 or 9-digit mailer ID, then the serial number), followed by the ZIP code as 0, 5, 9 or 11 digits.
- POSTNET takes a 5, 9 or 11-digit ZIP code; PLANET takes 11 or 13 digits. Both get their check digit added. USPS replaced them with Intelligent Mail in 2013; use them only for systems that still ask for them.
- Royal Mail 4-State (RM4SCC): the postcode without its space followed by the two-character delivery point, in capitals. KIX is the Dutch form of the same code without a check character.
- Australia Post: a 2-digit format code (11 standard, 59 customer barcode 2, 62 customer barcode 3, 45 reply paid), the 8-digit delivery point identifier, then customer text for formats 59 and 62.
- Identcode takes 11 digits and Leitcode 13; the check digit is added. With 12 or 14 digits it is used as given.
- These symbols have exact printed sizes and positions set by each postal service. The drawing is to the standard proportions; check the service’s specification before a mailing.
- The Barcode scanner screen in this app does not read 4-state postal codes.

| Option | What it does | Default |
|---|---|---|
| Type | One of: USPS Intelligent Mail (IMb), USPS POSTNET, USPS PLANET, Royal Mail 4-State (RM4SCC), Royal Mail Mailmark (2D), PostNL KIX, Australia Post 4-State, Japan Post 4-State, Deutsche Post Identcode, Deutsche Post Leitcode | USPS Intelligent Mail (IMb) |
| Value | Intelligent Mail: 20 digits then the ZIP code. POSTNET: 5, 9 or 11 digits. Royal Mail and KIX: capitals and digits without spaces. Identcode: 11 digits. Leitcode: 13 digits. Text. Accepts {{variables}}. | 0123456709498765432101234567891 |
| Mailmark size | One of: Type 7 (24 x 24 modules), Type 9 (32 x 32 modules), Type 29 (16 x 48 modules) | Type 9 (32 x 32 modules) |
| Show the value below | On or off | Off |
| Bar height | Number, from 20 to 1200 (px) | 100 px |
| Module size | Width of the narrowest bar or of one dot in the PNG. The SVG and PDF scale to any size. Number, from 1 to 20 (px) | 3 px |
| Margin | Blank space around the symbol, multiplied by the module size. Scanners need a clear border. Number, from 0 to 60 (px) | 4 px |
| Rotation | One of: None, 90° clockwise, 180°, 90° anticlockwise | None |
| Code colour | Colour | #000000 |
| Background | Colour | #ffffff |
| Transparent background | On or off | Off |

### Label sheet from a list

Search name: `barcode-labels` · runs on the device · press Run

Turns a list into a sheet of labels to print: each row becomes a label with a barcode or QR code and a few lines of text, placed exactly on an Avery or A4 label sheet, a thermal roll label or a grid you measure yourself. Use it for stock and shelf labels, asset tags, QR stickers and address labels.

1. Add a CSV, Excel or JSON file, or paste CSV with a header row. Press Sample to see one.
2. Choose the label sheet. Thermal sizes make one label per page, for label printers such as Zebra, TSC or Brother.
3. Choose the code type and say what goes in it, such as {sku} or https://example.com/asset/{id}. Leave it empty to use the first column.
4. Write the text lines, one per line, such as {name} and Price {price}. Leave it empty to print the other columns.
5. Press Run and download the PDF. Print it at 100 % (Actual size), never Fit to page, so the labels line up.

Example:

```
in:  sku,name
SKU-10001,Blue mug
SKU-10002,Green mug
out: A PDF with two labels on the first L7160 sheet: a QR code holding SKU-10001 next to the text "Blue mug", and the same for SKU-10002.
```

- Placeholders name a column in curly braces: {name}. Capitals, spaces and punctuation in column names are ignored, so {employee id} finds "Employee_ID". {n} is the row number. Filters change a value: {name|upper}, {code|first:6}, {date|date:DD-MM-YYYY}.
- Copies prints each row several times. Copies from a column takes the count from that column instead, for example a quantity.
- Labels already used on the first sheet: the number of positions to leave blank at the top left, so a partly used sheet can go back in the printer. Positions are counted along each row.
- Codes are drawn as vector shapes, so they stay sharp on any printer. Linear barcodes stretch to the label width; keep them wide enough for your scanner (about 0.25 mm per bar or more). A value a code cannot hold, such as letters in an EAN-13, is listed under Problems and that label is left without a code.
- Text shrinks to fit the label, down to 4 pt. Characters the built-in fonts do not have print as question marks.
- Check the first sheet on plain paper held against a label sheet before printing a whole batch. Printers differ by a millimetre or so; the custom grid lets you adjust the margins.
- Everything is made on this device; the list is not uploaded.

Input:

- List (CSV, Excel or JSON): one file (.csv, .tsv, .txt, .xlsx, .xlsm, .xls, .ods, .json). Drop, browse or paste.
- Or paste CSV: text (csv). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Label sheet | One of: Avery 5160 / 8160 (Letter, 30 per sheet, 2 5/8 x 1 in), Avery 5161 (Letter, 20 per sheet, 4 x 1 in), Avery 5163 / 8163 (Letter, 10 per sheet, 4 x 2 in), Avery 5164 (Letter, 6 per sheet, 4 x 3 1/3 in), Avery 5167 (Letter, 80 per sheet, 1 3/4 x 1/2 in), Avery 22806 (Letter, 12 per sheet, 2 x 2 in squares), Avery L7160 (A4, 21 per sheet, 63.5 x 38.1 mm), Avery L7161 (A4, 18 per sheet, 63.5 x 46.6 mm), Avery L7163 (A4, 14 per sheet, 99.1 x 38.1 mm), Avery L7165 (A4, 8 per sheet, 99.1 x 67.7 mm), Avery L7173 (A4, 10 per sheet, 99.1 x 57 mm), Avery L7651 (A4, 65 per sheet, 38.1 x 21.2 mm), A4, 24 per sheet (3 x 8, 70 x 37 mm, no margins), A4, 40 per sheet (4 x 10, 52.5 x 29.7 mm, no margins), A4, 65 per sheet (5 x 13, 38 x 21 mm), Thermal roll, 50 x 25 mm, Thermal roll, 38 x 25 mm, Thermal roll, 40 x 30 mm, Thermal roll, 57 x 32 mm, Thermal roll, 100 x 50 mm, Thermal roll, 2 x 1 in, Thermal shipping label, 4 x 6 in, Thermal shipping label, 100 x 150 mm, Custom grid (measure your sheet) | Avery L7160 (A4, 21 per sheet, 63.5 x 38.1 mm) |
| Page size | One of: A4, US Letter, A5, US Legal, Custom | A4 |
| Page width | Number, from 10 (mm) | 210 mm |
| Page height | Number, from 10 (mm) | 297 mm |
| Labels across | Number, from 1 to 20 | 3 |
| Labels down | Number, from 1 to 40 | 8 |
| Label width | Number, from 5 (mm) | 70 mm |
| Label height | Number, from 5 (mm) | 37 mm |
| Top margin | Number, from 0 (mm) | 0.5 mm |
| Left margin | Number, from 0 (mm) | 0 mm |
| Gap between columns | Number, from 0 (mm) | 0 mm |
| Gap between rows | Number, from 0 (mm) | 0 mm |
| Code | One of: QR code, Code 128 (any text, stock and asset tags), EAN-13 (retail), UPC-A (retail, US), Code 39, ITF-14 (cartons), GS1-128, Data Matrix, None (text only, address labels) | QR code |
| Code value | Columns in curly braces. Text around them is kept, for example https://example.com/asset/{id}. Text. Accepts {{variables}}. |  |
| Text lines | One line per line. Empty: the other columns, up to three. Text. Accepts {{variables}}. |  |
| Print the value under the bars | On or off | On |
| Code position | One of: Automatic, Code on the left, text on the right, Code on top, text below | Automatic |
| Text size | The largest size; longer text is made smaller to fit. Number, from 4 to 72 (pt) | 10 pt |
| Text alignment | One of: Centred, Left | Centred |
| Bold text | On or off | Off |
| Copies of each row | Number, from 1 to 1000 | 1 |
| Copies from a column | The name of a column holding how many labels each row needs. Overrides Copies. Text. Accepts {{variables}}. |  |
| Labels already used on the first sheet | Number, from 0 | 0 |
| Inner margin | Blank space kept inside each label edge. Number, from 0 to 20 (mm) | 2 mm |
| Draw label outlines | Thin grey borders: useful on a test print on plain paper, and as cut lines. On or off | Off |

### EAN barcode

Search name: `ean-barcode` · runs on the device · updates as you type

Draws an EAN barcode, the product code on retail goods in most of the world (also called GTIN). EAN-13 has 13 digits; EAN-8 is a short 8-digit form for small packs. Books use it too, as ISBN.

1. Type the digits. Leave the last (check) digit off to have it worked out, or include it to have it checked.
2. Read Details for the check digit, then download the SVG or PDF for print.

Example:

```
in:  590123412345
out: Encoded value 5901234123457
Check digit 7 (worked out and added for you)
```

- The check digit is worked out by weighting the digits 3 and 1 in turn from the right, adding them up, and taking what is needed to reach the next multiple of 10.
- If the last digit of a full code is wrong you get an error naming the digit it should be, which usually points to a typing mistake.
- The length decides the type: 7 or 8 digits make EAN-8, 12 or 13 make EAN-13. Spaces and hyphens are ignored.
- Details also says when a number is an ISBN (starts 978 or 979), an ISSN (977) or an in-store code (starts with 2).
- To sell in shops, the number has to be issued to you by GS1. This tool only draws it.

| Option | What it does | Default |
|---|---|---|
| Digits | 12 or 13 digits for EAN-13, 7 or 8 for EAN-8. Text. Accepts {{variables}}. | 590123412345 |
| Bar width | Width of the narrowest bar in the PNG. The whole barcode gets wider as this goes up. Number, from 1 to 8 (px) | 2 px |
| Bar height | Number, from 20 to 600 (px) | 100 px |
| Margin | Blank space around the bars. Scanners need some on the left and right. Number, from 0 to 100 (px) | 10 px |
| Show the digits below | On or off | On |
| Bar colour | Colour | #000000 |
| Background | Colour | #ffffff |

### UPC barcode

Search name: `upc-barcode` · runs on the device · updates as you type

Draws a UPC barcode, the 12-digit product code used on retail goods in the United States and Canada (UPC-A), or its compressed 8-digit form for small packs (UPC-E).

1. Type the digits. For UPC-A, enter 11 digits to have the check digit added, or all 12 to have it checked.
2. For the short form, set Symbol to UPC-E. You can enter the UPC-E digits, or a full UPC-A number to have it shortened.

Example:

```
in:  03600029145
out: Encoded value 036000291452
Check digit 2 (worked out and added for you)
```

- UPC-E is not a different number. It is the same UPC-A number with a run of zeros squeezed out, so only numbers with zeros in the right places have one. Details shows the full UPC-A number it stands for.
- UPC-E takes 6 digits, 7 (a leading 0 or 1, then 6 digits) or 8 with the check digit.
- A UPC-A number is the same as an EAN-13 with a 0 in front. Details shows that form.
- To sell in shops, the number has to be issued to you by GS1. This tool only draws it.

| Option | What it does | Default |
|---|---|---|
| Digits | UPC-A: 11 digits, or 12 with the check digit. UPC-E: 6, 7 or 8 digits. Text. Accepts {{variables}}. | 03600029145 |
| Symbol | One of: UPC-A, UPC-E (short form) | UPC-A |
| Bar width | Width of the narrowest bar in the PNG. The whole barcode gets wider as this goes up. Number, from 1 to 8 (px) | 2 px |
| Bar height | Number, from 20 to 600 (px) | 100 px |
| Margin | Blank space around the bars. Scanners need some on the left and right. Number, from 0 to 100 (px) | 10 px |
| Show the digits below | On or off | On |
| Bar colour | Colour | #000000 |
| Background | Colour | #ffffff |

## QR Scanner

Read QR codes, Data Matrix, PDF417, Aztec and retail and industrial barcodes live with the camera, from a picture or screenshot, or from an image on the clipboard. Several codes in one picture are all read, each with its type. Nothing leaves this device.

Reads QR codes and other barcodes and shows what each contains and which type it is, using the camera, a picture file or screenshot, or an image on the clipboard. Use it to check where a code leads before opening it, or to read a code that is on your own screen.

1. Camera: press Start camera, allow access when asked, and hold the code in view. It stops at the first code unless "Keep scanning after a code is found" is on.
2. Picture: switch to Picture and choose a file, or drop one onto the screen.
3. Screenshot or copied image: press Ctrl+V (⌘V on a Mac) anywhere on this screen, or use "Paste picture".
4. Read the Result panel. It names the kind of content (web address, Wi-Fi network, contact, payment request and so on) and lets you copy it or open a link.

- The video and pictures are read on this device. Nothing is recorded or uploaded.
- Scanning does not open anything. Read the address before you open a link from a code you do not trust.
- Reads QR, Micro QR, rMQR, Data Matrix, PDF417 (and Compact and Micro PDF417), Aztec, MaxiCode, EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, Code 93, Codabar, ITF and GS1 DataBar. The reader is ZXing, built into the app, so it works the same in every browser and offline.
- Every code in a picture is read (up to 64), and the camera reads several codes in view at once. Each result shows its type; for QR, Aztec and PDF417 also the version and error correction level. A code holding GS1 data is marked as GS1 content and shown with its application identifiers in brackets, such as (01)09521234543213(10)ABC123.
- If nothing is found, try a sharper, straighter picture that shows the whole code with its blank border. Postal codes made of tall and short bars (Intelligent Mail, Royal Mail, PostNet) and DotCode, Han Xin and Code 16K are not read.
- If the full reader cannot start (WebAssembly blocked), "Reads:" says so and only QR codes are read.
- The camera needs permission and a secure (https) page or the desktop app. If several cameras are found you can choose between them, and a light button appears on phones that support it.
- The last 50 results are listed until you leave the screen.

Also found by searching for: Read a QR code (`qr-scanner`), Barcode scanner (`barcode-scanner`).

## Random

Random numbers, picks from a list, names, colours and dice, drawn from the system’s secure random source.

### Number

Search name: `random-number` · runs on the device · updates as you type

Draws one or many random numbers between two limits, whole or decimal. Use it for raffles, sampling, picking a row or making test data.

1. Enter the lowest and highest value. Both can be drawn.
2. Set how many you want, and turn on "No repeats" for a draw where each number can come up once.
3. Press Run for a fresh draw.

- Numbers come from the system's secure random source and every value in the range is equally likely.
- There is no seed, so a draw cannot be repeated. Copy or download a result you need to keep.
- For whole numbers, limits with decimals are rounded inward: 1.5 to 4.5 draws from 2, 3 and 4.
- Up to 10,000 numbers at a time. "No repeats" is for whole numbers only and cannot ask for more numbers than the range holds.

| Option | What it does | Default |
|---|---|---|
| From | Number | 1 |
| To | Number | 100 |
| How many | Number, from 1 to 10000 | 1 |
| Type | One of: Whole, Decimal | Whole |
| Decimal places | Number, from 1 to 12 | 2 |
| No repeats | Every number appears at most once, like drawing numbered balls without putting them back. On or off | Off |
| Sort the results | On or off | Off |

### Pick from a list

Search name: `random-picker` · runs on the device · updates as you type

Picks one or more winners from a list, shuffles the whole list into a random order, or deals it into teams. Use it for prize draws, choosing who goes first or splitting a group.

1. Paste the list with one item per line.
2. Choose Pick, Shuffle all or Make teams.
3. Set how many to pick, or the number of teams. Press Run to draw again.

- Every item has the same chance. Blank lines are ignored and spaces at the ends of a line are trimmed.
- A name that appears twice has two entries unless you turn on "Ignore duplicate lines".
- Picks are all different unless you allow the same item twice.
- Teams are dealt out in turn after a shuffle, so their sizes differ by at most one.
- Nothing is recorded. Copy the result if you need proof of a draw.

Input:

- List, one item per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Do | One of: Pick, Shuffle all, Make teams | Pick |
| How many to pick | Number, from 1 to 100000 | 1 |
| Allow the same item twice | On or off | Off |
| Number of teams | Number, from 2 | 2 |
| Ignore duplicate lines | Off, an item listed twice has twice the chance. On, each different line counts once. On or off | Off |

### Name

Search name: `random-name` · runs on the device · updates as you type

Makes up realistic names, usernames and email addresses for test data, mock-ups and placeholders, in the style of ten regions.

- Names are combined at random from lists of common first and last names, so one can match a real person by chance.
- Usernames are built from the name. Email addresses use example.com, a domain reserved for examples that never receives mail.
- Up to 5,000 at a time. "Name, username and email" gives a table you can download as CSV.

| Option | What it does | Default |
|---|---|---|
| Generate | One of: Full name, First name, Last name, Username, Name, username and email | Full name |
| Names typical for | One of: Anyone, Women, Men | Anyone |
| Region | One of: English, British, Indian, German, French, Spanish, Italian, Brazilian, Dutch, Japanese | English |
| How many | Number, from 1 to 5000 | 10 |

### Colour

Search name: `random-color` · runs on the device · updates as you type

Generates random colours and shows them as swatches with their HEX, RGB and HSL codes, plus a ready-made block of CSS variables. Use it for placeholder palettes, chart colours or inspiration.

- Kind narrows the range: Vivid is strongly saturated, Pastel is pale and soft, Light and Dark stay near white and black, and Grey has no hue.
- HEX, RGB and HSL are three ways of writing the same colour. HSL values are rounded to whole numbers, so they can be off by a shade when converted back.
- The colours are independent picks, not a matched palette. Up to 200 at a time.

| Option | What it does | Default |
|---|---|---|
| How many | Number, from 1 to 200 | 6 |
| Kind | One of: Any colour, Vivid, Pastel, Light, Dark, Grey | Any colour |

### Dice

Search name: `dice-roller` · runs on the device · updates as you type

Rolls dice written in the notation used by tabletop games: 2d6 means two six-sided dice added together, and 2d6+3 adds 3 to the total. Any number of sides works, so it also serves as a coin (d2) or percentile die (d%).

Example:

```
in:  4d6kh3
out: Total 14
Dice [6, 5, (2), 3]
```

Your roll will differ. The die in brackets was dropped.

- Join terms with + or -, for example 2d6+1d4-1. A d on its own means one die, and d% is a 100-sided die.
- kh keeps the highest dice and kl the lowest: 4d6kh3 rolls four and keeps the best three. dl and dh drop the lowest or highest instead.
- Limits: 1 to 1,000 dice per term, 2 to 1,000,000 sides, and up to 1,000 rolls.
- The average over many rolls is not shown when dice are kept or dropped.

| Option | What it does | Default |
|---|---|---|
| Dice | kh3 keeps the highest 3 dice, kl1 keeps the lowest, dl1 drops the lowest. Text. Accepts {{variables}}. | 2d6+3 |
| Number of rolls | Rolls the whole expression this many times and lists each total. Number, from 1 to 1000 | 1 |

## Repayment Calculator

Loan repayments with a full amortisation schedule on real dates: weekly to yearly payments, compounding, interest-only periods, balloon, extra repayments, fees and rate changes. Solves for payment, amount, rate or term, shows the APR, compares two scenarios, and exports CSV, Excel, PDF and JSON.

Works out the repayments on a loan and lists every payment with its date, interest, principal and remaining balance. Use it to see what a loan costs in total, what extra repayments save, or to compare two offers.

1. Under Calculate choose what to work out: the Payment, or the Loan amount, Rate or Term that fits a payment you want to make.
2. Enter the loan amount, the interest rate per year, the term, how often you pay and the start date. The first payment falls one period after the start date.
3. Add what applies: an extra amount with each payment, one-off extra repayments, rate changes from a given payment number, interest-only payments at the start, a balloon (an amount left to pay with the last payment), an upfront fee and a fee per payment.
4. Read the payment, total interest, total paid and payoff date at the top. View the schedule as every payment, by year or as a chart, and copy it or export CSV, Excel, PDF or JSON.
5. Choose Compare to copy the loan into Scenario B, change it, and see the two side by side with the differences.

- Amounts are rounded to the smallest unit of the currency at every payment, as a lender does, and the last payment absorbs the rounding. A lender's own schedule can still differ by small amounts, because lenders count days and round in their own ways. Treat the result as an estimate, not a quotation.
- APR (annual percentage rate) is the yearly rate that the payments and fees together amount to: the rate per period found from all the cash flows, multiplied by the number of payments per year. The "effective" rate compounds that same period rate over a year. With no fees, reducing-balance interest and compounding set to "Same as payments", the APR comes out at the rate entered, give or take the rounding of payments.
- Flat interest charges interest on the original amount for the whole term, so the real cost is much higher than the quoted rate; compare the APR. Extra repayments and interest-only periods do not apply to flat loans and are disabled.
- After a rate change the payment is worked out again for the remaining term. After a one-off repayment you choose between keeping the payment and finishing sooner, or keeping the term and paying less.
- When solving for the loan amount, rate or term, the payment you enter excludes fees and extra repayments. A payment that only covers the interest is refused, because the loan would never be repaid.
- Payments on monthly or longer periods keep the day of the month of the start date, moved to the last day in shorter months. No allowance is made for weekends or holidays.
- Limits: at most 5,200 payments; the balloon must be smaller than the loan amount; the interest-only period must be shorter than the term.
- The PDF is made by the Devvy backend when it is running, otherwise on this device.

## Scientific Calculator

Type or tap an expression: trigonometry, logs, complex numbers, matrices, units, variables, memory and saved history, with a graphing tab that plots functions of x.

A scientific calculator that works on whole expressions you type or tap, such as 2 * sin(30) + sqrt(16), and keeps a history of results. It also handles variables, your own functions, complex numbers, matrices and units, and has a Graph tab that plots functions of x.

1. Type an expression or tap the keys. The answer appears as you type; press Enter or = to add it to the history.
2. Reuse results: ans is the last answer, the up and down arrows recall earlier entries, and clicking a line in History puts it back.
3. Store a value with a name, for example rate = 0.07, and use the name in later sums. Define a function with f(x) = x^2 + 1.
4. Memory: M+ adds the current result to memory and M− subtracts it, MR inserts it and MC clears it.
5. To draw a graph, open the Graph tab and type a formula in x after "y =". Drag to move, scroll to zoom, and move the pointer over the graph to read values.

Example:

```
in:  2 * sin(30) + sqrt(16)
out: 5
```

In Degrees mode, where sin(30) is 0.5.

- Set Degrees or Radians at the top right before using sin, cos and tan. The setting also applies to the graph.
- The ln key is the natural logarithm and types log( ; the log key is base 10 and types log10( . Factorial is n!, and nCr and nPr type combinations( and permutations( , each taking n and r separated by a comma.
- Units convert with "to", for example 90 km/h to m/s or 72 degF to degC. Matrices use square brackets with ; between rows: [1, 2; 3, 4]. The Examples tab lists more.
- Results are shown to 12 significant digits. For exact large whole numbers use bignumber, for example bignumber(2)^200.
- The graph marks where each curve crosses zero inside the view, and its buttons fit the height to the curves, set the same scale on both axes, and save the picture as PNG or the values as CSV.
- History (the last 200 lines), variables and graph curves are saved on this device and return next time. Functions you define are not saved.

Also found by searching for: Scientific calculator (`scientific-calculator`), Scientific calculator with history and memory (`scientific-calculator-pro`).

## Tone and Noise

Play a steady tone or white, pink or brown noise, and save either as a WAV file.

Plays a steady tone at a frequency you choose, or continuous white, pink or brown noise, and saves either as a WAV audio file. Use a tone to test speakers and hearing range or to tune an instrument, and noise to mask background sound or test audio equipment.

1. Tone: choose the Tone tab, set the frequency in Hz (hertz, vibrations per second) by typing, dragging the slider or picking a preset, choose a waveform, and press Play.
2. Noise: choose the Noise tab, pick a colour and press Play.
3. Set the volume with the slider. Changes apply while the sound plays.
4. To save a file, set its length in seconds and press Download WAV.

- Start quietly, especially with headphones. Loud steady tones can damage hearing and small speakers.
- Tones cover 20 Hz to 20,000 Hz, roughly the range of human hearing. Laptop and phone speakers cannot reproduce the lowest notes, and many adults cannot hear the highest.
- The nearest musical note is shown with how far off it is in cents (hundredths of a semitone), taking A4 as 440 Hz. Snap moves to that note exactly, and ÷2 and ×2 move down or up an octave.
- Waveform changes the character of a tone: sine is pure, triangle is slightly brighter, and square and sawtooth are harsh and buzzy.
- White noise is a bright hiss, pink noise is softer and more even like steady rain, and brown noise is a deep rumble.
- Files are 16-bit WAV at 44.1 kHz and up to 600 seconds long. Tones are mono; noise can be stereo. The expected file size is shown before you download.

Also found by searching for: Tone generator (`tone-generator`), Noise generator (`noise-generator`).

## Unit Converter

Convert between 295 units in 26 categories, from length, weight and temperature to fuel economy, torque, data rate, cooking measures and typography. Every unit is shown at once, with the precision you choose. Factors are the exact SI and international definitions.

### Any unit

Search name: `unit-converter` · runs on the device · updates as you type

Converts a value from one unit to another of the same kind, and shows it in every other unit of that kind at once. It covers everyday measures such as length, weight and temperature, and technical ones such as pressure, torque, data rate and radiation dose.

1. Choose the kind of unit, for example Pressure.
2. Enter the value and choose the units under From and To.
3. Read the first result for that conversion; the rows below show every other unit. Open "All units (table)" to download the list as CSV.

Example:

```
in:  Kind of unit: Length. Value 1, from Metre to Foot
out: 3.280839895 ft
```

- Each value is converted to a base unit and then to the target, using the exact international definitions (for example 1 inch = 25.4 mm, 1 lb = 0.45359237 kg).
- Units can only be converted within one kind. Cooking measures are volumes, so cups cannot be turned into grams.
- Some units rest on an assumption that is given in their name: a month is the average month (30.44 days), a year is 365.2425 days, em and rem are 16 px, a pixel is a CSS pixel at 96 per inch, and Mach is the speed of sound at sea level and 15 °C.
- Fuel economy in L/100 km and in mpg or km/L run in opposite directions, so 0 cannot be converted between them. Temperatures below absolute zero are rejected.
- Results are accurate to about 15 significant digits. The Precision option only changes how many are shown.

| Option | What it does | Default |
|---|---|---|
| Kind of unit | One of: Length, Weight, Area, Volume, Temperature, Speed, Data size, Time, Pressure, Energy, Power, Angle, Fuel economy, Frequency, Force, Torque, Density, Flow rate, Light (illuminance and luminance), Data rate, Cooking measures, Typography and screen, Acceleration, Electric charge, Viscosity (dynamic), Radiation dose | Length |
| Value | Number | 1 |
| From | One of: Ångström (Å), Nanometre (nm), Micrometre (µm), Millimetre (mm), Centimetre (cm), Metre (m), Kilometre (km), Thou (mil) (mil), Inch (in), Foot (ft), Yard (yd), Mile (mi), Fathom (ftm), Furlong (fur), Nautical mile (nmi), Astronomical unit (au), Light year (ly), Parsec (pc) | Metre (m) |
| To | One of: Ångström (Å), Nanometre (nm), Micrometre (µm), Millimetre (mm), Centimetre (cm), Metre (m), Kilometre (km), Thou (mil) (mil), Inch (in), Foot (ft), Yard (yd), Mile (mi), Fathom (ftm), Furlong (fur), Nautical mile (nmi), Astronomical unit (au), Light year (ly), Parsec (pc) | Foot (ft) |
| From | One of: Microgram (µg), Milligram (mg), Gram (g), Kilogram (kg), Tonne (t), Ounce (oz), Pound (lb), Stone (st), US ton (short) (ton), UK ton (long) (ton), Carat (ct), Troy ounce (oz t), Tola (tola), Grain (gr), Quintal (q), Atomic mass unit (u) | Kilogram (kg) |
| To | One of: Microgram (µg), Milligram (mg), Gram (g), Kilogram (kg), Tonne (t), Ounce (oz), Pound (lb), Stone (st), US ton (short) (ton), UK ton (long) (ton), Carat (ct), Troy ounce (oz t), Tola (tola), Grain (gr), Quintal (q), Atomic mass unit (u) | Pound (lb) |
| From | One of: Square millimetre (mm²), Square centimetre (cm²), Square metre (m²), Hectare (ha), Square kilometre (km²), Square inch (in²), Square foot (ft²), Square yard (yd²), Acre (ac), Square mile (mi²), Are (a), Cent (1/100 acre) (cent), Guntha (guntha) | Square metre (m²) |
| To | One of: Square millimetre (mm²), Square centimetre (cm²), Square metre (m²), Hectare (ha), Square kilometre (km²), Square inch (in²), Square foot (ft²), Square yard (yd²), Acre (ac), Square mile (mi²), Are (a), Cent (1/100 acre) (cent), Guntha (guntha) | Square foot (ft²) |
| From | One of: Millilitre (mL), Centilitre (cL), Litre (L), Cubic metre (m³), Cubic centimetre (cm³), Cubic inch (in³), Cubic foot (ft³), US teaspoon (tsp), US tablespoon (tbsp), US fluid ounce (fl oz), US cup (cup), US pint (pt), US quart (qt), US gallon (gal), UK fluid ounce (fl oz), UK pint (pt), UK gallon (gal), Metric cup (cup), Cubic yard (yd³), Oil barrel (bbl) | Litre (L) |
| To | One of: Millilitre (mL), Centilitre (cL), Litre (L), Cubic metre (m³), Cubic centimetre (cm³), Cubic inch (in³), Cubic foot (ft³), US teaspoon (tsp), US tablespoon (tbsp), US fluid ounce (fl oz), US cup (cup), US pint (pt), US quart (qt), US gallon (gal), UK fluid ounce (fl oz), UK pint (pt), UK gallon (gal), Metric cup (cup), Cubic yard (yd³), Oil barrel (bbl) | US gallon (gal) |
| From | One of: Celsius (°C), Fahrenheit (°F), Kelvin (K), Rankine (°R), Réaumur (°Ré) | Celsius (°C) |
| To | One of: Celsius (°C), Fahrenheit (°F), Kelvin (K), Rankine (°R), Réaumur (°Ré) | Fahrenheit (°F) |
| From | One of: Metres per second (m/s), Kilometres per hour (km/h), Miles per hour (mph), Feet per second (ft/s), Knot (kn), Mach (sea level, 15 °C) (Ma), Speed of light (c) | Kilometres per hour (km/h) |
| To | One of: Metres per second (m/s), Kilometres per hour (km/h), Miles per hour (mph), Feet per second (ft/s), Knot (kn), Mach (sea level, 15 °C) (Ma), Speed of light (c) | Miles per hour (mph) |
| From | One of: Bit (bit), Byte (B), Kilobyte (1000) (kB), Megabyte (MB), Gigabyte (GB), Terabyte (TB), Petabyte (PB), Kibibyte (1024) (KiB), Mebibyte (MiB), Gibibyte (GiB), Tebibyte (TiB), Pebibyte (PiB), Kilobit (kbit), Megabit (Mbit), Gigabit (Gbit) | Gigabyte (GB) |
| To | One of: Bit (bit), Byte (B), Kilobyte (1000) (kB), Megabyte (MB), Gigabyte (GB), Terabyte (TB), Petabyte (PB), Kibibyte (1024) (KiB), Mebibyte (MiB), Gibibyte (GiB), Tebibyte (TiB), Pebibyte (PiB), Kilobit (kbit), Megabit (Mbit), Gigabit (Gbit) | Gibibyte (GiB) |
| From | One of: Millisecond (ms), Second (s), Minute (min), Hour (h), Day (d), Week (wk), Month (average) (mo), Year (365.2425 days) (yr), Microsecond (µs), Nanosecond (ns), Fortnight (fn), Decade (dec), Century (c) | Hour (h) |
| To | One of: Millisecond (ms), Second (s), Minute (min), Hour (h), Day (d), Week (wk), Month (average) (mo), Year (365.2425 days) (yr), Microsecond (µs), Nanosecond (ns), Fortnight (fn), Decade (dec), Century (c) | Minute (min) |
| From | One of: Pascal (Pa), Kilopascal (kPa), Bar (bar), Atmosphere (atm), Pound per square inch (psi), Millimetre of mercury (mmHg), Inch of mercury (inHg), Hectopascal (millibar) (hPa), Megapascal (MPa), Torr (Torr), Kilogram-force per cm² (kgf/cm²), Metre of water (mH₂O) | Bar (bar) |
| To | One of: Pascal (Pa), Kilopascal (kPa), Bar (bar), Atmosphere (atm), Pound per square inch (psi), Millimetre of mercury (mmHg), Inch of mercury (inHg), Hectopascal (millibar) (hPa), Megapascal (MPa), Torr (Torr), Kilogram-force per cm² (kgf/cm²), Metre of water (mH₂O) | Pound per square inch (psi) |
| From | One of: Joule (J), Kilojoule (kJ), Calorie (cal), Kilocalorie (food calorie) (kcal), Watt hour (Wh), Kilowatt hour (kWh), British thermal unit (BTU), Electronvolt (eV), Megajoule (MJ), Foot-pound (ft⋅lbf), Therm (US) (thm), Tonne of oil equivalent (toe), Ton of TNT (tTNT) | Kilowatt hour (kWh) |
| To | One of: Joule (J), Kilojoule (kJ), Calorie (cal), Kilocalorie (food calorie) (kcal), Watt hour (Wh), Kilowatt hour (kWh), British thermal unit (BTU), Electronvolt (eV), Megajoule (MJ), Foot-pound (ft⋅lbf), Therm (US) (thm), Tonne of oil equivalent (toe), Ton of TNT (tTNT) | Kilojoule (kJ) |
| From | One of: Watt (W), Kilowatt (kW), Megawatt (MW), Horsepower (mechanical) (hp), Horsepower (metric) (PS), BTU per hour (BTU/h), Gigawatt (GW), Milliwatt (mW), Ton of refrigeration (TR), Kilocalorie per hour (kcal/h) | Kilowatt (kW) |
| To | One of: Watt (W), Kilowatt (kW), Megawatt (MW), Horsepower (mechanical) (hp), Horsepower (metric) (PS), BTU per hour (BTU/h), Gigawatt (GW), Milliwatt (mW), Ton of refrigeration (TR), Kilocalorie per hour (kcal/h) | Horsepower (mechanical) (hp) |
| From | One of: Degree (°), Radian (rad), Gradian (gon), Turn (turn), Arcminute (′), Arcsecond (″), Milliradian (mrad) | Degree (°) |
| To | One of: Degree (°), Radian (rad), Gradian (gon), Turn (turn), Arcminute (′), Arcsecond (″), Milliradian (mrad) | Radian (rad) |
| From | One of: Litres per 100 km (L/100 km), Kilometres per litre (km/L), Miles per US gallon (mpg (US)), Miles per UK gallon (mpg (UK)), US gallons per 100 miles (gal/100 mi), Miles per litre (mi/L) | Litres per 100 km (L/100 km) |
| To | One of: Litres per 100 km (L/100 km), Kilometres per litre (km/L), Miles per US gallon (mpg (US)), Miles per UK gallon (mpg (UK)), US gallons per 100 miles (gal/100 mi), Miles per litre (mi/L) | Miles per US gallon (mpg (US)) |
| From | One of: Millihertz (mHz), Hertz (Hz), Kilohertz (kHz), Megahertz (MHz), Gigahertz (GHz), Terahertz (THz), Revolutions per minute (rpm), Beats per minute (bpm), Radians per second (rad/s), Degrees per second (°/s), Period in seconds (s), Period in milliseconds (ms) | Hertz (Hz) |
| To | One of: Millihertz (mHz), Hertz (Hz), Kilohertz (kHz), Megahertz (MHz), Gigahertz (GHz), Terahertz (THz), Revolutions per minute (rpm), Beats per minute (bpm), Radians per second (rad/s), Degrees per second (°/s), Period in seconds (s), Period in milliseconds (ms) | Revolutions per minute (rpm) |
| From | One of: Newton (N), Kilonewton (kN), Meganewton (MN), Dyne (dyn), Kilogram-force (kgf), Gram-force (gf), Pound-force (lbf), Ounce-force (ozf), Poundal (pdl), Kip (1000 lbf) (kip), Tonne-force (tf) | Newton (N) |
| To | One of: Newton (N), Kilonewton (kN), Meganewton (MN), Dyne (dyn), Kilogram-force (kgf), Gram-force (gf), Pound-force (lbf), Ounce-force (ozf), Poundal (pdl), Kip (1000 lbf) (kip), Tonne-force (tf) | Pound-force (lbf) |
| From | One of: Newton metre (N⋅m), Newton centimetre (N⋅cm), Kilonewton metre (kN⋅m), Kilogram-force metre (kgf⋅m), Kilogram-force centimetre (kgf⋅cm), Pound-foot (lbf⋅ft), Pound-inch (lbf⋅in), Ounce-inch (ozf⋅in) | Newton metre (N⋅m) |
| To | One of: Newton metre (N⋅m), Newton centimetre (N⋅cm), Kilonewton metre (kN⋅m), Kilogram-force metre (kgf⋅m), Kilogram-force centimetre (kgf⋅cm), Pound-foot (lbf⋅ft), Pound-inch (lbf⋅in), Ounce-inch (ozf⋅in) | Pound-foot (lbf⋅ft) |
| From | One of: Kilogram per cubic metre (kg/m³), Gram per cubic centimetre (g/cm³), Gram per millilitre (g/mL), Kilogram per litre (kg/L), Gram per litre (g/L), Milligram per litre (mg/L), Pound per cubic foot (lb/ft³), Pound per cubic inch (lb/in³), Pound per US gallon (lb/gal), Ounce per cubic inch (oz/in³) | Gram per cubic centimetre (g/cm³) |
| To | One of: Kilogram per cubic metre (kg/m³), Gram per cubic centimetre (g/cm³), Gram per millilitre (g/mL), Kilogram per litre (kg/L), Gram per litre (g/L), Milligram per litre (mg/L), Pound per cubic foot (lb/ft³), Pound per cubic inch (lb/in³), Pound per US gallon (lb/gal), Ounce per cubic inch (oz/in³) | Kilogram per cubic metre (kg/m³) |
| From | One of: Litres per second (L/s), Litres per minute (L/min), Litres per hour (L/h), Millilitres per second (mL/s), Millilitres per minute (mL/min), Cubic metres per second (m³/s), Cubic metres per hour (m³/h), Cubic metres per day (m³/d), US gallons per minute (gal/min), US gallons per hour (gal/h), UK gallons per minute (gal/min), Cubic feet per second (ft³/s), Cubic feet per minute (ft³/min), Oil barrels per day (bbl/d) | Litres per minute (L/min) |
| To | One of: Litres per second (L/s), Litres per minute (L/min), Litres per hour (L/h), Millilitres per second (mL/s), Millilitres per minute (mL/min), Cubic metres per second (m³/s), Cubic metres per hour (m³/h), Cubic metres per day (m³/d), US gallons per minute (gal/min), US gallons per hour (gal/h), UK gallons per minute (gal/min), Cubic feet per second (ft³/s), Cubic feet per minute (ft³/min), Oil barrels per day (bbl/d) | US gallons per minute (gal/min) |
| From | One of: Lux (lx), Kilolux (klx), Foot-candle (fc), Phot (ph), Nox (nx), Lumen per square metre (lm/m²), Lumen per square centimetre (lm/cm²), Lumen per square foot (lm/ft²) | Lux (lx) |
| To | One of: Lux (lx), Kilolux (klx), Foot-candle (fc), Phot (ph), Nox (nx), Lumen per square metre (lm/m²), Lumen per square centimetre (lm/cm²), Lumen per square foot (lm/ft²) | Foot-candle (fc) |
| From | One of: Bits per second (bit/s), Kilobits per second (kbit/s), Megabits per second (Mbit/s), Gigabits per second (Gbit/s), Terabits per second (Tbit/s), Bytes per second (B/s), Kilobytes per second (kB/s), Megabytes per second (MB/s), Gigabytes per second (GB/s), Kibibytes per second (KiB/s), Mebibytes per second (MiB/s), Gibibytes per second (GiB/s), Gigabytes per hour (GB/h), Gigabytes per day (GB/day), Terabytes per 30-day month (TB/mo) | Megabits per second (Mbit/s) |
| To | One of: Bits per second (bit/s), Kilobits per second (kbit/s), Megabits per second (Mbit/s), Gigabits per second (Gbit/s), Terabits per second (Tbit/s), Bytes per second (B/s), Kilobytes per second (kB/s), Megabytes per second (MB/s), Gigabytes per second (GB/s), Kibibytes per second (KiB/s), Mebibytes per second (MiB/s), Gibibytes per second (GiB/s), Gigabytes per hour (GB/h), Gigabytes per day (GB/day), Terabytes per 30-day month (TB/mo) | Megabytes per second (MB/s) |
| From | One of: Millilitre (mL), Litre (L), Drop (metric, 0.05 mL) (drop), Pinch (1/16 US tsp) (pinch), Dash (1/8 US tsp) (dash), US teaspoon (tsp), US tablespoon (tbsp), US fluid ounce (fl oz), US cup (cup), US legal cup (nutrition labels) (cup), US pint (pt), US quart (qt), US gallon (gal), Stick of butter (US, by volume) (stick), Metric teaspoon (tsp), Metric tablespoon (tbsp), Australian tablespoon (tbsp), Metric cup (cup), UK teaspoon (imperial) (tsp), UK tablespoon (imperial) (tbsp), UK fluid ounce (fl oz), UK pint (pt), Japanese cup (cup), Japanese gō (rice cup) (gō) | US cup (cup) |
| To | One of: Millilitre (mL), Litre (L), Drop (metric, 0.05 mL) (drop), Pinch (1/16 US tsp) (pinch), Dash (1/8 US tsp) (dash), US teaspoon (tsp), US tablespoon (tbsp), US fluid ounce (fl oz), US cup (cup), US legal cup (nutrition labels) (cup), US pint (pt), US quart (qt), US gallon (gal), Stick of butter (US, by volume) (stick), Metric teaspoon (tsp), Metric tablespoon (tbsp), Australian tablespoon (tbsp), Metric cup (cup), UK teaspoon (imperial) (tsp), UK tablespoon (imperial) (tbsp), UK fluid ounce (fl oz), UK pint (pt), Japanese cup (cup), Japanese gō (rice cup) (gō) | Millilitre (mL) |
| From | One of: Pixel (CSS, 96 per inch) (px), Point (1/72 in) (pt), Pica (12 pt) (pc), Inch (in), Millimetre (mm), Centimetre (cm), Quarter-millimetre (Q), Em at 16 px (em), Rem at 16 px (rem), Twip (1/20 pt) (twip), EMU (Office, 914400 per inch) (EMU), Android dp (160 per inch) (dp), Didot point (dd), Cicero (12 Didot) (cc), TeX point (1/72.27 in) (pt) | Point (1/72 in) (pt) |
| To | One of: Pixel (CSS, 96 per inch) (px), Point (1/72 in) (pt), Pica (12 pt) (pc), Inch (in), Millimetre (mm), Centimetre (cm), Quarter-millimetre (Q), Em at 16 px (em), Rem at 16 px (rem), Twip (1/20 pt) (twip), EMU (Office, 914400 per inch) (EMU), Android dp (160 per inch) (dp), Didot point (dd), Cicero (12 Didot) (cc), TeX point (1/72.27 in) (pt) | Pixel (CSS, 96 per inch) (px) |
| From | One of: Metres per second squared (m/s²), Standard gravity (g), Feet per second squared (ft/s²), Gal (cm/s²) (Gal), km/h per second (km/h/s), mph per second (mph/s) | Standard gravity (g) |
| To | One of: Metres per second squared (m/s²), Standard gravity (g), Feet per second squared (ft/s²), Gal (cm/s²) (Gal), km/h per second (km/h/s), mph per second (mph/s) | Metres per second squared (m/s²) |
| From | One of: Coulomb (C), Millicoulomb (mC), Microcoulomb (µC), Ampere hour (Ah), Milliampere hour (mAh), Elementary charge (e), Faraday (F) | Milliampere hour (mAh) |
| To | One of: Coulomb (C), Millicoulomb (mC), Microcoulomb (µC), Ampere hour (Ah), Milliampere hour (mAh), Elementary charge (e), Faraday (F) | Coulomb (C) |
| From | One of: Pascal second (Pa⋅s), Millipascal second (mPa⋅s), Poise (P), Centipoise (cP), Pound per foot second (lb/(ft⋅s)) | Centipoise (cP) |
| To | One of: Pascal second (Pa⋅s), Millipascal second (mPa⋅s), Poise (P), Centipoise (cP), Pound per foot second (lb/(ft⋅s)) | Pascal second (Pa⋅s) |
| From | One of: Sievert (Sv), Millisievert (mSv), Microsievert (µSv), Rem (rem), Millirem (mrem) | Millisievert (mSv) |
| To | One of: Sievert (Sv), Millisievert (mSv), Microsievert (µSv), Rem (rem), Millirem (mrem) | Millirem (mrem) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |

### Length

Search name: `length-converter` · runs on the device · updates as you type

Converts a length or distance between metric units (millimetres to kilometres), imperial and US units (inches, feet, yards, miles) and specialist ones such as nautical miles and light years.

1. Enter the value and choose the unit it is in under From.
2. Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.
3. Open "All units (table)" to copy or download the full list as CSV.

Example:

```
in:  Value 1, from Metre to Foot
out: 3.280839895 ft
```

The hint under the result gives the rate both ways: 1 ft = 0.3048 m.

- Feet, yards and miles are the international ones (1 ft = 0.3048 m exactly), not the slightly different US survey units.
- A nautical mile is 1,852 m, longer than a land mile (1,609.344 m).

| Option | What it does | Default |
|---|---|---|
| Value | Number | 1 |
| From | One of: Ångström (Å), Nanometre (nm), Micrometre (µm), Millimetre (mm), Centimetre (cm), Metre (m), Kilometre (km), Thou (mil) (mil), Inch (in), Foot (ft), Yard (yd), Mile (mi), Fathom (ftm), Furlong (fur), Nautical mile (nmi), Astronomical unit (au), Light year (ly), Parsec (pc) | Metre (m) |
| To | One of: Ångström (Å), Nanometre (nm), Micrometre (µm), Millimetre (mm), Centimetre (cm), Metre (m), Kilometre (km), Thou (mil) (mil), Inch (in), Foot (ft), Yard (yd), Mile (mi), Fathom (ftm), Furlong (fur), Nautical mile (nmi), Astronomical unit (au), Light year (ly), Parsec (pc) | Foot (ft) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |

### Weight

Search name: `weight-converter` · runs on the device · updates as you type

Converts a weight (mass) between metric units, pounds, ounces and stone, and specialist units such as carats, troy ounces, tola and grains.

1. Enter the value and choose the unit it is in under From.
2. Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.
3. Open "All units (table)" to copy or download the full list as CSV.

Example:

```
in:  Value 1, from Kilogram to Pound
out: 2.204622622 lb
```

- There are three different tons: the tonne (1,000 kg), the US short ton (907.18 kg) and the UK long ton (1,016.05 kg).
- The ounce here is the everyday one (28.35 g). Gold and silver are weighed in troy ounces (31.10 g).

| Option | What it does | Default |
|---|---|---|
| Value | Number | 1 |
| From | One of: Microgram (µg), Milligram (mg), Gram (g), Kilogram (kg), Tonne (t), Ounce (oz), Pound (lb), Stone (st), US ton (short) (ton), UK ton (long) (ton), Carat (ct), Troy ounce (oz t), Tola (tola), Grain (gr), Quintal (q), Atomic mass unit (u) | Kilogram (kg) |
| To | One of: Microgram (µg), Milligram (mg), Gram (g), Kilogram (kg), Tonne (t), Ounce (oz), Pound (lb), Stone (st), US ton (short) (ton), UK ton (long) (ton), Carat (ct), Troy ounce (oz t), Tola (tola), Grain (gr), Quintal (q), Atomic mass unit (u) | Pound (lb) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |

### Area

Search name: `area-converter` · runs on the device · updates as you type

Converts an area between square metres, square feet, acres, hectares and other units, for floor plans, land and maps.

1. Enter the value and choose the unit it is in under From.
2. Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.
3. Open "All units (table)" to copy or download the full list as CSV.

Example:

```
in:  Value 100, from Square metre to Square foot
out: 1,076.391042 ft²
```

- A hectare is 10,000 m², about 2.47 acres.
- Cent and guntha are South Asian land measures: a cent is one hundredth of an acre and a guntha one fortieth.

| Option | What it does | Default |
|---|---|---|
| Value | Number | 100 |
| From | One of: Square millimetre (mm²), Square centimetre (cm²), Square metre (m²), Hectare (ha), Square kilometre (km²), Square inch (in²), Square foot (ft²), Square yard (yd²), Acre (ac), Square mile (mi²), Are (a), Cent (1/100 acre) (cent), Guntha (guntha) | Square metre (m²) |
| To | One of: Square millimetre (mm²), Square centimetre (cm²), Square metre (m²), Hectare (ha), Square kilometre (km²), Square inch (in²), Square foot (ft²), Square yard (yd²), Acre (ac), Square mile (mi²), Are (a), Cent (1/100 acre) (cent), Guntha (guntha) | Square foot (ft²) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |

### Volume

Search name: `volume-converter` · runs on the device · updates as you type

Converts a volume between litres, cubic units, and US and UK gallons, pints, cups and fluid ounces.

1. Enter the value and choose the unit it is in under From.
2. Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.
3. Open "All units (table)" to copy or download the full list as CSV.

Example:

```
in:  Value 1, from Litre to US gallon
out: 0.2641720524 gal
```

- US and UK measures share names but not sizes: a US gallon is 3.785 L and a UK gallon 4.546 L, and their pints and fluid ounces differ too. Pick the right one.
- A US cup is 236.6 mL and a metric cup 250 mL. For spoons and other kitchen measures, use Any unit and choose Cooking measures.

| Option | What it does | Default |
|---|---|---|
| Value | Number | 1 |
| From | One of: Millilitre (mL), Centilitre (cL), Litre (L), Cubic metre (m³), Cubic centimetre (cm³), Cubic inch (in³), Cubic foot (ft³), US teaspoon (tsp), US tablespoon (tbsp), US fluid ounce (fl oz), US cup (cup), US pint (pt), US quart (qt), US gallon (gal), UK fluid ounce (fl oz), UK pint (pt), UK gallon (gal), Metric cup (cup), Cubic yard (yd³), Oil barrel (bbl) | Litre (L) |
| To | One of: Millilitre (mL), Centilitre (cL), Litre (L), Cubic metre (m³), Cubic centimetre (cm³), Cubic inch (in³), Cubic foot (ft³), US teaspoon (tsp), US tablespoon (tbsp), US fluid ounce (fl oz), US cup (cup), US pint (pt), US quart (qt), US gallon (gal), UK fluid ounce (fl oz), UK pint (pt), UK gallon (gal), Metric cup (cup), Cubic yard (yd³), Oil barrel (bbl) | US gallon (gal) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |

### Temperature

Search name: `temperature-converter` · runs on the device · updates as you type

Converts a temperature between Celsius, Fahrenheit, Kelvin, Rankine and Réaumur. For example °F = °C × 1.8 + 32, and K = °C + 273.15.

1. Enter the value and choose the unit it is in under From.
2. Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.
3. Open "All units (table)" to copy or download the full list as CSV.

Example:

```
in:  Value 25, from Celsius to Fahrenheit
out: 77 °F
```

The hint under the result shows the formula used.

- This converts a reading on the scale, not a difference. A rise of 10 °C is a rise of 18 °F, not 50 °F.
- Values below absolute zero (−273.15 °C) are rejected.

| Option | What it does | Default |
|---|---|---|
| Value | Number | 25 |
| From | One of: Celsius (°C), Fahrenheit (°F), Kelvin (K), Rankine (°R), Réaumur (°Ré) | Celsius (°C) |
| To | One of: Celsius (°C), Fahrenheit (°F), Kelvin (K), Rankine (°R), Réaumur (°Ré) | Fahrenheit (°F) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |

### Speed

Search name: `speed-converter` · runs on the device · updates as you type

Converts a speed between kilometres per hour, miles per hour, metres per second, knots and other units.

1. Enter the value and choose the unit it is in under From.
2. Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.
3. Open "All units (table)" to copy or download the full list as CSV.

Example:

```
in:  Value 100, from Kilometres per hour to Miles per hour
out: 62.13711922 mph
```

- A knot is one nautical mile (1.852 km) per hour, used at sea and in aviation.
- Mach is fixed at the speed of sound at sea level and 15 °C (340.29 m/s). The real speed of sound falls with altitude.

| Option | What it does | Default |
|---|---|---|
| Value | Number | 100 |
| From | One of: Metres per second (m/s), Kilometres per hour (km/h), Miles per hour (mph), Feet per second (ft/s), Knot (kn), Mach (sea level, 15 °C) (Ma), Speed of light (c) | Kilometres per hour (km/h) |
| To | One of: Metres per second (m/s), Kilometres per hour (km/h), Miles per hour (mph), Feet per second (ft/s), Knot (kn), Mach (sea level, 15 °C) (Ma), Speed of light (c) | Miles per hour (mph) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |

### Data size

Search name: `bytes-converter` · runs on the device · updates as you type

Converts a data size between bits, bytes and their multiples, in both the decimal system (1 kB = 1000 bytes) and the binary system (1 KiB = 1024 bytes). Use it to compare file sizes, disk capacities and download allowances.

1. Enter the value and choose the unit it is in under From.
2. Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.
3. Open "All units (table)" to copy or download the full list as CSV.

Example:

```
in:  Value 1, from Gigabyte to Gibibyte
out: 0.9313225746 GiB
```

- Drive makers count in decimal gigabytes, while some operating systems count in binary units but still write "GB". That is why a 500 GB drive can show as about 465 GB.
- A byte is 8 bits. Kilobit, megabit and gigabit are decimal (1 kilobit = 1000 bits) and are mostly used for connection speeds.

| Option | What it does | Default |
|---|---|---|
| Value | Number | 1 |
| From | One of: Bit (bit), Byte (B), Kilobyte (1000) (kB), Megabyte (MB), Gigabyte (GB), Terabyte (TB), Petabyte (PB), Kibibyte (1024) (KiB), Mebibyte (MiB), Gibibyte (GiB), Tebibyte (TiB), Pebibyte (PiB), Kilobit (kbit), Megabit (Mbit), Gigabit (Gbit) | Gigabyte (GB) |
| To | One of: Bit (bit), Byte (B), Kilobyte (1000) (kB), Megabyte (MB), Gigabyte (GB), Terabyte (TB), Petabyte (PB), Kibibyte (1024) (KiB), Mebibyte (MiB), Gibibyte (GiB), Tebibyte (TiB), Pebibyte (PiB), Kilobit (kbit), Megabit (Mbit), Gigabit (Gbit) | Gibibyte (GiB) |
| Precision | Significant digits; decimal places when the notation is fixed. Slider from 1 to 15 digits | 10 digits |
| Notation | Automatic writes ordinary numbers and switches to exponent form for very large or very small values. One of: Automatic, Fixed decimals, Scientific (1.5e6), Engineering (powers of 1000) | Automatic |
