import { defineTool } from '~/core/types';

export default defineTool({
  id: 'json-explorer', name: 'JSON Studio', category: 'data', icon: 'ListTree',
  description: 'Explore, edit, query and repair JSON. Tree with in-place editing and undo, table view for arrays, queries in jq, JSONata, JSONPath and JMESPath, sorting, and repair of broken JSON. Reads JSON5, JSONC and JSON Lines. Files of 50 MB and more are parsed in a background worker on this device and shown in a virtualised tree.',
  help: {
    summary: 'A workspace for one JSON document. Paste or open JSON on the left; on the right, browse it as a collapsible tree, edit values in place, view an array of objects as a table, or run a query. Use it as a JSON viewer for large API responses and data files, and as an editor when you need to change or repair them.',
    steps: [
      'Paste JSON on the left, drop a file, or use Open a file. The tree appears on the right.',
      'Tree: click the arrow to open or close a branch. Double-click a value to edit it or a key to rename it. Select a row to copy its path, duplicate it, delete it, add a child or sort its contents. Undo and Redo are in the header.',
      'Table: select an array of objects in the tree, then open the Table tab. Click a column heading to sort. Download the table as CSV.',
      'Query: choose jq, JSONata, JSONPath or JMESPath and type an expression. The result updates as you type. Examples fills in a working expression for the sample document; Cheat sheet lists the syntax (click an entry to copy it); Save keeps the expression under a name in this browser. "Use as document" replaces the document with the result.',
    ],
    notes: [
      'Search finds keys and values anywhere in the document. Step through the matches with the arrows beside the box.',
      'Expand all, Collapse all and "Expand to level" above the tree open the whole document or just its first levels. Select a row to copy its path as JSONPath, JSON Pointer or a JavaScript accessor.',
      'Format, Sort keys, Copy and Download in the left header act on the whole document.',
      'Besides strict JSON it reads JSON5 and JSONC (comments, trailing commas, unquoted keys, single quotes) and JSON Lines (one JSON value per line, shown as one array). A note says when the input was not strict JSON. Format rewrites it as strict JSON, which removes comments.',
      'If the text is broken (a missing bracket or quote, for example) the error is shown with its line and column. Where a repair is possible, "Repair and load" lists what it will change. Check the repaired data: a repair is a best guess.',
      'jq is the real jq 1.8 program, compiled to WebAssembly and loaded from the app itself, so it works offline. A program that prints several values shows them as one array, with the count above the result. Command-line flags are not offered; use @csv, @tsv, tostring and similar inside the program. JSONata is version 2.',
      'When an expression is wrong, the message gives the line and column where the language reports it, and a caret marks the place. jq, JSONata and JMESPath report positions; JSONPath does not.',
      'Numbers that a JavaScript number cannot hold exactly (integers above 9,007,199,254,740,991, or more than 17 significant digits) are kept as written and saved back unchanged. A note appears when the document has any. jq computes with them as jq does (it keeps an untouched literal exact and rounds once it does arithmetic); in JSONata, JSONPath and JMESPath they compare by their approximate value.',
      'Documents over about 4 MB are edited as text in parts of about 1 MB: step through the parts with the arrows, edit, and press Apply changes. The whole document is then read again; if the edit breaks the JSON, the error gives the line and nothing changes until it is fixed. Applying a text edit clears the undo history. The tree, table, queries and export always work on the whole document.',
      'JSON Schema checking is in the JSON Converter screen (JSON Schema mode). It handles drafts 2020-12, 2019-09, 7, 6 and 4.',
      'Large files are parsed in the background on this device. Memory is the practical limit: a file needs several times its size in free memory.',
      'A value with more than 200 items, or longer than 20,000 characters, cannot be edited in one box. Edit the values inside it.',
      'The table shows at most 60 columns.',
      'Keyboard in the tree: arrow keys move and open or close, Enter edits, Delete removes, Ctrl or Cmd+Z undoes.',
      'Documents under about 500,000 characters are remembered in this browser for next time. Clear the editor to remove the saved copy.',
    ],
  },
  keywords: ['jq', 'jsonata', 'query json', 'bigint', 'big numbers', 'json', 'tree', 'viewer', 'explore', 'inspect', 'jsonpath', 'jmespath', 'json5', 'jsonc', 'ndjson', 'json lines', 'repair json', 'fix json', 'json table', 'large json', 'json editor'],
  view: () => import('./_JsonStudioView'),
  savesState: true,
  aliases: [
    { id: 'json-studio', name: 'JSON Studio', keywords: ['json editor', 'explore json', 'edit json', 'repair json', 'json5'] },
    { id: 'json-query', name: 'Query JSON', keywords: ['jq', 'jsonata', 'jsonpath', 'jmespath', 'filter json', 'transform json', 'query'] },
    { id: 'jq-playground', name: 'jq playground', keywords: ['jq', 'jq online', 'jq filter', 'jq wasm'] },
    { id: 'jsonata-playground', name: 'JSONata playground', keywords: ['jsonata', 'jsonata exerciser', 'transform json'] },
    { id: 'json-viewer', name: 'JSON viewer', keywords: ['json tree', 'collapsible', 'large json', 'json table', 'jmespath'] },
  ],
});
