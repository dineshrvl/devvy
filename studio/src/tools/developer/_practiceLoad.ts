/** All practice problems, parsed (only the Coding practice screen imports this). */
import { parseProblem, type Problem } from './_practiceTypes';

const files = import.meta.glob<string>('./_practice/*.md', { query: '?raw', import: 'default', eager: true });
let cache: { problems: Problem[]; errors: string[] } | null = null;
export function allProblems() {
  if (!cache) {
    const problems: Problem[] = []; const errors: string[] = [];
    for (const [f, src] of Object.entries(files)) { try { problems.push(parseProblem(f.replace(/^.*\//, ''), src)); } catch (e) { errors.push((e as Error).message); } }
    problems.sort((a, b) => a.num - b.num);
    cache = { problems, errors };
  }
  return cache;
}
