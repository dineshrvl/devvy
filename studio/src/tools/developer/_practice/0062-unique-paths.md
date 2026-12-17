---
num: 62
slug: unique-paths
title: Unique Paths
difficulty: Medium
topics: Math, Dynamic Programming, Combinatorics
pattern: 2-D dynamic programming
signature: uniquePaths(m: int, n: int) -> int
---
A robot stands in the top-left cell of a grid with `m` rows and `n` columns. On each move it goes either **one cell right** or **one cell down**. How many different routes lead it to the bottom-right cell?

## Constraints
- 1 ≤ `m`, `n` ≤ 100
- The answer fits in a 32-bit signed integer for the tested inputs.

## Hints
- How can the robot arrive at cell `(r, c)`? Only from above or from the left.
- `paths(r, c) = paths(r − 1, c) + paths(r, c − 1)`. What are the values along the top row and left column?
- You only need the previous row, and you can even update one row in place.

## Approach
Let `paths(r, c)` be the number of routes from the start to cell `(r, c)`. The last move into `(r, c)` came either from the cell above or the cell to the left, so

`paths(r, c) = paths(r − 1, c) + paths(r, c − 1)`

Base cases: every cell in the top row and the left column has exactly one route (keep going right, or keep going down), so they are all `1`.

The brute force explores every route recursively, and there are exponentially many. Filling the table row by row takes O(m · n).

To save space, keep a single row `dp` of length `n`, all 1s. For each later row, sweep left to right with `dp[c] += dp[c − 1]`: before the update `dp[c]` still holds the value from the row above, and `dp[c − 1]` already holds the new value to the left.

(There is also a formula: the robot makes `m − 1` downs and `n − 1` rights in some order, so the answer is the binomial coefficient C(m + n − 2, m − 1).)

## Complexity
O(m · n) time, O(n) extra space.

```python
def uniquePaths(m, n):
    dp = [1] * n
    for _ in range(1, m):
        for c in range(1, n):
            dp[c] += dp[c - 1]
    return dp[-1]
```

```javascript
function uniquePaths(m, n) {
  const dp = new Array(n).fill(1);
  for (let r = 1; r < m; r++) {
    for (let c = 1; c < n; c++) dp[c] += dp[c - 1];
  }
  return dp[n - 1];
}
```

```tests
[
  { "in": [3, 3], "out": 6, "show": true },
  { "in": [3, 2], "out": 3, "show": true },
  { "in": [1, 1], "out": 1 },
  { "in": [2, 2], "out": 2 },
  { "in": [1, 5], "out": 1 },
  { "in": [5, 1], "out": 1 },
  { "in": [4, 4], "out": 20 },
  { "in": [5, 3], "out": 15 },
  { "in": [10, 10], "out": 48620 }
]
```
