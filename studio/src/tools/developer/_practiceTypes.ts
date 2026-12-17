/**
 * Coding practice problems: one Markdown file each in _practice/<NNNN>-<slug>.md. The statements,
 * hints, walkthroughs and solutions are written for Devvy (never copied from LeetCode); each file
 * links the matching LeetCode problem for people who want to practise there too.
 *
 *   ---
 *   num: 1                                 LeetCode's number (for the link and the order)
 *   slug: two-sum
 *   title: Two Sum
 *   difficulty: Easy | Medium | Hard
 *   topics: Array, Hash Table              comma separated
 *   pattern: Hash map                      the technique to learn (groups the list)
 *   signature: twoSum(nums: int[], target: int) -> int[]
 *   compare: exact | unordered | unordered-deep | float     optional, default exact
 *   inplace: 0                             optional: the answer is argument 0 after the call (-> void)
 *   design: LRUCache                       optional: a class problem (see below)
 *   ---
 *   Statement (Markdown paragraphs, lists, `code`).
 *   ## Constraints        (optional; a list)
 *   ## Hints              (a list; shown one at a time)
 *   ## Approach           (Markdown; the walkthrough)
 *   ## Complexity         (one line or a list)
 *   ```python             the solution: a function with the signature's name (or class for design)
 *   ```javascript         the same in JavaScript
 *   ```tests              JSON: [{ "in": [args...], "out": expected, "show"?: true }]
 *                         design: [{ "ops": ["LRUCache","put","get"], "in": [[2],[1,1],[1]], "out": [null,null,1] }]
 *
 * Types in a signature: int, float, bool, str, and lists of them (int[], int[][], str[]); ListNode and
 * TreeNode (written in tests as LeetCode-style arrays: [1,2,3] and [3,9,20,null,null,15,7]); ListNode[].
 */
export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type Compare = 'exact' | 'unordered' | 'unordered-deep' | 'float';
export interface Param { name: string; type: string }
export interface Test { in: unknown[]; out: unknown; show?: boolean; ops?: string[] }
export interface Problem {
  num: number; slug: string; title: string; difficulty: Difficulty;
  topics: string[]; pattern: string;
  fn: string; params: Param[]; returns: string;
  compare: Compare; inplace?: number; design?: string;
  statement: string; constraints: string[]; hints: string[]; approach: string; complexity: string;
  solutions: { python: string; javascript: string };
  tests: Test[];
}
export const DIFFICULTIES: Difficulty[] = ['Easy', 'Medium', 'Hard'];
const COMPARES = new Set(['exact', 'unordered', 'unordered-deep', 'float']);
export const leetcodeUrl = (p: Pick<Problem, 'slug'>) => `https://leetcode.com/problems/${p.slug}/`;

export function parseSignature(sig: string): { fn: string; params: Param[]; returns: string } {
  const m = /^\s*(\w+)\s*\((.*)\)\s*(?:->\s*(.+?))?\s*$/.exec(sig);
  if (!m) throw new Error(`bad signature ${sig}`);
  const params = m[2].trim() ? m[2].split(',').map((p) => {
    const [name, type] = p.split(':').map((s) => s.trim());
    if (!name || !type) throw new Error(`bad parameter "${p}" in ${sig}`);
    return { name, type };
  }) : [];
  return { fn: m[1], params, returns: (m[3] ?? 'void').trim() };
}

export function parseProblem(file: string, src: string): Problem {
  const fail = (msg: string): never => { throw new Error(`Practice problem ${file}: ${msg}`); };
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  if (lines[0] !== '---') fail('no front matter');
  const fm: Record<string, string> = {};
  let i = 1;
  for (; i < lines.length && lines[i] !== '---'; i++) {
    const m = /^(\w+):\s*(.*)$/.exec(lines[i]);
    if (!m) fail(`bad front matter line "${lines[i]}"`);
    fm[m![1]] = m![2].trim();
  }
  for (const k of ['num', 'slug', 'title', 'difficulty', 'topics', 'pattern', 'signature']) if (!fm[k]) fail(`front matter needs ${k}`);
  if (!['Easy', 'Medium', 'Hard'].includes(fm.difficulty)) fail(`difficulty ${fm.difficulty}`);
  const compare = (fm.compare || 'exact') as Compare;
  if (!COMPARES.has(compare)) fail(`compare ${compare}`);
  const sig = parseSignature(fm.signature);
  // Body: statement, then ## sections; code fences anywhere after the statement.
  const sections: Record<string, string[]> = { statement: [] };
  let cur = 'statement';
  const code: Record<string, string> = {};
  for (i++; i < lines.length; i++) {
    const l = lines[i];
    const fence = /^```\s*(\w+)\s*$/.exec(l);
    if (fence) {
      const body: string[] = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i]);
      if (i >= lines.length) fail(`unclosed ${fence[1]} block`);
      if (['python', 'javascript', 'tests'].includes(fence[1])) { if (code[fence[1]] !== undefined) fail(`two ${fence[1]} blocks`); code[fence[1]] = body.join('\n'); }
      else (sections[cur] ??= []).push('```' + fence[1], ...body, '```');
      continue;
    }
    const h = /^##\s+(.*)$/.exec(l);
    if (h) { cur = h[1].trim().toLowerCase(); sections[cur] ??= []; continue; }
    (sections[cur] ??= []).push(l);
  }
  const text = (k: string) => (sections[k] ?? []).join('\n').trim();
  const items = (k: string) => text(k).split('\n').map((s) => s.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean);
  for (const k of ['python', 'javascript', 'tests']) if (code[k] === undefined) fail(`needs a \`\`\`${k} block`);
  let tests: Test[] = [];
  try { tests = JSON.parse(code.tests); } catch (e) { fail(`tests are not JSON: ${(e as Error).message}`); }
  if (!Array.isArray(tests) || tests.length < 3) fail('needs at least 3 tests');
  if (!tests.some((t) => t.show)) tests.slice(0, 2).forEach((t) => { t.show = true; });
  const p: Problem = {
    num: Number(fm.num), slug: fm.slug, title: fm.title, difficulty: fm.difficulty as Difficulty,
    topics: fm.topics.split(',').map((s) => s.trim()).filter(Boolean), pattern: fm.pattern,
    ...sig, compare, inplace: fm.inplace !== undefined ? Number(fm.inplace) : undefined, design: fm.design || undefined,
    statement: text('statement'), constraints: items('constraints'), hints: items('hints'), approach: text('approach'), complexity: text('complexity'),
    solutions: { python: code.python.trimEnd() + '\n', javascript: code.javascript.trimEnd() + '\n' }, tests,
  };
  if (!p.statement) fail('no statement');
  if (!p.hints.length) fail('no hints');
  if (!p.approach) fail('no approach');
  if (!Number.isInteger(p.num) || p.num < 1) fail('num must be a positive whole number');
  return p;
}

/** Starter code for a language: the signature with an empty body. */
export function starter(p: Problem, lang: 'python' | 'javascript'): string {
  const args = p.params.map((x) => x.name).join(', ');
  const doc = p.params.map((x) => `${x.name}: ${x.type}`).join(', ');
  if (p.design) {
    return lang === 'python'
      ? `class ${p.design}:\n    def __init__(self${args ? `, ${args}` : ''}):\n        pass\n\n    # Add the methods the problem describes.\n`
      : `class ${p.design} {\n  constructor(${args}) {\n  }\n\n  // Add the methods the problem describes.\n}\n`;
  }
  const helpers = needsList(p) ? (lang === 'python' ? '# class ListNode: val, next   (provided)\n' : '// class ListNode { val, next }   (provided)\n') : '';
  const treeHelp = needsTree(p) ? (lang === 'python' ? '# class TreeNode: val, left, right   (provided)\n' : '// class TreeNode { val, left, right }   (provided)\n') : '';
  return lang === 'python'
    ? `${helpers}${treeHelp}def ${p.fn}(${args}):\n    # ${doc} -> ${p.returns}\n    pass\n`
    : `${helpers}${treeHelp}/**\n * ${doc} -> ${p.returns}\n */\nfunction ${p.fn}(${args}) {\n\n}\n`;
}
const allTypes = (p: Problem) => [...p.params.map((x) => x.type), p.returns].join(' ');
export const needsList = (p: Problem) => /ListNode/.test(allTypes(p));
export const needsTree = (p: Problem) => /TreeNode/.test(allTypes(p));

/** Is `got` the expected answer, by the problem's compare rule? */
export function sameAnswer(p: Pick<Problem, 'compare'>, got: unknown, want: unknown): boolean {
  const canon = (v: unknown, deep: boolean): unknown => {
    if (!Array.isArray(v)) return v;
    const items = v.map((x) => (deep ? canon(x, true) : x));
    return items.map((x) => JSON.stringify(x)).sort();
  };
  if (p.compare === 'float') {
    const near = (a: unknown, b: unknown): boolean => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(b))
      : Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => near(x, b[i])) : JSON.stringify(a) === JSON.stringify(b));
    return near(got, want);
  }
  if (p.compare === 'unordered') return JSON.stringify(canon(got, false)) === JSON.stringify(canon(want, false));
  if (p.compare === 'unordered-deep') return JSON.stringify(canon(got, true)) === JSON.stringify(canon(want, true));
  return JSON.stringify(got) === JSON.stringify(want);
}

/** The learning path: sections in the order to study them, each a set of patterns. */
export const SECTIONS: [string, string[]][] = [
  ['Arrays and hashing', ['Hash map', 'Hash set', 'Bucket sort', 'Boyer–Moore voting', 'Cyclic sort / index marking', 'Prefix sum', 'String scanning', 'Array manipulation']],
  ['Two pointers', ['Two pointers', 'Fast and slow pointers']],
  ['Sliding window', ['Sliding window', 'Monotonic deque']],
  ['Stack', ['Stack', 'Monotonic stack']],
  ['Binary search', ['Binary search']],
  ['Linked lists', ['Linked list pointers', 'Dummy head']],
  ['Trees', ['Tree DFS', 'Tree BFS', 'BST property']],
  ['Tries', ['Trie']],
  ['Heaps', ['Heap']],
  ['Intervals and greedy', ['Intervals', 'Greedy']],
  ['Backtracking', ['Backtracking']],
  ['Graphs', ['Graph DFS', 'Graph BFS', 'Multi-source BFS', 'Topological sort']],
  ['1-D dynamic programming', ['1-D dynamic programming', "Kadane's algorithm", 'Knapsack', 'Expand around center']],
  ['2-D dynamic programming', ['2-D dynamic programming']],
  ['Bits and math', ['Bit manipulation']],
  ['Matrices', ['Matrix']],
  ['Design', ['Design']],
];
/** The section a problem belongs to (divide and conquer goes with its data structure). */
export function sectionOf(p: Pick<Problem, 'pattern' | 'topics'>): string {
  if (p.pattern === 'Divide and conquer') return p.topics.some((t) => /tree/i.test(t)) ? 'Trees' : 'Linked lists';
  return SECTIONS.find(([, pats]) => pats.includes(p.pattern))?.[0] ?? 'More';
}
