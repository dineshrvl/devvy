import { defineTool } from '~/core/types';
import { CHEATSHEETS, OLD_REFERENCE, cheatAliasId } from './_cheatsheetMeta';

export default defineTool({
  id: 'cheatsheets', name: 'Cheatsheets', category: 'developer', icon: 'BookOpen',
  // Go, Rust and Java examples run on the engine; everything else runs here.
  usesBackendWhenAvailable: true,
  description: 'Short, current cheat sheets for 64 languages, tools and formats: Git, Docker, kubectl, SQL, Python, Spring Boot, Kafka, ClickHouse, nginx, PromQL, Jira JQL, Excel formulas, subnetting, data structures and algorithms and more. Search every sheet at once, copy any example, and run the safe ones (JavaScript, TypeScript, Python, SQL, regex, jq, JSON, YAML, cron, HTML, CSS, Markdown) right in the browser.',
  help: {
    summary: 'A cheat sheet is a page of the commands and syntax you look up most often. Pick a technology on the left, or search all sheets at once for a task such as "undo commit", "port forward" or "group by".',
    steps: [
      'Choose a sheet from the list on the left, grouped into Languages, Web, Tools, Data, Cloud, Networking, Formats, Productivity and Computer science. Jump to a section with the buttons at the top.',
      'Or type in the search box: every word must appear in an example, its title, its note or its section. Results come from all sheets.',
      'Copy an example with the copy button beside it.',
      'Where an example has a Run, Test, Preview or Next runs button, open it to edit the example and see its result.',
    ],
    notes: [
      'JavaScript runs in a sandboxed worker; TypeScript is compiled first. Python and the SQL examples (in SQLite) run in the browser with Pyodide, which is downloaded the first time.',
      'The SQL and pandas sheets use a small sample data set, shown under "Sample data the examples use". Postgres and MySQL specific syntax is copy only.',
      'Regex examples open a live tester, jq examples run on the sample JSON, cron examples list the next runs in your time zone, and HTML and CSS examples render in a sandboxed preview.',
      'Go, Rust and Java programs run on the Devvy engine with the compiler installed on your computer.',
      'Shell, Git, Docker, kubectl, cloud CLI and network commands are never run: copy them and run them yourself. Read commands that delete or overwrite before you run them.',
      'Each sheet is loaded only when you open it, and the last sheet you viewed is reopened next time.',
    ],
  },
  keywords: ['cheat sheet', 'cheatsheet', 'reference', 'syntax', 'commands', 'quick reference', 'lookup', 'http status codes', 'http headers', 'mime types', 'git commands', 'kubectl', 'docker commands', 'keyboard shortcuts', 'excel formulas', 'jql', 'subnetting', 'big o'],
  view: () => import('./_CheatsheetsView'),
  savesState: true,
  aliases: [
    ...Object.entries(OLD_REFERENCE).map(([id, o]) => ({ id, name: o.name, keywords: ['reference', 'lookup'] })),
    ...CHEATSHEETS.map((m) => ({ id: cheatAliasId(m.id), name: `${m.name} cheat sheet`, keywords: [...m.keywords, 'cheat sheet'] })),
  ],
});
