---
num: 42
slug: trapping-rain-water
title: Trapping Rain Water
difficulty: Hard
topics: Array, Two Pointers, Dynamic Programming, Stack, Monotonic Stack
pattern: Two pointers
signature: trap(height: int[]) -> int
---
`height` describes a skyline of bars, each one unit wide, standing side by side; bar `i` has height `height[i]`. After heavy rain, water collects in the dips between taller bars. Return the total amount of water held.

## Constraints
- 1 ≤ length of `height` ≤ 2 × 10⁴
- 0 ≤ `height[i]` ≤ 10⁵

## Hints
- Think about one column at a time. How high can water stand above bar `i`?
- The water level at `i` is `min(tallest bar to its left, tallest bar to its right)`; the water there is that level minus `height[i]`, if positive.
- Precomputing both "tallest so far" arrays is O(n) space. With two pointers, you only need to know which side's maximum is smaller.

## Approach
Water above column `i` = `min(maxLeft[i], maxRight[i]) − height[i]` (never below 0), where the maxima include column `i` itself. Recomputing the maxima for each column is O(n²); precomputing them in two arrays is O(n) time and O(n) space.

The **two-pointer** version drops the arrays. Keep pointers `l` and `r` at the ends and the best heights seen from each side, `leftMax` and `rightMax`.

- If `leftMax ≤ rightMax`: the water at `l` is limited by `leftMax`, because the true right maximum for `l` is at least `rightMax`, which is already at least `leftMax`. So add `leftMax − height[l]` and move `l` right (after updating `leftMax`).
- Otherwise do the same on the right side.

A monotonic stack also solves it, filling water layer by layer between a bar and the next taller bar.

Edge cases: fewer than three bars, or a skyline that only rises or only falls, holds no water.

## Complexity
O(n) time, O(1) extra space.

```python
def trap(height):
    l, r = 0, len(height) - 1
    left_max = right_max = 0
    water = 0
    while l <= r:
        if left_max <= right_max:
            left_max = max(left_max, height[l])
            water += left_max - height[l]
            l += 1
        else:
            right_max = max(right_max, height[r])
            water += right_max - height[r]
            r -= 1
    return water
```

```javascript
function trap(height) {
  let l = 0, r = height.length - 1, leftMax = 0, rightMax = 0, water = 0;
  while (l <= r) {
    if (leftMax <= rightMax) {
      leftMax = Math.max(leftMax, height[l]);
      water += leftMax - height[l];
      l++;
    } else {
      rightMax = Math.max(rightMax, height[r]);
      water += rightMax - height[r];
      r--;
    }
  }
  return water;
}
```

```tests
[
  { "in": [[3, 0, 2, 0, 4]], "out": 7, "show": true },
  { "in": [[1, 2, 3, 4]], "out": 0, "show": true },
  { "in": [[5]], "out": 0 },
  { "in": [[2, 0, 2]], "out": 2 },
  { "in": [[4, 2, 0, 3, 2, 5]], "out": 9 },
  { "in": [[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], "out": 6 },
  { "in": [[5, 4, 1, 2]], "out": 1 },
  { "in": [[100000, 0, 0, 100000]], "out": 200000 }
]
```
