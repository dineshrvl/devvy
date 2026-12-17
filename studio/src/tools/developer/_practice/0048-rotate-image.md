---
num: 48
slug: rotate-image
title: Rotate Image
difficulty: Medium
topics: Array, Math, Matrix
pattern: Matrix
signature: rotate(matrix: int[][]) -> void
inplace: 0
---
You are given a square grid of numbers, `matrix`, with `n` rows and `n` columns. Turn it **90 degrees clockwise**, so the first row becomes the last column, the second row becomes the second-to-last column, and so on.

Do it **in place**: change `matrix` itself instead of building a new grid, and return nothing. The tests check `matrix` after your function runs.

## Constraints
- 1 ≤ `n` ≤ 20
- −1000 ≤ `matrix[r][c]` ≤ 1000

## Hints
- Write down where the cell at row `r`, column `c` ends up after the turn.
- It goes to row `c`, column `n − 1 − r`. Doing that directly in place overwrites values you still need.
- A clockwise turn is the same as two simple flips: swap across the main diagonal (transpose), then reverse each row.

## Approach
With a second grid this is easy: `new[c][n − 1 − r] = old[r][c]`. That uses O(n²) extra space.

In place, split the turn into two steps that are each easy to do with swaps:

1. **Transpose**: swap `matrix[r][c]` with `matrix[c][r]` for every `c > r`. Rows become columns.
2. **Reverse each row**: the leftmost column becomes the rightmost.

Check a cell: `(r, c)` goes to `(c, r)` after the transpose, then to `(c, n − 1 − r)` after reversing row `c`, which is exactly the clockwise rule.

An alternative rotates the grid ring by ring, moving four cells at a time in a cycle (top → right → bottom → left), which also uses O(1) extra space.

## Complexity
O(n²) time, O(1) extra space.

```python
def rotate(matrix):
    n = len(matrix)
    for r in range(n):
        for c in range(r + 1, n):
            matrix[r][c], matrix[c][r] = matrix[c][r], matrix[r][c]
    for row in matrix:
        row.reverse()
```

```javascript
function rotate(matrix) {
  const n = matrix.length;
  for (let r = 0; r < n; r++) {
    for (let c = r + 1; c < n; c++) {
      [matrix[r][c], matrix[c][r]] = [matrix[c][r], matrix[r][c]];
    }
  }
  for (const row of matrix) row.reverse();
}
```

```tests
[
  { "in": [[[1, 2], [3, 4]]], "out": [[3, 1], [4, 2]], "show": true },
  { "in": [[[9, 8, 7], [6, 5, 4], [3, 2, 1]]], "out": [[3, 6, 9], [2, 5, 8], [1, 4, 7]], "show": true },
  { "in": [[[1]]], "out": [[1]] },
  { "in": [[[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]]], "out": [[13, 9, 5, 1], [14, 10, 6, 2], [15, 11, 7, 3], [16, 12, 8, 4]] },
  { "in": [[[0, -1], [-2, -3]]], "out": [[-2, 0], [-3, -1]] },
  { "in": [[[1, 2, 3, 4, 5], [6, 7, 8, 9, 10], [11, 12, 13, 14, 15], [16, 17, 18, 19, 20], [21, 22, 23, 24, 25]]], "out": [[21, 16, 11, 6, 1], [22, 17, 12, 7, 2], [23, 18, 13, 8, 3], [24, 19, 14, 9, 4], [25, 20, 15, 10, 5]] }
]
```
