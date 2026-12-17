---
num: 24
slug: swap-nodes-in-pairs
title: Swap Nodes in Pairs
difficulty: Medium
topics: Linked List, Recursion
pattern: Linked list pointers
signature: swapPairs(head: ListNode) -> ListNode
---
You are given the head of a singly linked list. Swap every two neighbouring nodes (the 1st with the 2nd, the 3rd with the 4th, and so on) and return the new head. If the list has an odd length, the last node stays where it is.

Swap the nodes themselves by changing `next` pointers, not by swapping their values.

## Constraints
- 0 ≤ number of nodes ≤ 100
- 0 ≤ `val` ≤ 100

## Hints
- Draw one pair with the node before it and the node after it. Which three pointers change?
- The head changes after the first swap. A dummy node in front means every pair has a "node before it".
- After a swap, the first node of the pair has moved to second place: it is the "node before" for the next pair.

## Approach
Put a `dummy` node before `head` and keep `prev`, the node just before the next pair to swap (starting at `dummy`).

While there are two nodes after `prev`, call them `a = prev.next` and `b = a.next`. Rewire three pointers:

- `a.next = b.next` (a now points past the pair),
- `b.next = a` (b comes first),
- `prev.next = b` (the earlier part of the list now leads to b).

Then `a` is the second node of the swapped pair, so set `prev = a` and repeat. When fewer than two nodes remain, stop; a lone last node is left alone. Return `dummy.next`.

Swapping `val` fields would pass most tests but is not what is asked, and does not work when nodes carry other data. A recursive version (swap the first two, then hook on the result of the rest) is shorter but uses O(n) stack.

## Complexity
O(n) time, O(1) extra space.

```python
def swapPairs(head):
    dummy = ListNode(0, head)
    prev = dummy
    while prev.next and prev.next.next:
        a = prev.next
        b = a.next
        a.next = b.next
        b.next = a
        prev.next = b
        prev = a
    return dummy.next
```

```javascript
function swapPairs(head) {
  const dummy = new ListNode(0, head);
  let prev = dummy;
  while (prev.next && prev.next.next) {
    const a = prev.next, b = a.next;
    a.next = b.next;
    b.next = a;
    prev.next = b;
    prev = a;
  }
  return dummy.next;
}
```

```tests
[
  { "in": [[7, 8, 9, 10]], "out": [8, 7, 10, 9], "show": true },
  { "in": [[1, 2, 3]], "out": [2, 1, 3], "show": true },
  { "in": [[]], "out": [] },
  { "in": [[5]], "out": [5] },
  { "in": [[5, 6]], "out": [6, 5] },
  { "in": [[1, 2, 3, 4, 5, 6, 7]], "out": [2, 1, 4, 3, 6, 5, 7] },
  { "in": [[9, 9, 8, 8]], "out": [9, 9, 8, 8] }
]
```
