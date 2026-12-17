---
num: 207
slug: course-schedule
title: Course Schedule
difficulty: Medium
topics: Depth-First Search, Breadth-First Search, Graph, Topological Sort
pattern: Topological sort
signature: canFinish(numCourses: int, prerequisites: int[][]) -> bool
---
There are `numCourses` courses, numbered `0` to `numCourses − 1`. Each pair `[a, b]` in `prerequisites` means you must finish course `b` before you can take course `a`. Return `true` if it is possible to finish every course, otherwise `false`.

## Constraints
- 1 ≤ `numCourses` ≤ 2000
- 0 ≤ number of pairs ≤ 5000
- 0 ≤ `a`, `b` < `numCourses`, and no pair appears twice.

## Hints
- Draw the courses as a directed graph, with an arrow from each prerequisite to the course that needs it. When is finishing impossible?
- It is impossible exactly when the graph has a cycle: the courses in it all wait on each other.
- Kahn's algorithm: repeatedly take a course with no unfinished prerequisites. If you manage to take all of them, there is no cycle.

## Approach
Build a graph with an edge `b → a` for each pair, and count each course's **in-degree** (how many prerequisites it still waits for).

**Kahn's algorithm (BFS).** Put every course with in-degree 0 in a queue — these can be taken now. Repeatedly take one out, count it as finished, and lower the in-degree of each course it unlocks; any that drop to 0 join the queue. If the number finished equals `numCourses`, every course can be taken. If not, the leftover courses all sit on or behind a cycle, because none of them ever reaches in-degree 0.

**DFS alternative.** Colour each course white (unseen), grey (on the current DFS path) or black (done). Reaching a grey course again means you have walked round a cycle. Kahn's version avoids deep recursion and also produces a valid course order for free.

## Complexity
O(V + E) time and space, where V = `numCourses` and E = number of pairs.

```python
from collections import deque

def canFinish(numCourses, prerequisites):
    unlocks = [[] for _ in range(numCourses)]
    indeg = [0] * numCourses
    for a, b in prerequisites:
        unlocks[b].append(a)
        indeg[a] += 1
    q = deque(i for i in range(numCourses) if indeg[i] == 0)
    done = 0
    while q:
        c = q.popleft()
        done += 1
        for nxt in unlocks[c]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                q.append(nxt)
    return done == numCourses
```

```javascript
function canFinish(numCourses, prerequisites) {
  const unlocks = Array.from({ length: numCourses }, () => []);
  const indeg = new Array(numCourses).fill(0);
  for (const [a, b] of prerequisites) {
    unlocks[b].push(a);
    indeg[a]++;
  }
  const stack = [];
  for (let i = 0; i < numCourses; i++) if (indeg[i] === 0) stack.push(i);
  let done = 0;
  while (stack.length) {
    const c = stack.pop();
    done++;
    for (const next of unlocks[c]) if (--indeg[next] === 0) stack.push(next);
  }
  return done === numCourses;
}
```

```tests
[
  { "in": [2, [[1, 0]]], "out": true, "show": true },
  { "in": [2, [[1, 0], [0, 1]]], "out": false, "show": true },
  { "in": [1, []], "out": true },
  { "in": [4, [[1, 0], [2, 1], [3, 2]]], "out": true },
  { "in": [4, [[1, 0], [2, 1], [3, 2], [1, 3]]], "out": false },
  { "in": [5, [[1, 0], [2, 0], [3, 1], [3, 2], [4, 3]]], "out": true },
  { "in": [6, [[1, 0], [2, 1], [0, 2], [4, 3]]], "out": false },
  { "in": [3, []], "out": true }
]
```
