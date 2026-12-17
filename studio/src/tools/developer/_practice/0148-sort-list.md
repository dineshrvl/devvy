---
num: 148
slug: sort-list
title: Sort List
difficulty: Medium
topics: Linked List, Two Pointers, Divide and Conquer, Sorting, Merge Sort
pattern: Divide and conquer
signature: sortList(head: ListNode) -> ListNode
---
You are given the head of a singly linked list. Sort the nodes into ascending order by value and return the new head.

Aim for O(n log n) time. As a stretch goal, use only O(1) extra memory.

## Constraints
- 0 ≤ number of nodes ≤ 5 × 10⁴
- −10⁵ ≤ `val` ≤ 10⁵

## Hints
- Which O(n log n) sort does not need random access by index?
- Merge sort fits linked lists well: merging two sorted lists needs no extra memory at all.
- Split the list in half with fast and slow pointers, sort each half, then merge them.

## Approach
Copying the values to an array, sorting, and writing them back works, but it uses O(n) memory and dodges the point. Quick sort is awkward without indexes, and insertion sort is O(n²).

**Merge sort** is the natural fit:

1. If the list has 0 or 1 nodes, it is already sorted.
2. Find the middle with slow/fast pointers. Start `fast` one node ahead (`fast = head.next`) so that for a 2-node list `slow` stops on the first node; then cut the list with `mid = slow.next; slow.next = None`.
3. Sort both halves recursively.
4. Merge them with a dummy head (the same routine as Merge Two Sorted Lists).

The recursion is log n deep, so it uses O(log n) stack. For truly O(1) memory, do it **bottom-up**: merge runs of length 1, then 2, then 4, … across the whole list, splicing the merged runs back together, until a run covers the whole list.

## Complexity
O(n log n) time, O(log n) extra space for the recursion (O(1) with the bottom-up version).

```python
def sortList(head):
    if not head or not head.next:
        return head
    slow, fast = head, head.next
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    mid, slow.next = slow.next, None
    a, b = sortList(head), sortList(mid)
    dummy = tail = ListNode()
    while a and b:
        if a.val <= b.val:
            tail.next, a = a, a.next
        else:
            tail.next, b = b, b.next
        tail = tail.next
    tail.next = a or b
    return dummy.next
```

```javascript
function sortList(head) {
  if (!head || !head.next) return head;
  let slow = head, fast = head.next;
  while (fast && fast.next) { slow = slow.next; fast = fast.next.next; }
  const mid = slow.next;
  slow.next = null;
  let a = sortList(head), b = sortList(mid);
  const dummy = new ListNode();
  let tail = dummy;
  while (a && b) {
    if (a.val <= b.val) { tail.next = a; a = a.next; }
    else { tail.next = b; b = b.next; }
    tail = tail.next;
  }
  tail.next = a ?? b;
  return dummy.next;
}
```

```tests
[
  { "in": [[5, 1, 4, 2]], "out": [1, 2, 4, 5], "show": true },
  { "in": [[-2, 7, 0, 3, -8]], "out": [-8, -2, 0, 3, 7], "show": true },
  { "in": [[]], "out": [] },
  { "in": [[8]], "out": [8] },
  { "in": [[2, 1]], "out": [1, 2] },
  { "in": [[3, 1, 3, 2, 1, 2]], "out": [1, 1, 2, 2, 3, 3] },
  { "in": [[1, 2, 3, 4, 5]], "out": [1, 2, 3, 4, 5] },
  { "in": [[9, 7, 5, 3, 1, -1, -3]], "out": [-3, -1, 1, 3, 5, 7, 9] }
]
```
