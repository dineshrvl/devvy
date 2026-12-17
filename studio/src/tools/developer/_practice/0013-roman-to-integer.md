---
num: 13
slug: roman-to-integer
title: Roman to Integer
difficulty: Easy
topics: Hash Table, Math, String
pattern: Hash map
signature: romanToInt(s: str) -> int
---
Convert a Roman numeral `s` to a whole number.

The symbols are `I` = 1, `V` = 5, `X` = 10, `L` = 50, `C` = 100, `D` = 500, `M` = 1000. Normally symbols are written from largest to smallest and added up (`XVI` = 16). When a smaller symbol comes directly before a larger one, it is subtracted instead: `IV` = 4, `IX` = 9, `XL` = 40, `XC` = 90, `CD` = 400, `CM` = 900.

## Constraints
- 1 ≤ length of `s` ≤ 15
- `s` is a valid Roman numeral for a value between 1 and 3999.

## Hints
- Map each symbol to its value with a dictionary.
- A symbol is subtracted exactly when the symbol after it is bigger.
- Look one character ahead, or scan from right to left keeping the previous value.

## Approach
Go through the string, looking at each symbol's value `v` and the value of the symbol after it.

- If the next symbol is **larger**, this symbol is a subtraction: add `−v`.
- Otherwise add `v`.

For `MCMXCIV`: M (+1000), C before M (−100), M (+1000), X before C (−10), C (+100), I before V (−1), V (+5) = 1994.

You do not need a separate table for the six two-letter pairs; the "smaller before larger" rule covers them all.

## Complexity
O(n) time, O(1) extra space.

```python
def romanToInt(s):
    val = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100, 'D': 500, 'M': 1000}
    total = 0
    for i, ch in enumerate(s):
        v = val[ch]
        if i + 1 < len(s) and val[s[i + 1]] > v:
            total -= v
        else:
            total += v
    return total
```

```javascript
function romanToInt(s) {
  const val = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = val[s[i]];
    if (i + 1 < s.length && val[s[i + 1]] > v) total -= v;
    else total += v;
  }
  return total;
}
```

```tests
[
  { "in": ["XXVII"], "out": 27, "show": true },
  { "in": ["XLIX"], "out": 49, "show": true },
  { "in": ["MCMXCIV"], "out": 1994, "show": true },
  { "in": ["I"], "out": 1 },
  { "in": ["IV"], "out": 4 },
  { "in": ["MMMCMXCIX"], "out": 3999 },
  { "in": ["CDXLIV"], "out": 444 },
  { "in": ["DCCC"], "out": 800 }
]
```
