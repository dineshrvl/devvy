---
num: 1
slug: two-sum
title: Two Sum
difficulty: Easy
topics: Array, Hash Table
pattern: Hash map
signature: twoSum(nums: int[], target: int) -> int[]
compare: unordered
---
You are given a list of whole numbers `nums` and a number `target`. Exactly two different positions in the list hold values that add up to `target`. Return those two positions (indexes, starting at 0), in any order.

You may not use the same position twice.

## Constraints
- 2 ≤ length of `nums` ≤ 10⁴
- −10⁹ ≤ `nums[i]`, `target` ≤ 10⁹
- Exactly one answer exists.

## Hints
- Checking every pair works but takes O(n²) time. What would you need to know, at each number, to finish in one pass?
- For the number `x`, the partner you need is `target − x`. Can you look that up in O(1)?
- Remember each value's index in a dictionary as you go; check for the partner before you add the current number.

## Approach
Walk through the list once, keeping a dictionary from **value → index** of the numbers already seen.

For each number `x` at index `i`, the partner it needs is `need = target − x`. If `need` is already in the dictionary, the answer is `[seen[need], i]`. Otherwise store `x → i` and move on.

Checking before storing is what stops a number being paired with itself (for example `target = 6` and `x = 3` appearing once).

## Complexity
O(n) time, O(n) extra space for the dictionary.

```python
def twoSum(nums, target):
    seen = {}
    for i, x in enumerate(nums):
        need = target - x
        if need in seen:
            return [seen[need], i]
        seen[x] = i
    return []
```

```javascript
function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
  return [];
}
```

```tests
[
  { "in": [[2, 7, 11, 15], 9], "out": [0, 1], "show": true },
  { "in": [[3, 2, 4], 6], "out": [1, 2], "show": true },
  { "in": [[3, 3], 6], "out": [0, 1] },
  { "in": [[-1, -2, -3, -4, -5], -8], "out": [2, 4] },
  { "in": [[0, 4, 3, 0], 0], "out": [0, 3] },
  { "in": [[1000000000, 5, -1000000000], 0], "out": [0, 2] }
]
```
