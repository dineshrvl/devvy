---
num: 155
slug: min-stack
title: Min Stack
difficulty: Medium
topics: Stack, Design
pattern: Design
signature: MinStack()
design: MinStack
---
Build a class `MinStack`: a stack of numbers that can also report its smallest value instantly.

- `MinStack()` creates an empty stack.
- `push(val)` puts `val` on top.
- `pop()` removes the top value (returns nothing).
- `top()` returns the top value.
- `getMin()` returns the smallest value currently in the stack.

Every operation must take O(1) time. `pop`, `top` and `getMin` are only called when the stack is not empty.

In the tests, `ops` lists the calls in order and `in` their arguments; the expected output has `null` for calls that return nothing.

## Constraints
- −2³¹ ≤ `val` ≤ 2³¹ − 1
- Up to 3 × 10⁴ calls.

## Hints
- Keeping one variable for "the minimum" breaks as soon as you pop the minimum. What was the minimum before it was pushed?
- The minimum only depends on what is below a given entry, and that never changes while the entry is on the stack.
- Store, next to each value, the minimum of the stack at the moment it was pushed.

## Approach
Scanning the stack in `getMin` is O(n). A single `min` variable fails after popping the smallest value, because you no longer know the next smallest.

The key observation: a stack only changes at the top, so for any entry, the values **below** it stay the same for as long as it is there. That means the minimum "from this entry down" can be computed once, at push time, and stored with it.

Keep a stack of pairs `(val, minSoFar)`. On `push(val)`, `minSoFar` is `val` if the stack is empty, otherwise `min(val, current top's minSoFar)`. `pop` removes the pair; `top` returns its first part; `getMin` returns its second part. All O(1).

A memory-saving variant keeps a second stack that only receives a value when it is ≤ the current minimum, and pops it when the main stack pops that same value. Note the `≤`: duplicates of the minimum must each be recorded.

## Complexity
O(1) time for every call, O(n) space.

```python
class MinStack:
    def __init__(self):
        self.stack = []

    def push(self, val):
        low = min(val, self.stack[-1][1]) if self.stack else val
        self.stack.append((val, low))

    def pop(self):
        self.stack.pop()

    def top(self):
        return self.stack[-1][0]

    def getMin(self):
        return self.stack[-1][1]
```

```javascript
class MinStack {
  constructor() {
    this.stack = [];
  }
  push(val) {
    const n = this.stack.length;
    const low = n ? Math.min(val, this.stack[n - 1][1]) : val;
    this.stack.push([val, low]);
  }
  pop() {
    this.stack.pop();
  }
  top() {
    return this.stack[this.stack.length - 1][0];
  }
  getMin() {
    return this.stack[this.stack.length - 1][1];
  }
}
```

```tests
[
  { "ops": ["MinStack", "push", "push", "push", "getMin", "pop", "top", "getMin"], "in": [[], [4], [-1], [6], [], [], [], []], "out": [null, null, null, null, -1, null, -1, -1], "show": true },
  { "ops": ["MinStack", "push", "push", "push", "getMin", "pop", "getMin", "pop", "getMin"], "in": [[], [5], [3], [3], [], [], [], [], []], "out": [null, null, null, null, 3, null, 3, null, 5], "show": true },
  { "ops": ["MinStack", "push", "top", "getMin", "push", "getMin", "pop", "getMin", "top"], "in": [[], [10], [], [], [20], [], [], [], []], "out": [null, null, 10, 10, null, 10, null, 10, 10] },
  { "ops": ["MinStack", "push", "push", "push", "push", "getMin", "pop", "getMin", "pop", "pop", "getMin", "top"], "in": [[], [2147483647], [-2147483648], [0], [-2147483648], [], [], [], [], [], [], []], "out": [null, null, null, null, null, -2147483648, null, -2147483648, null, null, 2147483647, 2147483647] }
]
```
