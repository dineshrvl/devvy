/**
 * Programs that run someone's solution on a problem's tests. Each prints one line per test,
 * `__PRACTICE__ {"i":0,"got":…,"ms":1.2}` or `{"i":0,"error":"…"}`, then the page compares the answers
 * (sameAnswer). Print statements in the solution still show, as the run's output. The same programs
 * check the reference solutions in practice.test.ts.
 */
import type { Problem, Test } from './_practiceTypes';

export const MARK = '__PRACTICE__ ';
export interface TestResult { i: number; got?: unknown; error?: string; ms?: number }

/** Results and the other printed lines of a run's output. */
export function readResults(stdout: string): { results: TestResult[]; printed: string } {
  const results: TestResult[] = []; const printed: string[] = [];
  for (const line of stdout.split('\n')) {
    if (line.startsWith(MARK)) { try { results.push(JSON.parse(line.slice(MARK.length))); } catch { printed.push(line); } }
    else printed.push(line);
  }
  return { results, printed: printed.join('\n').trim() };
}

const spec = (p: Problem) => ({ fn: p.fn, types: p.params.map((x) => x.type), returns: p.returns, inplace: p.inplace ?? null, design: p.design ?? null });

export function pythonProgram(p: Problem, code: string, tests: Test[]): string {
  return `import json, sys, time, math, collections, heapq, bisect, itertools, functools, re, string
from typing import *
from collections import defaultdict, deque, Counter, OrderedDict
from functools import lru_cache, cache
from heapq import heappush, heappop, heapify
# Deep recursion is fine on a real stack; WebAssembly's is small, so the browser keeps its own limit.
if sys.platform != "emscripten": sys.setrecursionlimit(10000)

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val; self.next = next
class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val; self.left = left; self.right = right

def __to_list(a):
    head = cur = ListNode()
    for v in a or []:
        cur.next = ListNode(v); cur = cur.next
    return head.next
def __from_list(n):
    out, seen = [], 0
    while n is not None and seen < 100000:
        out.append(n.val); n = n.next; seen += 1
    return out
def __to_tree(a):
    if not a or a[0] is None: return None
    root = TreeNode(a[0]); q = deque([root]); i = 1
    while q and i < len(a):
        n = q.popleft()
        if i < len(a) and a[i] is not None: n.left = TreeNode(a[i]); q.append(n.left)
        i += 1
        if i < len(a) and a[i] is not None: n.right = TreeNode(a[i]); q.append(n.right)
        i += 1
    return root
def __from_tree(r):
    out, q = [], deque([r])
    while q:
        n = q.popleft()
        if n is None: out.append(None); continue
        out.append(n.val); q.append(n.left); q.append(n.right)
    while out and out[-1] is None: out.pop()
    return out
def __in(v, t):
    if t == "ListNode": return __to_list(v)
    if t == "ListNode[]": return [__to_list(x) for x in v]
    if t == "TreeNode": return __to_tree(v)
    return v
def __out(v, t):
    if t == "ListNode": return __from_list(v)
    if t == "TreeNode": return __from_tree(v)
    if isinstance(v, ListNode): return __from_list(v)
    if isinstance(v, TreeNode): return __from_tree(v)
    if isinstance(v, tuple): return [__out(x, "") for x in v]
    if isinstance(v, list): return [__out(x, "") for x in v]
    if isinstance(v, float) and v.is_integer() and t in ("int", "int[]"): return int(v)
    return v

# ---- your code ----
${code}
# ---- end ----

__SPEC = json.loads(${JSON.stringify(JSON.stringify(spec(p)))})
__TESTS = json.loads(${JSON.stringify(JSON.stringify(tests))})
def __emit(d):
    print(${JSON.stringify(MARK)} + json.dumps(d, default=str), flush=True)
def __fn():
    name = __SPEC["fn"]
    g = globals()
    if name in g and callable(g[name]): return g[name]
    if "Solution" in g: return getattr(g["Solution"](), name)
    raise NameError(f"Define a function called {name} (or a class Solution with a method {name}).")
for __i, __t in enumerate(__TESTS):
    try:
        __t0 = time.perf_counter()
        if __SPEC["design"]:
            __cls = globals().get(__SPEC["design"])
            if __cls is None: raise NameError(f"Define a class called {__SPEC['design']}.")
            __obj, __got = None, []
            for __op, __a in zip(__t["ops"], __t["in"]):
                if __op == __SPEC["design"]: __obj = __cls(*__a); __got.append(None)
                else: __got.append(__out(getattr(__obj, __op)(*__a), ""))
        else:
            __args = [__in(a, t) for a, t in zip(__t["in"], __SPEC["types"])]
            __r = __fn()(*__args)
            __got = __out(__args[__SPEC["inplace"]], __SPEC["types"][__SPEC["inplace"]]) if __SPEC["inplace"] is not None else __out(__r, __SPEC["returns"])
        __emit({"i": __i, "got": __got, "ms": round((time.perf_counter() - __t0) * 1000, 2)})
    except Exception as __e:
        __emit({"i": __i, "error": f"{type(__e).__name__}: {__e}"})
`;
}

export function jsProgram(p: Problem, code: string, tests: Test[]): string {
  return `class ListNode { constructor(val = 0, next = null) { this.val = val; this.next = next; } }
class TreeNode { constructor(val = 0, left = null, right = null) { this.val = val; this.left = left; this.right = right; } }
const __toList = (a) => { const h = new ListNode(); let c = h; for (const v of a ?? []) { c.next = new ListNode(v); c = c.next; } return h.next; };
const __fromList = (n) => { const o = []; let s = 0; while (n && s++ < 100000) { o.push(n.val); n = n.next; } return o; };
const __toTree = (a) => { if (!a || !a.length || a[0] === null) return null; const r = new TreeNode(a[0]); const q = [r]; let i = 1;
  while (q.length && i < a.length) { const n = q.shift(); if (i < a.length && a[i] !== null) { n.left = new TreeNode(a[i]); q.push(n.left); } i++; if (i < a.length && a[i] !== null) { n.right = new TreeNode(a[i]); q.push(n.right); } i++; } return r; };
const __fromTree = (r) => { const o = []; const q = [r]; while (q.length) { const n = q.shift(); if (!n) { o.push(null); continue; } o.push(n.val); q.push(n.left, n.right); } while (o.length && o[o.length - 1] === null) o.pop(); return o; };
const __in = (v, t) => t === 'ListNode' ? __toList(v) : t === 'ListNode[]' ? v.map(__toList) : t === 'TreeNode' ? __toTree(v) : v;
const __out = (v, t) => t === 'ListNode' || v instanceof ListNode ? __fromList(v) : t === 'TreeNode' || v instanceof TreeNode ? __fromTree(v)
  : v instanceof Set ? [...v] : Array.isArray(v) ? v.map((x) => __out(x, '')) : v === undefined ? null : v;
const __SPEC = ${JSON.stringify(spec(p))};
const __TESTS = ${JSON.stringify(tests)};
const __emit = (d) => console.log(${JSON.stringify(MARK)} + JSON.stringify(d));
// ---- your code ----
${code}
// ---- end ----
;(() => {
  const __get = (n) => (n === __SPEC.design ? (typeof ${p.design ?? '__none'} !== 'undefined' ? ${p.design ?? '__none'} : undefined) : (typeof ${p.fn} !== 'undefined' ? ${p.fn} : undefined));
  for (let i = 0; i < __TESTS.length; i++) {
    const t = __TESTS[i];
    try {
      const t0 = performance.now(); let got;
      if (__SPEC.design) {
        const C = __get(__SPEC.design); if (typeof C !== 'function') throw new Error('Define a class called ' + __SPEC.design + '.');
        let obj = null; got = [];
        t.ops.forEach((op, k) => { if (op === __SPEC.design) { obj = new C(...t.in[k]); got.push(null); } else got.push(__out(obj[op](...t.in[k]), '')); });
      } else {
        const f = __get(__SPEC.fn); if (typeof f !== 'function') throw new Error('Define a function called ' + __SPEC.fn + '.');
        const args = t.in.map((a, k) => __in(structuredClone(a), __SPEC.types[k]));
        const r = f(...args);
        got = __SPEC.inplace !== null ? __out(args[__SPEC.inplace], __SPEC.types[__SPEC.inplace]) : __out(r, __SPEC.returns);
      }
      __emit({ i, got, ms: Math.round((performance.now() - t0) * 100) / 100 });
    } catch (e) { __emit({ i, error: String(e && e.message || e) }); }
  }
})();
`;
}
