---
num: 234
slug: palindrome-linked-list
title: Palindrome Linked List
difficulty: Easy
topics: Linked List, Two Pointers, Stack, Recursion
pattern: Fast and slow pointers
signature: isPalindrome(head: ListNode) -> bool
---
You are given the head of a singly linked list. Return `true` if the values read the same from front to back as from back to front, and `false` otherwise.

Try to do it in O(n) time with only O(1) extra space.

## Constraints
- 1 ≤ number of nodes ≤ 10⁵
- 0 ≤ `val` ≤ 9

## Hints
- The easy route copies the values into an array and compares it with its reverse. That is O(n) extra space; can you avoid it?
- You would like to walk the second half backwards. What if you reversed it in place?
- To find the middle in one pass, move one pointer one step and another two steps at a time.

## Approach
Copying the values into an array and checking `arr == arr[::-1]` is simple and O(n) time, but uses O(n) memory. To use O(1):

1. **Find the middle** with fast and slow pointers: `slow` moves one node, `fast` two. When `fast` reaches the end, `slow` is at the start of the second half (for an odd length, the middle node, which can belong to either half since it is compared with itself or skipped).
2. **Reverse the second half** in place, starting from `slow` (the same three-pointer loop as Reverse Linked List).
3. **Compare** the first half from `head` and the reversed second half node by node. Any mismatch means `false`.

Walking the reversed half until it ends is enough: it is never longer than the first half. In production code you would reverse the second half back afterwards so the caller's list is unchanged.

## Complexity
O(n) time, O(1) extra space.

```python
def isPalindrome(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    prev = None
    while slow:
        slow.next, prev, slow = prev, slow, slow.next
    a, b = head, prev
    while b:
        if a.val != b.val:
            return False
        a, b = a.next, b.next
    return True
```

```javascript
function isPalindrome(head) {
  let slow = head, fast = head;
  while (fast && fast.next) { slow = slow.next; fast = fast.next.next; }
  let prev = null;
  while (slow) { const nxt = slow.next; slow.next = prev; prev = slow; slow = nxt; }
  let a = head, b = prev;
  while (b) {
    if (a.val !== b.val) return false;
    a = a.next; b = b.next;
  }
  return true;
}
```

```tests
[
  { "in": [[1, 2, 3, 2, 1]], "out": true, "show": true },
  { "in": [[1, 2, 2, 1]], "out": true, "show": true },
  { "in": [[1, 2]], "out": false, "show": true },
  { "in": [[7]], "out": true },
  { "in": [[3, 3]], "out": true },
  { "in": [[1, 2, 3, 1]], "out": false },
  { "in": [[1, 0, 0, 0]], "out": false },
  { "in": [[9, 8, 7, 8, 9, 9]], "out": false },
  { "in": [[0, 1, 0, 1, 0]], "out": true }
]
```
