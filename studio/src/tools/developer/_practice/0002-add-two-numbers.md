---
num: 2
slug: add-two-numbers
title: Add Two Numbers
difficulty: Medium
topics: Linked List, Math, Recursion
pattern: Dummy head
signature: addTwoNumbers(l1: ListNode, l2: ListNode) -> ListNode
---
Two non-negative whole numbers are stored as linked lists, one decimal digit per node, with the **ones digit first**. For example, the number 470 is the list `[0,7,4]`. Neither number has extra leading zeros, except the number 0 itself, which is `[0]`.

Return their sum as a linked list in the same format.

## Constraints
- 1 ≤ nodes in each list ≤ 100
- 0 ≤ `val` ≤ 9
- The numbers can be far bigger than any built-in integer type, so do not convert them.

## Hints
- The digits are already in the order you add them by hand: smallest place first.
- Add digit by digit and keep a carry of 0 or 1.
- Keep going while either list has digits **or** the carry is not zero, so a final carry becomes a new node.

## Approach
Turning each list into an integer, adding, and turning the result back works in Python but fails in most languages once the numbers have more than about 18 digits, so do the school method instead.

Walk both lists together with a `carry` that starts at 0. At each step take `a` and `b` (use 0 for a list that has ended), compute `total = a + b + carry`, append a node with `total % 10`, and set `carry = total // 10`.

A **dummy head** node avoids a special case for the first digit of the answer. The loop runs while either list still has nodes or `carry` is 1; that last condition handles sums like 5 + 5 = 10, where the answer is longer than both inputs. Lists of different lengths need no extra code because a missing digit counts as 0.

## Complexity
O(max(m, n)) time, O(1) extra space besides the answer list.

```python
def addTwoNumbers(l1, l2):
    dummy = tail = ListNode()
    carry = 0
    while l1 or l2 or carry:
        total = carry
        if l1:
            total += l1.val
            l1 = l1.next
        if l2:
            total += l2.val
            l2 = l2.next
        carry, digit = divmod(total, 10)
        tail.next = ListNode(digit)
        tail = tail.next
    return dummy.next
```

```javascript
function addTwoNumbers(l1, l2) {
  const dummy = new ListNode();
  let tail = dummy, carry = 0;
  while (l1 || l2 || carry) {
    let total = carry;
    if (l1) { total += l1.val; l1 = l1.next; }
    if (l2) { total += l2.val; l2 = l2.next; }
    carry = Math.floor(total / 10);
    tail.next = new ListNode(total % 10);
    tail = tail.next;
  }
  return dummy.next;
}
```

```tests
[
  { "in": [[3, 4, 2], [5, 6, 4]], "out": [8, 0, 7], "show": true },
  { "in": [[9, 9, 9], [1]], "out": [0, 0, 0, 1], "show": true },
  { "in": [[0], [0]], "out": [0] },
  { "in": [[5], [5]], "out": [0, 1] },
  { "in": [[1, 2], [3, 4, 5, 6]], "out": [4, 6, 5, 6] },
  { "in": [[9, 9, 9, 9, 9, 9, 9], [9, 9, 9, 9]], "out": [8, 9, 9, 9, 0, 0, 0, 1] },
  { "in": [[0], [7, 3]], "out": [7, 3] },
  { "in": [[1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [5, 6, 4]], "out": [6, 6, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] }
]
```
