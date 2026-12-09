import { defineTool } from '~/core/types';
import { DIALECTS } from './_sqlgen';
import { TYPE_LANGS } from './_jsonTypes';
import { JMES_HELP } from './_jmespath';
import { CONFIG_FORMATS } from './_configFormats';

// ---------- JSON Schema ----------

export const SCHEMA_DRAFTS = [
  { value: '2020-12', label: 'Draft 2020-12', uri: 'https://json-schema.org/draft/2020-12/schema' },
  { value: '2019-09', label: 'Draft 2019-09', uri: 'https://json-schema.org/draft/2019-09/schema' },
  { value: 'draft-07', label: 'Draft 7', uri: 'http://json-schema.org/draft-07/schema#' },
  { value: 'draft-06', label: 'Draft 6', uri: 'http://json-schema.org/draft-06/schema#' },
  { value: 'draft-04', label: 'Draft 4', uri: 'http://json-schema.org/draft-04/schema#' },
] as const;
export const SUPPORTED_DRAFTS = 'Supported drafts: 2020-12, 2019-09, draft 7, draft 6 and draft 4 (Ajv 8). A draft 4 schema is rewritten to its draft 7 equivalent before checking, because the ajv-draft-04 package is not installed. Draft 3 is not supported.';

// ---------- screen ----------

export const USERS = `[
  { "id": 1, "name": "Ada Lovelace", "email": "ada@example.com", "active": true, "joined": "2024-03-14", "tags": ["admin", "math"] },
  { "id": 2, "name": "Linus O'Neil", "email": "linus@example.com", "active": false, "joined": "2025-01-02", "tags": [], "manager": { "id": 1, "name": "Ada Lovelace" } }
]`;
export const STORE = `{
  "store": {
    "books": [
      { "title": "Dune", "author": "Frank Herbert", "price": 9.99, "tags": ["sci-fi"] },
      { "title": "Emma", "author": "Jane Austen", "price": 6.5, "tags": ["classic"] },
      { "title": "Neuromancer", "author": "William Gibson", "price": 12, "tags": ["sci-fi", "cyberpunk"] }
    ],
    "open": true
  }
}`;
export const YAML_SAMPLE = `service: api
replicas: 3
ports:
  - 8080
  - 8443
env:
  LOG_LEVEL: info
  FEATURES: [search, export]
`;

export default defineTool({
  id: 'json-convert', name: 'JSON Convert', category: 'data', icon: 'Shuffle',
  description: 'Turn JSON into types for nine languages, SQL, YAML or a JSON Schema, validate it against a schema, query it with JSONPath or JMESPath, and convert TOML, INI, .env and .properties files.',
  keywords: ['json', 'convert', 'transform', 'zod', 'pydantic', 'go struct', 'jmespath', 'toml', 'ini', 'dotenv', 'properties'],
  modes: [
    { id: 'json-to-typescript', name: 'JSON to types',
      help: {
        summary: 'Reads a sample of JSON and writes the type definitions that describe it, so you do not have to type them by hand. Output can be TypeScript, Zod, JSON Schema, Go, Python, Rust, Kotlin, Java or C#.',
        steps: [
          'Paste a representative sample, ideally an array with several items so optional fields can be spotted.',
          'Choose the output language and name the root type.',
          'Review the result, then copy or download it.',
        ],
        example: { input: '{"id":1,"name":"Ada","tags":["a"]}', output: 'export interface User {\n  id: number;\n  name: string;\n  tags: string[];\n}', note: 'TypeScript, root type name User.' },
        notes: [
          'The types describe only what is in the sample. A field that is null or an empty array in every sample comes out as null or unknown[]; a field that can hold other values in real data will not be known.',
          'A key missing from some items of an array becomes optional.',
          'Objects with the same fields share one type. Nested types are named after the key they were found under.',
          'JSON with comments, trailing commas or unquoted keys is accepted.',
          'The JSON Schema output here is always draft 2020-12. The JSON Schema mode offers other drafts and more options.',
        ],
      },
      keywords: ['types', 'interface', 'ts', 'typescript', 'zod', 'go struct', 'python dataclass', 'pydantic', 'rust serde', 'kotlin data class', 'java record', 'c# class', 'json schema', 'quicktype'],
      description: 'Infers types from sample JSON (JSON5 and JSONC are read too) and writes them as TypeScript, Zod, JSON Schema, Go, Python, Rust, Kotlin, Java or C#. Keys missing from some array items become optional.',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'JSON', sample: USERS }],
      options: [
        { id: 'lang', label: 'Output', kind: 'select', default: 'typescript', choices: [{ value: 'typescript', label: 'TypeScript' }, ...TYPE_LANGS.slice(0, 1).map(({ value, label }) => ({ value, label })), { value: 'json-schema', label: 'JSON Schema (2020-12)' }, ...TYPE_LANGS.slice(1).map(({ value, label }) => ({ value, label }))] },
        { id: 'root', label: 'Root type name', kind: 'text', default: 'User' },
        { id: 'style', label: 'Declare as', kind: 'select', default: 'interface', choices: [{ value: 'interface', label: 'interface' }, { value: 'type', label: 'type alias' }], showIf: (o) => (o.lang ?? 'typescript') === 'typescript' },
        { id: 'exported', label: 'Add export', kind: 'toggle', default: true, showIf: (o) => ['typescript', 'zod'].includes(o.lang ?? 'typescript') },
        { id: 'readonly', label: 'Readonly properties', kind: 'toggle', showIf: (o) => (o.lang ?? 'typescript') === 'typescript' },
        { id: 'naming', label: 'Field names', kind: 'select', default: 'convention', choices: [{ value: 'convention', label: 'Language convention' }, { value: 'keep', label: 'Keep JSON keys where legal' }],
          help: 'Renamed fields are mapped back to the JSON key (serde rename, @SerialName, @JsonProperty, alias). Go fields are always capitalised.',
          showIf: (o) => !['typescript', 'zod', 'json-schema', 'go'].includes(o.lang ?? 'typescript') },
        { id: 'optional', label: 'Optional fields', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Keys missing from some samples' }, { value: 'all', label: 'Every field optional' }, { value: 'none', label: 'Every field required' }] },
        { id: 'nullAsOptional', label: 'Treat null as optional', kind: 'toggle', help: 'A key that is sometimes null becomes optional instead of nullable.', showIf: (o) => o.lang !== 'json-schema' },
        { id: 'richTypes', label: 'Date, time and UUID types', kind: 'toggle', default: true, help: 'Strings that all look like a date, date-time, email, URL or UUID get the matching type or validator where the language has one.', showIf: (o) => !['typescript', 'rust', 'kotlin', 'python-dataclass'].includes(o.lang ?? 'typescript') },
      ],
      run: async (ctx) => (await import('./_jsonConvertRun')).runJsonToTypescript(ctx) },

    { id: 'json-to-sql', name: 'JSON to SQL',
      help: {
        summary: 'Turns a JSON array of objects into SQL: a CREATE TABLE statement with a column for each key, and INSERT statements for each object. Use it to load API data into a database.',
        example: { input: '[{"id":1,"name":"Ada"}]', output: 'CREATE TABLE IF NOT EXISTS "users" (\n  "id" INTEGER NOT NULL,\n  "name" TEXT NOT NULL\n);\n\nINSERT INTO "users" ("id", "name") VALUES (1, \'Ada\');' },
        notes: [
          'The input must be an array of objects, or a single object. Strict JSON only.',
          'Columns are every key found in any object. An object without a key gets NULL there.',
          'Nested objects and arrays are not split into separate tables. They are stored in one column as JSON text.',
          'Column types are guessed from the values. No primary key or index is added.',
        ],
      },
      keywords: ['insert', 'create table'],
      description: 'Builds INSERT statements from an array of objects. Nested values are stored as JSON text.',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'JSON array of objects', sample: USERS }],
      options: [
        { id: 'table', label: 'Table name', kind: 'text', default: 'users' },
        { id: 'dialect', label: 'Database', kind: 'select', default: 'postgresql', choices: DIALECTS },
        { id: 'create', label: 'Include CREATE TABLE', kind: 'toggle', default: true },
        { id: 'batch', label: 'Rows per INSERT', kind: 'number', default: 1, min: 1, max: 1000, step: 1, help: '1 writes a separate statement for each object. A higher number groups rows, which loads faster.' },
      ],
      run: async (ctx) => (await import('./_jsonConvertRun')).runJsonToSql(ctx) },

    { id: 'yaml-json', name: 'YAML and JSON',
      help: {
        summary: 'Converts YAML to JSON or JSON to YAML. Both hold the same kind of data; YAML is the indentation-based format common in configuration files, JSON the bracketed one common in APIs.',
        example: { input: 'name: api\nports:\n  - 8080', output: '{\n  "name": "api",\n  "ports": [\n    8080\n  ]\n}' },
        notes: [
          'With "Detect automatically", input that parses as JSON and starts with {, [ or a quote is converted to YAML. Everything else is read as YAML.',
          'YAML comments are lost, because JSON has no comments. Anchors and aliases are replaced by the data they refer to.',
          'A YAML file with several documents separated by --- becomes one JSON array.',
          'JSON numbers larger than 9007199254740991 may lose digits. Use JSON Formatter if you need them exact.',
        ],
      },
      keywords: ['yaml to json', 'json to yaml', 'yml'],
      description: 'Converts in either direction. YAML files with several documents become a JSON array.',
      inputs: [{ id: 'src', kind: 'code', language: 'yaml', label: 'YAML or JSON', sample: YAML_SAMPLE }],
      options: [
        { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'yaml-json', label: 'YAML to JSON' }, { value: 'json-yaml', label: 'JSON to YAML' }] },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }] },
      ],
      run: async (ctx) => (await import('./_jsonConvertRun')).runYamlJson(ctx) },

    { id: 'json-path', name: 'JSONPath and JMESPath query',
      help: {
        summary: 'Pulls values out of a JSON document with a query, without writing code. JSONPath and JMESPath are two small query languages for JSON: you describe a path such as "the title of every book under 10" and get the matching values.',
        steps: [
          'Paste the JSON.',
          'Choose the language and type the query.',
          'The matches appear as JSON. For JSONPath, Show can list where each match was found.',
        ],
        example: { input: 'JSONPath $.store.books[?(@.price < 10)].title on the sample', output: '[\n  "Dune",\n  "Emma"\n]' },
        notes: [
          'JSONPath basics: $ is the whole document, .name a key, [0] an item, [*] every item, ..name a key at any depth, [?(@.price < 10)] a filter.',
          'JMESPath has no leading $, writes literals in backticks (`10`) and can reshape results and call functions such as length and sort_by. The supported syntax and functions are listed under the JMESPath option.',
          'JSONPath always returns an array of matches unless "Unwrap a single match" is on. No match gives [].',
          'This is not jq. jq filters will not run here.',
        ],
      },
      keywords: ['query', 'extract', 'jsonpath', 'jmespath', 'filter', 'jq'],
      description: 'JSONPath: $.store.books[*].title   $..price   $.store.books[?(@.price < 10)]   $..books[-1:]. JMESPath: store.books[?price < `10`].title   length(store.books)   store.books[].{t: title, p: price} | sort_by(@, &p).',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'JSON', sample: STORE }],
      options: [
        { id: 'lang', label: 'Language', kind: 'select', default: 'jsonpath', choices: [{ value: 'jsonpath', label: 'JSONPath' }, { value: 'jmespath', label: 'JMESPath' }] },
        { id: 'path', label: 'JSONPath', kind: 'text', default: '$.store.books[?(@.price < 10)].title', placeholder: '$.store.books[*].title', showIf: (o) => (o.lang ?? 'jsonpath') === 'jsonpath' },
        { id: 'jmes', label: 'JMESPath', kind: 'text', default: 'store.books[?price < `10`].title', placeholder: 'store.books[*].title', help: JMES_HELP, showIf: (o) => o.lang === 'jmespath' },
        { id: 'show', label: 'Show', kind: 'select', default: 'value', help: 'A path says where a match was found, for example $[\'store\'][\'books\'][0][\'title\'].', choices: [{ value: 'value', label: 'Matching values' }, { value: 'path', label: 'Paths of the matches' }, { value: 'both', label: 'Paths and values' }], showIf: (o) => (o.lang ?? 'jsonpath') === 'jsonpath' },
        { id: 'first', label: 'Unwrap a single match', kind: 'toggle', help: 'Show one match on its own instead of inside an array.', showIf: (o) => (o.lang ?? 'jsonpath') === 'jsonpath' },
      ],
      run: async (ctx) => (await import('./_jsonConvertRun')).runJsonPath(ctx) },

    { id: 'json-schema', name: 'JSON Schema',
      help: {
        summary: 'A JSON Schema is a JSON document that describes what other JSON must look like: which keys, which types, which are required. This mode writes a schema from sample JSON, or checks JSON against a schema you supply and lists every place it does not match.',
        steps: [
          'To generate: paste sample JSON and leave the Schema box empty.',
          'To validate: paste the JSON in the first box and the schema in the second.',
          'Each problem is listed with where it is in the JSON, what is wrong and which rule of the schema it breaks.',
        ],
        notes: [
          'A generated schema is a starting point drawn from one sample. It records types and required keys, not limits such as minimum values, lengths or allowed values. Add those by hand.',
          'Supported drafts: 2020-12, 2019-09, draft 7, draft 6 and draft 4. A draft 4 schema is checked by rewriting it to the equivalent draft 7 schema first (id becomes $id; a true exclusiveMinimum or exclusiveMaximum becomes the numeric form), so the "schema rule" shown for a problem uses draft 7 keyword names. Draft 3 schemas are refused.',
          'A schema that refers to other files or URLs with $ref cannot be resolved: nothing is fetched. References inside the same document work.',
          'String formats such as email and date-time are checked when validating.',
        ],
      },
      keywords: ['schema', 'validate', 'ajv', 'generate schema', 'draft 2020-12', 'draft 7', 'draft 4', 'draft-04'],
      description: `Generates a schema from sample JSON. Paste a schema in the second box to validate the JSON against it instead. ${SUPPORTED_DRAFTS}`,
      inputs: [
        { id: 'src', kind: 'code', language: 'json', label: 'JSON', sample: USERS },
        { id: 'schema', kind: 'code', language: 'json', label: 'Schema (optional, to validate)', placeholder: 'Leave empty to generate a schema from the JSON above' },
      ],
      options: [
        { id: 'draft', label: 'Draft', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'From $schema (2020-12 when absent)' }, ...SCHEMA_DRAFTS.map(({ value, label }) => ({ value, label }))],
          help: 'When generating, the draft written into $schema. When validating, the rules used; a choice other than the first overrides the schema\'s own $schema.' },
        { id: 'formats', label: 'Detect string formats', kind: 'toggle', default: true, help: 'date, date-time, email, uri and uuid. Used when generating. Formats are always checked when validating.' },
        { id: 'required', label: 'Mark keys as required', kind: 'toggle', default: true, help: 'Keys present in every sample object are listed as required.' },
        { id: 'closed', label: 'Disallow other keys', kind: 'toggle', help: 'Adds additionalProperties: false to every object when generating.' },
        { id: 'title', label: 'Schema title', kind: 'text', default: '' },
      ],
      run: async (ctx) => (await import('./_jsonConvertRun')).runJsonSchema(ctx) },
    { id: 'config-convert', name: 'Config converter',
      description: 'TOML, INI, .env and .properties to and from JSON and YAML.',
      keywords: ['toml to json', 'json to toml', 'yaml to toml', 'toml to yaml', 'env to json', 'json to env', 'dotenv', 'properties to yaml', 'yaml to properties', 'ini to json', 'json to ini', 'application.properties', 'pyproject', 'cargo.toml', 'config format'],
      help: {
        summary: 'Converts configuration files between TOML (pyproject.toml, Cargo.toml), INI, .env, Java .properties, JSON and YAML. Paste a file, choose what it should become, and copy the result.',
        steps: ['Paste the configuration. Its format is detected; choose it under "From" if the guess is wrong.', 'Choose the format to convert to.', 'Copy or download the result.'],
        example: { input: '[server]\nhost = "0.0.0.0"\nport = 8080', output: '{\n  "server": {\n    "host": "0.0.0.0",\n    "port": 8080\n  }\n}' },
        notes: [
          'Comments are not carried over: JSON has none, and the other formats would put them in the wrong place.',
          'INI, .env and .properties hold only text. With "Read numbers and true/false" on, values such as 8080 and true become numbers and booleans; values with leading zeros stay text.',
          'INI sections become objects, and [a.b] becomes b inside a. Repeated keys written as key[] become a list.',
          'Writing .env, nested keys are joined with "_" in upper case (database.host becomes DATABASE_HOST). Writing .properties, they are joined with dots and lists use [0], [1] as Spring Boot reads them.',
          'TOML has no null, so keys whose value is null are left out; the result says which.',
        ] },
      inputs: [{ id: 'src', kind: 'code', language: 'ini', label: 'Configuration', sample: '# pyproject-style TOML\n[project]\nname = "devvy-demo"\nversion = "1.2.0"\nrequires-python = ">=3.10"\ndependencies = ["requests>=2.31", "rich"]\n\n[tool.ruff]\nline-length = 100\nfix = true' }],
      options: [
        { id: 'from', label: 'From', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, ...CONFIG_FORMATS.map((f) => ({ value: f.value, label: f.label }))] },
        { id: 'to', label: 'To', kind: 'select', default: 'json', choices: CONFIG_FORMATS.map((f) => ({ value: f.value, label: f.label })) },
        { id: 'typed', label: 'Read numbers and true/false', kind: 'toggle', default: true, help: 'For INI, .env and .properties input, which store everything as text.' },
        { id: 'nest', label: 'Nest dotted .properties keys', kind: 'toggle', default: true, help: 'server.port=8080 becomes {"server": {"port": 8080}}. Off keeps "server.port" as one key.' },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', showIf: (o) => o.to === 'json' || o.to === 'yaml', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }] },
      ],
      run: async (ctx) => (await import('./_jsonConvertRun')).runConfigConvert(ctx) },
  ],
});
