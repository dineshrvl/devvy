---
num: 14
slug: longest-common-prefix
title: Longest Common Prefix
difficulty: Easy
topics: String, Trie
pattern: String scanning
signature: longestCommonPrefix(strs: str[]) -> str
---
Given a list of strings `strs`, return the longest string that every one of them starts with. If they share no common start, return the empty string `""`.

## Constraints
- 1 ≤ length of `strs` ≤ 200
- 0 ≤ length of each string ≤ 200
- Strings contain lowercase English letters only.

## Hints
- The answer can be no longer than the shortest string.
- Compare the strings column by column: position 0 of every string, then position 1, and so on.
- Stop at the first column where a string ends or a character differs.

## Approach
Scan **column by column** (vertical scanning). Take the first string as a reference. For each position `i`, check that every other string is long enough and has the same character at `i`. At the first failure, the answer is the first string cut to length `i`. If you get through the whole first string, it is itself the answer.

This touches each character at most once, and stops as early as possible when the prefix is short.

A neat alternative: sort the strings; the common prefix of the whole list equals the common prefix of just the first and last strings in sorted order. That costs O(n log n) comparisons, though.

Edge cases: a single string is its own prefix; any empty string makes the answer empty.

## Complexity
O(S) time where S is the total number of characters, O(1) extra space (besides the answer).

```python
def longestCommonPrefix(strs):
    first = strs[0]
    for i, ch in enumerate(first):
        for s in strs[1:]:
            if i >= len(s) or s[i] != ch:
                return first[:i]
    return first
```

```javascript
function longestCommonPrefix(strs) {
  const first = strs[0];
  for (let i = 0; i < first.length; i++) {
    for (let k = 1; k < strs.length; k++) {
      if (i >= strs[k].length || strs[k][i] !== first[i]) return first.slice(0, i);
    }
  }
  return first;
}
```

```tests
[
  { "in": [["interview", "internet", "interval"]], "out": "inter", "show": true },
  { "in": [["cat", "dog", "cow"]], "out": "", "show": true },
  { "in": [["alone"]], "out": "alone" },
  { "in": [["", "abc"]], "out": "" },
  { "in": [["same", "same", "same"]], "out": "same" },
  { "in": [["ab", "a"]], "out": "a" },
  { "in": [["prefix", "pre", "prepare"]], "out": "pre" }
]
```
