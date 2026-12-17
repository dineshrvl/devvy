---
num: 20
slug: valid-parentheses
title: Valid Parentheses
difficulty: Easy
topics: String, Stack
pattern: Stack
signature: isValid(s: str) -> bool
---
You are given a string `s` made only of the bracket characters `(`, `)`, `[`, `]`, `{` and `}`. Return `true` if the brackets are balanced, and `false` otherwise.

Balanced means every opening bracket is closed by a bracket of the same kind, and brackets close in the reverse order they were opened: `([])` is balanced, `([)]` is not. An empty string is balanced.

## Constraints
- 0 ≤ length of `s` ≤ 10⁴
- `s` contains only `()[]{}`.

## Hints
- Counting each kind of bracket is not enough: `([)]` has matching counts but is wrong.
- The bracket that must close next is always the most recently opened one that is still open.
- Push opening brackets on a stack; on a closing bracket, the top of the stack must be its partner.

## Approach
Scan the string once with a **stack** of open brackets.

- An opening bracket goes on the stack.
- A closing bracket must match the bracket on top of the stack. If the stack is empty or the top is a different kind, the string is invalid. Otherwise pop it.

At the end the string is valid only if the stack is empty; anything left over was never closed (for example `((`).

A small dictionary from each closing bracket to its opening partner keeps the check short. A quick early exit: a string of odd length can never be balanced.

## Complexity
O(n) time, O(n) extra space for the stack.

```python
def isValid(s):
    pairs = {')': '(', ']': '[', '}': '{'}
    stack = []
    for ch in s:
        if ch in pairs:
            if not stack or stack[-1] != pairs[ch]:
                return False
            stack.pop()
        else:
            stack.append(ch)
    return not stack
```

```javascript
function isValid(s) {
  const pairs = { ')': '(', ']': '[', '}': '{' };
  const stack = [];
  for (const ch of s) {
    if (ch in pairs) {
      if (stack.length === 0 || stack[stack.length - 1] !== pairs[ch]) return false;
      stack.pop();
    } else {
      stack.push(ch);
    }
  }
  return stack.length === 0;
}
```

```tests
[
  { "in": ["{[()]}"], "out": true, "show": true },
  { "in": ["(]"], "out": false, "show": true },
  { "in": ["([)]"], "out": false, "show": true },
  { "in": [""], "out": true },
  { "in": ["()[]{}"], "out": true },
  { "in": ["(("], "out": false },
  { "in": ["))"], "out": false },
  { "in": ["]"], "out": false },
  { "in": ["{[]}([]){}"], "out": true }
]
```
