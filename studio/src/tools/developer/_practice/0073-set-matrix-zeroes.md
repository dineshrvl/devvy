---
num: 73
slug: set-matrix-zeroes
title: Set Matrix Zeroes
difficulty: Medium
topics: Array, Hash Table, Matrix
pattern: Matrix
signature: setZeroes(matrix: int[][]) -> void
inplace: 0
---
You are given a grid of numbers. Wherever the grid **originally** contains a `0`, set that cell's entire row and entire column to `0`.

Change `matrix` **in place** and return nothing. The tests check `matrix` after your function runs. Zeros you write must not spread any further: only the zeros that were there at the start count.

## Constraints
- 1 ≤ rows, columns ≤ 200
- −2³¹ ≤ `matrix[r][c]` ≤ 2³¹ − 1

## Hints
- If you zero rows and columns as soon as you find a 0, the new zeros will wrongly trigger more. Find all the original zeros first.
- Two sets (rows to clear, columns to clear) work with O(m + n) extra space.
- For O(1) space, use the first row and first column of the grid itself as those markers, and remember separately whether the first row and first column need clearing.

## Approach
**Two passes with markers.** First scan the grid and record every row and every column that contains a 0. Then scan again and set `matrix[r][c] = 0` whenever row `r` or column `c` was recorded. With two sets this is O(m + n) extra space. (Copying the whole grid first also works but costs O(m · n).)

**O(1) space.** Store the markers inside the grid:
1. Note whether the first row has a 0 (`row0`) and whether the first column has a 0 (`col0`).
2. For every other cell with a 0 at `(r, c)`, mark it by setting `matrix[r][0] = 0` and `matrix[0][c] = 0`. Those cells will become 0 anyway, so overwriting them loses nothing.
3. For every cell not in the first row or column, set it to 0 if `matrix[r][0] == 0` or `matrix[0][c] == 0`.
4. Finally clear the first row if `row0`, and the first column if `col0`. They are done last because they hold the markers.

## Complexity
O(m · n) time, O(1) extra space.

```python
def setZeroes(matrix):
    m, n = len(matrix), len(matrix[0])
    row0 = any(v == 0 for v in matrix[0])
    col0 = any(matrix[r][0] == 0 for r in range(m))
    for r in range(1, m):
        for c in range(1, n):
            if matrix[r][c] == 0:
                matrix[r][0] = 0
                matrix[0][c] = 0
    for r in range(1, m):
        for c in range(1, n):
            if matrix[r][0] == 0 or matrix[0][c] == 0:
                matrix[r][c] = 0
    if row0:
        for c in range(n):
            matrix[0][c] = 0
    if col0:
        for r in range(m):
            matrix[r][0] = 0
```

```javascript
function setZeroes(matrix) {
  const m = matrix.length, n = matrix[0].length;
  const row0 = matrix[0].some((v) => v === 0);
  const col0 = matrix.some((row) => row[0] === 0);
  for (let r = 1; r < m; r++) {
    for (let c = 1; c < n; c++) {
      if (matrix[r][c] === 0) { matrix[r][0] = 0; matrix[0][c] = 0; }
    }
  }
  for (let r = 1; r < m; r++) {
    for (let c = 1; c < n; c++) {
      if (matrix[r][0] === 0 || matrix[0][c] === 0) matrix[r][c] = 0;
    }
  }
  if (row0) matrix[0].fill(0);
  if (col0) for (const row of matrix) row[0] = 0;
}
```

```tests
[
  { "in": [[[1, 2, 3], [4, 0, 6], [7, 8, 9]]], "out": [[1, 0, 3], [0, 0, 0], [7, 0, 9]], "show": true },
  { "in": [[[0, 1, 2], [3, 4, 5]]], "out": [[0, 0, 0], [0, 4, 5]], "show": true },
  { "in": [[[1]]], "out": [[1]] },
  { "in": [[[0]]], "out": [[0]] },
  { "in": [[[1, 0], [1, 1]]], "out": [[0, 0], [1, 0]] },
  { "in": [[[1, 2, 0], [4, 5, 6], [0, 8, 9]]], "out": [[0, 0, 0], [0, 5, 0], [0, 0, 0]] },
  { "in": [[[1, 1, 1], [1, 1, 1]]], "out": [[1, 1, 1], [1, 1, 1]] },
  { "in": [[[5, 6, 7, 8], [1, 2, 0, 4], [9, 3, 2, 1]]], "out": [[5, 6, 0, 8], [0, 0, 0, 0], [9, 3, 0, 1]] }
]
```
