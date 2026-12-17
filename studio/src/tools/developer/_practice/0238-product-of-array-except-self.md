---
num: 238
slug: product-of-array-except-self
title: Product of Array Except Self
difficulty: Medium
topics: Array, Prefix Sum
pattern: Prefix sum
signature: productExceptSelf(nums: int[]) -> int[]
---
Given a list of whole numbers `nums`, return a list `answer` where `answer[i]` is the product of every value in `nums` **except** `nums[i]`.

Do it in O(n) time **without using division**. (Division also breaks when the list contains a zero.)

## Constraints
- 2 ≤ length of `nums` ≤ 10⁵
- −30 ≤ `nums[i]` ≤ 30
- Every product fits in a 32-bit integer.

## Hints
- Recomputing the product for each position is O(n²).
- The product of everything except `nums[i]` = (product of everything to its left) × (product of everything to its right).
- Fill the answer with left products in one pass, then multiply in the right products in a second pass from the end, using a single running number.

## Approach
Split each answer into two halves: `left[i]` = product of `nums[0..i−1]` and `right[i]` = product of `nums[i+1..n−1]`. Then `answer[i] = left[i] × right[i]`.

Both halves are **prefix products** and can be built in one pass each. To save space, write the left products straight into the answer list (`answer[0] = 1`, `answer[i] = answer[i−1] × nums[i−1]`), then walk backwards with a running `right` product, multiplying it into `answer[i]` and then updating `right *= nums[i]`.

Zeros need no special handling: they simply make every product that includes them 0, and the position holding the zero gets the product of all the others.

## Complexity
O(n) time, O(1) extra space besides the output list.

```python
def productExceptSelf(nums):
    n = len(nums)
    ans = [1] * n
    for i in range(1, n):
        ans[i] = ans[i - 1] * nums[i - 1]
    right = 1
    for i in range(n - 1, -1, -1):
        ans[i] *= right
        right *= nums[i]
    return ans
```

```javascript
function productExceptSelf(nums) {
  const n = nums.length;
  const ans = new Array(n).fill(1);
  for (let i = 1; i < n; i++) ans[i] = ans[i - 1] * nums[i - 1];
  let right = 1;
  for (let i = n - 1; i >= 0; i--) {
    ans[i] *= right;
    right *= nums[i];
  }
  return ans;
}
```

```tests
[
  { "in": [[2, 3, 4, 5]], "out": [60, 40, 30, 24], "show": true },
  { "in": [[-1, 2, 0, 3]], "out": [0, 0, -6, 0], "show": true },
  { "in": [[5, 7]], "out": [7, 5] },
  { "in": [[0, 0, 4]], "out": [0, 0, 0] },
  { "in": [[1, 1, 1, 1]], "out": [1, 1, 1, 1] },
  { "in": [[-2, -3, 4]], "out": [-12, -8, 6] },
  { "in": [[0, 9, 2]], "out": [18, 0, 0] }
]
```
