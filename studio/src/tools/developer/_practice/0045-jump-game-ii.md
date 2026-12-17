---
num: 45
slug: jump-game-ii
title: Jump Game II
difficulty: Medium
topics: Array, Dynamic Programming, Greedy
pattern: Greedy
signature: jump(nums: int[]) -> int
---
You start on index 0 of the list `nums`. From index `i` you may jump forward to any index from `i + 1` up to `i + nums[i]`.

Return the **fewest** jumps needed to reach the last index. The input always allows you to reach it.

## Constraints
- 1 ≤ length of `nums` ≤ 10⁴
- 0 ≤ `nums[i]` ≤ 1000
- The last index can always be reached.

## Hints
- A table where `jumps[j] = min(jumps[i] + 1)` over every `i` that can reach `j` works, but it is O(n²).
- Think in "levels", like breadth-first search: which indexes can you reach with 1 jump? With 2?
- Each level is a contiguous range. While scanning the current range, track the furthest index the next level reaches.

## Approach
The dynamic-programming version sets `jumps[0] = 0` and, for each `i`, relaxes every `j` in `i + 1 .. i + nums[i]` with `jumps[j] = min(jumps[j], jumps[i] + 1)`. That is O(n · max jump), up to O(n²).

The greedy view is a breadth-first search where each level is a range of indexes. Indexes reachable with `k` jumps form one contiguous block, and the next block ends at the furthest point any index in this block can reach.

Keep three numbers: `jumps` (levels used), `end` (the last index of the current level), and `far` (the furthest index seen so far). Scan `i` from 0 to `n − 2`:
- `far = max(far, i + nums[i])`;
- when `i == end`, the current level is used up: take one more jump (`jumps += 1`) and set `end = far`.

We stop at `n − 2` because once you stand on the last index you do not need to jump again.

## Complexity
O(n) time, O(1) extra space.

```python
def jump(nums):
    jumps = end = far = 0
    for i in range(len(nums) - 1):
        far = max(far, i + nums[i])
        if i == end:
            jumps += 1
            end = far
    return jumps
```

```javascript
function jump(nums) {
  let jumps = 0, end = 0, far = 0;
  for (let i = 0; i < nums.length - 1; i++) {
    far = Math.max(far, i + nums[i]);
    if (i === end) {
      jumps++;
      end = far;
    }
  }
  return jumps;
}
```

```tests
[
  { "in": [[1, 2, 1, 1, 1]], "out": 3, "show": true },
  { "in": [[3, 1, 1, 1]], "out": 1, "show": true },
  { "in": [[0]], "out": 0 },
  { "in": [[2, 1]], "out": 1 },
  { "in": [[1, 1, 1, 1]], "out": 3 },
  { "in": [[2, 3, 1, 1, 2, 4, 1]], "out": 3 },
  { "in": [[1, 4, 1, 1, 1, 1]], "out": 2 },
  { "in": [[5, 1, 1, 1, 1, 3, 1, 1, 2]], "out": 2 }
]
```
