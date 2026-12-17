---
lang: plaintext
run: regex
docs: MDN regular expressions | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions
---
Patterns are written /pattern/flags (JavaScript syntax, which most languages share). Each example has a live tester: edit the pattern or the text and the matches update. For explanations and code in other languages, open Regex Studio.

## Characters

### Character classes
```
/\d+\s\w+/g
```
```input
42 apples and 7 pears
```

### Sets, ranges and negation
```
/[aeiou]|[^a-z\s]/g
```
```input
Hello World 2026!
```

### Escaping special characters
These need a backslash: . ^ $ * + ? ( ) [ ] { } | \ /
```
/\$\d+\.\d{2}/g
```
```input
Total: $19.99 (was $25.00)
```

### Any character and line breaks
. matches anything except a newline; with the s flag it matches newlines too.
```
/start.*end/s
```
```input
start of text
and the end
```

## Quantifiers

### How many times
* 0 or more, + 1 or more, ? 0 or 1, {n} exactly n, {n,} n or more, {n,m} between.
```
/\b\d{3,4}\b/g
```
```input
12 123 1234 12345
```

### Greedy and lazy
Add ? to match as little as possible.
```
/<.+?>/g
```
```input
<b>bold</b> and <i>italic</i>
```

## Anchors and boundaries

### Start, end and word boundary
^ and $ match at the start and end of the text, or of each line with the m flag.
```
/^\w+$/gm
```
```input
single
two words
another
```

### Whole words only
```
/\bcat\b/gi
```
```input
Cat, concatenate, cat-like, bobcat
```

## Groups

### Capture groups and backreferences
```
/(\w+) \1/g
```
```input
this is is a test test
```

### Named groups
```
/(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})/g
```
```input
Released 2026-03-14, patched 2026-04-01
```

### Non-capturing groups and alternation
```
/(?:https?|ftp):\/\/[^\s]+/g
```
```input
See https://example.com and ftp://files.example.org/a.zip
```

## Lookarounds

### Lookahead
(?=...) followed by, (?!...) not followed by.
```
/\d+(?= USD)/g
```
```input
10 USD, 20 EUR, 30 USD
```

### Lookbehind
(?<=...) preceded by, (?<!...) not preceded by.
```
/(?<=\$)\d+(\.\d+)?/g
```
```input
Price: $42.50, tax 3.40, shipping $5
```

### Password rule with several lookaheads
```
/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w\s]).{12,}$/gm
```
```input
weakpassword
Str0ng!Passw0rd
NoDigits!Here
```

## Flags

### Common flags
g all matches, i ignore case, m multi-line ^ $, s dot matches newline, u Unicode, y sticky, d match indices, v Unicode sets.
```
/\p{Lu}\p{Ll}+/gu
```
```input
Zoë and Émile met Ørjan in Łódź
```

## Common patterns

### Email address (practical)
Good enough to catch typos; only a confirmation email proves an address works.
```
/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/gm
```
```input
ada@example.com
not an email
first.last+tag@sub.example.co.uk
```

### URL
```
/https?:\/\/[\w.-]+(?:\.[a-z]{2,})(?::\d+)?(?:\/[^\s?#]*)?(?:\?[^\s#]*)?(?:#\S*)?/gi
```
```input
Visit https://example.com/docs?page=2#intro or http://localhost:8080/
```

### IPv4 address
```
/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g
```
```input
10.0.0.1, 192.168.1.255, 256.1.1.1, 8.8.8.8
```

### ISO date and time
```
/\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)?/g
```
```input
2026-03-14 and 2026-12-01T09:30:00Z and 2026-13-40
```

### UUID
```
/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi
```
```input
id=0f8fad5b-d9cb-469f-a165-70867728950e other=not-a-uuid
```

### Hex colour
```
/#(?:[0-9a-f]{3,4}){1,2}\b/gi
```
```input
color: #fff; background: #1e293b; border: #12345; accent: #ff000080
```

### Semantic version
```
/\bv?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?\b/gi
```
```input
Upgrade from v1.2.3 to 2.0.0-rc.1+build.5
```

### Phone number (loose, international)
```
/\+?\d[\d\s().-]{7,}\d/g
```
```input
Call +44 20 7946 0958 or (555) 123-4567, not 12-34
```

### Trailing whitespace and blank lines
```
/[ \t]+$|^\s*$\n/gm
```
```input
line with spaces   
	
next line
```

### Duplicate words
```
/\b(\w+)\s+\1\b/gi
```
```input
The the quick brown fox fox jumps
```

## Techniques

### Lines that do not contain a word
A negative lookahead at the start of each line.
```
/^(?!.*\bDEBUG\b).*$/gm
```
```input
INFO started
DEBUG cache warm
WARN slow query
```

### Text between delimiters
A negated set ([^"]*) is faster and safer than a lazy .*?
```
/"([^"\\]*(?:\\.[^"\\]*)*)"/g
```
```input
say "hello" and "a \"quoted\" word" then ""
```

### Optional parts and alternation order
Alternation takes the first branch that matches, so put longer alternatives first, or make the extra part optional as here.
```
/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?)\s+\d{1,2}\b/g
```
```input
January 5, Feb 12 and March 3
```

### Match at a position with the sticky flag
y matches only at lastIndex, which makes tokenisers simple.
```
/\s*(\d+|[+*\/()-])/y
```
```input
12 + 3*(4-1)
```

### Replacement syntax
The tester shows matches; in code, replace with $1 or $<name> for groups, $& for the whole match ( \1 or \g<name> in Python).
```
/(?<last>\w+),\s*(?<first>\w+)/g
```
```input
Lovelace, Ada; Hopper, Grace
```

### Unicode properties and the v flag
\p{...} needs the u or v flag; v adds set operations such as [\p{L}--[a-z]] and nested classes.
```
/[\p{L}--[a-zA-Z]]/gv
```
```input
café, naïve, Zürich, Ørjan
```

### Emoji and scripts
```
/\p{Extended_Pictographic}|\p{Script=Devanagari}+/gu
```
```input
Deploy done 🎉 नमस्ते team 👍
```

## Log and data parsing

### Log line with timestamp, level and message
```
/^(?<ts>\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(?<level>TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)\s+(?:\[(?<thread>[^\]]+)\]\s+)?(?<msg>.*)$/gm
```
```input
2026-03-14 09:30:01.123 INFO [main] Started Application in 3.2 seconds
2026-03-14T09:30:05Z ERROR [http-nio-8080-exec-1] Request failed: timeout
not a log line
```

### Java stack trace lines
```
/^\s+at\s+(?<method>[\w$.<>]+)\((?<file>[\w$.]+\.(?:java|kt)):(?<line>\d+)\)$/gm
```
```input
java.lang.IllegalStateException: boom
    at com.example.OrderService.place(OrderService.java:42)
    at com.example.Api.lambda$handle$0(Api.kt:17)
    ... 12 more
```

### Nginx or Apache access log
```
/^(?<ip>\S+) \S+ \S+ \[(?<time>[^\]]+)\] "(?<method>[A-Z]+) (?<path>\S+) [^"]*" (?<status>\d{3}) (?<bytes>\d+|-)/gm
```
```input
203.0.113.5 - - [14/Mar/2026:09:30:01 +0000] "GET /api/users?page=2 HTTP/1.1" 200 512 "-" "curl/8.5"
198.51.100.7 - ada [14/Mar/2026:09:30:02 +0000] "POST /login HTTP/2.0" 401 - "-" "Mozilla/5.0"
```

### key=value pairs
```
/(?<key>[\w.-]+)=(?:"(?<quoted>[^"]*)"|(?<value>\S+))/g
```
```input
user=ada action=login ip=10.0.0.1 agent="Mozilla 5.0" ok=true
```

### Numbers: integer, decimal, scientific, thousands
```
/[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?/g
```
```input
Values: 42, -3.14, 1,234,567.89, 6.02e23 and +7
```

### Currency amounts
```
/(?<cur>[$€£₹])\s?(?<amount>\d{1,3}(?:[,\s]\d{3})*(?:\.\d{2})?)/gu
```
```input
Paid $1,299.00, €45.50, £3 and ₹12 500
```

## Identifiers and infrastructure

### IPv4 CIDR block
```
/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)\b/g
```
```input
allow 10.0.0.0/8 and 192.168.1.0/24, not 10.0.0.0/33
```

### IPv6 address (common forms)
Full validation is long; this accepts the usual full and :: compressed forms.
```
/(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:|::(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4}|::1?\b/gi
```
```input
2001:0db8:85a3:0000:0000:8a2e:0370:7334, fe80::1, ::1 and 2001:db8::
```

### MAC address
```
/\b[0-9a-f]{2}(?:([:-])[0-9a-f]{2})(?:\1[0-9a-f]{2}){4}\b/gi
```
```input
eth0 00:1A:2b:3C:4d:5E, wifi 00-1a-2b-3c-4d-5e, bad 00:1A-2b:3C:4d:5E
```

### Host name and port
```
/\b(?<host>(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}|localhost):(?<port>\d{1,5})\b/gi
```
```input
db.internal.example.com:5432, localhost:8080, kafka-1.prod.example.net:9092
```

### Kubernetes resource name (DNS-1123 label)
Lower case letters, digits and -, starting and ending with a letter or digit, at most 63 characters.
```
/^[a-z0-9](?:[-a-z0-9]{0,61}[a-z0-9])?$/gm
```
```input
order-service
Order_Service
api-v2
-bad-
```

### Docker image reference
```
/^(?:(?<registry>[\w.-]+(?::\d+)?)\/)?(?<repo>[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*)(?::(?<tag>[\w][\w.-]{0,127}))?(?:@(?<digest>sha256:[a-f0-9]{64}))?$/gm
```
```input
nginx:1.27
ghcr.io/acme/order-service:2.3.1
localhost:5000/team/app
redis@sha256:4b1e9e0a5c0c8f8a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192
```

### AWS ARN
```
/\barn:(?<partition>aws[\w-]*):(?<service>[\w-]+):(?<region>[\w-]*):(?<account>\d{12})?:(?<resource>[^\s]+)/g
```
```input
arn:aws:s3:::my-bucket/logs/*  arn:aws:iam::123456789012:role/deploy  arn:aws:lambda:eu-west-1:123456789012:function:resize
```

### Git commit SHA
```
/\b[0-9a-f]{7,40}\b/g
```
```input
fixed in 4b6638c, merged as 560ee0b2c1a9d8e7f6a5b4c3d2e1f0a9b8c7d6e5
```

### JWT (three base64url parts)
```
/\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+\b/g
```
```input
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk
```

### Java package and class names
```
/\b(?:[a-z_][a-z0-9_]*\.)+[A-Z][A-Za-z0-9_$]*\b/g
```
```input
Caused by: org.springframework.beans.factory.BeanCreationException in com.example.app.OrderService$Inner
```

### Environment variable assignments
```
/^(?:export\s+)?(?<name>[A-Z_][A-Z0-9_]*)=(?<value>.*)$/gm
```
```input
export DATABASE_URL=postgres://localhost/shop
PORT=8080
# comment
lower_case=ignored
```

## Validation patterns

### Time of day (24-hour)
```
/\b(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/g
```
```input
09:30, 23:59:59, 24:00, 7:5
```

### Postal codes (UK, US, India)
```
/\b(?:[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}|\d{5}(?:-\d{4})?|[1-9]\d{5})\b/g
```
```input
SW1A 1AA, M1 1AE, 90210, 10001-1234, 560001
```

### Slug and username
```
/^[a-z0-9]+(?:-[a-z0-9]+)*$/gm
```
```input
my-first-post
My Post
trailing-
ok-2026
```

### Strong-enough password (length and classes)
Length matters most; check against breached-password lists too.
```
/^(?=.*\p{Ll})(?=.*\p{Lu})(?=.*\d)(?=.*[^\p{L}\d\s]).{12,128}$/gmu
```
```input
correcthorse
Correct-Horse-Battery-9
Ünïcödé-Pässwörd-1
```

### File name with extension
```
/^(?<name>[^\\/:*?"<>|\r\n]+?)\.(?<ext>jpe?g|png|gif|webp|pdf)$/gim
```
```input
holiday photo.JPG
report.final.pdf
script.js
```

### Hashtags and mentions
```
/(?<![\w@#])[#@][\p{L}\d_]+/gu
```
```input
Thanks @ada_l for #release-day and #Café! email me@example.com
```

## Other regex flavours

### Differences to know
```plaintext norun
Feature              JavaScript     Python re        Java             PCRE / grep -P   POSIX ERE (grep -E, sed -E)
Named group          (?<n>...)      (?P<n>...)       (?<n>...)        (?<n>...)        no
Backreference        \1  \k<n>      \1  (?P=n)       \1  \k<n>        \1  \k<n>        \1 (GNU)
In replacement       $1  $<n>       \1  \g<n>        $1  ${n}         n/a              \1
Lookbehind           any length     fixed width      bounded          fixed width      no
Possessive / atomic  no             3.11+ (?>...) *+ yes              yes              no
Inline flags         no (only /i)   (?i) (?s) (?m)   (?i) (?s) (?m)   (?i) ...         no
\d \w \s             yes            yes (Unicode)    yes (ASCII)      yes              [[:digit:]] [[:alnum:]] [[:space:]]
Whole-string match   ^...$          re.fullmatch     String.matches   ^...$            ^...$
```

### Using a pattern in each language
```plaintext norun
JavaScript  /(\d+)-(\d+)/g.exec(s);  s.replace(/(\w+)@/g, '$1 at ');  s.matchAll(re)
Python      re.findall(r"(\d+)-(\d+)", s);  re.sub(r"(\w+)@", r"\1 at ", s);  re.compile(p, re.I | re.M)
Java        Pattern p = Pattern.compile("(\\d+)-(\\d+)"); Matcher m = p.matcher(s); while (m.find()) m.group(1);
            s.replaceAll("(\\w+)@", "$1 at ");   // escape \ twice in Java strings
Go          regexp.MustCompile(`(\d+)-(\d+)`).FindAllStringSubmatch(s, -1)   // RE2: no lookarounds or backrefs
grep        grep -E '^[0-9]{3}-' file;  grep -P '\d+(?= USD)' file;  grep -oE 'id=[0-9]+' file
sed         sed -E 's/([a-z]+)@/\1 at /g' file
ClickHouse  match(s, '^\\d+$'), extract(s, 'id=(\\d+)'), replaceRegexpAll(s, '\\s+', ' ')   -- RE2
PostgreSQL  s ~ '^\d+$', s ~* 'abc' (case-insensitive), regexp_replace(s, '\s+', ' ', 'g'), substring(s from '(\d+)')
```

### Catastrophic backtracking
Nested quantifiers such as (a+)+ or (?:[a-z0-9]+[._-]?)* can take exponential time on text that almost matches. Make each repetition start with a required separator, as here, avoid .* inside repeated groups, and prefer negated sets.
```
/^[a-z0-9]+(?:[._-][a-z0-9]+)*@/gim
```
```input
ada.lovelace@example.com
```
