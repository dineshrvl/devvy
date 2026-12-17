---
num: 152
slug: maximum-product-subarray
title: Maximum Product Subarray
difficulty: Medium
topics: Array, Dynamic Programming
pattern: Kadane's algorithm
signature: maxProduct(nums: int[]) -> int
---
Given a list of whole numbers `nums`, find the contiguous, non-empty stretch whose numbers **multiply** to the largest value, and return that product.

The numbers can be negative or zero. The answer fits in a 32-bit signed integer.

## Constraints
- 1 ≤ length of `nums` ≤ 2 × 10⁴
- −10 ≤ `nums[i]` ≤ 10

## Hints
- Kadane's "best ending here" idea almost works, but a negative number can turn the *smallest* product into the largest.
- Track two values for each position: the largest and the smallest product of a stretch ending there.
- At `x`, the new largest is the max of `x`, `maxPrev · x` and `minPrev · x`; same for the smallest with min.

## Approach
The brute force multiplies out every stretch: O(n²).

For sums, the best stretch ending at `i` only depends on the best ending at `i − 1`. For products that is not enough, because multiplying by a negative number swaps large and small: a very negative product times a negative `x` becomes very large.

So carry both:
- `hi(i)` = largest product of a stretch ending at `i`
- `lo(i)` = smallest product of a stretch ending at `i`

A stretch ending at `i` is either `x = nums[i]` alone or extends the one ending at `i − 1`:

`hi(i) = max(x, hi(i − 1) · x, lo(i − 1) · x)`
`lo(i) = min(x, hi(i − 1) · x, lo(i − 1) · x)`

Base case: `hi(0) = lo(0) = nums[0]`. The answer is the largest `hi(i)`. A zero resets both to 0, and starting fresh at `x` handles the stretch after it. Compute the two new values from the *old* pair before overwriting, and only three variables are needed.

## Complexity
O(n) time, O(1) extra space.

```python
def maxProduct(nums):
    hi = lo = best = nums[0]
    for x in nums[1:]:
        a, b = hi * x, lo * x
        hi, lo = max(x, a, b), min(x, a, b)
        best = max(best, hi)
    return best
```

```javascript
function maxProduct(nums) {
  let hi = nums[0], lo = nums[0], best = nums[0];
  for (let i = 1; i < nums.length; i++) {
    const x = nums[i], a = hi * x, b = lo * x;
    hi = Math.max(x, a, b);
    lo = Math.min(x, a, b);
    best = Math.max(best, hi);
  }
  return best;
}
```

```tests
[
  { "in": [[3, -1, 4]], "out": 4, "show": true },
  { "in": [[-2, 3, -4]], "out": 24, "show": true },
  { "in": [[0]], "out": 0 },
  { "in": [[-2]], "out": -2 },
  { "in": [[2, -5, -2, -4, 3]], "out": 24 },
  { "in": [[1, 2, 3, 0, 4, 5]], "out": 20 },
  { "in": [[-1, -2, -3]], "out": 6 },
  { "in": [[0, 2]], "out": 2 },
  { "in": [[-3, 0, -2]], "out": 0 }
]
```
