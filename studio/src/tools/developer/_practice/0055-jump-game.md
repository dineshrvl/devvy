---
num: 55
slug: jump-game
title: Jump Game
difficulty: Medium
topics: Array, Dynamic Programming, Greedy
pattern: Greedy
signature: canJump(nums: int[]) -> bool
---
You start on the first position of the list `nums`. The number at each position is the **longest** jump you may make from there: from index `i` you can move to any index from `i + 1` up to `i + nums[i]`.

Return `true` if you can reach the last index, and `false` otherwise.

## Constraints
- 1 ≤ length of `nums` ≤ 10⁴
- 0 ≤ `nums[i]` ≤ 10⁵

## Hints
- Trying every jump recursively explodes. Do you really need to know *how* you reach a position, or only *whether* you can?
- Walk left to right and keep the furthest index you can reach so far.
- If you ever stand on an index beyond that furthest reach, you are stuck.

## Approach
A brute-force search tries every jump length from every position; even with memoization (mark each index "good" or "bad") it is O(n²) in the worst case.

The greedy idea: keep `reach`, the furthest index reachable using the positions seen so far. Walk `i` from left to right:
- if `i > reach`, position `i` cannot be reached, and nothing after it can either, so return `false`;
- otherwise update `reach = max(reach, i + nums[i])`.

If the loop finishes (or `reach` gets to the last index), return `true`. Every index up to `reach` is reachable, because you can always make a shorter jump than the maximum.

## Complexity
O(n) time, O(1) extra space.

```python
def canJump(nums):
    reach = 0
    for i, x in enumerate(nums):
        if i > reach:
            return False
        reach = max(reach, i + x)
    return True
```

```javascript
function canJump(nums) {
  let reach = 0;
  for (let i = 0; i < nums.length; i++) {
    if (i > reach) return false;
    reach = Math.max(reach, i + nums[i]);
  }
  return true;
}
```

```tests
[
  { "in": [[1, 2, 0, 1, 3]], "out": true, "show": true },
  { "in": [[2, 1, 0, 3]], "out": false, "show": true },
  { "in": [[0]], "out": true },
  { "in": [[0, 1]], "out": false },
  { "in": [[1, 0, 1]], "out": false },
  { "in": [[4, 0, 0, 0, 0]], "out": true },
  { "in": [[1, 1, 1, 1]], "out": true },
  { "in": [[2, 0, 0]], "out": true },
  { "in": [[3, 0, 0, 0, 2]], "out": false }
]
```
