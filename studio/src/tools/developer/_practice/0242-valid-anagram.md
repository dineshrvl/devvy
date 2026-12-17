---
num: 242
slug: valid-anagram
title: Valid Anagram
difficulty: Easy
topics: Hash Table, String, Sorting
pattern: Hash map
signature: isAnagram(s: str, t: str) -> bool
---
Given two strings `s` and `t`, return `true` if `t` uses exactly the same letters as `s`, each the same number of times, just possibly in a different order. Otherwise return `false`.

## Constraints
- 1 ≤ length of `s`, `t` ≤ 5 × 10⁴
- Both strings contain lowercase English letters only.

## Hints
- If the lengths differ, the answer is immediately `false`.
- Sorting both strings and comparing works, in O(n log n).
- Count how many times each letter appears in `s`, then subtract the counts for `t`. Every count must end at zero.

## Approach
Two strings are anagrams exactly when their **letter counts** match.

Check the lengths first. Then keep a count per letter (a dictionary, or an array of 26 since the input is lowercase only): add one for each letter of `s` and subtract one for each letter of `t`. If any count is non-zero at the end, or goes negative while you process `t`, they are not anagrams.

Sorting both strings and comparing them is the quick alternative; it is correct but O(n log n) instead of O(n).

## Complexity
O(n) time, O(1) extra space (at most 26 counts).

```python
from collections import Counter

def isAnagram(s, t):
    return len(s) == len(t) and Counter(s) == Counter(t)
```

```javascript
function isAnagram(s, t) {
  if (s.length !== t.length) return false;
  const count = new Array(26).fill(0);
  for (let i = 0; i < s.length; i++) {
    count[s.charCodeAt(i) - 97]++;
    count[t.charCodeAt(i) - 97]--;
  }
  return count.every((c) => c === 0);
}
```

```tests
[
  { "in": ["listen", "silent"], "out": true, "show": true },
  { "in": ["apple", "paple"], "out": true, "show": true },
  { "in": ["car", "cat"], "out": false, "show": true },
  { "in": ["a", "a"], "out": true },
  { "in": ["ab", "abc"], "out": false },
  { "in": ["aab", "abb"], "out": false },
  { "in": ["zzzy", "yzzz"], "out": true }
]
```
