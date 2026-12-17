---
num: 64
slug: minimum-path-sum
title: Minimum Path Sum
difficulty: Medium
topics: Array, Dynamic Programming, Matrix
pattern: 2-D dynamic programming
signature: minPathSum(grid: int[][]) -> int
---
You are given a grid of non-negative numbers. Walk from the top-left cell to the bottom-right cell, moving only **right** or **down** at each step. The cost of a walk is the sum of every cell it visits, including the first and last.

Return the smallest possible cost.

## Constraints
- 1 ≤ rows, columns ≤ 200
- 0 ≤ `grid[r][c]` ≤ 200

## Hints
- The cheapest way into a cell comes either from above or from the left.
- `cost(r, c) = grid[r][c] + min(cost(r − 1, c), cost(r, c − 1))`. The top row and left column have only one way in.
- One row of running costs is enough.

## Approach
Let `cost(r, c)` be the cheapest walk from the start to cell `(r, c)`. You arrive there from the cell above or the cell to the left, whichever is cheaper:

`cost(r, c) = grid[r][c] + min(cost(r − 1, c), cost(r, c − 1))`

Base cases: `cost(0, 0) = grid[0][0]`; along the top row only the left neighbour exists, and along the left column only the one above.

Trying every route is exponential (there are C(m + n − 2, m − 1) of them). Filling the table row by row is O(m · n).

To use O(n) space, keep one row `dp`. For each row, update `dp[0] += grid[r][0]`, then for each `c ≥ 1` set `dp[c] = grid[r][c] + min(dp[c], dp[c − 1])`, where `dp[c]` is still the value from the row above. (You could also overwrite `grid` itself for O(1) extra space, if changing the input is allowed.)

## Complexity
O(m · n) time, O(n) extra space.

```python
def minPathSum(grid):
    cols = len(grid[0])
    dp = [0] * cols
    for r, row in enumerate(grid):
        for c in range(cols):
            if r == 0 and c == 0:
                dp[c] = row[c]
            elif r == 0:
                dp[c] = dp[c - 1] + row[c]
            elif c == 0:
                dp[c] = dp[c] + row[c]
            else:
                dp[c] = min(dp[c], dp[c - 1]) + row[c]
    return dp[-1]
```

```javascript
function minPathSum(grid) {
  const cols = grid[0].length;
  const dp = new Array(cols).fill(0);
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < cols; c++) {
      const v = grid[r][c];
      if (r === 0 && c === 0) dp[c] = v;
      else if (r === 0) dp[c] = dp[c - 1] + v;
      else if (c === 0) dp[c] += v;
      else dp[c] = Math.min(dp[c], dp[c - 1]) + v;
    }
  }
  return dp[cols - 1];
}
```

```tests
[
  { "in": [[[1, 2], [3, 4]]], "out": 7, "show": true },
  { "in": [[[2, 9, 1], [1, 8, 1], [3, 1, 2]]], "out": 9, "show": true },
  { "in": [[[5]]], "out": 5 },
  { "in": [[[1, 2, 3]]], "out": 6 },
  { "in": [[[1], [2], [3]]], "out": 6 },
  { "in": [[[0, 0], [0, 0]]], "out": 0 },
  { "in": [[[1, 100, 1], [1, 100, 1], [1, 1, 1]]], "out": 5 },
  { "in": [[[4, 1, 7, 2], [3, 9, 1, 8], [6, 2, 5, 1]]], "out": 19 }
]
```
