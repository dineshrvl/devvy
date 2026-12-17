---
num: 739
slug: daily-temperatures
title: Daily Temperatures
difficulty: Medium
topics: Array, Stack, Monotonic Stack
pattern: Monotonic stack
signature: dailyTemperatures(temperatures: int[]) -> int[]
---
You are given a list of daily temperatures. For each day, work out how many days you have to wait until a day that is strictly **warmer**. If no warmer day ever comes, use `0` for that day.

Return the list of waiting times, one per day.

## Constraints
- 1 ≤ length of `temperatures` ≤ 10⁵
- 30 ≤ `temperatures[i]` ≤ 100

## Hints
- Checking every later day for every day is O(n²). Which days are still "waiting" for an answer at any moment?
- The days still waiting always have temperatures that go down (or stay level) from oldest to newest. Why?
- Keep the waiting days' indexes on a stack. A new day answers every waiting day on top that is colder than it.

## Approach
The brute force looks forward from each day until it finds a warmer one: O(n²) in the worst case (for example a long falling run).

Instead, walk forward and keep a **stack of indexes of days that have not found a warmer day yet**. When day `i` arrives:

- While the stack is not empty and the day on top is colder than `temperatures[i]`, pop it: its answer is `i − popped`.
- Then push `i`; it is now waiting too.

Why the top is the right place to look: anything still on the stack was never beaten, so the temperatures on the stack never increase from bottom to top (a **monotonic stack**). If the new day is not warmer than the top, it is not warmer than anything below it either, so you can stop.

Days left on the stack at the end never get a warmer day, and keep the initial `0`. Every index is pushed and popped at most once, so the total work is linear.

## Complexity
O(n) time, O(n) extra space for the stack.

```python
def dailyTemperatures(temperatures):
    ans = [0] * len(temperatures)
    stack = []
    for i, t in enumerate(temperatures):
        while stack and temperatures[stack[-1]] < t:
            j = stack.pop()
            ans[j] = i - j
        stack.append(i)
    return ans
```

```javascript
function dailyTemperatures(temperatures) {
  const ans = new Array(temperatures.length).fill(0);
  const stack = [];
  temperatures.forEach((t, i) => {
    while (stack.length && temperatures[stack[stack.length - 1]] < t) {
      const j = stack.pop();
      ans[j] = i - j;
    }
    stack.push(i);
  });
  return ans;
}
```

```tests
[
  { "in": [[70, 71, 68, 66, 72, 69]], "out": [1, 3, 2, 1, 0, 0], "show": true },
  { "in": [[40, 50, 60, 70]], "out": [1, 1, 1, 0], "show": true },
  { "in": [[90, 80, 70]], "out": [0, 0, 0] },
  { "in": [[55]], "out": [0] },
  { "in": [[50, 50, 50, 51]], "out": [3, 2, 1, 0] },
  { "in": [[60, 58, 59, 57, 61, 62, 55]], "out": [4, 1, 2, 1, 1, 0, 0] },
  { "in": [[30, 100, 30, 100]], "out": [1, 0, 1, 0] }
]
```
