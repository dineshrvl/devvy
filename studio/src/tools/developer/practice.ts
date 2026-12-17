import { defineTool } from '~/core/types';

export default defineTool({
  id: 'coding-practice', name: 'Coding practice', category: 'developer', icon: 'GraduationCap',
  // JavaScript runs in a worker here. Python runs on the engine when the app has one, else in the browser.
  usesBackendWhenAvailable: true,
  description: '100 classic coding-interview problems to solve in Python or JavaScript: an editor, tests that check your answer, hints one at a time, a walkthrough and reference solutions. Practice, Learn and timed Interview modes, with your progress kept on this computer.',
  help: {
    summary: 'Pick a problem on the left, write your solution in the editor, then Run (the examples) or Submit (every test). Problems are grouped by the pattern they teach, from hash maps and two pointers to dynamic programming.',
    steps: [
      'Choose a problem, or filter by difficulty, pattern and status (not started, attempted, solved). The shuffle button picks a random unsolved one.',
      'Choose Python or JavaScript above the editor. The starter code has the function to write; keep its name.',
      'Run checks the examples; Submit runs every test and marks the problem solved when they all pass. Ctrl+Enter submits.',
      'Stuck? Open the hints one at a time, then the Solution tab for the walkthrough and both reference solutions.',
      'Learn mode shows the hints, walkthrough and solution beside the problem. Interview mode starts a timer (15, 30 or 45 minutes by difficulty) and hides hints and solution until you solve it, give up or run out of time.',
    ],
    notes: [
      'JavaScript runs in a sandboxed worker inside Devvy. Python runs on the Devvy engine in the desktop app and the VS Code extension, and in the browser (Pyodide, downloaded once after you agree) in the web app. No Python has to be installed.',
      'The statements, hints, walkthroughs and solutions are written for Devvy in its own words. The problems are the well-known ones, so each keeps its usual title and number and links to the same problem on LeetCode for people who want to practise there too. Devvy is not affiliated with LeetCode.',
      'Each run starts clean: nothing defined in an earlier run is still there. A run is stopped after 10 seconds (JavaScript) or 20 seconds (Python).',
      'Your code and progress are kept on this computer, per problem and language.',
    ],
  },
  keywords: ['leetcode', 'interview', 'coding interview', 'algorithms', 'data structures', 'dsa', 'practice', 'problems', 'interview prep', 'students', 'dynamic programming', 'two sum'],
  view: () => import('./_PracticeView'),
});
