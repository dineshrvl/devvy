---
num: 283
slug: move-zeroes
title: Move Zeroes
difficulty: Easy
topics: Array, Two Pointers
pattern: Two pointers
signature: moveZeroes(nums: int[]) -> void
inplace: 0
---
Change the list `nums` **in place** so that all the zeros are at the end, while the non-zero values keep their original order. Do not return anything and do not make a copy of the list.

The tests check what `nums` holds after your function returns.

## Constraints
- 1 ≤ length of `nums` ≤ 10⁴
- −2³¹ ≤ `nums[i]` ≤ 2³¹ − 1

## Hints
- Building a new list of non-zeros and then padding with zeros is easy, but it uses extra space.
- Keep a "write" position for where the next non-zero value should go.
- Swap each non-zero value into the write position, then move the write position on.

## Approach
Use **two pointers**: `write` marks where the next non-zero value belongs, and `read` scans the list.

Each time `nums[read]` is non-zero, swap it with `nums[write]` and advance `write`. Everything before `write` is the non-zero values in their original order; everything between `write` and `read` is zeros. When the scan ends, the zeros have all been pushed behind.

An alternative is to copy non-zeros forward first, then fill the rest with zeros; it does the same number of passes but writes more. Either way the relative order is kept because values only ever move left, in the order they are met.

## Complexity
O(n) time, O(1) extra space.

```python
def moveZeroes(nums):
    write = 0
    for read in range(len(nums)):
        if nums[read] != 0:
            nums[write], nums[read] = nums[read], nums[write]
            write += 1
```

```javascript
function moveZeroes(nums) {
  let write = 0;
  for (let read = 0; read < nums.length; read++) {
    if (nums[read] !== 0) {
      [nums[write], nums[read]] = [nums[read], nums[write]];
      write++;
    }
  }
}
```

```tests
[
  { "in": [[0, 5, 0, 2, 9]], "out": [5, 2, 9, 0, 0], "show": true },
  { "in": [[0]], "out": [0], "show": true },
  { "in": [[1, 2, 3]], "out": [1, 2, 3] },
  { "in": [[0, 0, 1]], "out": [1, 0, 0] },
  { "in": [[4, 0, -4, 0, 0, 7]], "out": [4, -4, 7, 0, 0, 0] },
  { "in": [[-1, 0]], "out": [-1, 0] },
  { "in": [[0, 0, 0]], "out": [0, 0, 0] }
]
```
