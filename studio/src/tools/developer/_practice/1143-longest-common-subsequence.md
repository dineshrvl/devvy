---
num: 1143
slug: longest-common-subsequence
title: Longest Common Subsequence
difficulty: Medium
topics: String, Dynamic Programming
pattern: 2-D dynamic programming
signature: longestCommonSubsequence(text1: str, text2: str) -> int
---
Given two strings `text1` and `text2`, return the length of the longest string that is a **subsequence of both**. If they share no characters, return 0.

A subsequence keeps some characters of a string in their original order, possibly skipping others. For example, `"one"` is a subsequence of `"stone"` and of `"longest"`.

## Constraints
- 1 ≤ length of each string ≤ 1000
- Both strings use lowercase English letters only.

## Hints
- Compare the last characters of the two strings. What happens if they are equal? What if they are not?
- Let `L(i, j)` be the answer for the first `i` characters of `text1` and the first `j` of `text2`.
- If the characters match, `L(i, j) = L(i − 1, j − 1) + 1`; otherwise drop one character from either string and take the better result.

## Approach
Let `L(i, j)` be the length of the longest common subsequence of `text1[0:i]` and `text2[0:j]`.

Look at the last characters, `a = text1[i − 1]` and `b = text2[j − 1]`:
- if `a == b`, use that character: `L(i, j) = L(i − 1, j − 1) + 1`;
- otherwise at least one of them is not in the answer, so `L(i, j) = max(L(i − 1, j), L(i, j − 1))`.

Base cases: `L(0, j) = L(i, 0) = 0` (an empty string has nothing in common with anything). The answer is `L(m, n)`.

The brute force lists every subsequence of one string (2ᵐ of them) and checks each against the other. The table has (m + 1)(n + 1) cells, each filled in O(1).

Each row only reads the row above it, so keep two rows (or one row plus a saved "diagonal" value). Make the row as long as the shorter string to use O(min(m, n)) space.

## Complexity
O(m · n) time, O(min(m, n)) extra space.

```python
def longestCommonSubsequence(text1, text2):
    if len(text2) > len(text1):
        text1, text2 = text2, text1
    prev = [0] * (len(text2) + 1)
    for a in text1:
        cur = [0] * (len(text2) + 1)
        for j, b in enumerate(text2, 1):
            cur[j] = prev[j - 1] + 1 if a == b else max(prev[j], cur[j - 1])
        prev = cur
    return prev[-1]
```

```javascript
function longestCommonSubsequence(text1, text2) {
  if (text2.length > text1.length) [text1, text2] = [text2, text1];
  const n = text2.length;
  let prev = new Array(n + 1).fill(0);
  for (const a of text1) {
    const cur = new Array(n + 1).fill(0);
    for (let j = 1; j <= n; j++) {
      cur[j] = a === text2[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[n];
}
```

```tests
[
  { "in": ["stone", "longest"], "out": 3, "show": true },
  { "in": ["abc", "def"], "out": 0, "show": true },
  { "in": ["a", "a"], "out": 1 },
  { "in": ["xmjyauz", "mzjawxu"], "out": 4 },
  { "in": ["aaaa", "aa"], "out": 2 },
  { "in": ["abcba", "abcbcba"], "out": 5 },
  { "in": ["bsbininm", "jmjkbkjkv"], "out": 1 },
  { "in": ["programming", "gaming"], "out": 6 }
]
```
