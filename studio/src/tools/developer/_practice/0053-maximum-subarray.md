---
num: 53
slug: maximum-subarray
title: Maximum Subarray
difficulty: Medium
topics: Array, Divide and Conquer, Dynamic Programming
pattern: Kadane's algorithm
signature: maxSubArray(nums: int[]) -> int
---
Given a list of whole numbers `nums` (some may be negative), find the contiguous, non-empty stretch of the list whose numbers add up to the largest total, and return that total.

A stretch must contain at least one number, so if every number is negative the answer is the largest single number.

## Constraints
- 1 ≤ length of `nums` ≤ 10⁵
- −10⁴ ≤ `nums[i]` ≤ 10⁴

## Hints
- Trying every start and end is O(n²) (or O(n³) if you re-add each time). Can you decide in one pass?
- Think about the best stretch that **ends** at position `i`. Does it make sense to extend a stretch whose sum is negative?
- `endHere = max(nums[i], endHere + nums[i])`; the answer is the largest `endHere` you see.

## Approach
The brute force tries every pair of start and end positions: O(n²) with running sums. Kadane's algorithm does it in one pass.

Let `endHere(i)` be the largest sum of a stretch that ends exactly at index `i`. That stretch either is just `nums[i]` on its own, or extends the best stretch ending at `i − 1`:

`endHere(i) = max(nums[i], endHere(i − 1) + nums[i])`

In words: if the running sum so far is negative, it only drags the total down, so start fresh at `nums[i]`.

Base case: `endHere(0) = nums[0]`. The answer is the maximum of `endHere(i)` over all `i`. Because each step looks only at the previous value, two variables (the current `endHere` and the best seen) are enough.

## Complexity
O(n) time, O(1) extra space.

```python
def maxSubArray(nums):
    best = cur = nums[0]
    for x in nums[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    return best
```

```javascript
function maxSubArray(nums) {
  let best = nums[0], cur = nums[0];
  for (let i = 1; i < nums.length; i++) {
    cur = Math.max(nums[i], cur + nums[i]);
    best = Math.max(best, cur);
  }
  return best;
}
```

```tests
[
  { "in": [[3, -4, 5, -1, 2, -6, 1]], "out": 6, "show": true },
  { "in": [[-3, -1, -2]], "out": -1, "show": true },
  { "in": [[1]], "out": 1 },
  { "in": [[0]], "out": 0 },
  { "in": [[2, 3, -10, 4, 4]], "out": 8 },
  { "in": [[-1, 2, 3, -1, 4]], "out": 8 },
  { "in": [[1, 2, 3]], "out": 6 },
  { "in": [[8, -19, 5, -4, 20]], "out": 21 }
]
```
