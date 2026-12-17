---
num: 76
slug: minimum-window-substring
title: Minimum Window Substring
difficulty: Hard
topics: Hash Table, String, Sliding Window
pattern: Sliding window
signature: minWindow(s: str, t: str) -> str
---
Given two strings `s` and `t`, return the shortest contiguous piece of `s` that contains every character of `t`, **including repeats** (if `t` has two `a`s, the piece needs at least two `a`s). If no such piece exists, return the empty string `""`.

The tests are chosen so that the shortest piece is unique.

## Constraints
- 1 ≤ length of `s`, `t` ≤ 10⁵
- Strings contain upper- and lowercase English letters; case matters.

## Hints
- Checking every substring of `s` is O(n²) substrings, too slow.
- Grow a window to the right until it contains everything you need. Then what can you do from the left?
- Keep counts of what is still missing and a single number for how many characters are still needed. Shrink from the left while the window stays valid, recording the smallest.

## Approach
This is the classic **variable-size sliding window**.

Start with `need`, a count of each character in `t`, and `missing = len(t)`, the number of characters (with repeats) still not covered.

1. **Expand**: move `right` across `s`. For the character `c` entering the window, if `need[c] > 0` it was actually needed, so `missing` drops by one. Either way decrease `need[c]` (it may go negative, meaning the window has spare copies).
2. **Shrink**: while `missing == 0` the window is valid. Record it if it is the shortest so far. Then remove `s[left]`: increase `need[s[left]]`; if it becomes positive, the window just lost a needed character, so `missing` goes up by one. Move `left` forward.

Each index is added once and removed at most once, so the whole thing is linear. The key insight is that once a window is valid, every longer window with the same left end is also valid but worse, so you only ever need to try shrinking.

Edge cases: `t` longer than `s` (no answer); `t` with repeated letters; case sensitivity (`"a"` does not cover `"A"`).

## Complexity
O(m + n) time, O(k) extra space where k is the number of distinct characters.

```python
from collections import Counter

def minWindow(s, t):
    need = Counter(t)
    missing = len(t)
    left = 0
    best_start, best_len = 0, float('inf')
    for right, c in enumerate(s):
        if need[c] > 0:
            missing -= 1
        need[c] -= 1
        while missing == 0:
            if right - left + 1 < best_len:
                best_start, best_len = left, right - left + 1
            d = s[left]
            need[d] += 1
            if need[d] > 0:
                missing += 1
            left += 1
    return '' if best_len == float('inf') else s[best_start:best_start + best_len]
```

```javascript
function minWindow(s, t) {
  const need = new Map();
  for (const c of t) need.set(c, (need.get(c) ?? 0) + 1);
  let missing = t.length, left = 0, bestStart = 0, bestLen = Infinity;
  for (let right = 0; right < s.length; right++) {
    const c = s[right];
    if ((need.get(c) ?? 0) > 0) missing--;
    need.set(c, (need.get(c) ?? 0) - 1);
    while (missing === 0) {
      if (right - left + 1 < bestLen) { bestStart = left; bestLen = right - left + 1; }
      const d = s[left];
      need.set(d, need.get(d) + 1);
      if (need.get(d) > 0) missing++;
      left++;
    }
  }
  return bestLen === Infinity ? '' : s.slice(bestStart, bestStart + bestLen);
}
```

```tests
[
  { "in": ["XAYBZCXBA", "ABC"], "out": "CXBA", "show": true },
  { "in": ["q", "q"], "out": "q", "show": true },
  { "in": ["q", "qq"], "out": "", "show": true },
  { "in": ["abc", "d"], "out": "" },
  { "in": ["aab", "aab"], "out": "aab" },
  { "in": ["abcbbca", "aa"], "out": "abcbbca" },
  { "in": ["aA", "A"], "out": "A" },
  { "in": ["bdab", "ab"], "out": "ab" },
  { "in": ["ADOBECODEBANC", "ABC"], "out": "BANC" }
]
```
