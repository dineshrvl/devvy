---
lang: plaintext
docs: Excel functions (by category) | https://support.microsoft.com/en-us/office/excel-functions-by-category-5f91f4e9-7b42-46d2-9bd1-63f26a86c0eb
docs: Google Sheets function list | https://support.google.com/docs/table/25273
docs: Excel keyboard shortcuts | https://support.microsoft.com/en-us/office/keyboard-shortcuts-in-excel-1798d9d5-842a-42b8-9c99-9b7213f0040f
---
Formulas for Microsoft 365 Excel and Google Sheets. Most work in both; differences are in the notes. Dynamic array functions (FILTER, SORT, UNIQUE, XLOOKUP, LET, LAMBDA) need Excel 365 (most are also in Excel 2021 and 2024) and spill into the cells below. Examples are for copying.

## References and basics

### Relative, absolute and mixed references
Press F4 (Windows) or Cmd+T (Mac Excel) on a reference to cycle through the four forms.
```
=A2*B2          relative: both shift when copied
=A2*$B$1        absolute: B1 stays fixed (a rate, a tax %)
=$A2*B$1        mixed: column A fixed, row 1 fixed (multiplication tables)
=Sheet2!A1      another sheet
='Q1 Sales'!B3  sheet name with spaces needs quotes
```

### Ranges, whole columns and tables
Structured references (Table1[Amount]) grow with the table; prefer them over A2:A1000.
```
=SUM(A2:A100)
=SUM(A:A)                     whole column (fine in SUM, slow in array formulas)
=SUM(Table1[Amount])          Excel table column (Ctrl+T makes a table)
=Table1[@Amount]*Table1[@Qty] this row of the table
=SUM(A2:A100 B5:D5)           intersection (space operator, Excel only)
```

### Operators and text joining
```
= <> < > <= >=                comparisons (<> is "not equal")
=A2&" "&B2                    join text
=CONCAT(A2:C2)                join a range
=TEXTJOIN(", ", TRUE, A2:A20) join with a separator, skipping blanks
=2^10                         power
=10%                          0.1
```

### Rounding
```
=ROUND(A2, 2)          2 decimals
=ROUNDUP(A2, 0)        away from zero
=ROUNDDOWN(A2, 0)      toward zero
=MROUND(A2, 5)         nearest multiple of 5
=CEILING.MATH(A2, 10)  up to a multiple of 10
=INT(A2)               down to an integer (also negatives: INT(-1.5) = -2)
=TRUNC(A2)             cut decimals (TRUNC(-1.5) = -1)
```

## Lookups

### XLOOKUP
Exact match by default, searches any direction, returns a whole row or column if you want. The default replacement for VLOOKUP.
```
=XLOOKUP(E2, A:A, C:C)                         find E2 in column A, return column C
=XLOOKUP(E2, A:A, C:C, "Not found")            value when missing (no #N/A)
=XLOOKUP(E2, A:A, B:D)                         return three columns (spills)
=XLOOKUP(E2, A:A, C:C, , -1)                   exact or next smaller (price bands)
=XLOOKUP(E2, A:A, C:C, , 0, -1)                search from the bottom (latest entry)
=XLOOKUP("*"&E2&"*", A:A, C:C, , 2)            wildcard match
```

### INDEX and MATCH
Works in every version of Excel and Sheets. MATCH with 0 means exact.
```
=INDEX(C:C, MATCH(E2, A:A, 0))
=INDEX(B2:F20, MATCH(H2, A2:A20, 0), MATCH(H3, B1:F1, 0))   two-way lookup (row and column)
=MATCH(E2, A:A, 0)                                         position only
```

### VLOOKUP and HLOOKUP
Always pass FALSE (exact match) as the last argument; the default TRUE means sorted, approximate match and quietly returns wrong rows.
```
=VLOOKUP(E2, A:D, 3, FALSE)       column 3 of A:D
=HLOOKUP(E2, A1:Z4, 2, FALSE)
=IFERROR(VLOOKUP(E2, A:D, 3, FALSE), "")
```

### Lookup with several conditions
```
=XLOOKUP(1, (A:A=E2)*(B:B=F2), C:C)               Excel 365
=INDEX(C:C, MATCH(1, (A2:A100=E2)*(B2:B100=F2), 0))  array formula (Ctrl+Shift+Enter in old Excel)
=FILTER(C:C, (A:A=E2)*(B:B=F2))                   every match, not just the first
```

### Google Sheets only
```
=VLOOKUP(E2, IMPORTRANGE("spreadsheet_url", "Sheet1!A:D"), 3, FALSE)
=QUERY(A1:D, "select A, sum(D) where B = 'Open' group by A order by sum(D) desc", 1)
=ARRAYFORMULA(A2:A * B2:B)           apply to a whole column (Excel spills on its own)
=GOOGLEFINANCE("NASDAQ:GOOG", "price")
=IMAGE("https://example.com/logo.png")
```

## Logic

### IF, IFS and SWITCH
```
=IF(A2>=50, "Pass", "Fail")
=IF(AND(A2>0, B2="Yes"), "OK", "Check")
=IF(OR(A2="", B2=""), "Missing", A2*B2)
=IFS(A2>=90, "A", A2>=80, "B", A2>=70, "C", TRUE, "F")   TRUE is the "else"
=SWITCH(C2, "NA", "North America", "EU", "Europe", "Other")
=NOT(ISBLANK(A2))
```

### Errors
```
=IFERROR(A2/B2, 0)          any error to 0 (hides real mistakes too)
=IFNA(XLOOKUP(...), "")     only #N/A
=ISNUMBER(SEARCH("vpn", A2)) contains "vpn" (case-insensitive)
=ISERROR(A2) =ISTEXT(A2) =ISNUMBER(A2) =ISBLANK(A2)
#N/A not found  #VALUE! wrong type  #REF! deleted cell  #DIV/0!  #NAME? typo in a function  #SPILL! cells in the way
```

## Sums and counts with conditions

### SUMIFS, COUNTIFS, AVERAGEIFS
Sum range first, then pairs of (range, condition). All conditions must be true.
```
=SUMIFS(D:D, A:A, "North", B:B, ">=2026-01-01")
=SUMIFS(D:D, A:A, G2, C:C, "<>Cancelled")
=COUNTIFS(A:A, "North", D:D, ">1000")
=AVERAGEIFS(D:D, A:A, "North")
=MAXIFS(D:D, A:A, "North")      =MINIFS(...)
=COUNTIF(A:A, "*vpn*")           wildcard: contains
=COUNTIF(A:A, A2)>1              is this value duplicated?
```

### OR conditions and counting
```
=SUM(COUNTIFS(A:A, {"North","South"}))   North or South
=SUMPRODUCT((A2:A100="North")*(MONTH(B2:B100)=3)*D2:D100)   any condition you can write
=COUNTA(A:A)                     non-empty cells
=COUNT(A:A)                      numbers only
=COUNTBLANK(A2:A100)
=ROWS(UNIQUE(A2:A100))           distinct values (Excel 365)
=COUNTUNIQUE(A2:A100)            distinct values (Sheets)
```

### Running totals and percent of total
```
=SUM($D$2:D2)                    running total, fill down
=D2/SUM($D$2:$D$100)             share of total (format as %)
=(C2-B2)/B2                      percent change
=RANK.EQ(D2, $D$2:$D$100)        rank, 1 = largest
=PERCENTRANK.INC($D$2:$D$100, D2)
```

## Text

### Cut and search
```
=LEFT(A2, 3)  =RIGHT(A2, 4)  =MID(A2, 5, 2)
=LEN(A2)
=FIND("-", A2)           position, case-sensitive, #VALUE! if missing
=SEARCH("x", A2)         position, case-insensitive, wildcards
=TEXTBEFORE(A2, "@")     user from an email (Excel 365)
=TEXTAFTER(A2, "@")      domain (Excel 365)
=TEXTSPLIT(A2, ",")      split into columns (Excel 365; Sheets: =SPLIT(A2, ","))
=LEFT(A2, FIND("@", A2)-1)  user from an email, any version
```

### Clean and change
```
=TRIM(A2)                    extra spaces
=CLEAN(A2)                   non-printing characters
=UPPER(A2) =LOWER(A2) =PROPER(A2)
=SUBSTITUTE(A2, "-", "")     replace every "-"
=REPLACE(A2, 1, 3, "ABC")    replace by position
=VALUE(A2)                   "42" text to 42
=A2*1                        quick text-to-number
```

### Format numbers and dates as text
```
=TEXT(A2, "0.00")
=TEXT(A2, "#,##0")           thousands separator
=TEXT(A2, "0%")
=TEXT(A2, "yyyy-mm-dd")
=TEXT(A2, "ddd d mmm")       Mon 9 Mar
="Total: "&TEXT(D2, "$#,##0.00")
```

### Regular expressions
Google Sheets has had these for years; Excel 365 added REGEXTEST, REGEXEXTRACT and REGEXREPLACE in 2024.
```
=REGEXMATCH(A2, "^[A-Z]{2}\d{4}$")        Sheets   (Excel: =REGEXTEST)
=REGEXEXTRACT(A2, "\d+")                   first number
=REGEXREPLACE(A2, "\s+", " ")             collapse spaces
```

## Dates and times

### Today, parts and building dates
Dates are numbers (days since 1900); times are fractions of a day.
```
=TODAY()   =NOW()
=YEAR(A2)  =MONTH(A2)  =DAY(A2)  =WEEKDAY(A2, 2)   (2: Monday = 1)
=ISOWEEKNUM(A2)
=DATE(2026, 3, 14)
=DATEVALUE("2026-03-14")     text to date
=TIME(9, 30, 0)
```

### Date math
```
=B2-A2                       days between
=DATEDIF(A2, B2, "y")        whole years (age); "m" months, "d" days
=EDATE(A2, 3)                same day 3 months later
=EOMONTH(A2, 0)              last day of this month
=EOMONTH(A2, -1)+1           first day of this month
=NETWORKDAYS(A2, B2, Holidays)   working days, with a holiday list
=WORKDAY(A2, 10, Holidays)       10 working days later
=(B2-A2)*24                  hours between two date-times
```

### Unix time and ISO strings
```
=(A2/86400)+DATE(1970,1,1)          Unix seconds to date-time (UTC)
=(A2-DATE(1970,1,1))*86400          date-time to Unix seconds
=DATEVALUE(LEFT(A2,10))+TIMEVALUE(MID(A2,12,8))   "2026-03-14T09:30:00Z"
```

## Dynamic arrays

### FILTER, SORT, SORTBY, UNIQUE
One formula fills many cells. Use A2# to refer to the whole spilled result.
```
=FILTER(A2:D100, C2:C100="Open")
=FILTER(A2:D100, (C2:C100="Open")*(D2:D100>1000), "None")     AND
=FILTER(A2:D100, (C2:C100="Open")+(C2:C100="New"))            OR
=SORT(A2:D100, 4, -1)                 by column 4, descending
=SORTBY(A2:A100, D2:D100, -1)         sort by another range
=UNIQUE(A2:A100)
=SORT(UNIQUE(FILTER(A2:A100, A2:A100<>"")))
=TAKE(SORT(A2:D100, 4, -1), 10)       top 10 rows
```

### SEQUENCE, CHOOSECOLS, stacking
Google Sheets has SEQUENCE, CHOOSECOLS, VSTACK, HSTACK and TOCOL too; TAKE and DROP are Excel 365.
```
=SEQUENCE(12)                          1..12 down
=SEQUENCE(1, 7, TODAY())               next 7 dates across
=CHOOSECOLS(A2:F100, 1, 4)             columns 1 and 4
=VSTACK(Sheet1!A2:C50, Sheet2!A2:C50)  append ranges
=HSTACK(A2:A10, C2:C10)
=DROP(A1:D100, 1)                      without the header
=TOCOL(A2:D10, 1)                      flatten, skipping blanks
```

### LET
Name parts of a formula so they are computed once and easier to read.
```
=LET(total, SUM(D2:D100),
     open,  SUMIFS(D2:D100, C2:C100, "Open"),
     IF(total=0, 0, open/total))
```

### LAMBDA and its helpers
Save a LAMBDA in Name Manager (Formulas > Define Name) to make your own function, such as =MARGIN(B2, C2).
```
=LAMBDA(price, cost, (price-cost)/price)(B2, C2)
Name: MARGIN   Refers to: =LAMBDA(price, cost, (price-cost)/price)
=MAP(A2:A10, LAMBDA(x, UPPER(TRIM(x))))
=BYROW(B2:E10, LAMBDA(r, MAX(r)))
=REDUCE(0, D2:D100, LAMBDA(acc, x, acc + (x>1000)))
=SCAN(0, D2:D13, LAMBDA(acc, x, acc + x))           running total as an array
```

### GROUPBY and PIVOTBY (Excel 365)
A pivot table as a formula, recalculated live.
```
=GROUPBY(A2:A100, D2:D100, SUM)                    total of D per value of A
=GROUPBY(A2:B100, D2:D100, SUM, 3, 1)              two row fields, headers, totals
=PIVOTBY(A2:A100, B2:B100, D2:D100, SUM)           rows by A, columns by B
=PERCENTOF(D2:D10, D2:D100)
```

## Pivot tables and data tools

### Pivot table tips
```
Insert > PivotTable (Excel) / Insert > Pivot table (Sheets)
Make the source an Excel table first (Ctrl+T) so new rows are included on Refresh
Drag a date to Rows, then right-click > Group > Months / Quarters / Years
Values: right-click > Show Values As > % of Grand Total / Running Total / Difference From
Right-click a value > Show Details (double-click) to see the rows behind a number
Data > Refresh All (Ctrl+Alt+F5) after the source changes
=GETPIVOTDATA("Amount", $A$3, "Region", "North")   read a pivot cell by name
```

### Clean data quickly
```
Data > Text to Columns         split on a delimiter
Data > Remove Duplicates       (deletes rows: work on a copy)
Ctrl+E                         Flash Fill: type one example, Excel fills the pattern
Home > Find & Select > Go To Special > Blanks, type =A2 (cell above), Ctrl+Enter: fill blanks
Data > Data Validation > List  dropdown from a range
Home > Conditional Formatting > Highlight Duplicate Values
Data > Get Data (Power Query) for repeatable imports from CSV, folders and databases
```

### Conditional formatting with a formula
Select the range starting at row 2, then New Rule > Use a formula. Write it for the first row.
```
=$C2="Overdue"                 whole row red when column C says Overdue
=$D2>AVERAGE($D$2:$D$100)      above average
=MOD(ROW(), 2)=0               zebra stripes
=AND($B2<TODAY(), $C2<>"Done") late and not done
```

## Keyboard shortcuts

### Move and select
Mac Excel uses Cmd where Windows uses Ctrl for most of these.
```
Ctrl+Arrow             jump to the edge of the data
Ctrl+Shift+Arrow       select to the edge
Ctrl+Home / Ctrl+End   first / last used cell
Ctrl+Space             select column      Shift+Space  select row
Ctrl+A                 select the current region (twice: whole sheet)
Ctrl+G or F5           Go To
Ctrl+PgUp / Ctrl+PgDn  previous / next sheet (Mac: Fn+Ctrl+Arrow or Option+Arrow)
```

### Edit and enter
```
F2                     edit cell (Mac: Ctrl+U)
Ctrl+Enter             fill the selection with the same entry
Alt+Enter              new line in a cell (Mac: Option+Enter or Ctrl+Option+Enter)
Ctrl+D / Ctrl+R        fill down / right
Ctrl+;  Ctrl+Shift+;   insert today's date / the time
Ctrl+Shift+L           filter on/off
Ctrl+T                 make a table
Alt+=                  AutoSum (Mac: Cmd+Shift+T)
F4                     toggle $ in a reference, or repeat the last action
Ctrl+` (backtick)      show formulas
Ctrl+1                 Format Cells
Ctrl+Shift+V           paste values only (Sheets and current Excel 365)
Ctrl+Alt+V             Paste Special dialog (Mac: Cmd+Ctrl+V)
Ctrl+- / Ctrl+Shift+=  delete / insert rows or cells
```

### Google Sheets extras
```
Ctrl+/                 list of shortcuts
Ctrl+Alt+M             insert comment
Ctrl+Shift+V           paste values only
Alt+Shift+5            strikethrough
Ctrl+K                 insert link
```
