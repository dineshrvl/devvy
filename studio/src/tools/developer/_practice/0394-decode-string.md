---
num: 394
slug: decode-string
title: Decode String
difficulty: Medium
topics: String, Stack, Recursion
pattern: Stack
signature: decodeString(s: str) -> str
---
A string is compressed with the rule `k[text]`, meaning "`text` repeated `k` times". Groups can be nested, and plain letters can appear between groups. For example, `2[ab]c` decodes to `ababc`, and `2[x3[y]]` decodes to `xyyyxyyy`.

Given a valid encoded string `s`, return the decoded string.

- `k` is a positive whole number and may have more than one digit.
- Digits only ever appear as repeat counts; the decoded text contains lowercase letters only.
- The brackets are always balanced and well formed.

## Constraints
- 1 ≤ length of `s` ≤ 30
- 1 ≤ `k` ≤ 300
- The decoded result has at most 10⁵ characters.

## Hints
- When you meet `]`, you need the text built since the matching `[` and the number written just before it.
- Nesting means you have to pause the outer group while you finish an inner one. Which data structure remembers paused work in the right order?
- On `[`, push the text built so far and the current count, then start fresh. On `]`, pop them and combine.

## Approach
Read `s` left to right, keeping `cur` (the text of the group you are inside) and `num` (the count being read).

- **Digit**: `num = num * 10 + digit` (counts can be several digits long, like `12[a]`).
- **`[`**: a new group starts. Push `(cur, num)` onto a stack, then reset `cur = ""` and `num = 0`.
- **`]`**: the group is finished. Pop `(prev, k)` and set `cur = prev + cur * k`.
- **Letter**: append it to `cur`.

At the end, `cur` is the answer. The stack holds exactly one entry per open bracket, so it unwinds nested groups innermost first, which is the order the rule needs.

A recursive descent parser (a function that decodes until the matching `]` and returns where it stopped) is an equally good answer. Repeatedly searching for the innermost `[...]` and replacing it with a regex also works but rescans the string many times.

## Complexity
O(output length) time and space, since each output character is built a bounded number of times per nesting level (strictly O(depth × output) with plain string concatenation).

```python
def decodeString(s):
    stack = []
    cur, num = "", 0
    for ch in s:
        if ch.isdigit():
            num = num * 10 + int(ch)
        elif ch == "[":
            stack.append((cur, num))
            cur, num = "", 0
        elif ch == "]":
            prev, k = stack.pop()
            cur = prev + cur * k
        else:
            cur += ch
    return cur
```

```javascript
function decodeString(s) {
  const stack = [];
  let cur = '', num = 0;
  for (const ch of s) {
    if (ch >= '0' && ch <= '9') num = num * 10 + Number(ch);
    else if (ch === '[') { stack.push([cur, num]); cur = ''; num = 0; }
    else if (ch === ']') { const [prev, k] = stack.pop(); cur = prev + cur.repeat(k); }
    else cur += ch;
  }
  return cur;
}
```

```tests
[
  { "in": ["2[ab]c"], "out": "ababc", "show": true },
  { "in": ["2[x3[y]]"], "out": "xyyyxyyy", "show": true },
  { "in": ["abc"], "out": "abc" },
  { "in": ["1[z]"], "out": "z" },
  { "in": ["12[a]"], "out": "aaaaaaaaaaaa" },
  { "in": ["a2[b]c3[de]f"], "out": "abbcdededef" },
  { "in": ["2[a2[b2[c]]]"], "out": "abccbccabccbcc" },
  { "in": ["3[a]2[bc]"], "out": "aaabcbc" }
]
```
