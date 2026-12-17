---
num: 23
slug: merge-k-sorted-lists
title: Merge k Sorted Lists
difficulty: Hard
topics: Linked List, Divide and Conquer, Heap (Priority Queue), Merge Sort
pattern: Heap
signature: mergeKLists(lists: ListNode[]) -> ListNode
---
You are given an array of `k` linked lists, each already sorted in ascending order. Merge them all into one sorted linked list and return its head.

The array may be empty, and any of the lists may be empty. In the tests the input is an array of lists, such as `[[1,4],[2,3]]`.

## Constraints
- 0 ≤ `k` ≤ 10⁴
- 0 ≤ nodes in each list ≤ 500, and at most 10⁴ nodes in total
- −10⁴ ≤ `val` ≤ 10⁴

## Hints
- The next node of the answer is always the smallest among the `k` current front nodes.
- Scanning all `k` fronts for every node costs O(k) each time. What structure gives you the smallest of a changing set quickly?
- A min-heap of the front nodes: pop the smallest, append it, and push its successor.

## Approach
Several approaches work, with different costs (`N` is the total number of nodes):

- Collect every value, sort, rebuild: O(N log N), ignores the sorting you were given.
- Merge the lists one at a time into a growing result: O(N·k), because early nodes are re-walked again and again.
- **Min-heap** of the `k` front nodes: O(N log k).
- Divide and conquer (merge pairs of lists, then pairs of results, …): also O(N log k).

With a heap: push the head of every non-empty list. Then repeatedly pop the smallest node, attach it to the answer's tail (behind a dummy head), and if that node has a `next`, push it. The heap never holds more than `k` nodes, so each push and pop costs O(log k).

In Python, put `(val, i, node)` in the heap. The index `i` breaks ties, because nodes themselves cannot be compared. JavaScript has no built-in heap, so the solution includes a small binary heap keyed on `val`.

## Complexity
O(N log k) time, O(k) extra space for the heap.

```python
import heapq

def mergeKLists(lists):
    heap = [(node.val, i, node) for i, node in enumerate(lists) if node]
    heapq.heapify(heap)
    dummy = tail = ListNode()
    while heap:
        _, i, node = heapq.heappop(heap)
        tail.next = tail = node
        if node.next:
            heapq.heappush(heap, (node.next.val, i, node.next))
    return dummy.next
```

```javascript
function mergeKLists(lists) {
  const heap = [];
  const push = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].val <= heap[i].val) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l].val < heap[m].val) m = l;
        if (r < heap.length && heap[r].val < heap[m].val) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const node of lists) if (node) push(node);
  const dummy = new ListNode();
  let tail = dummy;
  while (heap.length) {
    const node = pop();
    tail.next = node;
    tail = node;
    if (node.next) push(node.next);
  }
  return dummy.next;
}
```

```tests
[
  { "in": [[[2, 5, 9], [1, 6], [3, 4, 10]]], "out": [1, 2, 3, 4, 5, 6, 9, 10], "show": true },
  { "in": [[]], "out": [], "show": true },
  { "in": [[[]]], "out": [] },
  { "in": [[[], [7], []]], "out": [7] },
  { "in": [[[2, 8, 9]]], "out": [2, 8, 9] },
  { "in": [[[-5, 0, 5], [-10, 10], [-3, -2, -1]]], "out": [-10, -5, -3, -2, -1, 0, 5, 10] },
  { "in": [[[1, 1], [1], [1, 1, 1]]], "out": [1, 1, 1, 1, 1, 1] },
  { "in": [[[10], [9], [8], [7], [6]]], "out": [6, 7, 8, 9, 10] }
]
```
