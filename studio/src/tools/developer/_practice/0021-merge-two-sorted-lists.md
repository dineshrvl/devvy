---
num: 21
slug: merge-two-sorted-lists
title: Merge Two Sorted Lists
difficulty: Easy
topics: Linked List, Recursion
pattern: Dummy head
signature: mergeTwoLists(list1: ListNode, list2: ListNode) -> ListNode
---
You are given the heads of two singly linked lists, `list1` and `list2`. Each list is already sorted from smallest to largest. Join them into one sorted list by relinking the existing nodes (no need to make new ones), and return the head of the result.

Either list may be empty. In the tests a list is written as an array: `[1,2,3]`.

## Constraints
- 0 ≤ nodes in each list ≤ 50
- −100 ≤ `val` ≤ 100
- Both lists are sorted in non-decreasing order.

## Hints
- At every step the next node of the answer is the smaller of the two current front nodes.
- Deciding what the *first* node is gets fiddly. A placeholder node in front of the answer removes that special case.
- When one list runs out, the rest of the other list is already sorted: attach it in one step.

## Approach
Make a **dummy** node and a `tail` pointer that starts at it. While both lists still have nodes, compare their fronts, hook the smaller one onto `tail.next`, advance that list, and move `tail` forward.

When one list is empty, the other one (possibly empty too) is already in order and every value in it is at least as big as everything placed so far, so `tail.next = list1 or list2` finishes the job. The answer starts at `dummy.next`.

The dummy node is the key trick: without it you need a separate branch to choose the head, and another to handle an empty input. A brute force alternative is to copy all values into an array, sort, and rebuild the list, which costs O((n+m) log(n+m)) and ignores the fact that the inputs are sorted.

A recursive version also works (the smaller head, followed by the merge of the rest) but uses O(n+m) stack space.

## Complexity
O(n + m) time, O(1) extra space.

```python
def mergeTwoLists(list1, list2):
    dummy = tail = ListNode()
    while list1 and list2:
        if list1.val <= list2.val:
            tail.next, list1 = list1, list1.next
        else:
            tail.next, list2 = list2, list2.next
        tail = tail.next
    tail.next = list1 or list2
    return dummy.next
```

```javascript
function mergeTwoLists(list1, list2) {
  const dummy = new ListNode();
  let tail = dummy;
  while (list1 && list2) {
    if (list1.val <= list2.val) { tail.next = list1; list1 = list1.next; }
    else { tail.next = list2; list2 = list2.next; }
    tail = tail.next;
  }
  tail.next = list1 ?? list2;
  return dummy.next;
}
```

```tests
[
  { "in": [[1, 3, 5], [2, 4, 6]], "out": [1, 2, 3, 4, 5, 6], "show": true },
  { "in": [[2, 2, 7], [1, 8]], "out": [1, 2, 2, 7, 8], "show": true },
  { "in": [[], []], "out": [] },
  { "in": [[], [0]], "out": [0] },
  { "in": [[5], []], "out": [5] },
  { "in": [[-10, -3, 0], [-5, 7, 8, 9]], "out": [-10, -5, -3, 0, 7, 8, 9] },
  { "in": [[1, 1, 1], [1, 1]], "out": [1, 1, 1, 1, 1] },
  { "in": [[10, 20], [1, 2, 3]], "out": [1, 2, 3, 10, 20] }
]
```
