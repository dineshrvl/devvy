---
num: 448
slug: find-all-numbers-disappeared-in-an-array
title: Find All Numbers Disappeared in an Array
difficulty: Easy
topics: Array, Hash Table
pattern: Cyclic sort / index marking
signature: findDisappearedNumbers(nums: int[]) -> int[]
compare: unordered
---
The list `nums` has `n` values, each between `1` and `n`. Some values appear twice and so some values in `1..n` do not appear at all. Return all the values in `1..n` that are missing, in any order.

Try to solve it without extra space beyond the answer list (you may change `nums`).

## Constraints
- 1 ≤ `n` ≤ 10⁵
- 1 ≤ `nums[i]` ≤ `n`

## Hints
- A set of the values makes this easy, with O(n) extra space.
- The values are in `1..n` and the list has `n` slots. Could each value leave a mark in "its own" slot?
- For value `v`, make `nums[v − 1]` negative. Slots still positive at the end belong to missing values.

## Approach
Use the list itself as a set by **marking indexes**.

For each value `v` (use its absolute value, because it may have been marked already), flip `nums[|v| − 1]` to negative if it is not already. After this pass, `nums[i]` is negative exactly when the value `i + 1` was present.

A second pass collects every `i + 1` whose slot is still positive.

The sign is a spare bit of information the input does not use, which is why this needs no extra memory. If you must not modify the input, a set or a boolean array of size `n` does the same job in O(n) space.

## Complexity
O(n) time, O(1) extra space besides the output.

```python
def findDisappearedNumbers(nums):
    for v in nums:
        i = abs(v) - 1
        if nums[i] > 0:
            nums[i] = -nums[i]
    return [i + 1 for i, v in enumerate(nums) if v > 0]
```

```javascript
function findDisappearedNumbers(nums) {
  for (const v of nums) {
    const i = Math.abs(v) - 1;
    if (nums[i] > 0) nums[i] = -nums[i];
  }
  const out = [];
  for (let i = 0; i < nums.length; i++) if (nums[i] > 0) out.push(i + 1);
  return out;
}
```

```tests
[
  { "in": [[3, 1, 3, 4, 1]], "out": [2, 5], "show": true },
  { "in": [[2, 2]], "out": [1], "show": true },
  { "in": [[1]], "out": [] },
  { "in": [[1, 2, 3, 4]], "out": [] },
  { "in": [[4, 4, 4, 4]], "out": [1, 2, 3] },
  { "in": [[6, 5, 4, 3, 2, 6]], "out": [1] },
  { "in": [[1, 1, 2, 2, 3, 3]], "out": [4, 5, 6] }
]
```
