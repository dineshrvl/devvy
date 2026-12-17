---
num: 102
slug: binary-tree-level-order-traversal
title: Binary Tree Level Order Traversal
difficulty: Medium
topics: Tree, Breadth-First Search, Binary Tree
pattern: Tree BFS
signature: levelOrder(root: TreeNode) -> int[][]
---
You are given the root of a binary tree. Return its values grouped by level: one list for the root's level, one for the next level down, and so on, each read from left to right.

Each node has a value `val` and two children, `left` and `right`. In the tests a tree is written level by level, left to right, with `null` where a child is missing: `[1,2,3,4,null,null,5]` is a root `1` with children `2` and `3`, where `2` has a left child `4` and `3` has a right child `5`. Its levels are `[[1],[2,3],[4,5]]`. An empty tree is `[]` and has no levels.

## Constraints
- 0 ≤ number of nodes ≤ 2000
- −1000 ≤ `val` ≤ 1000

## Hints
- A queue visits nodes in exactly the order the levels list them.
- The hard part is knowing where one level stops and the next starts.
- At the start of each round, the queue holds exactly one level: note its size and take that many nodes.

## Approach
Breadth-first search with a queue, processed one level at a time:

1. If the tree is empty, return `[]`. Otherwise put the root in the queue.
2. While the queue is not empty, let `k` be its current length — these `k` nodes are the whole current level.
3. Take out `k` nodes, record their values in a new list, and add each one's non-empty children to the back of the queue.
4. Append that list to the answer.

Children added during a round are not taken out until the next round, because you only take `k` nodes. A DFS also works: pass the depth down, and append each value to `levels[depth]` (creating the list the first time a depth is reached); visiting left before right keeps each level in order.

## Complexity
O(n) time, O(w) extra space for the queue (w = widest level, up to about n/2).

```python
from collections import deque

def levelOrder(root):
    if root is None:
        return []
    out, q = [], deque([root])
    while q:
        level = []
        for _ in range(len(q)):
            node = q.popleft()
            level.append(node.val)
            if node.left:
                q.append(node.left)
            if node.right:
                q.append(node.right)
        out.append(level)
    return out
```

```javascript
function levelOrder(root) {
  if (!root) return [];
  const out = [];
  let level = [root];
  while (level.length) {
    out.push(level.map((n) => n.val));
    const next = [];
    for (const n of level) {
      if (n.left) next.push(n.left);
      if (n.right) next.push(n.right);
    }
    level = next;
  }
  return out;
}
```

```tests
[
  { "in": [[3, 9, 20, null, null, 15, 7]], "out": [[3], [9, 20], [15, 7]], "show": true },
  { "in": [[1, 2, 3, 4, null, null, 5]], "out": [[1], [2, 3], [4, 5]], "show": true },
  { "in": [[1]], "out": [[1]] },
  { "in": [[]], "out": [] },
  { "in": [[1, null, 2, null, 3]], "out": [[1], [2], [3]] },
  { "in": [[0, -1, 1, -2, null, null, 2]], "out": [[0], [-1, 1], [-2, 2]] },
  { "in": [[1, 2, 3, 4, 5, 6, 7, 8]], "out": [[1], [2, 3], [4, 5, 6, 7], [8]] }
]
```
