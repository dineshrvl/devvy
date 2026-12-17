---
num: 200
slug: number-of-islands
title: Number of Islands
difficulty: Medium
topics: Array, Depth-First Search, Breadth-First Search, Union Find, Matrix
pattern: Graph DFS
signature: numIslands(grid: str[][]) -> int
---
You are given a map as a grid of strings: `"1"` is land and `"0"` is water. An **island** is a group of land cells joined up, down, left or right (diagonal neighbours do not count). Everything outside the grid is water. Return the number of islands.

## Constraints
- 1 ≤ rows, columns ≤ 300
- Each cell is `"0"` or `"1"`.

## Hints
- Scan the grid. When you find a land cell you have not seen before, you have found a new island.
- From that cell, visit every land cell connected to it, so you never count that island again.
- Mark visited land by changing it to `"0"` (or keep a visited set), and explore with DFS or BFS.

## Approach
Go through every cell. When a cell is `"1"`, add one to the count and "sink" the whole island it belongs to: starting from that cell, visit every land neighbour in the four directions, and their neighbours, and so on, turning each into `"0"`. Later cells of the same island are then water and are not counted again.

The flood fill can be a recursive DFS, an explicit stack, or a BFS queue. On a 300×300 grid made entirely of land, recursion can go 90,000 calls deep, so an explicit stack (or queue) is the safe choice. Mark a cell as visited **when you push it**, not when you pop it, so it is not pushed twice.

If you must not change the input, keep a separate visited grid. Union–find also solves it: union each land cell with its land neighbours and count the distinct roots.

## Complexity
O(rows · cols) time; O(rows · cols) extra space in the worst case for the stack.

```python
def numIslands(grid):
    rows, cols = len(grid), len(grid[0])
    count = 0
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] != "1":
                continue
            count += 1
            grid[r][c] = "0"
            stack = [(r, c)]
            while stack:
                i, j = stack.pop()
                for x, y in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                    if 0 <= x < rows and 0 <= y < cols and grid[x][y] == "1":
                        grid[x][y] = "0"
                        stack.append((x, y))
    return count
```

```javascript
function numIslands(grid) {
  const rows = grid.length, cols = grid[0].length;
  let count = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c] !== '1') continue;
      count++;
      grid[r][c] = '0';
      const stack = [[r, c]];
      while (stack.length) {
        const [i, j] = stack.pop();
        for (const [x, y] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
          if (x >= 0 && x < rows && y >= 0 && y < cols && grid[x][y] === '1') {
            grid[x][y] = '0';
            stack.push([x, y]);
          }
        }
      }
    }
  }
  return count;
}
```

```tests
[
  { "in": [[["1", "1", "0", "0"], ["1", "0", "0", "1"], ["0", "0", "1", "1"], ["0", "0", "0", "0"]]], "out": 2, "show": true },
  { "in": [[["1", "0", "0", "1"], ["1", "0", "0", "1"], ["0", "1", "1", "0"]]], "out": 3, "show": true },
  { "in": [[["0"]]], "out": 0 },
  { "in": [[["1"]]], "out": 1 },
  { "in": [[["1", "0", "1", "0", "1"], ["0", "1", "0", "1", "0"], ["1", "0", "1", "0", "1"]]], "out": 8 },
  { "in": [[["1", "1", "1"], ["0", "1", "0"], ["1", "1", "1"]]], "out": 1 },
  { "in": [[["1", "1", "1", "1", "1"], ["0", "0", "0", "0", "1"], ["1", "1", "1", "0", "1"], ["1", "0", "0", "0", "1"], ["1", "1", "1", "1", "1"]]], "out": 1 },
  { "in": [[["0", "0", "0"], ["0", "0", "0"]]], "out": 0 }
]
```
