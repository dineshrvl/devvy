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
