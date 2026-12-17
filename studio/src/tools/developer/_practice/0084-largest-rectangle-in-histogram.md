---
num: 84
slug: largest-rectangle-in-histogram
title: Largest Rectangle in Histogram
difficulty: Hard
topics: Array, Stack, Monotonic Stack
pattern: Monotonic stack
signature: largestRectangleArea(heights: int[]) -> int
---
A bar chart has bars of width 1 standing side by side; `heights[i]` is the height of bar `i`. Find the area of the largest rectangle that fits entirely inside the bars (it must sit on the base line and cover a run of neighbouring bars, no higher than the shortest of them).

Return that area.

## Constraints
- 1 ≤ length of `heights` ≤ 10⁵
- 0 ≤ `heights[i]` ≤ 10⁴

## Hints
- Every best rectangle is as tall as some bar exactly. For a bar, how far can a rectangle of its height reach left and right?
- It reaches until the first shorter bar on each side. Finding the nearest shorter bar is a job for a monotonic stack.
- Keep indexes with increasing heights on a stack. When a shorter bar arrives, each popped bar now knows both of its limits: the new bar on the right, the bar below it on the stack on the left.

## Approach
Trying every pair of start and end bars and taking the minimum height is O(n²) at best and too slow.

Look at it per bar: the widest rectangle of height `heights[i]` stretches left until the first shorter bar and right until the first shorter bar. The answer is the best of these `n` rectangles.

A **monotonic stack** gives both limits in one pass. Keep a stack of indexes whose heights increase from bottom to top. For each `i` (plus a final pretend bar of height 0 that flushes everything):

- While the bar on top is taller than or equal to `heights[i]`, pop it, call its height `h`. Its right limit is `i` (the first bar that is not taller). Its left limit is the index now on top of the stack (or −1 if empty), because everything between was popped earlier and is at least as tall. Width = `i − left − 1`; update the best with `h × width`.
- Push `i`.

Popping on equal heights is fine: the last of a run of equal bars is popped with the full width, so the right area is still found. Each index is pushed and popped once.

## Complexity
O(n) time, O(n) extra space for the stack.

```python
def largestRectangleArea(heights):
    stack = []
    best = 0
    for i, h in enumerate(heights + [0]):
        while stack and heights[stack[-1]] >= h:
            height = heights[stack.pop()]
            left = stack[-1] if stack else -1
            best = max(best, height * (i - left - 1))
        stack.append(i)
    return best
```

```javascript
function largestRectangleArea(heights) {
  const stack = [];
  let best = 0;
  for (let i = 0; i <= heights.length; i++) {
    const h = i === heights.length ? 0 : heights[i];
    while (stack.length && heights[stack[stack.length - 1]] >= h) {
      const height = heights[stack.pop()];
      const left = stack.length ? stack[stack.length - 1] : -1;
      best = Math.max(best, height * (i - left - 1));
    }
    stack.push(i);
  }
  return best;
}
```

```tests
[
  { "in": [[3, 1, 6, 5, 2, 4]], "out": 10, "show": true },
  { "in": [[3, 3, 3]], "out": 9, "show": true },
  { "in": [[7]], "out": 7 },
  { "in": [[0]], "out": 0 },
  { "in": [[1, 2, 3, 4, 5]], "out": 9 },
  { "in": [[5, 4, 3, 2, 1]], "out": 9 },
  { "in": [[2, 0, 2]], "out": 2 },
  { "in": [[6, 2, 5, 4, 5, 1, 6]], "out": 12 },
  { "in": [[4, 2, 0, 3, 2, 5]], "out": 6 }
]
```
