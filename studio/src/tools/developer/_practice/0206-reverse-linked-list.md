---
num: 206
slug: reverse-linked-list
title: Reverse Linked List
difficulty: Easy
topics: Linked List, Recursion
pattern: Linked list pointers
signature: reverseList(head: ListNode) -> ListNode
---
You are given the first node (`head`) of a singly linked list. Reverse the list so the last node comes first, and return the new first node.

Each node has a value `val` and a pointer `next` to the following node (`None` / `null` at the end). In the tests a list is written as an array: `[1,2,3]`.

## Constraints
- 0 ≤ number of nodes ≤ 5000
- −5000 ≤ `val` ≤ 5000

## Hints
- You only need to change each node's `next` pointer once.
- Keep three references while you walk: the node before, the current node, and the node after.
- Save `cur.next` before you overwrite it, or you lose the rest of the list.

## Approach
Walk the list with two pointers, `prev` (starts empty) and `cur` (starts at `head`).

At each step: remember `nxt = cur.next`, point `cur.next` back at `prev`, then move both forward (`prev = cur`, `cur = nxt`). When `cur` runs off the end, `prev` is the old last node, which is the new head.

A recursive version also works (reverse the rest, then hook the current node on the end), but it uses O(n) stack space.

## Complexity
O(n) time, O(1) extra space.

```python
def reverseList(head):
    prev, cur = None, head
    while cur:
        nxt = cur.next
        cur.next = prev
        prev, cur = cur, nxt
    return prev
```

```javascript
function reverseList(head) {
  let prev = null, cur = head;
  while (cur) {
    const nxt = cur.next;
    cur.next = prev;
    prev = cur;
    cur = nxt;
  }
  return prev;
}
```

```tests
[
  { "in": [[1, 2, 3, 4, 5]], "out": [5, 4, 3, 2, 1], "show": true },
  { "in": [[1, 2]], "out": [2, 1], "show": true },
  { "in": [[]], "out": [] },
  { "in": [[7]], "out": [7] },
  { "in": [[-1, 0, 1, 0, -1]], "out": [-1, 0, 1, 0, -1] }
]
```
