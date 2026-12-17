---
num: 268
slug: missing-number
title: Missing Number
difficulty: Easy
topics: Array, Hash Table, Math, Bit Manipulation
pattern: Bit manipulation
signature: missingNumber(nums: int[]) -> int
---
The list `nums` has `n` different numbers, all taken from the range `0` to `n` (inclusive). That range has `n + 1` numbers, so exactly one is missing. Return it.

Try to use only O(1) extra space.

## Constraints
- 1 ≤ `n` ≤ 10⁴
- 0 ≤ `nums[i]` ≤ `n`, all values distinct.

## Hints
- A set of the values would tell you which one is absent, but uses O(n) space.
- You know what the numbers 0..n add up to. What does the actual sum tell you?
- XOR also works: a value XORed with itself is 0, so XOR every index and every value together.

## Approach
**Sum trick:** the numbers `0..n` add up to `n·(n+1)/2`. Subtract the sum of `nums` from that and what is left is the missing number.

**XOR trick (no overflow worries in fixed-width languages):** start with `n`, then XOR in every index `i` and every value `nums[i]`. Each number that is present appears twice (once as an index or `n`, once as a value) and cancels to 0; the missing one appears only once and survives.

Sorting and looking for the first gap also works, but costs O(n log n).

Edge cases: the missing number can be `0` or `n` itself.

## Complexity
O(n) time, O(1) extra space.

```python
def missingNumber(nums):
    res = len(nums)
    for i, x in enumerate(nums):
        res ^= i ^ x
    return res
```

```javascript
function missingNumber(nums) {
  let res = nums.length;
  for (let i = 0; i < nums.length; i++) res ^= i ^ nums[i];
  return res;
}
```

```tests
[
  { "in": [[3, 0, 1]], "out": 2, "show": true },
  { "in": [[0, 1]], "out": 2, "show": true },
  { "in": [[1]], "out": 0 },
  { "in": [[0]], "out": 1 },
  { "in": [[5, 2, 0, 1, 3]], "out": 4 },
  { "in": [[1, 2, 3, 4, 5, 6]], "out": 0 },
  { "in": [[7, 6, 5, 4, 3, 2, 1, 0, 9]], "out": 8 }
]
```
