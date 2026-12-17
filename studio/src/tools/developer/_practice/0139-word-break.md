---
num: 139
slug: word-break
title: Word Break
difficulty: Medium
topics: Array, Hash Table, String, Dynamic Programming, Trie, Memoization
pattern: 1-D dynamic programming
signature: wordBreak(s: str, wordDict: str[]) -> bool
---
You are given a string `s` and a list of words `wordDict`. Return `true` if `s` can be cut into pieces so that every piece is a word from the list, and `false` otherwise.

Words may be reused as many times as you like, and every character of `s` must belong to exactly one piece.

## Constraints
- 1 ≤ length of `s` ≤ 300
- 1 ≤ number of words ≤ 1000, each 1 to 20 characters
- `s` and the words use lowercase English letters; the words are all different.

## Hints
- Trying every way to cut the string is exponential. Notice the same suffix gets checked many times.
- Let `ok[i]` mean "the first `i` characters can be split into words". What does `ok[i]` depend on?
- `ok[i]` is true if some `j < i` has `ok[j]` true and `s[j:i]` is a word. Put the words in a set.

## Approach
The brute force tries every first word that matches, then recurses on the rest. On strings like `"aaaa…ab"` with words `a`, `aa`, `aaa` the same suffixes are tried over and over, so it is exponential.

Let `ok[i]` be true when the prefix `s[0:i]` (its first `i` characters) splits into dictionary words. The last word of such a split is `s[j:i]` for some `j`, and the part before it must split too:

`ok[i] = any(ok[j] and s[j:i] in words)` for `0 ≤ j < i`

Base case: `ok[0] = true` (the empty prefix needs no words). The answer is `ok[n]`.

Put the words in a set for O(1) lookups. Since no word is longer than the longest one in the list, you only need to try `j` from `i − maxLen` to `i − 1`.

## Complexity
O(n · m) substring checks for n = length of `s` and m = longest word length (each check costs O(m)), O(n + total word length) space.

```python
def wordBreak(s, wordDict):
    words = set(wordDict)
    longest = max(len(w) for w in words)
    n = len(s)
    ok = [True] + [False] * n
    for i in range(1, n + 1):
        for j in range(max(0, i - longest), i):
            if ok[j] and s[j:i] in words:
                ok[i] = True
                break
    return ok[n]
```

```javascript
function wordBreak(s, wordDict) {
  const words = new Set(wordDict);
  const longest = Math.max(...wordDict.map((w) => w.length));
  const n = s.length;
  const ok = new Array(n + 1).fill(false);
  ok[0] = true;
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(0, i - longest); j < i; j++) {
      if (ok[j] && words.has(s.slice(j, i))) {
        ok[i] = true;
        break;
      }
    }
  }
  return ok[n];
}
```

```tests
[
  { "in": ["pineapplepie", ["pine", "apple", "pie", "pineapple"]], "out": true, "show": true },
  { "in": ["robotics", ["robot", "tics", "rob", "otic"]], "out": false, "show": true },
  { "in": ["aaaaaaa", ["aaaa", "aaa"]], "out": true },
  { "in": ["a", ["b"]], "out": false },
  { "in": ["abcd", ["a", "abc", "b", "cd"]], "out": true },
  { "in": ["dogsanddogs", ["dog", "dogs", "and", "sand"]], "out": true },
  { "in": ["aaaaaaaaaaaaaaab", ["a", "aa", "aaa"]], "out": false },
  { "in": ["catcat", ["cat"]], "out": true }
]
```
