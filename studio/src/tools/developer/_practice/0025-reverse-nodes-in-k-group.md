---
num: 25
slug: reverse-nodes-in-k-group
title: Reverse Nodes in k-Group
difficulty: Hard
topics: Linked List, Recursion
pattern: Linked list pointers
signature: reverseKGroup(head: ListNode, k: int) -> ListNode
---
You are given the head of a singly linked list and a positive number `k`. Cut the list into consecutive groups of `k` nodes and reverse the order of the nodes inside each group. If the last group has fewer than `k` nodes, leave it as it is. Return the new head.

Change the `next` pointers; do not just move values around.

## Constraints
- 1 ≤ number of nodes ≤ 5000
- 0 ≤ `val` ≤ 1000
- 1 ≤ `k` ≤ number of nodes

## Hints
- Before reversing a group, check that it really has `k` nodes; otherwise you are done.
- Reversing one group is the plain Reverse Linked List loop, run for exactly `k` steps.
- For each group you need four nodes: the one before it, its first, its last, and the one after it. After the reverse, the old first node is the new "node before" for the next group.

## Approach
Use a `dummy` node before the head, and let `groupPrev` be the node just before the group being worked on (initially `dummy`).

Repeat:

1. **Look ahead** `k` nodes from `groupPrev` to find `kth`, the group's last node. If the list ends first, stop: the short tail stays as is.
2. Remember `groupNext = kth.next`.
3. **Reverse the group**: run the usual `prev`/`cur` loop starting with `prev = groupNext` and `cur = groupPrev.next`, until `cur` reaches `groupNext`. Starting `prev` at `groupNext` means the group's old first node ends up pointing to the rest of the list automatically.
4. **Reconnect**: the old first node (`first = groupPrev.next`, saved before step 3) is now the group's last. Set `groupPrev.next = kth` and `groupPrev = first`.

Each node is visited a constant number of times (once in the look-ahead, once in the reverse). Collecting nodes into an array and rebuilding works too but needs O(n) memory, and a recursive solution needs O(n/k) stack.

`k = 1` leaves the list unchanged; `k` equal to the length reverses the whole list.

## Complexity
O(n) time, O(1) extra space.

```python
def reverseKGroup(head, k):
    dummy = ListNode(0, head)
    group_prev = dummy
    while True:
        kth = group_prev
        for _ in range(k):
            kth = kth.next
            if not kth:
                return dummy.next
        group_next = kth.next
        first = group_prev.next
        prev, cur = group_next, first
        while cur is not group_next:
            nxt = cur.next
            cur.next = prev
            prev, cur = cur, nxt
        group_prev.next = kth
        group_prev = first
```

```javascript
function reverseKGroup(head, k) {
  const dummy = new ListNode(0, head);
  let groupPrev = dummy;
  for (;;) {
    let kth = groupPrev;
    for (let i = 0; i < k; i++) {
      kth = kth.next;
      if (!kth) return dummy.next;
    }
    const groupNext = kth.next, first = groupPrev.next;
    let prev = groupNext, cur = first;
    while (cur !== groupNext) {
      const nxt = cur.next;
      cur.next = prev;
      prev = cur;
      cur = nxt;
    }
    groupPrev.next = kth;
    groupPrev = first;
  }
}
```

```tests
[
  { "in": [[10, 20, 30, 40, 50], 2], "out": [20, 10, 40, 30, 50], "show": true },
  { "in": [[10, 20, 30, 40, 50], 3], "out": [30, 20, 10, 40, 50], "show": true },
  { "in": [[1, 2, 3, 4, 5], 1], "out": [1, 2, 3, 4, 5] },
  { "in": [[1, 2, 3, 4, 5], 5], "out": [5, 4, 3, 2, 1] },
  { "in": [[9], 1], "out": [9] },
  { "in": [[1, 2, 3, 4, 5, 6], 3], "out": [3, 2, 1, 6, 5, 4] },
  { "in": [[1, 2, 3, 4, 5, 6, 7, 8], 3], "out": [3, 2, 1, 6, 5, 4, 7, 8] },
  { "in": [[4, 4, 0, 0], 2], "out": [4, 4, 0, 0] }
]
```
