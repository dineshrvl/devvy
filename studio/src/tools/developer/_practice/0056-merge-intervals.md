---
num: 56
slug: merge-intervals
title: Merge Intervals
difficulty: Medium
topics: Array, Sorting
pattern: Intervals
signature: merge(intervals: int[][]) -> int[][]
compare: unordered
---
You are given a list of intervals, each written `[start, end]` with `start ≤ end`. Join every group of intervals that overlap into a single interval that covers them all, and return the resulting list of non-overlapping intervals (in any order).

Two intervals that only touch, like `[1,3]` and `[3,5]`, count as overlapping.

## Constraints
- 1 ≤ number of intervals ≤ 10⁴
- 0 ≤ `start` ≤ `end` ≤ 10⁴

## Hints
- Overlaps are hard to spot in a random order. What order would put intervals that might merge next to each other?
- After sorting by start, an interval can only overlap the group you are currently building, never an earlier finished one.
- Compare each interval's start with the end of the last merged interval: either extend that end or start a new one.

## Approach
Checking every pair and merging until nothing changes is O(n²) or worse.

**Sort by start.** Then walk through the intervals keeping a result list:

- If the result is empty, or the current interval starts **after** the end of the last merged interval, it begins a new group: append a copy.
- Otherwise it overlaps (or touches) the last one: set the last end to `max(lastEnd, end)`.

The `max` matters: an interval can sit completely inside another (`[1,10]` then `[2,3]`), so the end must not shrink.

Why sorting is enough: once sorted, if the current interval does not reach the last group, no later interval can reach that group either (they start even later), so each group is final when you leave it.

## Complexity
O(n log n) time for the sort, O(n) space for the output (plus the sort's own space).

```python
def merge(intervals):
    out = []
    for start, end in sorted(intervals):
        if out and start <= out[-1][1]:
            out[-1][1] = max(out[-1][1], end)
        else:
            out.append([start, end])
    return out
```

```javascript
function merge(intervals) {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}
```

```tests
[
  { "in": [[[2, 5], [1, 3], [9, 12], [11, 11]]], "out": [[1, 5], [9, 12]], "show": true },
  { "in": [[[1, 3], [3, 5]]], "out": [[1, 5]], "show": true },
  { "in": [[[5, 7]]], "out": [[5, 7]] },
  { "in": [[[8, 9], [1, 2], [4, 6]]], "out": [[1, 2], [4, 6], [8, 9]] },
  { "in": [[[1, 10], [2, 3], [4, 5]]], "out": [[1, 10]] },
  { "in": [[[6, 8], [1, 9], [2, 4], [4, 7]]], "out": [[1, 9]] },
  { "in": [[[0, 0], [0, 0], [1, 1]]], "out": [[0, 0], [1, 1]] },
  { "in": [[[2, 3], [5, 6], [1, 2], [6, 6], [3, 4]]], "out": [[1, 4], [5, 6]] }
]
```
