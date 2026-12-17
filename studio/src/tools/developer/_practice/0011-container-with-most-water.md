---
num: 11
slug: container-with-most-water
title: Container With Most Water
difficulty: Medium
topics: Array, Two Pointers, Greedy
pattern: Two pointers
signature: maxArea(height: int[]) -> int
---
You have `n` vertical walls standing in a row, one unit apart; wall `i` has height `height[i]`. Pick two walls. Together with the ground they form a container, and the water it holds is

`(distance between the walls) × (height of the shorter wall)`.

Return the most water any pair of walls can hold. The walls in between do not get in the way.

## Constraints
- 2 ≤ `n` ≤ 10⁵
- 0 ≤ `height[i]` ≤ 10⁴

## Hints
- Trying all pairs is O(n²).
- Start with the widest container: the first and last wall. Which wall should you give up to have any chance of doing better?
- Moving the taller wall inward can never help, because the height is capped by the shorter wall and the width only shrinks.

## Approach
Put one pointer at each end and compute the area. Then move the pointer at the **shorter** wall one step inward, and repeat until the pointers meet, keeping the best area.

Why it is safe to discard the shorter wall: suppose the left wall is the shorter one. Every other container that uses this left wall with some wall further inside is narrower, and its height is still at most the left wall's height. So none of them can beat the one you just measured, and the left wall can be dropped. The same argument applies on the right. Each step removes one wall, so there are n − 1 steps.

When the two walls are equal you may move either one.

## Complexity
O(n) time, O(1) extra space.

```python
def maxArea(height):
    i, j = 0, len(height) - 1
    best = 0
    while i < j:
        best = max(best, (j - i) * min(height[i], height[j]))
        if height[i] < height[j]:
            i += 1
        else:
            j -= 1
    return best
```

```javascript
function maxArea(height) {
  let i = 0, j = height.length - 1, best = 0;
  while (i < j) {
    best = Math.max(best, (j - i) * Math.min(height[i], height[j]));
    if (height[i] < height[j]) i++;
    else j--;
  }
  return best;
}
```

```tests
[
  { "in": [[2, 7, 3, 1, 6, 4]], "out": 18, "show": true },
  { "in": [[1, 1]], "out": 1, "show": true },
  { "in": [[0, 0]], "out": 0 },
  { "in": [[5, 1, 1, 1, 5]], "out": 20 },
  { "in": [[1, 2, 3, 4, 5]], "out": 6 },
  { "in": [[1, 8, 6, 2, 5, 4, 8, 3, 7]], "out": 49 },
  { "in": [[10000, 0, 10000]], "out": 20000 }
]
```
