import { defineTool, Idle, type Mode } from '~/core/types';
import { mockJsonMode } from '../devkit/_mock';

/** The generator screen, the first mode of Data Generator. */
const GENERATOR: Mode = {
  id: 'generate-data', name: 'Fields or JSON Schema', live: true,
  description: 'Describe the columns as fields or a JSON Schema, or start from a ready-made set (users, orders, products, companies, posts, addresses, transactions, logs).',
  help: {
      summary: 'Makes rows of realistic fake data (names, emails, addresses, dates, numbers, ids) for testing and demos. Describe the columns as a list of fields or as a JSON Schema, and choose how many rows and which file format.',
      steps: [
        'Pick a template or add fields. Give each field a name and a type; the wand button picks a type for each field from its name.',
        'Set Rows (1 to 1,000,000), Locale (the language and country that names and addresses come from) and Format: JSON, JSON Lines, CSV, TSV, SQL, XML, YAML or Excel.',
        'Up to 2,000 rows the output is rebuilt as you edit. Above that, choose Generate; a progress bar shows the rows done and Cancel stops it.',
        'Copy or download the output. To reuse the field list, type a template name and choose Save, or save the template as a file and open it later with "Open template".',
      ],
      notes: [
        'Enter a Seed to get the same rows every time. With the seed empty, each run is different. Relative dates such as "1 year ago" are measured from today 00:00 UTC, so they shift from day to day even with a seed.',
        'Field names shape the output: address.city nests an object, tags[3] makes an array of three, items[1-4].sku an array of one to four objects.',
        'A Template field builds text from other fields, for example {firstName|lower}@example.com. A Formula field does arithmetic over other fields, for example round(price * qty, 2). A list such as paid:5, pending:2, failed picks one value by weight.',
        '"Null %" leaves that share of a field\'s values empty.',
        'SQL output has a dialect (PostgreSQL, MySQL / MariaDB, SQLite, SQL Server, Oracle), an optional CREATE TABLE statement and a number of rows per INSERT.',
        'Excel output is limited to 250,000 rows. Its preview is shown as CSV; Download gives the .xlsx file.',
        'For large outputs the pane shows only the beginning; Download gives the whole file.',
        'Saved templates are kept in this browser.',
      ],
    },
  run: () => { throw new Idle('The generator works on its own screen and cannot run as a step.'); },
};

export default [
  defineTool({
    id: 'smart-json-diff', name: 'Smart JSON Diff', category: 'data', icon: 'GitCompareArrows',
    description: 'For large record sets (exports, API dumps, prod vs test): matches records by an id field whatever their order, lines both sides up, groups differences by field and exports CSV, JSON Patch or a report. Runs in a background worker.',
    keywords: ['json diff', 'compare json', 'order agnostic', 'id matching', 'large json', 'difference', 'prod vs test', 'ignore order', 'match by key', 'json lines', 'ndjson', 'records'],
    view: () => import('./_views/SmartJSONDiff'),
    help: {
      summary: 'Compares two sets of JSON records, such as two exports of the same table, when the records may be in a different order on each side. Records are paired by an id field, so a record that only moved is not reported as changed.',
      steps: [
        'Paste JSON into Left and Right, or open or drop a file on each side. JSON Lines (one JSON value per line, also called NDJSON) is accepted.',
        'Leave the array mode on "Match by key". The key field is detected (id, uuid, code and similar); to set it yourself, open Options and fill in "Key field for arrays of objects", or "Key per array" with lines such as $.orders[*].items=sku.',
        'Choose Compare. Inputs up to 300 KB in total are also compared as you type while Live is on.',
        'Read the Differences pane: "By field" groups the changes by field name, "List" shows every change with its path. Click one to jump to it in the Result pane.',
        'Use the Result views for a side-by-side view, a text diff, JSON Patch, Merge Patch or a report, and the download buttons for the differences as CSV or JSON and the report as HTML.',
      ],
      notes: [
        'Options can ignore paths or keys (for example updatedAt, $.meta.*, **.etag), ignore case or extra whitespace, treat "1" and 1 as equal, treat null and a missing key as equal, allow a number tolerance, and report items whose order changed.',
        'JSON Patch (RFC 6902, a list of add, remove and replace operations) and Merge Patch (RFC 7386, a partial document to merge in) are always exact: they do not apply the ignore options.',
        'A file over 2 MB is not shown in the editor; it is read when you compare. Documents over 4 MB are compared in full but not drawn in the Result editors: use the list, the patches and the report.',
        'The comparison stops after 200,000 differences and says so. The Result pane shows the first 1.5 MB of long output; Copy and Download give all of it.',
        'Inputs are remembered with the tab only when both sides together are under 400 KB. Opened files are not remembered.',
      ],
    },
  }),
  defineTool({
    id: 'json-compare', name: 'JSON Compare', category: 'data', icon: 'Columns2',
    description: 'Compare two JSON documents as written: text diff and structural differences side by side, with ignore rules, number tolerance, and JSON Patch (RFC 6902) and Merge Patch (RFC 7386) output.',
    keywords: ['json compare', 'json diff', 'difference', 'side by side', 'structural', 'report', 'json patch', 'rfc 6902', 'merge patch', 'rfc 7386', 'ignore keys', 'tolerance'],
    view: () => import('./_views/JSONCompare'),
    help: {
      summary: 'Compares two JSON documents as they are written: arrays are compared item by item in position. Use it for two versions of a configuration file or an API response. For record sets whose order differs, use Smart JSON Diff.',
      steps: [
        'Paste JSON into Left and Right, or open or drop a file on each side.',
        'Choose Compare. Inputs up to 300 KB in total are also compared as you type while Live is on.',
        'Read the Differences list (changed, added, removed) and click an entry to jump to it in the Result pane.',
        'Switch the Result view to Text diff, Side by side, JSON Patch, Merge Patch or Report, then copy or download it.',
      ],
      notes: [
        'The array mode can be changed to "Any order" or "Match by key" in the toolbar; Options holds the key field, ignore rules, number tolerance and the other comparison settings.',
        'JSON Patch (RFC 6902) is a list of add, remove and replace operations that turns the left document into the right one. Merge Patch (RFC 7386) is a partial document that does the same when merged in. Both are always exact and do not apply the ignore options.',
        'Format, Minify and Sort keys above each side rewrite that side\'s text.',
        'A file over 2 MB is not shown in the editor; it is read when you compare. Documents over 4 MB are compared in full but not drawn in the Result editors.',
        'The comparison stops after 200,000 differences and says so.',
      ],
    },
  }),
  defineTool({
    id: 'json-filter', name: 'JSON Filter', category: 'data', icon: 'Funnel',
    description: 'Keep the records of a JSON array that pass rules with nested AND / OR groups (equals, contains, regex, ranges, in list, exists, type) or a JSONPath query, then pick fields, sort, remove duplicates and page. Output as JSON, NDJSON or CSV. Runs in a Web Worker, so large files stay responsive.',
    keywords: ['json filter', 'where', 'query', 'rules', 'condition', 'select records', 'jq', 'query builder', 'and or', 'projection', 'sort', 'distinct', 'ndjson', 'csv', 'jsonpath'],
    view: () => import('./_views/JSONFilter'),
    help: {
      summary: 'Keeps the records of a JSON array that pass conditions you set, then shapes what is left. Use it to cut a large export down to the rows and fields you need.',
      steps: [
        'Paste JSON or open a file. If the array is inside the document, enter where it is under "Filter the array at" (for example data.items).',
        'In Rules mode, add rules: a field, an operator (equals, contains, matches regex, >, between, in list, exists, is empty, type is and others) and a value. Put rules in groups set to "All of (AND)" or "Any of (OR)"; groups can be nested.',
        'Or switch to JSONPath mode and write one expression, for example $.items[?(@.price > 10)]. JSONPath is a query language for JSON; every match becomes one record of the result.',
        'Under "Shape the result", keep or remove fields, sort, skip and limit records, and remove duplicates by a field.',
        'Pick the output format (JSON, Minified, NDJSON or CSV) and copy or download the result.',
      ],
      notes: [
        'With no rules, every record passes.',
        'Field names can be paths such as customer.name or items[*].price.',
        'NDJSON is one JSON record per line.',
        'The output pane shows the first 1.5 MB of a long result; Copy and Download give all of it.',
        'A file over 2 MB is kept out of the editor and only its beginning is shown; it is still filtered in full. Input over 200,000 characters is not remembered with the tab.',
      ],
    },
  }),
  defineTool({
    id: 'json-aggregator', name: 'JSON Aggregator', category: 'data', icon: 'Combine',
    description: 'Combine any number of JSON documents: concatenate, deep or shallow merge (arrays by key, union, position), group by a field or join arrays on a key, with a conflict report. Then aggregate the result: count, sum, average, min, max, median and distinct per group.',
    keywords: ['json merge', 'combine', 'aggregate', 'concat', 'join json', 'deep merge', 'group by', 'sum', 'average', 'count', 'inner join', 'left join', 'conflicts'],
    view: () => import('./_views/JSONAggregator'),
    help: {
      summary: 'Combines two or more JSON documents into one, and can then summarise the result per group. Use it to merge configuration files, stack several exports into one array, or join two lists on a shared key.',
      steps: [
        'Add the inputs: paste into each input pane, or choose "Open files" to add several files at once.',
        'Pick "How to combine": one array (concatenate), deep merge, shallow merge of top-level keys, one object with a key per input, group items by a field, or join arrays on a key (inner, left, right or full).',
        'For merges, choose what happens when both sides have an array (concatenate, union, merge items by key or by position, replace) and which input wins when values conflict.',
        'Optionally turn on "Then aggregate": enter the fields to group by and add measures (count, sum, average, min, max, median, distinct) with an output name each.',
        'Pick the output format (JSON, Minified, NDJSON or CSV) and copy or download the result.',
      ],
      notes: [
        'When a merge has to choose between two different values, the Conflicts list shows the path, the value kept and the value dropped.',
        'Leaving "Group by" empty gives one row of totals.',
        'Inputs are remembered with the tab only while they total under 400,000 characters.',
      ],
    },
  }),
  defineTool({
    id: 'json-path-finder', name: 'JSON Path', category: 'data', icon: 'Route',
    description: 'Find where a value lives in JSON and get its JSONPath, JSON Pointer, JavaScript accessor or jq path; test an expression; and pull data out with several named JSONPath expressions, exported as JSON, NDJSON or CSV.',
    keywords: [...new Set([...['jsonpath', 'path', 'find path', 'json pointer', 'rfc 6901', 'selector', 'accessor', 'jq path', 'search json', 'tester'], ...['jsonpath', 'extract', 'query', 'pluck', 'select', 'json pointer', 'ndjson', 'csv', 'history', 'multiple expressions']])],
    modes: [
      { id: 'json-path-find', name: 'Find', live: true, view: () => import('./_views/JSONPathFinder'),
        description: 'Find where a value lives: click a node or search keys and values in a tree to get its JSONPath, JSON Pointer, JavaScript accessor and jq path, and test an expression to see which nodes it selects.',
        help: {
          summary: 'Tells you the path to a value inside a JSON document, so you can paste it into code or a query. It also tests a JSONPath expression and shows which nodes it selects.',
          steps: [
            'Paste JSON or open a file. It is shown as a tree.',
            'Click a row, or search for a key or value and step through the matches.',
            'Copy the path of the picked node in the notation you need: JSONPath ($.items[0].name), JSON Pointer (/items/0/name, RFC 6901), a JavaScript accessor or a jq path.',
            'To check an expression, type it under "Test an expression" or choose "Use this path in the tester below". The matched values are listed and can be shown in the tree.',
          ],
          notes: [
            'A JSONPath expression starts with $, the root of the document. Filters such as $.items[?(@.price > 10)], recursive descent (..), slices and unions are supported.',
            'Search can match case, use a regular expression, and be limited to keys or to values. At most 5,000 matches are listed.',
            'The document is parsed in a background worker and the tree loads rows a page at a time, so large files stay usable.',
          ],
        },
        run: () => { throw new Idle('Find works on its own screen and cannot run as a step.'); } },
      { id: 'json-path-extract', name: 'Extract', live: true, view: () => import('./_views/JSONPathExtract'),
        description: 'Pull data out of JSON with one or more named JSONPath expressions (filters, recursive descent, slices, unions) and export values, paths or pointers as JSON, NDJSON or CSV, with examples and a history.',
        help: {
          summary: 'Pulls values out of a JSON document with one or more JSONPath expressions and gives them back as a new document. JSONPath is a query language for JSON: $.orders[*].total means "the total of every order".',
          steps: [
            'Paste JSON or open a file.',
            'Write an expression, for example $.items[*].name, and give it an output name. Choose "Add expression" for more; Examples and History insert ready-made ones.',
            'Choose what to return: Values, Paths, Pointers (JSON Pointer, the /a/0/b notation) or Path + value.',
            'Pick the output format (JSON, Minified, NDJSON or CSV) and copy or download the result.',
          ],
          notes: [
            'The result is an object with one key per expression, each holding a list of matches. "First only" returns the first match instead of a list. "Unwrap single" outputs the result directly when there is only one expression.',
            'Filters such as [?(@.price > 10)], recursive descent (..), slices and unions are supported.',
            'The expression history is kept in this browser and is shared by all JSON Path tabs.',
            'The output pane shows the first 1.5 MB of a long result; Copy and Download give all of it.',
          ],
        },
        run: () => { throw new Idle('Extract works on its own screen and cannot run as a step.'); } },
    ],
  }),
  defineTool({
    id: 'data-generator', name: 'Data Generator', category: 'data', icon: 'DatabaseZap',
    description: 'Generate realistic test data from fields or a JSON Schema, up to a million rows, as JSON, JSON Lines, CSV, TSV, SQL, XML, YAML or Excel, with locales and a seed for repeatable output.',
    keywords: ['fake data', 'faker', 'mock data', 'test data', 'sample data', 'seed', 'csv', 'sql insert', 'random', 'mockaroo', 'json schema', 'ndjson', 'excel', 'locale', 'dummy data', 'fixtures', 'json template', 'api mock'],
    modes: [{ ...GENERATOR, view: () => import('./_views/DataGenerator') }, mockJsonMode],
    aliases: [
      { id: 'mock-data-generator', name: 'Ready-made data sets', mode: 'generate-data', keywords: ['fake users', 'fake orders', 'sample data', 'sql insert'] },
      { id: 'mock-csv', name: 'CSV from columns', mode: 'generate-data', keywords: ['fake csv', 'csv generator', 'spreadsheet test data'] },
    ],
  }),
  defineTool({
    id: 'data-compare', name: 'Data Compare', category: 'data', icon: 'DatabaseBackup',
    description: 'Compare the schema and rows of two tables on this device, from CSV, TSV, Excel or JSON files or pasted from a spreadsheet: column types, changed cells by key, and rows found on one side only. Compares files and pasted tables only; it does not connect to databases.',
    keywords: ['data compare', 'table compare', 'csv diff', 'excel compare', 'schema diff', 'row diff', 'reconcile', 'spreadsheet diff', 'key columns', 'compare exports', 'paste table'],
    view: () => import('./_views/DataCompare'),
    help: {
      summary: 'Compares two tables: which columns each has and what type of data is in them (the schema), and which rows differ. A table is a file (CSV, TSV, Excel, JSON) or text you paste. It does not connect to a database; to compare database tables, export each one to a file first. Use it to check an export against an earlier one, or a migrated table against its source.',
      steps: [
        'Give a table on the Left and on the Right. Drop or open a file: CSV, TSV, Excel (.xlsx, .xls, .ods), JSON or JSON Lines. Or paste one: choose Paste, or click the side and press Ctrl/Cmd+V, with cells copied from a spreadsheet, CSV or TSV text, or JSON on the clipboard. If a file has several sheets or arrays, pick the one to compare.',
        'Optionally enter Key columns (comma separated): the columns that identify a row, such as id. Left empty, a column that is unique on both sides is chosen.',
        'Choose Compare.',
        'Read the Summary, then the Schema, "Changed cells", "Only left" and "Only right" views. Each view can be copied or downloaded as CSV; from the Summary, the download is the full result as JSON.',
      ],
      notes: [
        'If no column is unique on both sides and you gave no key, whole rows are matched instead: a changed row then appears once under Only left and once under Only right, and there is no Changed cells view.',
        'Column types are inferred from the values; the files are not asked for a declared type.',
        '"Trim spaces" is on by default. "Ignore case", "Ignore columns" and "Number tolerance" loosen the comparison further. Turn "Compare rows" off to compare the schema only.',
        'What is compared: two files, two pasted tables, or one of each. Nothing else. There is no database comparison in this build, and the data sources saved in Connections are not used by this screen: export each table or query result to CSV, Excel or JSON from your database client and compare those.',
        'The first row of a pasted table is read as the column names. Pasted text is treated as JSON when it starts with [ or {, as tab-separated when its first line has tabs, and otherwise as CSV with the delimiter detected.',
        'Files and pasted tables are read on this device in a background worker. Nothing is uploaded, and the tables are not kept when the tab closes.',
      ],
    },
  }),
  defineTool({
    id: 'code-compare', name: 'Code Compare', category: 'data', icon: 'FileDiff',
    description: 'Compare two pieces of code or two files in a diff editor and export a unified diff, or fetch one file at two branches, tags or commits of a GitHub, GitLab or Bitbucket Cloud repository set in Connections and compare the two versions. Git mode compares a single file, not whole branches.',
    keywords: ['code diff', 'compare files', 'git', 'file at two commits', 'file between branches', 'github', 'gitlab', 'bitbucket cloud', 'diff editor', 'text diff', 'unified diff', 'patch'],
    view: () => import('./_views/CodeCompare'),
    help: {
      summary: 'Shows the differences between two pieces of text or code, line by line. It can also fetch one file at two branches, tags or commits of a hosted Git repository (GitHub, GitLab or Bitbucket Cloud) and compare those two versions. It does not compare whole branches, folders or pull requests.',
      steps: [
        'In "Text or files" mode, paste into each side, or open or drop a file on each side. Both sides can be edited in place.',
        'Step through the changes with Previous change and Next change. Switch between Side by side and Inline, and turn on "Ignore whitespace" to hide changes in leading and trailing spaces.',
        'Choose "Unified diff" to get the changes as a patch (the format git diff prints, with three lines of context) to copy or save.',
        'In "One file from Git" mode, pick a repository, choose the Original and Changed branch (or type a tag or commit SHA), enter the path of the one file to compare or choose "Browse files", then Compare. To compare another file, enter its path and choose Compare again.',
      ],
      notes: [
        'Git mode needs a repository added under Connections, Git Repositories, for GitHub, GitLab or Bitbucket Cloud: its name, its owner (user, organisation or group), the API URL (for example https://api.github.com, or your own server) and a read-only access token. Public repositories work without a token. The token can be a variable such as {{github_token}}.',
        'Git mode compares exactly one file per comparison: the same path is fetched once at each ref. It does not list which files differ between two branches, and it does not compare folders, whole branches or pull requests. For that, use git diff or the hosting service\'s compare page.',
        'Supported services: GitHub and GitHub Enterprise (API URL https://api.github.com or https://host/api/v3), GitLab and self-hosted GitLab (https://gitlab.com/api/v4 or https://host/api/v4) and Bitbucket Cloud (https://api.bitbucket.org/2.0). Bitbucket Server / Data Center is not supported. The service is recognised from the API URL.',
        'Git requests go from this app straight to the hosting service\'s API with your token; the Devvy backend is not involved.',
        'A file that exists on only one side is shown as added or removed. The file list of a very large repository can be incomplete; type the path instead.',
        'Files over 5 MB are not opened, whether chosen with Open or dropped. In Git mode, a file over 3 MB is not fetched. The language for colouring is detected from the file name or content and can be set by hand.',
        'The two sides are remembered with the tab only when together they are under 300,000 characters.',
      ],
    },
  }),
];
