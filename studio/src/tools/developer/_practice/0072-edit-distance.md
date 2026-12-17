---
num: 72
slug: edit-distance
title: Edit Distance
difficulty: Medium
topics: String, Dynamic Programming
pattern: 2-D dynamic programming
signature: minDistance(word1: str, word2: str) -> int
---
You may change a string with three kinds of single-character edit:

- **insert** a character anywhere,
- **delete** a character,
- **replace** a character with a different one.

Return the fewest edits that turn `word1` into `word2`. (This number is also called the Levenshtein distance.)

## Constraints
- 0 ≤ length of each word ≤ 500
- Both words use lowercase English letters.

## Hints
- Work from the ends of the strings. If the last characters are equal, do they need any edit?
- Let `D(i, j)` be the answer for the first `i` characters of `word1` and the first `j` of `word2`. Each of the three edits shrinks the problem in a different way.
- Turning a string of length `i` into the empty string takes `i` deletions; that gives the first row and column.

## Approach
Let `D(i, j)` be the fewest edits that turn `word1[0:i]` into `word2[0:j]`.

If the last characters are equal (`word1[i − 1] == word2[j − 1]`), keep them for free: `D(i, j) = D(i − 1, j − 1)`.

Otherwise the last step is one of the three edits:
- replace `word1[i − 1]` with `word2[j − 1]`: `D(i − 1, j − 1) + 1`
- delete `word1[i − 1]`: `D(i − 1, j) + 1`
- insert `word2[j − 1]` at the end: `D(i, j − 1) + 1`

`D(i, j) = 1 + min(D(i − 1, j − 1), D(i − 1, j), D(i, j − 1))`

Base cases: `D(i, 0) = i` (delete everything) and `D(0, j) = j` (insert everything). The answer is `D(m, n)`.

Plain recursion branches three ways at every step, which is exponential; the table has (m + 1)(n + 1) cells.

Each row reads only the row above, so keep two rows of length `n + 1`.

## Complexity
O(m · n) time, O(n) extra space.

```python
def minDistance(word1, word2):
    n = len(word2)
    prev = list(range(n + 1))
    for i, a in enumerate(word1, 1):
        cur = [i] + [0] * n
        for j, b in enumerate(word2, 1):
            if a == b:
                cur[j] = prev[j - 1]
            else:
                cur[j] = 1 + min(prev[j - 1], prev[j], cur[j - 1])
        prev = cur
    return prev[n]
```

```javascript
function minDistance(word1, word2) {
  const n = word2.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= word1.length; i++) {
    const cur = new Array(n + 1).fill(0);
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = word1[i - 1] === word2[j - 1]
        ? prev[j - 1]
        : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[n];
}
```

```tests
[
  { "in": ["kitten", "sitting"], "out": 3, "show": true },
  { "in": ["", "abc"], "out": 3, "show": true },
  { "in": ["abc", ""], "out": 3 },
  { "in": ["", ""], "out": 0 },
  { "in": ["same", "same"], "out": 0 },
  { "in": ["sunday", "saturday"], "out": 3 },
  { "in": ["abc", "yabd"], "out": 2 },
  { "in": ["a", "b"], "out": 1 },
  { "in": ["dinitrophenylhydrazine", "acetylphenylhydrazine"], "out": 6 }
]
```
