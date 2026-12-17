---
num: 74
slug: search-a-2d-matrix
title: Search a 2D Matrix
difficulty: Medium
topics: Array, Binary Search, Matrix
pattern: Binary search
signature: searchMatrix(matrix: int[][], target: int) -> bool
---
You are given a grid of numbers with `m` rows and `n` columns. Each row is sorted from left to right, and the first number of each row is larger than the last number of the row above it. Return `true` if `target` is somewhere in the grid and `false` otherwise.

Your solution should run in O(log(m · n)) time.

## Constraints
- 1 ≤ `m`, `n` ≤ 100
- −10⁴ ≤ `matrix[i][j]`, `target` ≤ 10⁴

## Hints
- Read the rows one after another. What does the whole grid look like then?
- It is one long sorted list of `m · n` numbers. You can binary search it without building it.
- Position `k` in that imaginary list is row `k // n`, column `k % n`.

## Approach
Checking every cell is O(m·n). Finding the right row by scanning and then binary searching it is O(m + log n), which is better but still not the target.

Because each row continues where the previous one stopped, the grid read row by row is a single **sorted list** of length `m · n`. Binary search over indexes `0 … m·n − 1`, and turn each index `k` into a cell with `row = k // n`, `col = k % n`. Everything else is the standard binary search.

Another valid approach is two binary searches: first over the rows' first values to pick the row, then within that row. Both are O(log(m·n)).

## Complexity
O(log(m · n)) time, O(1) extra space.

```python
def searchMatrix(matrix, target):
    m, n = len(matrix), len(matrix[0])
    lo, hi = 0, m * n - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        v = matrix[mid // n][mid % n]
        if v == target:
            return True
        if v < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return False
```

```javascript
function searchMatrix(matrix, target) {
  const m = matrix.length, n = matrix[0].length;
  let lo = 0, hi = m * n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = matrix[Math.floor(mid / n)][mid % n];
    if (v === target) return true;
    if (v < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}
```

```tests
[
  { "in": [[[2, 4, 6], [10, 12, 14], [20, 25, 30]], 12], "out": true, "show": true },
  { "in": [[[2, 4, 6], [10, 12, 14], [20, 25, 30]], 7], "out": false, "show": true },
  { "in": [[[5]], 5], "out": true },
  { "in": [[[5]], -5], "out": false },
  { "in": [[[1, 3, 5, 7]], 7], "out": true },
  { "in": [[[1], [3], [5]], 4], "out": false },
  { "in": [[[-10, -8], [-3, 0], [4, 9]], -10], "out": true },
  { "in": [[[-10, -8], [-3, 0], [4, 9]], 9], "out": true },
  { "in": [[[1, 2], [3, 4]], 100], "out": false }
]
```
