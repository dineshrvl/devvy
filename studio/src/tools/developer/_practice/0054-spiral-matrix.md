---
num: 54
slug: spiral-matrix
title: Spiral Matrix
difficulty: Medium
topics: Array, Matrix, Simulation
pattern: Matrix
signature: spiralOrder(matrix: int[][]) -> int[]
---
Given a grid of numbers with `m` rows and `n` columns, return all of its numbers in **spiral order**: start at the top-left corner, go right along the top row, down the right edge, left along the bottom row, up the left edge, and keep circling inwards until every cell has been visited once.

## Constraints
- 1 ≤ `m`, `n` ≤ 10
- −100 ≤ `matrix[r][c]` ≤ 100

## Hints
- Keep four boundaries: the top row, bottom row, left column and right column that are still unvisited.
- Walk one side, then move that boundary inwards by one.
- Before walking the bottom row or the left column, check the boundaries have not crossed, or a single leftover row or column gets visited twice.

## Approach
Keep four boundaries for the part of the grid not yet visited: `top`, `bottom`, `left`, `right`. While `top ≤ bottom` and `left ≤ right`, peel off one ring:

1. Go right along row `top` from `left` to `right`, then `top += 1`.
2. Go down column `right` from `top` to `bottom`, then `right −= 1`.
3. If `top ≤ bottom`, go left along row `bottom` from `right` to `left`, then `bottom −= 1`.
4. If `left ≤ right`, go up column `left` from `bottom` to `top`, then `left += 1`.

The checks in steps 3 and 4 matter for grids that are not square: when only one row or one column remains, steps 1 and 2 already visited it, and walking back would add its numbers again.

Another way is to simulate a walker that turns right whenever the next cell is outside the grid or already visited, but that needs a "visited" grid (O(m · n) extra space).

## Complexity
O(m · n) time, O(1) extra space besides the output.

```python
def spiralOrder(matrix):
    out = []
    top, bottom = 0, len(matrix) - 1
    left, right = 0, len(matrix[0]) - 1
    while top <= bottom and left <= right:
        for c in range(left, right + 1):
            out.append(matrix[top][c])
        top += 1
        for r in range(top, bottom + 1):
            out.append(matrix[r][right])
        right -= 1
        if top <= bottom:
            for c in range(right, left - 1, -1):
                out.append(matrix[bottom][c])
            bottom -= 1
        if left <= right:
            for r in range(bottom, top - 1, -1):
                out.append(matrix[r][left])
            left += 1
    return out
```

```javascript
function spiralOrder(matrix) {
  const out = [];
  let top = 0, bottom = matrix.length - 1, left = 0, right = matrix[0].length - 1;
  while (top <= bottom && left <= right) {
    for (let c = left; c <= right; c++) out.push(matrix[top][c]);
    top++;
    for (let r = top; r <= bottom; r++) out.push(matrix[r][right]);
    right--;
    if (top <= bottom) {
      for (let c = right; c >= left; c--) out.push(matrix[bottom][c]);
      bottom--;
    }
    if (left <= right) {
      for (let r = bottom; r >= top; r--) out.push(matrix[r][left]);
      left++;
    }
  }
  return out;
}
```

```tests
[
  { "in": [[[1, 2], [3, 4]]], "out": [1, 2, 4, 3], "show": true },
  { "in": [[[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]]], "out": [1, 2, 3, 6, 9, 12, 11, 10, 7, 4, 5, 8], "show": true },
  { "in": [[[1]]], "out": [1] },
  { "in": [[[1, 2, 3]]], "out": [1, 2, 3] },
  { "in": [[[1], [2], [3]]], "out": [1, 2, 3] },
  { "in": [[[1, 2], [3, 4], [5, 6]]], "out": [1, 2, 4, 6, 5, 3] },
  { "in": [[[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]]], "out": [1, 2, 3, 4, 8, 12, 16, 15, 14, 13, 9, 5, 6, 7, 11, 10] },
  { "in": [[[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]]], "out": [1, 2, 3, 4, 5, 10, 9, 8, 7, 6] }
]
```
