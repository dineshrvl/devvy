---
num: 51
slug: n-queens
title: N-Queens
difficulty: Hard
topics: Array, Backtracking
pattern: Backtracking
signature: solveNQueens(n: int) -> str[][]
compare: unordered
---
Place `n` chess queens on an `n × n` board so that no two of them attack each other: no two may share a row, a column, or a diagonal.

Return **every** such placement. Write each board as a list of `n` strings, one per row from top to bottom, where `'Q'` marks a queen and `'.'` an empty square. The boards can be listed in any order (the rows inside a board keep their order). If there is no placement, return an empty list.

## Constraints
- 1 ≤ `n` ≤ 9

## Hints
- Every row must hold exactly one queen. So place queens row by row, choosing only a column each time.
- Before placing a queen at `(row, col)`, check that its column and both diagonals are free. On one diagonal `row − col` is constant; on the other `row + col` is.
- Keep three sets (columns, `row − col`, `row + col`), add to them when you place a queen and remove when you backtrack.

## Approach
Trying every way to put `n` queens on `n²` squares is hopeless. Two facts shrink the search:
- each row holds exactly one queen, so you only choose a column for each row;
- you can reject a partial board as soon as two queens clash, without finishing it.

That is **backtracking**. `place(row)` tries each column `col` in turn. The square is safe if:
- `col` is not in `cols`,
- `row − col` is not in `diag` (the "\" diagonals),
- `row + col` is not in `anti` (the "/" diagonals).

If safe, record the choice, add to the three sets, and call `place(row + 1)`. Afterwards undo all of that and try the next column. When `row == n`, every row has a queen: turn the chosen columns into strings and save the board.

The sets make each safety check O(1). The search still grows quickly with `n` (there are 92 boards for `n = 8`), but pruning keeps it far below n!.

## Complexity
About O(n!) time in the worst case, O(n) extra space for the recursion and sets (plus the output).

```python
def solveNQueens(n):
    boards, queens = [], []
    cols, diag, anti = set(), set(), set()

    def place(row):
        if row == n:
            boards.append(['.' * c + 'Q' + '.' * (n - c - 1) for c in queens])
            return
        for col in range(n):
            if col in cols or row - col in diag or row + col in anti:
                continue
            queens.append(col); cols.add(col); diag.add(row - col); anti.add(row + col)
            place(row + 1)
            queens.pop(); cols.remove(col); diag.remove(row - col); anti.remove(row + col)

    place(0)
    return boards
```

```javascript
function solveNQueens(n) {
  const boards = [], queens = [];
  const cols = new Set(), diag = new Set(), anti = new Set();
  const place = (row) => {
    if (row === n) {
      boards.push(queens.map((c) => '.'.repeat(c) + 'Q' + '.'.repeat(n - c - 1)));
      return;
    }
    for (let col = 0; col < n; col++) {
      if (cols.has(col) || diag.has(row - col) || anti.has(row + col)) continue;
      queens.push(col); cols.add(col); diag.add(row - col); anti.add(row + col);
      place(row + 1);
      queens.pop(); cols.delete(col); diag.delete(row - col); anti.delete(row + col);
    }
  };
  place(0);
  return boards;
}
```

```tests
[
  { "in": [4], "out": [[".Q..", "...Q", "Q...", "..Q."], ["..Q.", "Q...", "...Q", ".Q.."]], "show": true },
  { "in": [1], "out": [["Q"]], "show": true },
  { "in": [2], "out": [] },
  { "in": [3], "out": [] },
  { "in": [5], "out": [["Q....", "..Q..", "....Q", ".Q...", "...Q."], ["Q....", "...Q.", ".Q...", "....Q", "..Q.."], [".Q...", "...Q.", "Q....", "..Q..", "....Q"], [".Q...", "....Q", "..Q..", "Q....", "...Q."], ["..Q..", "Q....", "...Q.", ".Q...", "....Q"], ["..Q..", "....Q", ".Q...", "...Q.", "Q...."], ["...Q.", "Q....", "..Q..", "....Q", ".Q..."], ["...Q.", ".Q...", "....Q", "..Q..", "Q...."], ["....Q", ".Q...", "...Q.", "Q....", "..Q.."], ["....Q", "..Q..", "Q....", "...Q.", ".Q..."]] },
  { "in": [6], "out": [[".Q....", "...Q..", ".....Q", "Q.....", "..Q...", "....Q."], ["..Q...", ".....Q", ".Q....", "....Q.", "Q.....", "...Q.."], ["...Q..", "Q.....", "....Q.", ".Q....", ".....Q", "..Q..."], ["....Q.", "..Q...", "Q.....", ".....Q", "...Q..", ".Q...."]] }
]
```
