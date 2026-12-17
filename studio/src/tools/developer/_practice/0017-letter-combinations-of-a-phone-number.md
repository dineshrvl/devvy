---
num: 17
slug: letter-combinations-of-a-phone-number
title: Letter Combinations of a Phone Number
difficulty: Medium
topics: Hash Table, String, Backtracking
pattern: Backtracking
signature: letterCombinations(digits: str) -> str[]
compare: unordered
---
On an old phone keypad, each digit from `2` to `9` stands for some letters:

| digit | letters | digit | letters |
|---|---|---|---|
| 2 | abc | 6 | mno |
| 3 | def | 7 | pqrs |
| 4 | ghi | 8 | tuv |
| 5 | jkl | 9 | wxyz |

You are given a string `digits` of such digits. Return every string you could spell by picking one letter for each digit, in the same order as the digits. The answer may be in any order. If `digits` is empty, return an empty list.

## Constraints
- 0 ≤ length of `digits` ≤ 4
- Each character is a digit from `2` to `9`.

## Hints
- The number of answers is the product of the letter counts — you have to produce each one, so aim to do no more work than that.
- Build the string one position at a time: for the current digit, try each of its letters, then move on to the next digit.
- Either recurse with a growing prefix (backtracking), or build level by level: start from `[""]` and extend every string with every letter of the next digit.

## Approach
**Backtracking.** A helper `go(i, path)` has already chosen letters for the first `i` digits. If `i == len(digits)`, `path` is complete: add it to the answer. Otherwise, for each letter of `digits[i]`, append it, call `go(i + 1, …)`, and remove it again. Each complete path is one answer, and every combination is reached exactly once.

**Iterative.** Start with `[""]`. For each digit, replace the list with every existing string extended by every letter of that digit. After the last digit the list holds all combinations.

Handle the empty input first: without that check both methods would return `[""]`, a list with one empty string, instead of an empty list.

## Complexity
O(4ⁿ · n) time for n digits (up to 4ⁿ strings of length n); O(n) extra space besides the output.

```python
def letterCombinations(digits):
    if not digits:
        return []
    keys = {"2": "abc", "3": "def", "4": "ghi", "5": "jkl",
            "6": "mno", "7": "pqrs", "8": "tuv", "9": "wxyz"}
    out, path = [], []
    def go(i):
        if i == len(digits):
            out.append("".join(path))
            return
        for ch in keys[digits[i]]:
            path.append(ch)
            go(i + 1)
            path.pop()
    go(0)
    return out
```

```javascript
function letterCombinations(digits) {
  if (!digits) return [];
  const keys = { 2: 'abc', 3: 'def', 4: 'ghi', 5: 'jkl', 6: 'mno', 7: 'pqrs', 8: 'tuv', 9: 'wxyz' };
  let out = [''];
  for (const d of digits) {
    const next = [];
    for (const s of out) for (const ch of keys[d]) next.push(s + ch);
    out = next;
  }
  return out;
}
```

```tests
[
  { "in": ["23"], "out": ["ad", "ae", "af", "bd", "be", "bf", "cd", "ce", "cf"], "show": true },
  { "in": [""], "out": [], "show": true },
  { "in": ["2"], "out": ["a", "b", "c"] },
  { "in": ["7"], "out": ["p", "q", "r", "s"] },
  { "in": ["79"], "out": ["pw", "px", "py", "pz", "qw", "qx", "qy", "qz", "rw", "rx", "ry", "rz", "sw", "sx", "sy", "sz"] },
  { "in": ["234"], "out": ["adg", "adh", "adi", "aeg", "aeh", "aei", "afg", "afh", "afi", "bdg", "bdh", "bdi", "beg", "beh", "bei", "bfg", "bfh", "bfi", "cdg", "cdh", "cdi", "ceg", "ceh", "cei", "cfg", "cfh", "cfi"] },
  { "in": ["22"], "out": ["aa", "ab", "ac", "ba", "bb", "bc", "ca", "cb", "cc"] }
]
```
