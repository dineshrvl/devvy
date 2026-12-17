---
num: 763
slug: partition-labels
title: Partition Labels
difficulty: Medium
topics: Hash Table, Two Pointers, String, Greedy
pattern: Greedy
signature: partitionLabels(s: str) -> int[]
---
You are given a string `s` of lowercase letters. Cut it into as many consecutive pieces as possible so that every letter appears in **only one** piece (all copies of a letter end up together). Reading the pieces in order must give back `s`.

Return the lengths of the pieces, from left to right.

## Constraints
- 1 ≤ length of `s` ≤ 500
- `s` contains only lowercase English letters.

## Hints
- If a piece contains a letter, it must stretch at least to that letter's **last** appearance.
- First record where each letter appears for the last time.
- Walk left to right, pushing the end of the current piece out to the furthest last-appearance seen so far. When your position reaches that end, cut.

## Approach
Trying all ways to cut is exponential, and checking each candidate cut by scanning both sides is O(n²). One observation makes it linear.

Once a piece contains letter `c`, it cannot end before `last[c]`, the final index of `c` in `s`. So:

1. One pass to fill `last` for each letter.
2. A second pass with `start` (where the current piece began) and `end` (the furthest point it must reach). At index `i`, set `end = max(end, last[s[i]])`. If `i == end`, every letter seen in this piece has had its last appearance, so cut here: record `end − start + 1` and set `start = i + 1`.

This greedy choice is optimal because each cut is made at the earliest point where cutting is legal; cutting earlier would split a letter, and waiting longer would only merge pieces that could have been separate.

## Complexity
O(n) time, O(1) extra space (at most 26 letters to remember).

```python
def partitionLabels(s):
    last = {c: i for i, c in enumerate(s)}
    sizes = []
    start = end = 0
    for i, c in enumerate(s):
        end = max(end, last[c])
        if i == end:
            sizes.append(end - start + 1)
            start = i + 1
    return sizes
```

```javascript
function partitionLabels(s) {
  const last = {};
  for (let i = 0; i < s.length; i++) last[s[i]] = i;
  const sizes = [];
  let start = 0, end = 0;
  for (let i = 0; i < s.length; i++) {
    end = Math.max(end, last[s[i]]);
    if (i === end) { sizes.push(end - start + 1); start = i + 1; }
  }
  return sizes;
}
```

```tests
[
  { "in": ["abacdcfgf"], "out": [3, 3, 3], "show": true },
  { "in": ["abcba"], "out": [5], "show": true },
  { "in": ["z"], "out": [1] },
  { "in": ["abcd"], "out": [1, 1, 1, 1] },
  { "in": ["aaaa"], "out": [4] },
  { "in": ["abbaccdeed"], "out": [4, 2, 4] },
  { "in": ["xyzxqrsqt"], "out": [4, 4, 1] },
  { "in": ["eabce"], "out": [5] }
]
```
