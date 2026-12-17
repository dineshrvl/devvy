---
num: 19
slug: remove-nth-node-from-end-of-list
title: Remove Nth Node From End of List
difficulty: Medium
topics: Linked List, Two Pointers
pattern: Two pointers
signature: removeNthFromEnd(head: ListNode, n: int) -> ListNode
---
You are given the head of a singly linked list and a number `n`. Remove the node that is `n`-th from the end (`n = 1` is the last node) and return the head of the changed list.

`n` is always between 1 and the length of the list. Can you do it in a single pass?

## Constraints
- 1 ≤ number of nodes ≤ 30
- 0 ≤ `val` ≤ 100
- 1 ≤ `n` ≤ number of nodes

## Hints
- Two passes is easy: count the nodes, then walk to the one before the target. How could one walk give you both?
- If one pointer starts `n` nodes ahead of another and both move together, where is the trailing one when the leader hits the end?
- Removing the first node is a special case unless you start both pointers at a dummy node in front of the head.

## Approach
The two-pass method counts the length `L`, then walks `L − n` steps to the node before the target and unlinks it. That is already O(L), but it can be done in one pass with a **gap**.

Put a dummy node before `head` and start two pointers, `fast` and `slow`, on it. Move `fast` forward `n` steps. Now move both one step at a time until `fast.next` is empty. The gap between them is still `n`, so `slow` is sitting just **before** the node to remove: `slow.next = slow.next.next`.

The dummy node matters when `n` equals the length: the node to remove is the head, and `slow` stays on the dummy, so the same unlink line works. Return `dummy.next`, which may now be empty.

## Complexity
O(L) time with one pass, O(1) extra space.

```python
def removeNthFromEnd(head, n):
    dummy = ListNode(0, head)
    fast = slow = dummy
    for _ in range(n):
        fast = fast.next
    while fast.next:
        fast = fast.next
        slow = slow.next
    slow.next = slow.next.next
    return dummy.next
```

```javascript
function removeNthFromEnd(head, n) {
  const dummy = new ListNode(0, head);
  let fast = dummy, slow = dummy;
  for (let i = 0; i < n; i++) fast = fast.next;
  while (fast.next) { fast = fast.next; slow = slow.next; }
  slow.next = slow.next.next;
  return dummy.next;
}
```

```tests
[
  { "in": [[10, 20, 30, 40, 50], 2], "out": [10, 20, 30, 50], "show": true },
  { "in": [[1], 1], "out": [], "show": true },
  { "in": [[1, 2], 1], "out": [1] },
  { "in": [[1, 2], 2], "out": [2] },
  { "in": [[4, 5, 6, 7], 4], "out": [5, 6, 7] },
  { "in": [[4, 5, 6, 7], 1], "out": [4, 5, 6] },
  { "in": [[3, 3, 3], 2], "out": [3, 3] },
  { "in": [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 7], "out": [0, 1, 2, 4, 5, 6, 7, 8, 9] }
]
```
