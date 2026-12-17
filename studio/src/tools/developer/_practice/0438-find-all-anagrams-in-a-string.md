---
num: 438
slug: find-all-anagrams-in-a-string
title: Find All Anagrams in a String
difficulty: Medium
topics: Hash Table, String, Sliding Window
pattern: Sliding window
signature: findAnagrams(s: str, p: str) -> int[]
compare: unordered
---
Given two strings `s` and `p`, find every place in `s` where a substring of the same length as `p` is an anagram of `p` (same letters, same counts). Return the start indexes of those substrings, in any order.

## Constraints
- 1 ≤ length of `s`, `p` ≤ 3 × 10⁴
- Both strings contain lowercase English letters only.

## Hints
- Checking each window by sorting or counting from scratch costs O(m) per window, for O(n · m) in total.
- Every window has the same length as `p`. How does a window's letter count change when it slides one step?
- Keep letter counts for `p` and for the current window; slide by adding one letter and removing one.

## Approach
Use a **fixed-size sliding window** of length `m = len(p)`.

Keep a count of each letter in `p`, and a count for the current window of `s`. When the window slides right by one, add the new letter on the right and remove the letter that falls off the left. After each step, if the two counts are equal, the window's start index is an answer.

Comparing two arrays of 26 counts is O(26), a constant. (A slightly faster variant tracks how many of the 26 letters currently have matching counts and updates it on each add or remove, so each step is truly O(1).)

Edge cases: if `p` is longer than `s` there are no answers; windows may overlap (for `s = "aaa"`, `p = "aa"` the answers are 0 and 1).

## Complexity
O(n) time (times the constant 26), O(1) extra space.

```python
def findAnagrams(s, p):
    n, m = len(s), len(p)
    if m > n:
        return []
    need = [0] * 26
    win = [0] * 26
    for ch in p:
        need[ord(ch) - 97] += 1
    out = []
    for i, ch in enumerate(s):
        win[ord(ch) - 97] += 1
        if i >= m:
            win[ord(s[i - m]) - 97] -= 1
        if i >= m - 1 and win == need:
            out.append(i - m + 1)
    return out
```

```javascript
function findAnagrams(s, p) {
  const n = s.length, m = p.length;
  if (m > n) return [];
  const need = new Array(26).fill(0), win = new Array(26).fill(0);
  for (const ch of p) need[ch.charCodeAt(0) - 97]++;
  const same = () => need.every((c, i) => c === win[i]);
  const out = [];
  for (let i = 0; i < n; i++) {
    win[s.charCodeAt(i) - 97]++;
    if (i >= m) win[s.charCodeAt(i - m) - 97]--;
    if (i >= m - 1 && same()) out.push(i - m + 1);
  }
  return out;
}
```

```tests
[
  { "in": ["cbaebabacd", "abc"], "out": [0, 6], "show": true },
  { "in": ["abab", "ab"], "out": [0, 1, 2], "show": true },
  { "in": ["a", "ab"], "out": [] },
  { "in": ["aaa", "aa"], "out": [0, 1] },
  { "in": ["xyz", "abc"], "out": [] },
  { "in": ["listensilent", "enlist"], "out": [0, 3, 6] },
  { "in": ["b", "b"], "out": [0] }
]
```
