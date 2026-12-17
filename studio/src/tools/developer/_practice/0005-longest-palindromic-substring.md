---
num: 5
slug: longest-palindromic-substring
title: Longest Palindromic Substring
difficulty: Medium
topics: Two Pointers, String, Dynamic Programming
pattern: Expand around center
signature: longestPalindrome(s: str) -> str
---
Given a string `s`, return its longest **palindromic substring**: the longest unbroken piece of `s` that reads the same forwards and backwards.

In the tests there is only one longest palindrome, so the answer is unambiguous. (If several tied, any of them would do.)

## Constraints
- 1 ≤ length of `s` ≤ 1000
- `s` contains only letters and digits.

## Hints
- Checking every substring is O(n²) substrings × O(n) per check. Can you grow palindromes instead of testing them?
- Every palindrome has a middle: either one character (odd length) or the gap between two characters (even length).
- From each of the 2n − 1 middles, expand outwards while the characters on both sides match. Keep the longest.

## Approach
The brute force checks every substring for being a palindrome: O(n³).

**Expand around center.** Every palindrome is symmetric about its center, which is either a single character (`"aba"`) or the space between two equal characters (`"abba"`). There are `2n − 1` possible centers.

For each center, start with `lo` and `hi` on it (`lo = hi = i` for odd, `lo = i, hi = i + 1` for even) and move outwards while `s[lo] == s[hi]`. When they stop matching, `s[lo + 1 : hi]` is the longest palindrome around that center. Keep the longest one found.

**DP view.** `pal(i, j)` is true when `s[i] == s[j]` and `pal(i + 1, j − 1)` is true (base cases: single characters, and pairs of equal neighbours). Filling that table is also O(n²) time but needs O(n²) space, so expanding is better. (Manacher's algorithm reaches O(n) but is rarely expected.)

## Complexity
O(n²) time, O(1) extra space.

```python
def longestPalindrome(s):
    start, length = 0, 1
    for i in range(len(s)):
        for lo, hi in ((i, i), (i, i + 1)):
            while lo >= 0 and hi < len(s) and s[lo] == s[hi]:
                lo -= 1
                hi += 1
            if hi - lo - 1 > length:
                start, length = lo + 1, hi - lo - 1
    return s[start:start + length]
```

```javascript
function longestPalindrome(s) {
  let start = 0, length = 1;
  for (let i = 0; i < s.length; i++) {
    for (const [a, b] of [[i, i], [i, i + 1]]) {
      let lo = a, hi = b;
      while (lo >= 0 && hi < s.length && s[lo] === s[hi]) { lo--; hi++; }
      if (hi - lo - 1 > length) { start = lo + 1; length = hi - lo - 1; }
    }
  }
  return s.slice(start, start + length);
}
```

```tests
[
  { "in": ["racecarxyz"], "out": "racecar", "show": true },
  { "in": ["xabbay"], "out": "abba", "show": true },
  { "in": ["a"], "out": "a" },
  { "in": ["bananas"], "out": "anana" },
  { "in": ["aaaa"], "out": "aaaa" },
  { "in": ["forgeeksskeegfor"], "out": "geeksskeeg" },
  { "in": ["noonracecar"], "out": "racecar" },
  { "in": ["zz"], "out": "zz" },
  { "in": ["12321abc"], "out": "12321" }
]
```
