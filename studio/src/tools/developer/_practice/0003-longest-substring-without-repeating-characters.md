---
num: 3
slug: longest-substring-without-repeating-characters
title: Longest Substring Without Repeating Characters
difficulty: Medium
topics: Hash Table, String, Sliding Window
pattern: Sliding window
signature: lengthOfLongestSubstring(s: str) -> int
---
Given a string `s`, return the length of the longest run of **consecutive** characters in which no character appears twice.

A substring must be contiguous: in `"pwwkew"`, `"wke"` counts but `"pwke"` does not.

## Constraints
- 0 ≤ length of `s` ≤ 5 × 10⁴
- `s` may contain letters, digits, symbols and spaces.

## Hints
- Checking every substring is O(n²) substrings, each needing its own check.
- Keep a window `[left, right]` with no repeats. When you add `s[right]`, what has to change if it is already in the window?
- Remember the last index where each character was seen; jump `left` just past it.

## Approach
Use a **sliding window** that always holds distinct characters, plus a dictionary `last` from character to the most recent index it was seen at.

Move `right` across the string. For the character `c = s[right]`:

- If `c` was seen at an index `≥ left`, it is inside the window, so move `left` to `last[c] + 1`. (If the old index is before `left`, it is already outside the window; ignore it — that is why you compare with `left`.)
- Record `last[c] = right` and update the best length with `right − left + 1`.

Each index enters the window once and `left` only moves forward, so the whole scan is linear. The brute force (try every start, extend until a repeat) is O(n²) and too slow for long strings.

Edge cases: the empty string gives 0; a string of one repeated character gives 1; spaces count as characters.

## Complexity
O(n) time, O(k) extra space where k is the number of distinct characters.

```python
def lengthOfLongestSubstring(s):
    last = {}
    left = best = 0
    for right, c in enumerate(s):
        if last.get(c, -1) >= left:
            left = last[c] + 1
        last[c] = right
        best = max(best, right - left + 1)
    return best
```

```javascript
function lengthOfLongestSubstring(s) {
  const last = new Map();
  let left = 0, best = 0;
  for (let right = 0; right < s.length; right++) {
    const c = s[right];
    if (last.has(c) && last.get(c) >= left) left = last.get(c) + 1;
    last.set(c, right);
    best = Math.max(best, right - left + 1);
  }
  return best;
}
```

```tests
[
  { "in": ["abcabcbb"], "out": 3, "show": true },
  { "in": ["aaaa"], "out": 1, "show": true },
  { "in": ["dvdf"], "out": 3, "show": true },
  { "in": [""], "out": 0 },
  { "in": [" "], "out": 1 },
  { "in": ["abba"], "out": 2 },
  { "in": ["tmmzuxt"], "out": 5 },
  { "in": ["a b!c"], "out": 5 },
  { "in": ["abcdefg"], "out": 7 }
]
```
