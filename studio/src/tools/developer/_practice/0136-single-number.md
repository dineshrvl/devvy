---
num: 136
slug: single-number
title: Single Number
difficulty: Easy
topics: Array, Bit Manipulation
pattern: Bit manipulation
signature: singleNumber(nums: int[]) -> int
---
In the list `nums`, every value appears exactly twice except one, which appears once. Return that lonely value.

Aim for O(n) time and O(1) extra space.

## Constraints
- 1 ≤ length of `nums` ≤ 3 × 10⁴ (always odd)
- −3 × 10⁴ ≤ `nums[i]` ≤ 3 × 10⁴

## Hints
- A dictionary of counts finds it easily, but uses O(n) space.
- Is there an operation where combining a number with itself gives nothing?
- XOR: `x ^ x = 0` and `x ^ 0 = x`, and the order does not matter.

## Approach
XOR every number together.

XOR is commutative and associative, so you can imagine the pairs grouped together. Each pair cancels (`x ^ x = 0`), and the single value is left (`0 ^ y = y`). Negative numbers work too, since XOR acts on the bit patterns.

The counting approach (dictionary of value → count, then find the count of 1) or a set that adds and removes values are both O(n) time but O(n) space. Sorting and scanning in pairs is O(n log n).

## Complexity
O(n) time, O(1) extra space.

```python
def singleNumber(nums):
    res = 0
    for x in nums:
        res ^= x
    return res
```

```javascript
function singleNumber(nums) {
  let res = 0;
  for (const x of nums) res ^= x;
  return res;
}
```

```tests
[
  { "in": [[5, 3, 5]], "out": 3, "show": true },
  { "in": [[8, 1, 2, 1, 2]], "out": 8, "show": true },
  { "in": [[42]], "out": 42 },
  { "in": [[-4, 7, 7]], "out": -4 },
  { "in": [[0, 9, 9]], "out": 0 },
  { "in": [[30000, -30000, 30000]], "out": -30000 },
  { "in": [[6, 2, 6, 4, 2, 9, 4]], "out": 9 }
]
```
