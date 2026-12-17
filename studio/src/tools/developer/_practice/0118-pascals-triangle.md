---
num: 118
slug: pascals-triangle
title: Pascal's Triangle
difficulty: Easy
topics: Array, Dynamic Programming
pattern: 1-D dynamic programming
signature: generate(numRows: int) -> int[][]
---
Build the first `numRows` rows of Pascal's triangle and return them as a list of rows.

Row 0 is `[1]`. Every later row starts and ends with `1`, and each number in between is the sum of the two numbers diagonally above it in the previous row. So row 2 is `[1, 2, 1]` and row 3 is `[1, 3, 3, 1]`.

## Constraints
- 1 ≤ `numRows` ≤ 30

## Hints
- Row `i` has `i + 1` numbers.
- Build each row from the one before it: the inside entries are `prev[j − 1] + prev[j]`.
- Start every row as all 1s, then fill in the middle.

## Approach
Each row is completely determined by the previous one, so build them in order.

For row `i`, make a list of `i + 1` ones. Then for each inner position `j` (from 1 to `i − 1`):

`row[j] = prev[j − 1] + prev[j]`

The edges stay 1 because there is only one number above them. Append the row and use it as `prev` for the next one.

There is nothing to save on space here: the answer itself holds every row.

## Complexity
O(numRows²) time and space (that is the size of the output).

```python
def generate(numRows):
    rows = []
    for i in range(numRows):
        row = [1] * (i + 1)
        for j in range(1, i):
            row[j] = rows[-1][j - 1] + rows[-1][j]
        rows.append(row)
    return rows
```

```javascript
function generate(numRows) {
  const rows = [];
  for (let i = 0; i < numRows; i++) {
    const row = new Array(i + 1).fill(1);
    for (let j = 1; j < i; j++) row[j] = rows[i - 1][j - 1] + rows[i - 1][j];
    rows.push(row);
  }
  return rows;
}
```

```tests
[
  { "in": [3], "out": [[1], [1, 1], [1, 2, 1]], "show": true },
  { "in": [1], "out": [[1]], "show": true },
  { "in": [2], "out": [[1], [1, 1]] },
  { "in": [4], "out": [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1]] },
  { "in": [6], "out": [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1], [1, 4, 6, 4, 1], [1, 5, 10, 10, 5, 1]] },
  { "in": [7], "out": [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1], [1, 4, 6, 4, 1], [1, 5, 10, 10, 5, 1], [1, 6, 15, 20, 15, 6, 1]] }
]
```
