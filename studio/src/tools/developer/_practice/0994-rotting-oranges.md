---
num: 994
slug: rotting-oranges
title: Rotting Oranges
difficulty: Medium
topics: Array, Breadth-First Search, Matrix
pattern: Multi-source BFS
signature: orangesRotting(grid: int[][]) -> int
---
You are given a grid where each cell is `0` (empty), `1` (a fresh orange) or `2` (a rotten orange). Every minute, each fresh orange that is directly up, down, left or right of a rotten orange becomes rotten.

Return the number of minutes until no fresh orange is left. If some fresh orange can never rot, return `-1`. If there are no fresh oranges at the start, the answer is `0`.

## Constraints
- 1 ≤ rows, columns ≤ 10
- Each cell is `0`, `1` or `2`.

## Hints
- The rot spreads outward one step per minute from **all** rotten oranges at once.
- Breadth-first search explores in rings of equal distance — start it from every rotten orange together.
- Count fresh oranges first; each time one rots, subtract one. If any are left when the BFS ends, answer `-1`.

## Approach
This is a **multi-source BFS**: put every rotten orange in the queue at the start, as if they were all one source. Then process the queue one level at a time — one level is one minute:

1. Count the fresh oranges. If there are none, return `0`.
2. While the queue has oranges and fresh ones remain: take all oranges currently in the queue; for each, rot its fresh neighbours (set them to `2`, decrease the fresh count, add them to the queue). After the level, add 1 to the minutes.
3. At the end return the minutes if the fresh count is `0`, otherwise `-1`.

BFS from all sources at once gives each orange the time from its **nearest** rotten orange, which is exactly when it rots. Running a separate BFS from each rotten orange would be slower and harder to combine. Stopping when no fresh oranges remain avoids counting an extra, empty minute at the end.

## Complexity
O(rows · cols) time and space.

```python
from collections import deque

def orangesRotting(grid):
    rows, cols = len(grid), len(grid[0])
    q, fresh = deque(), 0
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == 2:
                q.append((r, c))
            elif grid[r][c] == 1:
                fresh += 1
    minutes = 0
    while q and fresh:
        for _ in range(len(q)):
            i, j = q.popleft()
            for x, y in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if 0 <= x < rows and 0 <= y < cols and grid[x][y] == 1:
                    grid[x][y] = 2
                    fresh -= 1
                    q.append((x, y))
        minutes += 1
    return minutes if fresh == 0 else -1
```

```javascript
function orangesRotting(grid) {
  const rows = grid.length, cols = grid[0].length;
  let level = [], fresh = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c] === 2) level.push([r, c]);
      else if (grid[r][c] === 1) fresh++;
    }
  }
  let minutes = 0;
  while (level.length && fresh) {
    const next = [];
    for (const [i, j] of level) {
      for (const [x, y] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (x >= 0 && x < rows && y >= 0 && y < cols && grid[x][y] === 1) {
          grid[x][y] = 2;
          fresh--;
          next.push([x, y]);
        }
      }
    }
    level = next;
    minutes++;
  }
  return fresh === 0 ? minutes : -1;
}
```

```tests
[
  { "in": [[[2, 1, 0], [1, 1, 0], [0, 1, 1]]], "out": 4, "show": true },
  { "in": [[[2, 0, 1]]], "out": -1, "show": true },
  { "in": [[[0, 2]]], "out": 0 },
  { "in": [[[0]]], "out": 0 },
  { "in": [[[1]]], "out": -1 },
  { "in": [[[2, 1, 1, 1, 2]]], "out": 2, "show": true },
  { "in": [[[2, 1], [1, 1], [1, 1]]], "out": 3 },
  { "in": [[[2, 2], [1, 1], [0, 0], [2, 0]]], "out": 1 }
]
```
