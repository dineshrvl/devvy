---
num: 169
slug: majority-element
title: Majority Element
difficulty: Easy
topics: Array, Hash Table, Divide and Conquer, Sorting, Counting
pattern: Boyer–Moore voting
signature: majorityElement(nums: int[]) -> int
---
In the list `nums` of length `n`, one value appears **more than** `n / 2` times. Return that value.

Can you do it in O(n) time and O(1) extra space?

## Constraints
- 1 ≤ `n` ≤ 5 × 10⁴
- −10⁹ ≤ `nums[i]` ≤ 10⁹
- A majority value always exists.

## Hints
- Counting with a dictionary works in O(n) time but O(n) space.
- After sorting, which position is guaranteed to hold the majority value?
- Imagine each majority value cancelling out one different value. What survives?

## Approach
**Boyer–Moore voting** keeps a `candidate` and a `count`.

For each value: if `count` is 0, make it the new candidate. Then add 1 to `count` if the value equals the candidate, otherwise subtract 1.

Why it works: every time the count drops, one candidate vote is cancelled against one different value. The majority value has more copies than all other values combined, so it cannot be cancelled away completely, and it is the candidate at the end.

Alternatives: a dictionary of counts (O(n) space), or sort and take the middle element `nums[n // 2]` (O(n log n)), which must be the majority because it fills more than half the list.

Note this only works because a majority is guaranteed; otherwise you would need a second pass to check the candidate.

## Complexity
O(n) time, O(1) extra space.

```python
def majorityElement(nums):
    candidate, count = None, 0
    for x in nums:
        if count == 0:
            candidate = x
        count += 1 if x == candidate else -1
    return candidate
```

```javascript
function majorityElement(nums) {
  let candidate = null, count = 0;
  for (const x of nums) {
    if (count === 0) candidate = x;
    count += x === candidate ? 1 : -1;
  }
  return candidate;
}
```

```tests
[
  { "in": [[4, 5, 4]], "out": 4, "show": true },
  { "in": [[1, 3, 3, 1, 3, 3, 1]], "out": 3, "show": true },
  { "in": [[7]], "out": 7 },
  { "in": [[2, 2]], "out": 2 },
  { "in": [[-1, -1, 5, -1, 6]], "out": -1 },
  { "in": [[9, 8, 9, 7, 9]], "out": 9 },
  { "in": [[1000000000, -5, 1000000000]], "out": 1000000000 }
]
```
