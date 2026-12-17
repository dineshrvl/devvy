---
num: 338
slug: counting-bits
title: Counting Bits
difficulty: Easy
topics: Dynamic Programming, Bit Manipulation
pattern: Bit manipulation
signature: countBits(n: int) -> int[]
---
For every whole number `i` from `0` to `n` (inclusive), count how many `1` bits its binary form has. Return the counts as a list of length `n + 1`, where position `i` holds the count for `i`.

For example, 5 is `101` in binary, so its count is 2.

Try to do it in O(n) total time, without counting each number's bits one by one.

## Constraints
- 0 ≤ `n` ≤ 10⁵

## Hints
- Counting the bits of each number separately is O(n log n). Can a number's count be built from a smaller number's count?
- Shifting `i` right by one (`i >> 1`) drops its last bit. How does its count relate to `i`'s?
- `bits[i] = bits[i >> 1] + (i & 1)`.

## Approach
The straightforward way loops over each number and counts its bits, which costs O(log n) per number, O(n log n) in all. Dynamic programming gets it to O(n).

Look at `i` in binary. Dropping its lowest bit gives `i >> 1` (that is, `i // 2`), a smaller number whose count we already know. The bit we dropped is `i & 1`. So

`bits[i] = bits[i >> 1] + (i & 1)`

with the base case `bits[0] = 0`. Fill the list from 0 up to `n`.

Another recurrence that works: `bits[i] = bits[i & (i − 1)] + 1`, because `i & (i − 1)` clears the lowest set bit.

## Complexity
O(n) time, O(1) extra space besides the output.

```python
def countBits(n):
    bits = [0] * (n + 1)
    for i in range(1, n + 1):
        bits[i] = bits[i >> 1] + (i & 1)
    return bits
```

```javascript
function countBits(n) {
  const bits = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) bits[i] = bits[i >> 1] + (i & 1);
  return bits;
}
```

```tests
[
  { "in": [4], "out": [0, 1, 1, 2, 1], "show": true },
  { "in": [7], "out": [0, 1, 1, 2, 1, 2, 2, 3], "show": true },
  { "in": [0], "out": [0] },
  { "in": [1], "out": [0, 1] },
  { "in": [2], "out": [0, 1, 1] },
  { "in": [8], "out": [0, 1, 1, 2, 1, 2, 2, 3, 1] },
  { "in": [16], "out": [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4, 1] }
]
```
