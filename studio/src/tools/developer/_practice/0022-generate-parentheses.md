---
num: 22
slug: generate-parentheses
title: Generate Parentheses
difficulty: Medium
topics: String, Dynamic Programming, Backtracking
pattern: Backtracking
signature: generateParenthesis(n: int) -> str[]
compare: unordered
---
You are given a number `n`. Return every string made of `n` opening brackets `(` and `n` closing brackets `)` that is **well formed**: reading from left to right, you never close more brackets than you have opened, and at the end every bracket is closed. The answer may be in any order.

For example, with `n = 2` the well-formed strings are `(())` and `()()`; `)(()` is not, because it closes before anything is open.

## Constraints
- 1 ≤ `n` ≤ 8

## Hints
- Generating all 2²ⁿ strings and filtering works, but most of them are invalid. Can you avoid making bad ones in the first place?
- Build the string left to right and keep two counts: brackets opened and brackets closed so far.
- You may add `(` while opened < n, and `)` while closed < opened. When the length reaches 2n, the string is valid.

## Approach
Backtracking with two counters. A helper `go(open, close)` extends a partial string:

- If its length is `2n`, record it.
- If `open < n`, add `(` and recurse with `open + 1`.
- If `close < open`, add `)` and recurse with `close + 1`.

The rule `close < open` guarantees that no prefix ever has more closing than opening brackets, and the `open < n` rule caps the total, so every finished string is well formed and every well-formed string is produced exactly once (each is one sequence of these choices). Nothing is generated and then thrown away.

The number of answers is the n-th Catalan number (1, 2, 5, 14, 42, …), which grows roughly like 4ⁿ / n^1.5.

## Complexity
O(4ⁿ / √n) time and output size; O(n) extra space for the recursion.

```python
def generateParenthesis(n):
    out, path = [], []
    def go(opened, closed):
        if len(path) == 2 * n:
            out.append("".join(path))
            return
        if opened < n:
            path.append("(")
            go(opened + 1, closed)
            path.pop()
        if closed < opened:
            path.append(")")
            go(opened, closed + 1)
            path.pop()
    go(0, 0)
    return out
```

```javascript
function generateParenthesis(n) {
  const out = [];
  const go = (s, opened, closed) => {
    if (s.length === 2 * n) {
      out.push(s);
      return;
    }
    if (opened < n) go(s + '(', opened + 1, closed);
    if (closed < opened) go(s + ')', opened, closed + 1);
  };
  go('', 0, 0);
  return out;
}
```

```tests
[
  { "in": [3], "out": ["((()))", "(()())", "(())()", "()(())", "()()()"], "show": true },
  { "in": [1], "out": ["()"], "show": true },
  { "in": [2], "out": ["(())", "()()"] },
  { "in": [4], "out": ["(((())))", "((()()))", "((())())", "((()))()", "(()(()))", "(()()())", "(()())()", "(())(())", "(())()()", "()((()))", "()(()())", "()(())()", "()()(())", "()()()()"] },
  { "in": [5], "out": ["((((()))))", "(((()())))", "(((())()))", "(((()))())", "(((())))()", "((()(())))", "((()()()))", "((()())())", "((()()))()", "((())(()))", "((())()())", "((())())()", "((()))(())", "((()))()()", "(()((())))", "(()(()()))", "(()(())())", "(()(()))()", "(()()(()))", "(()()()())", "(()()())()", "(()())(())", "(()())()()", "(())((()))", "(())(()())", "(())(())()", "(())()(())", "(())()()()", "()(((())))", "()((()()))", "()((())())", "()((()))()", "()(()(()))", "()(()()())", "()(()())()", "()(())(())", "()(())()()", "()()((()))", "()()(()())", "()()(())()", "()()()(())", "()()()()()"] },
  { "in": [6], "out": ["(((((())))))", "((((()()))))", "((((())())))", "((((()))()))", "((((())))())", "((((()))))()", "(((()(()))))", "(((()()())))", "(((()())()))", "(((()()))())", "(((()())))()", "(((())(())))", "(((())()()))", "(((())())())", "(((())()))()", "(((()))(()))", "(((()))()())", "(((()))())()", "(((())))(())", "(((())))()()", "((()((()))))", "((()(()())))", "((()(())()))", "((()(()))())", "((()(())))()", "((()()(())))", "((()()()()))", "((()()())())", "((()()()))()", "((()())(()))", "((()())()())", "((()())())()", "((()()))(())", "((()()))()()", "((())((())))", "((())(()()))", "((())(())())", "((())(()))()", "((())()(()))", "((())()()())", "((())()())()", "((())())(())", "((())())()()", "((()))((()))", "((()))(()())", "((()))(())()", "((()))()(())", "((()))()()()", "(()(((()))))", "(()((()())))", "(()((())()))", "(()((()))())", "(()((())))()", "(()(()(())))", "(()(()()()))", "(()(()())())", "(()(()()))()", "(()(())(()))", "(()(())()())", "(()(())())()", "(()(()))(())", "(()(()))()()", "(()()((())))", "(()()(()()))", "(()()(())())", "(()()(()))()", "(()()()(()))", "(()()()()())", "(()()()())()", "(()()())(())", "(()()())()()", "(()())((()))", "(()())(()())", "(()())(())()", "(()())()(())", "(()())()()()", "(())(((())))", "(())((()()))", "(())((())())", "(())((()))()", "(())(()(()))", "(())(()()())", "(())(()())()", "(())(())(())", "(())(())()()", "(())()((()))", "(())()(()())", "(())()(())()", "(())()()(())", "(())()()()()", "()((((()))))", "()(((()())))", "()(((())()))", "()(((()))())", "()(((())))()", "()((()(())))", "()((()()()))", "()((()())())", "()((()()))()", "()((())(()))", "()((())()())", "()((())())()", "()((()))(())", "()((()))()()", "()(()((())))", "()(()(()()))", "()(()(())())", "()(()(()))()", "()(()()(()))", "()(()()()())", "()(()()())()", "()(()())(())", "()(()())()()", "()(())((()))", "()(())(()())", "()(())(())()", "()(())()(())", "()(())()()()", "()()(((())))", "()()((()()))", "()()((())())", "()()((()))()", "()()(()(()))", "()()(()()())", "()()(()())()", "()()(())(())", "()()(())()()", "()()()((()))", "()()()(()())", "()()()(())()", "()()()()(())", "()()()()()()"] }
]
```
