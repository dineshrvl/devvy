/**
 * The function audit: the most used Excel functions, each with examples whose results are the
 * values Excel gives (taken from the worked examples in Microsoft's function reference and from
 * arithmetic that can be checked by hand). `sheet-functions.test.ts` runs every one through the
 * real engine.
 *
 * The table the formulas read (A1:E6):
 *   Item     Qty  Price  Date        Region
 *   Apples   50   0.69   2011-01-01  East
 *   Bananas  34   0.34   2011-02-15  West
 *   Lemons   55   0.55   2011-03-31  East
 *   Oranges  25   0.25   2011-04-10  North
 *   Pears    75   0.59   2011-05-05  West
 */
export const AUDIT_DATA = 'Item,Qty,Price,Date,Region\nApples,50,0.69,2011-01-01,East\nBananas,34,0.34,2011-02-15,West\nLemons,55,0.55,2011-03-31,East\nOranges,25,0.25,2011-04-10,North\nPears,75,0.59,2011-05-05,West\n';

export type Expect = number | string | boolean | { test: (v: unknown) => boolean; label: string };
export interface Case { fn: string; f: string; want: Expect }
const c = (fn: string, f: string, want: Expect): Case => ({ fn, f, want });
const between = (lo: number, hi: number): Expect => ({ label: `${lo}..${hi}`, test: (v) => typeof v === 'number' && v >= lo && v <= hi });

export const AUDIT: Case[] = [
  /* ---- maths ---- */
  c('SUM', '=SUM(B2:B6)', 239), c('SUM', '=SUM(3,2,"5",TRUE)', 11), c('SUM', '=SUM(1,,2)', 3),
  c('SUMIF', '=SUMIF(E2:E6,"East",B2:B6)', 105), c('SUMIF', '=SUMIF(B2:B6,">50")', 130),
  c('SUMIFS', '=SUMIFS(B2:B6,E2:E6,"West",B2:B6,">40")', 75),
  c('SUMPRODUCT', '=SUMPRODUCT(B2:B6,C2:C6)', 126.81), c('SUMPRODUCT', '=SUMPRODUCT((E2:E6="East")*B2:B6)', 105),
  c('ROUND', '=ROUND(2.15,1)', 2.2), c('ROUND', '=ROUND(-1.475,2)', -1.48), c('ROUND', '=ROUND(21.5,-1)', 20), c('ROUND', '=ROUND(1.005,2)', 1.01),
  c('ROUNDUP', '=ROUNDUP(3.14159,3)', 3.142), c('ROUNDUP', '=ROUNDUP(-3.14159,1)', -3.2), c('ROUNDUP', '=ROUNDUP(31415.92654,-2)', 31500),
  c('ROUNDDOWN', '=ROUNDDOWN(31415.92654,-2)', 31400), c('ROUNDDOWN', '=ROUNDDOWN(-3.14159,1)', -3.1),
  c('INT', '=INT(-8.9)', -9), c('INT', '=INT(8.9)', 8),
  c('TRUNC', '=TRUNC(-8.9)', -8), c('TRUNC', '=TRUNC(3.14159,2)', 3.14),
  c('MOD', '=MOD(3,2)', 1), c('MOD', '=MOD(-3,2)', 1), c('MOD', '=MOD(3,-2)', -1),
  c('ABS', '=ABS(-4)', 4),
  c('SQRT', '=SQRT(16)', 4), c('SQRT', '=SQRT(-16)', '#NUM!'),
  c('POWER', '=POWER(5,2)', 25), c('POWER', '=POWER(98.6,3.2)', 2401077.222), c('POWER', '=2^10', 1024),
  c('CEILING', '=CEILING(2.5,1)', 3), c('CEILING', '=CEILING(-2.5,-2)', -4), c('CEILING', '=CEILING(1.5,0.1)', 1.5), c('CEILING', '=CEILING(0.234,0.01)', 0.24),
  c('FLOOR', '=FLOOR(3.7,2)', 2), c('FLOOR', '=FLOOR(-2.5,-2)', -2), c('FLOOR', '=FLOOR(1.58,0.1)', 1.5),
  c('MROUND', '=MROUND(10,3)', 9), c('MROUND', '=MROUND(-10,-3)', -9), c('MROUND', '=MROUND(1.3,0.2)', 1.4),
  c('PRODUCT', '=PRODUCT(5,15,30)', 2250),
  c('QUOTIENT', '=QUOTIENT(5,2)', 2), c('QUOTIENT', '=QUOTIENT(-10,3)', -3),
  c('SIGN', '=SIGN(-0.00001)', -1),
  c('EXP', '=EXP(1)', 2.71828183), c('LN', '=LN(86)', 4.4543473), c('LOG', '=LOG(8,2)', 3), c('LOG', '=LOG(10)', 1), c('LOG10', '=LOG10(86)', 1.9344985),
  c('PI', '=PI()', 3.14159265358979),
  c('RAND', '=RAND()', between(0, 1)), c('RANDBETWEEN', '=RANDBETWEEN(1,6)', between(1, 6)),
  c('SUBTOTAL', '=SUBTOTAL(9,B2:B6)', 239), c('SUBTOTAL', '=SUBTOTAL(1,B2:B6)', 47.8), c('SUBTOTAL', '=SUBTOTAL(103,A2:A6)', 5),

  /* ---- statistics ---- */
  c('AVERAGE', '=AVERAGE(B2:B6)', 47.8), c('AVERAGE', '=AVERAGE(10,7,9,27,2)', 11),
  c('AVERAGEIF', '=AVERAGEIF(E2:E6,"East",B2:B6)', 52.5), c('AVERAGEIF', '=AVERAGEIF(B2:B6,"<50")', 29.5),
  c('AVERAGEIFS', '=AVERAGEIFS(B2:B6,E2:E6,"West",B2:B6,">40")', 75),
  c('COUNT', '=COUNT(A2:B6)', 5), c('COUNT', '=COUNT(D2:D6)', 5),
  c('COUNTA', '=COUNTA(A2:B6)', 10),
  c('COUNTBLANK', '=COUNTBLANK(A2:F6)', 5),
  c('COUNTIF', '=COUNTIF(B2:B6,">=50")', 3), c('COUNTIF', '=COUNTIF(A2:A6,"*es")', 2), c('COUNTIF', '=COUNTIF(E2:E6,"<>East")', 3), c('COUNTIF', '=COUNTIF(B2:B6,55)', 1),
  c('COUNTIFS', '=COUNTIFS(E2:E6,"East",B2:B6,">50")', 1),
  c('MAX', '=MAX(B2:B6)', 75), c('MIN', '=MIN(B2:B6)', 25), c('MAX', '=MAX(B2:B6,100)', 100),
  c('MAXIFS', '=MAXIFS(B2:B6,E2:E6,"East")', 55), c('MINIFS', '=MINIFS(B2:B6,E2:E6,"West")', 34),
  c('MEDIAN', '=MEDIAN(1,2,3,4,5,6)', 3.5), c('MEDIAN', '=MEDIAN(B2:B6)', 50),
  c('MODE', '=MODE(5.6,4,4,3,2,4)', 4),
  c('STDEV', '=STDEV(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 27.46391572),
  c('STDEVP', '=STDEVP(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 26.05455814),
  c('STDEV.S', '=STDEV.S(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 27.46391572),
  c('STDEV.P', '=STDEV.P(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 26.05455814),
  c('VAR', '=VAR(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 754.2666667),
  c('LARGE', '=LARGE(B2:B6,2)', 55), c('SMALL', '=SMALL(B2:B6,2)', 34),
  c('RANK', '=RANK(55,B2:B6)', 2), c('RANK', '=RANK(55,B2:B6,1)', 4),
  c('PERCENTILE', '=PERCENTILE({1,2,3,4},0.3)', 1.9),
  c('QUARTILE', '=QUARTILE({1,2,4,7,8,9,10,12},1)', 3.5),
  c('CORREL', '=CORREL({3,2,4,5,6},{9,7,12,15,17})', 0.997054486),

  /* ---- logic ---- */
  c('IF', '=IF(B2>40,"big","small")', 'big'), c('IF', '=IF(B3>40,"big")', false), c('IF', '=IF(B2>40,,5)', 0), c('IF', '=IF(1,"y","n")', 'y'),
  c('AND', '=AND(B2>1,B2<100)', true), c('AND', '=AND(TRUE,FALSE)', false),
  c('OR', '=OR(B2>100,B3>100)', false), c('OR', '=OR(1=2,2=2)', true),
  c('NOT', '=NOT(1=2)', true),
  c('XOR', '=XOR(3>0,2<9)', false),
  c('IFERROR', '=IFERROR(1/0,"div")', 'div'), c('IFERROR', '=IFERROR(210/35,"x")', 6), c('IFERROR', '=IFERROR(VLOOKUP("zz",A2:B6,2,FALSE),0)', 0),
  c('IFNA', '=IFNA(VLOOKUP("Kiwi",A2:B6,2,FALSE),"Not found")', 'Not found'),
  c('IFS', '=IFS(B2>89,"A",B2>79,"B",B2>49,"C",TRUE,"F")', 'C'),
  c('SWITCH', '=SWITCH(WEEKDAY(DATE(2019,6,2)),1,"Sunday",2,"Monday","other")', 'Sunday'),
  c('TRUE/FALSE', '=TRUE()', true), c('TRUE/FALSE', '=IF(FALSE(),1,2)', 2),

  /* ---- lookup and reference ---- */
  c('VLOOKUP', '=VLOOKUP("Lemons",A2:C6,3,FALSE)', 0.55), c('VLOOKUP', '=VLOOKUP("lemons",A2:C6,2,0)', 55), c('VLOOKUP', '=VLOOKUP("Kiwi",A2:C6,2,FALSE)', '#N/A'),
  c('VLOOKUP', '=VLOOKUP(3.5,{1,"a";2,"b";3,"c";4,"d"},2,TRUE)', 'c'), c('VLOOKUP', '=VLOOKUP("Banana*",A2:C6,2,FALSE)', 34), c('VLOOKUP', '=VLOOKUP("Pears",A2:C6,2,)', 75),
  c('HLOOKUP', '=HLOOKUP("Price",A1:E6,3,FALSE)', 0.34), c('HLOOKUP', '=HLOOKUP(3,{1,2,3;"a","b","c"},2,TRUE)', 'c'),
  c('INDEX', '=INDEX(A2:C6,2,3)', 0.34), c('INDEX', '=INDEX(B2:B6,4)', 25), c('INDEX', '=SUM(INDEX(A2:C6,,2))', 239),
  c('MATCH', '=MATCH("Oranges",A2:A6,0)', 4), c('MATCH', '=MATCH(40,{25,34,50,55,75},1)', 2), c('MATCH', '=MATCH(40,{75,55,50,34,25},-1)', 3), c('MATCH', '=MATCH("b?n*",A2:A6,0)', 2), c('MATCH', '=MATCH(99,B2:B6,0)', '#N/A'),
  c('INDEX+MATCH', '=INDEX(C2:C6,MATCH("Pears",A2:A6,0))', 0.59),
  c('XLOOKUP', '=XLOOKUP("Pears",A2:A6,C2:C6)', 0.59), c('XLOOKUP', '=XLOOKUP("Kiwi",A2:A6,C2:C6,"none")', 'none'), c('XLOOKUP', '=XLOOKUP(60,B2:B6,A2:A6,,-1)', 'Lemons'),
  c('XMATCH', '=XMATCH("Lemons",A2:A6)', 3),
  c('LOOKUP', '=LOOKUP(4.19,{4.14,4.19,5.17,5.77,6.39},{"red","orange","yellow","green","blue"})', 'orange'), c('LOOKUP', '=LOOKUP(5.75,{4.14,4.19,5.17,5.77,6.39},{"red","orange","yellow","green","blue"})', 'yellow'),
  c('CHOOSE', '=CHOOSE(2,"1st","2nd","3rd")', '2nd'), c('CHOOSE', '=SUM(CHOOSE(2,A2:A6,B2:B6))', 239),
  c('OFFSET', '=OFFSET(A1,2,1)', 34), c('OFFSET', '=SUM(OFFSET(B2,0,0,5,1))', 239), c('OFFSET', '=OFFSET(A1,,1)', 'Qty'),
  c('INDIRECT', '=INDIRECT("B2")', 50), c('INDIRECT', '=SUM(INDIRECT("B2:B"&6))', 239),
  c('ROW', '=ROW(C10)', 10), c('COLUMN', '=COLUMN(D10)', 4), c('ROWS', '=ROWS(A2:C6)', 5), c('COLUMNS', '=COLUMNS(A2:C6)', 3),
  c('ADDRESS', '=ADDRESS(2,3)', '$C$2'), c('ADDRESS', '=ADDRESS(2,3,4)', 'C2'),

  /* ---- text ---- */
  c('CONCATENATE', '=CONCATENATE(A2," ",E2)', 'Apples East'), c('CONCAT', '=CONCAT("a","b",1)', 'ab1'), c('&', '="Qty: "&B2', 'Qty: 50'),
  c('TEXTJOIN', '=TEXTJOIN(", ",TRUE,A2:A4)', 'Apples, Bananas, Lemons'),
  c('LEFT', '=LEFT("Sale Price",4)', 'Sale'), c('LEFT', '=LEFT("Sweden")', 'S'),
  c('RIGHT', '=RIGHT("Sale Price",5)', 'Price'), c('RIGHT', '=RIGHT("Stock Number")', 'r'),
  c('MID', '=MID("Fluid Flow",1,5)', 'Fluid'), c('MID', '=MID("Fluid Flow",7,20)', 'Flow'), c('MID', '=MID("Fluid Flow",20,5)', ''),
  c('LEN', '=LEN("Phoenix, AZ")', 11), c('LEN', '=LEN(B2)', 2),
  c('TRIM', '=TRIM("  First   Quarter  Earnings ")', 'First Quarter Earnings'),
  c('UPPER', '=UPPER("total")', 'TOTAL'), c('LOWER', '=LOWER("E. E. Cummings")', 'e. e. cummings'), c('PROPER', '=PROPER("this is a TITLE")', 'This Is A Title'), c('PROPER', '=PROPER("2-way street")', '2-Way Street'),
  c('SUBSTITUTE', '=SUBSTITUTE("Sales Data","Sales","Cost")', 'Cost Data'), c('SUBSTITUTE', '=SUBSTITUTE("Quarter 1, 2011","1","2",3)', 'Quarter 1, 2012'),
  c('REPLACE', '=REPLACE("abcdefghijk",6,5,"*")', 'abcde*k'), c('REPLACE', '=REPLACE("2009",3,2,"10")', '2010'),
  c('FIND', '=FIND("M","Miriam McGovern")', 1), c('FIND', '=FIND("m","Miriam McGovern")', 6), c('FIND', '=FIND("M","Miriam McGovern",3)', 8), c('FIND', '=FIND("z","abc")', '#VALUE!'),
  c('SEARCH', '=SEARCH("e","Statements",6)', 7), c('SEARCH', '=SEARCH("MARGIN","Profit Margin")', 8), c('SEARCH', '=SEARCH("a?c","xxabc")', 3),
  c('TEXT', '=TEXT(1234.567,"$#,##0.00")', '$1,234.57'), c('TEXT', '=TEXT(0.285,"0.0%")', '28.5%'), c('TEXT', '=TEXT(DATE(2012,3,14),"mm/dd/yy")', '03/14/12'), c('TEXT', '=TEXT(1234,"0000000")', '0001234'),
  c('TEXT', '=TEXT(DATE(2024,1,5),"dddd, mmmm d, yyyy")', 'Friday, January 5, 2024'), c('TEXT', '=TEXT(D2,"yyyy-mm-dd")', '2011-01-01'), c('TEXT', '=TEXT(0.5,"h:mm AM/PM")', '12:00 PM'),
  c('VALUE', '=VALUE("$1,000")', 1000), c('VALUE', '=VALUE("16:48:00")-VALUE("12:00:00")', 0.2), c('VALUE', '=VALUE("abc")', '#VALUE!'),
  c('REPT', '=REPT("*-",3)', '*-*-*-'),
  c('EXACT', '=EXACT("word","Word")', false), c('EXACT', '=EXACT("word","word")', true),
  c('CHAR', '=CHAR(65)', 'A'), c('CODE', '=CODE("A")', 65),
  c('FIXED', '=FIXED(1234.567,1)', '1,234.6'), c('FIXED', '=FIXED(44.332,2,TRUE)', '44.33'),
  c('DOLLAR', '=DOLLAR(1234.567,2)', '$1,234.57'),
  c('T', '=T("Rain")', 'Rain'), c('N', '=N(TRUE)', 1),

  /* ---- date and time ---- */
  c('DATE', '=DATE(2024,2,29)', 45351), c('DATE', '=DATE(2008,14,2)', 39846), c('DATE', '=DATE(2008,1,-15)', 39432), c('DATE', '=DATE(108,1,2)', 39449),
  c('date arithmetic', '=DATE(2024,3,1)-DATE(2024,2,1)', 29), c('date arithmetic', '=DATE(2024,1,1)+30', 45322), c('date arithmetic', '=D3-D2', 45), c('date arithmetic', '=DATE(2024,1,1)>D2', true),
  c('TODAY', '=TODAY()-TODAY()', 0), c('TODAY', '=YEAR(TODAY())>=2024', true), c('NOW', '=NOW()-TODAY()', between(0, 1)),
  c('YEAR', '=YEAR(D3)', 2011), c('YEAR', '=YEAR(39448)', 2008), c('MONTH', '=MONTH(D3)', 2), c('DAY', '=DAY(D3)', 15), c('DAY', '=DAY("2011-04-15")', 15),
  c('HOUR', '=HOUR(0.75)', 18), c('MINUTE', '=MINUTE(TIME(12,45,0))', 45), c('SECOND', '=SECOND(TIME(4,48,18))', 18), c('HOUR', '=HOUR("7/18/2011 7:45")', 7),
  c('TIME', '=TIME(12,0,0)', 0.5), c('TIME', '=TIME(16,48,10)', 0.7001157), c('TIME', '=TIME(27,0,0)', 0.125),
  c('TIMEVALUE', '=TIMEVALUE("6:35 AM")', 0.2743056), c('DATEVALUE', '=DATEVALUE("8/22/2011")', 40777), c('DATEVALUE', '=DATEVALUE("22-MAY-2011")', 40685), c('DATEVALUE', '=DATEVALUE("2011/02/23")', 40597),
  c('WEEKDAY', '=WEEKDAY(DATE(2008,2,14))', 5), c('WEEKDAY', '=WEEKDAY(DATE(2008,2,14),2)', 4), c('WEEKDAY', '=WEEKDAY(DATE(2008,2,14),3)', 3),
  c('WEEKNUM', '=WEEKNUM(DATE(2012,3,9))', 10), c('WEEKNUM', '=WEEKNUM(DATE(2012,3,9),2)', 11), c('ISOWEEKNUM', '=ISOWEEKNUM(DATE(2012,3,9))', 10),
  c('EDATE', '=EDATE(DATE(2011,1,15),1)', 40589), c('EDATE', '=EDATE(DATE(2011,1,15),-1)', 40527), c('EDATE', '=EDATE(DATE(2024,1,31),1)', 45351),
  c('EOMONTH', '=EOMONTH(DATE(2011,1,1),1)', 40602), c('EOMONTH', '=EOMONTH(DATE(2011,1,1),-3)', 40482),
  c('DATEDIF', '=DATEDIF(DATE(2001,1,1),DATE(2003,1,1),"Y")', 2), c('DATEDIF', '=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"D")', 440), c('DATEDIF', '=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"YD")', 75),
  c('DATEDIF', '=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"M")', 14), c('DATEDIF', '=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"YM")', 2), c('DATEDIF', '=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"MD")', 14), c('DATEDIF', '=DATEDIF(D2,D6,"m")', 4),
  c('DAYS', '=DAYS(DATE(2021,3,15),DATE(2021,2,1))', 42), c('DAYS', '=DAYS(D6,D2)', 124),
  c('DAYS360', '=DAYS360(DATE(2011,1,30),DATE(2011,2,1))', 1), c('DAYS360', '=DAYS360(DATE(2011,1,1),DATE(2011,12,31))', 360),
  c('NETWORKDAYS', '=NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1))', 110), c('NETWORKDAYS', '=NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1),DATE(2012,11,22))', 109),
  c('NETWORKDAYS', '=NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1),{41235,41247,41295})', 107), c('NETWORKDAYS', '=NETWORKDAYS(D2,D6)', 89),
  c('NETWORKDAYS.INTL', '=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,1,31))', 22), c('NETWORKDAYS.INTL', '=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,2,1),7)', 24), c('NETWORKDAYS.INTL', '=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,2,1),7,{"2006/1/2","2006/1/16"})', 22), c('NETWORKDAYS.INTL', '=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,2,1),"0010001",{"2006/1/2","2006/1/16"})', 20), c('NETWORKDAYS.INTL', '=NETWORKDAYS.INTL(DATE(2006,2,28),DATE(2006,1,31))', -21), c('NETWORKDAYS.INTL', '=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,2,1),"0010001")', 22),
  c('WORKDAY', '=WORKDAY(DATE(2008,10,1),151)', 39933), c('WORKDAY', '=WORKDAY(DATE(2008,10,1),151,{39778,39786,39834})', 39938), c('WORKDAY', '=WORKDAY(DATE(2024,1,5),-1)', 45295),
  c('YEARFRAC', '=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30))', 0.58055556), c('YEARFRAC', '=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),1)', 0.57650273), c('YEARFRAC', '=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),3)', 0.57808219),

  /* ---- information ---- */
  c('ISBLANK', '=ISBLANK(F2)', true), c('ISBLANK', '=ISBLANK(A2)', false),
  c('ISNUMBER', '=ISNUMBER(B2)', true), c('ISNUMBER', '=ISNUMBER(A2)', false), c('ISNUMBER', '=ISNUMBER(SEARCH("pp",A2))', true),
  c('ISTEXT', '=ISTEXT(A2)', true), c('ISTEXT', '=ISTEXT(B2)', false),
  c('ISERROR', '=ISERROR(1/0)', true), c('ISERROR', '=ISERROR(B2)', false), c('ISNA', '=ISNA(MATCH("zz",A2:A6,0))', true), c('ISERR', '=ISERR(MATCH("zz",A2:A6,0))', false),
  c('ISEVEN', '=ISEVEN(B2)', true), c('ISODD', '=ISODD(B4)', true), c('ISLOGICAL', '=ISLOGICAL(1=1)', true), c('NA', '=ISNA(NA())', true),

  /* ---- finance ---- */
  c('PMT', '=PMT(8%/12,10,10000)', -1037.03), c('PMT', '=PMT(8%/12,10,10000,0,1)', -1030.16), c('PMT', '=PMT(6%/12,18*12,0,50000)', -129.08), c('PMT', '=PMT(0,10,1000)', -100),
  c('FV', '=FV(6%/12,10,-200,-500,1)', 2581.40), c('FV', '=FV(12%/12,12,-1000)', 12682.50), c('FV', '=FV(6%/12,12,-100,-1000,1)', 2301.40),
  c('PV', '=PV(8%/12,12*20,500,,0)', -59777.15), c('PV', '=PV(0.05,10,-100)', 772.17),
  c('NPV', '=NPV(10%,-10000,3000,4200,6800)', 1188.44), c('NPV', '=NPV(8%,8000,9200,10000,12000,14500)+-40000', 1922.06),
  c('IRR', '=IRR({-70000,12000,15000,18000,21000})', -0.021), c('IRR', '=IRR({-70000,12000,15000,18000,21000,26000})', 0.087), c('IRR', '=IRR({-70000,12000,15000},-10%)', -0.444),
  c('NPER', '=NPER(12%/12,-100,-1000,10000,1)', 59.6738657), c('NPER', '=NPER(12%/12,-100,-1000)', -9.57859404),
  c('RATE', '=RATE(4*12,-200,8000)', 0.0077),
  c('IPMT', '=IPMT(10%/12,1,3*12,8000)', -66.67), c('IPMT', '=IPMT(10%,3,3,8000)', -292.45),
  c('PPMT', '=PPMT(10%/12,1,2*12,2000)', -75.62), c('PPMT', '=PPMT(8%,10,10,200000)', -27598.05),
  c('percent', '=50%*200', 100), c('operators', '=(2+3)*4-6/3', 18), c('operators', '=-B2+100', 50), c('comparison', '="a"="A"', true), c('comparison', '=B2<>B3', true),
];

export const AUDIT_FUNCTIONS = [...new Set(AUDIT.map((x) => x.fn))];

/**
 * Does the engine's value match the documented one? Numbers are compared at the precision the
 * documentation prints (2581.40 means "to the cent"); whole numbers must match exactly.
 */
export function auditPass(got: unknown, want: Expect): boolean {
  if (typeof want === 'object') return want.test(got);
  if (typeof want === 'number') {
    if (typeof got !== 'number') return false;
    const text = String(want);
    const decimals = text.includes('e') ? 12 : (text.split('.')[1] ?? '').length;
    const tol = decimals === 0 ? 1e-9 * Math.max(1, Math.abs(want)) : 0.5 * 10 ** -decimals * (1 + 1e-6);
    return Math.abs(got - want) <= tol;
  }
  if (typeof want === 'boolean') return got === want;
  return got === want || (want === '' && (got === null || got === undefined));
}
