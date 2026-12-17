---
num: 198
slug: house-robber
title: House Robber
difficulty: Medium
topics: Array, Dynamic Programming
pattern: 1-D dynamic programming
signature: rob(nums: int[]) -> int
---
Houses stand in a row, and `nums[i]` is the amount of money in house `i`. You want to take as much money as possible, but an alarm goes off if you take from **two houses next to each other**.

Return the largest total you can take without ever taking from two neighbouring houses.

## Constraints
- 1 ≤ length of `nums` ≤ 100
- 0 ≤ `nums[i]` ≤ 400

## Hints
- At each house you have two choices: take it, or skip it. What does each choice allow for the house before?
- Let `best(i)` be the most you can take from the first `i + 1` houses. If you take house `i`, you cannot have taken house `i − 1`.
- `best(i) = max(best(i − 1), best(i − 2) + nums[i])`. Two variables are enough.

## Approach
Let `best(i)` be the largest total from houses `0..i`.

For house `i` there are two options:
- **skip it**: the total is `best(i − 1)`;
- **take it**: house `i − 1` must be skipped, so the total is `best(i − 2) + nums[i]`.

`best(i) = max(best(i − 1), best(i − 2) + nums[i])`

Base cases: `best(−1) = 0` and `best(−2) = 0` (no houses, no money), which gives `best(0) = nums[0]`.

The brute force tries every allowed subset of houses, which is exponential (about Fibonacci(n) subsets). The recurrence looks only at the previous two results, so keep two variables: `prev2` for `best(i − 2)` and `prev1` for `best(i − 1)`, and slide them forward.

## Complexity
O(n) time, O(1) extra space.

```python
def rob(nums):
    prev2, prev1 = 0, 0
    for x in nums:
        prev2, prev1 = prev1, max(prev1, prev2 + x)
    return prev1
```

```javascript
function rob(nums) {
  let prev2 = 0, prev1 = 0;
  for (const x of nums) [prev2, prev1] = [prev1, Math.max(prev1, prev2 + x)];
  return prev1;
}
```

```tests
[
  { "in": [[2, 1, 1, 2]], "out": 4, "show": true },
  { "in": [[1, 3, 1, 3, 100]], "out": 103, "show": true },
  { "in": [[5]], "out": 5 },
  { "in": [[2, 1]], "out": 2 },
  { "in": [[0, 0, 0]], "out": 0 },
  { "in": [[10, 1, 1, 10]], "out": 20 },
  { "in": [[4, 1, 2, 7, 5, 3, 1]], "out": 14 },
  { "in": [[6, 7, 1, 30, 8, 2, 4]], "out": 41 }
]
```
