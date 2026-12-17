---
num: 416
slug: partition-equal-subset-sum
title: Partition Equal Subset Sum
difficulty: Medium
topics: Array, Dynamic Programming
pattern: Knapsack
signature: canPartition(nums: int[]) -> bool
---
Given a list of positive whole numbers `nums`, decide whether you can split it into **two groups with the same sum**. Every number must go into exactly one group.

Return `true` if such a split exists, otherwise `false`.

## Constraints
- 1 ≤ length of `nums` ≤ 200
- 1 ≤ `nums[i]` ≤ 100

## Hints
- If the total is odd, the answer is immediately `false`. Otherwise, what sum must one of the groups reach?
- The question becomes: is there a subset that adds up to exactly `total / 2`? That is a 0/1 knapsack.
- Keep a table of reachable sums. Go through the numbers once, and update the table from high sums to low so each number is used at most once.

## Approach
Let `total` be the sum of all numbers. If it is odd, no split is possible. Otherwise we need a subset summing to `target = total / 2` (the remaining numbers then sum to the other half).

The brute force tries all 2ⁿ subsets. Instead, use **0/1 knapsack** dynamic programming. Let `can(i, s)` mean "some of the first `i` numbers add up to `s`". For the `i`-th number `x`, either leave it out or put it in:

`can(i, s) = can(i − 1, s) or can(i − 1, s − x)`

Base case: `can(0, 0) = true`, and `can(0, s) = false` for `s > 0`. The answer is `can(n, target)`.

To save space, keep one row `can[s]` for `s` from 0 to `target`. For each `x`, update `s` from `target` **down** to `x`: `can[s] = can[s] or can[s − x]`. Going downward means `can[s − x]` still holds the value from before `x` was considered, so `x` is not used twice. Stop early once `can[target]` is true.

## Complexity
O(n · target) time, O(target) space.

```python
def canPartition(nums):
    total = sum(nums)
    if total % 2:
        return False
    target = total // 2
    can = [True] + [False] * target
    for x in nums:
        for s in range(target, x - 1, -1):
            if can[s - x]:
                can[s] = True
        if can[target]:
            return True
    return can[target]
```

```javascript
function canPartition(nums) {
  const total = nums.reduce((a, b) => a + b, 0);
  if (total % 2) return false;
  const target = total / 2;
  const can = new Array(target + 1).fill(false);
  can[0] = true;
  for (const x of nums) {
    for (let s = target; s >= x; s--) if (can[s - x]) can[s] = true;
    if (can[target]) return true;
  }
  return can[target];
}
```

```tests
[
  { "in": [[3, 1, 1, 2, 2, 1]], "out": true, "show": true },
  { "in": [[1, 2, 5]], "out": false, "show": true },
  { "in": [[2, 2]], "out": true },
  { "in": [[1]], "out": false },
  { "in": [[1, 1, 1, 1]], "out": true },
  { "in": [[100, 1, 99]], "out": true },
  { "in": [[2, 4, 6, 10]], "out": false },
  { "in": [[7, 3, 5, 1, 2, 2]], "out": true },
  { "in": [[1, 2, 3, 8]], "out": false }
]
```
