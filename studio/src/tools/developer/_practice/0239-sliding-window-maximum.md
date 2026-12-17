---
num: 239
slug: sliding-window-maximum
title: Sliding Window Maximum
difficulty: Hard
topics: Array, Queue, Sliding Window, Heap (Priority Queue), Monotonic Queue
pattern: Monotonic deque
signature: maxSlidingWindow(nums: int[], k: int) -> int[]
---
A window of width `k` slides over the list `nums` from left to right, one position at a time. Return a list with the largest value inside the window at each position (so the answer has `n − k + 1` values).

## Constraints
- 1 ≤ length of `nums` ≤ 10⁵
- −10⁴ ≤ `nums[i]` ≤ 10⁴
- 1 ≤ `k` ≤ length of `nums`

## Hints
- Scanning each window for its maximum is O(n · k).
- A max-heap of (value, index) pairs works in O(n log n) if you throw away tops that have left the window.
- If a newer value is at least as big as an older one, the older one can never be a window maximum again. Keep only the values that still could be, in a deque.

## Approach
Keep a **deque of indexes** whose values are in **decreasing** order from front to back. The front is always the maximum of the current window.

For each index `i`:

1. Pop from the **back** while the value there is ≤ `nums[i]`. Those values are older and not bigger, so they can never be the maximum of any later window.
2. Push `i` on the back.
3. If the front index has slid out of the window (`front ≤ i − k`), pop it from the **front**.
4. Once `i ≥ k − 1`, the window is full; record `nums[front]`.

Each index is pushed once and popped at most once, so the total work is O(n) even though there is an inner loop.

Edge cases: `k = 1` returns the list itself; `k = n` returns one value; repeated values are handled because equal older values are dropped (either copy gives the same maximum).

## Complexity
O(n) time, O(k) extra space for the deque.

```python
from collections import deque

def maxSlidingWindow(nums, k):
    dq = deque()
    out = []
    for i, x in enumerate(nums):
        while dq and nums[dq[-1]] <= x:
            dq.pop()
        dq.append(i)
        if dq[0] <= i - k:
            dq.popleft()
        if i >= k - 1:
            out.append(nums[dq[0]])
    return out
```

```javascript
function maxSlidingWindow(nums, k) {
  const dq = new Array(nums.length);
  let head = 0, tail = 0;
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    while (tail > head && nums[dq[tail - 1]] <= nums[i]) tail--;
    dq[tail++] = i;
    if (dq[head] <= i - k) head++;
    if (i >= k - 1) out.push(nums[dq[head]]);
  }
  return out;
}
```

```tests
[
  { "in": [[2, 5, 1, 3, 4, 0, 6], 3], "out": [5, 5, 4, 4, 6], "show": true },
  { "in": [[7], 1], "out": [7], "show": true },
  { "in": [[4, 3, 2, 1], 2], "out": [4, 3, 2] },
  { "in": [[1, 2, 3, 4], 2], "out": [2, 3, 4] },
  { "in": [[-1, -5, -3], 3], "out": [-1] },
  { "in": [[9, 9, 9, 9], 3], "out": [9, 9] },
  { "in": [[1, 3, -1, -3, 5, 3, 6, 7], 3], "out": [3, 3, 5, 5, 6, 7] },
  { "in": [[6, -2, 8], 1], "out": [6, -2, 8] }
]
```
