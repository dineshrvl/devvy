import { defineTool, type OptValues, type ToolAlias } from '~/core/types';
import { DATA_FORMATS, FILE_KINDS, TARGETS, type DataFormat } from './_formats/meta';

const SAMPLE = `id,name,address.city,address.country,active,joined
1,Ada Lovelace,London,UK,true,2024-03-14
2,Linus O'Neil,Helsinki,FI,false,2025-01-02
`;

const SOURCES = [
  { value: 'auto', label: 'Detect' },
  ...DATA_FORMATS.filter((f) => f.read).map((f) => ({ value: f.id, label: f.label })),
  ...FILE_KINDS.map((k) => ({ value: k.id, label: k.label })),
];
const is = (key: string, ...ids: string[]) => (o: OptValues) => ids.includes(String(o[key] ?? (key === 'from' ? 'auto' : 'json')));
const TEXT_TREE: DataFormat[] = ['json', 'json5', 'jsonc', 'yaml', 'xml', 'plist'];

/** Other names for the pairs people search for: each opens this screen with From and To set. */
const PAIRS: [DataFormat, DataFormat, string, string][] = [
  ['xml', 'json', 'XML', 'JSON'], ['json', 'xml', 'JSON', 'XML'], ['xml', 'yaml', 'XML', 'YAML'], ['yaml', 'xml', 'YAML', 'XML'], ['xml', 'csv', 'XML', 'CSV'], ['csv', 'xml', 'CSV', 'XML'],
  ['toml', 'yaml', 'TOML', 'YAML'], ['yaml', 'toml', 'YAML', 'TOML'], ['toml', 'json', 'TOML', 'JSON'], ['json', 'toml', 'JSON', 'TOML'],
  ['csv', 'yaml', 'CSV', 'YAML'], ['yaml', 'csv', 'YAML', 'CSV'],
  ['json', 'parquet', 'JSON', 'Parquet'], ['parquet', 'json', 'Parquet', 'JSON'], ['csv', 'parquet', 'CSV', 'Parquet'], ['parquet', 'csv', 'Parquet', 'CSV'], ['parquet', 'xlsx', 'Parquet', 'Excel'], ['xlsx', 'parquet', 'Excel', 'Parquet'],
  ['ndjson', 'csv', 'NDJSON', 'CSV'], ['csv', 'ndjson', 'CSV', 'NDJSON'], ['ndjson', 'json', 'NDJSON', 'JSON'], ['json', 'ndjson', 'JSON', 'NDJSON'],
  ['msgpack', 'json', 'MessagePack', 'JSON'], ['json', 'msgpack', 'JSON', 'MessagePack'],
  ['cbor', 'json', 'CBOR', 'JSON'], ['json', 'cbor', 'JSON', 'CBOR'],
  ['bson', 'json', 'BSON', 'JSON'], ['json', 'bson', 'JSON', 'BSON'],
  ['avro', 'json', 'Avro', 'JSON'], ['json', 'avro', 'JSON', 'Avro'], ['avro', 'csv', 'Avro', 'CSV'], ['csv', 'avro', 'CSV', 'Avro'],
  ['plist', 'json', 'plist', 'JSON'], ['json', 'plist', 'JSON', 'plist'],
  ['hcl', 'json', 'HCL', 'JSON'], ['json', 'hcl', 'JSON', 'HCL'], ['hcl', 'yaml', 'HCL', 'YAML'],
  ['protobuf', 'json', 'Protobuf', 'JSON'], ['json', 'protobuf', 'JSON', 'Protobuf'],
  ['markdown-table', 'csv', 'Markdown table', 'CSV'], ['csv', 'markdown-table', 'CSV', 'Markdown table'], ['markdown-table', 'json', 'Markdown table', 'JSON'], ['json', 'markdown-table', 'JSON', 'Markdown table'],
  ['html-table', 'csv', 'HTML table', 'CSV'], ['csv', 'html-table', 'CSV', 'HTML table'], ['html-table', 'json', 'HTML table', 'JSON'],
  ['json5', 'json', 'JSON5', 'JSON'], ['json', 'json5', 'JSON', 'JSON5'], ['jsonc', 'json', 'JSONC', 'JSON'],
  ['tsv', 'json', 'TSV', 'JSON'], ['json', 'tsv', 'JSON', 'TSV'], ['ini', 'yaml', 'INI', 'YAML'], ['env', 'yaml', '.env', 'YAML'], ['properties', 'yaml', 'Properties', 'YAML'],
  ['xlsx', 'yaml', 'Excel', 'YAML'], ['yaml', 'xlsx', 'YAML', 'Excel'], ['xml', 'xlsx', 'XML', 'Excel'],
];
export const CONVERT_ALIASES: ToolAlias[] = PAIRS.map(([from, to, a, b]) => ({
  id: `${from}-to-${to}`, name: `${a} to ${b}`, mode: 'convert-anything', opt: { from, to }, nameOnly: true,
  keywords: [`${a.toLowerCase()} to ${b.toLowerCase()}`, `convert ${a.toLowerCase()}`, `${b.toLowerCase()} converter`],
}));

export default defineTool({
  id: 'convert-anything', name: 'Convert Anything', category: 'data', icon: 'Shuffle',
  description: 'Drop any file or paste text: its format is detected and it converts to any format it can become. Data formats (JSON, YAML, TOML, XML, CSV, Excel, Parquet, Avro, MessagePack, CBOR, BSON, Protobuf and more) convert here, any to any; documents, pictures, sound, video and archives go through the screen that converts them.',
  keywords: ['convert', 'converter', 'file converter', 'format converter', 'any format', 'universal converter', 'detect format', 'json', 'yaml', 'xml', 'csv', 'parquet', 'avro', 'msgpack', 'cbor', 'bson', 'protobuf', 'toml', 'hcl', 'plist', 'ndjson', 'jsonl'],
  aliases: CONVERT_ALIASES,
  modes: [{
    id: 'convert-anything', name: 'Convert anything',
    description: 'Detects the format of each file or of pasted text and converts it to the format chosen under "To". The result lists every format the input can become.',
    keywords: ['file converter', 'format converter', 'detect format'],
    bulk: { input: 'files', output: 'files', target: 'file' },
    inputs: [
      { id: 'file', kind: 'file', multiple: true, label: 'Files', hint: 'Any file: data, documents, pictures, sound, video or archives. Several files come back as one ZIP. A file here is used instead of the text below.' },
      { id: 'src', kind: 'code', language: 'plaintext', label: 'Or paste text', sample: SAMPLE, placeholder: 'Paste JSON, YAML, XML, CSV, TOML, INI, .env, HCL, a Markdown or HTML table…' },
    ],
    options: [
      { id: 'from', label: 'From', kind: 'select', default: 'auto', choices: SOURCES, help: 'Detect looks at the file extension and the content. The result says what was found; choose here when it is wrong.' },
      { id: 'to', label: 'To', kind: 'select', default: 'json', choices: TARGETS.map((t) => ({ value: t.id, label: t.label })), help: 'If the input cannot become this format, the result lists what it can become.' },
      // Reading
      { id: 'typed', label: 'Read numbers and true/false in text', kind: 'toggle', default: true, help: 'CSV, TSV, tables, INI, .env, .properties and XML hold only text. On, 42 and true become a number and a boolean; values with leading zeros stay text.' },
      { id: 'header', label: 'First row holds column names', kind: 'toggle', default: true, help: 'For CSV, TSV and Excel, read and written.' },
      { id: 'inDelimiter', label: 'CSV separator in the input', kind: 'select', default: 'auto', showIf: is('from', 'auto', 'csv'), choices: [{ value: 'auto', label: 'Detect' }, { value: 'comma', label: 'Comma ,' }, { value: 'semicolon', label: 'Semicolon ;' }, { value: 'pipe', label: 'Pipe |' }] },
      { id: 'sheet', label: 'Sheet', kind: 'text', default: '', placeholder: 'the first sheet', showIf: is('from', 'auto', 'xlsx'), help: 'For an Excel input: the sheet name or its number, counting from 1.' },
      { id: 'tableIndex', label: 'Table number', kind: 'number', default: 1, min: 1, step: 1, showIf: is('from', 'markdown-table', 'html-table', 'markdown', 'html'), help: 'For Markdown and HTML with several tables.' },
      { id: 'unflatten', label: 'Nest dotted column names', kind: 'toggle', default: true, help: 'From a table to a document: the column address.city becomes "city" inside "address". Nested data written to a table is flattened the same way.' },
      // Writing
      { id: 'indent', label: 'Indentation', kind: 'select', default: '2', showIf: is('to', ...TEXT_TREE), choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }, { value: '0', label: 'Compact (JSON, XML)' }] },
      { id: 'delimiter', label: 'CSV separator', kind: 'select', default: 'comma', showIf: is('to', 'csv'), choices: [{ value: 'comma', label: 'Comma ,' }, { value: 'semicolon', label: 'Semicolon ;' }, { value: 'pipe', label: 'Pipe |' }] },
      { id: 'quoteAll', label: 'Quote every value', kind: 'toggle', default: false, showIf: is('to', 'csv', 'tsv') },
      { id: 'yamlFlow', label: 'YAML style', kind: 'select', default: 'block', showIf: is('to', 'yaml'), choices: [{ value: 'block', label: 'Block (one value per line)' }, { value: 'mixed', label: 'Block, short lists and maps inline' }, { value: 'flow', label: 'Flow ({ } and [ ] everywhere)' }] },
      { id: 'yamlDocs', label: 'A list as separate documents (---)', kind: 'toggle', default: false, showIf: is('to', 'yaml') },
      { id: 'xmlAttr', label: 'XML attribute prefix', kind: 'text', default: '@', showIf: (o) => o.from === 'xml' || o.to === 'xml', help: 'Keys that start with this are attributes: {"@id": 1} is id="1".' },
      { id: 'xmlText', label: 'XML text key', kind: 'text', default: '#text', showIf: (o) => o.from === 'xml' || o.to === 'xml', help: 'The key for an element\'s text when it also has attributes or children.' },
      { id: 'xmlArrays', label: 'XML elements as lists', kind: 'select', default: 'repeated', showIf: is('from', 'xml'), choices: [{ value: 'repeated', label: 'Only when repeated' }, { value: 'always', label: 'Always (same shape every time)' }] },
      { id: 'xmlRoot', label: 'XML root element', kind: 'text', default: 'root', showIf: is('to', 'xml'), help: 'Used when the data has no single top-level key to be the root.' },
      { id: 'xmlItem', label: 'Name for list items', kind: 'text', default: 'item', showIf: is('to', 'xml', 'toml', 'ini', 'hcl'), help: 'The element (XML) or key (TOML, INI, HCL) that items of a top-level list go under.' },
      { id: 'table', label: 'SQL table name', kind: 'text', default: 'data', showIf: is('to', 'sql') },
      { id: 'dialect', label: 'SQL dialect', kind: 'select', default: 'postgresql', showIf: is('to', 'sql'), choices: [{ value: 'postgresql', label: 'PostgreSQL' }, { value: 'mysql', label: 'MySQL / MariaDB' }, { value: 'sqlite', label: 'SQLite' }, { value: 'sqlserver', label: 'SQL Server' }] },
      { id: 'create', label: 'Include CREATE TABLE', kind: 'toggle', default: true, showIf: is('to', 'sql') },
      { id: 'avroCodec', label: 'Avro compression', kind: 'select', default: 'deflate', showIf: is('to', 'avro'), choices: [{ value: 'deflate', label: 'Deflate' }, { value: 'null', label: 'None' }] },
      { id: 'proto', label: 'Proto definition', kind: 'text', multiline: true, default: '', placeholder: 'syntax = "proto3";\nmessage Person { string name = 1; int32 id = 2; }', showIf: (o) => o.from === 'protobuf' || o.to === 'protobuf', help: 'The .proto text that describes the message. Imports of other files are not followed; google/protobuf well-known types are built in.' },
      { id: 'message', label: 'Message type', kind: 'text', default: '', placeholder: 'the top-level message', showIf: (o) => o.from === 'protobuf' || o.to === 'protobuf', help: 'Its name, with or without the package.' },
    ],
    help: {
      summary: 'One screen for converting files and text. Drop a file (or several) or paste text: the format is detected from the extension and the content, and it converts to the format you choose. The result says what was detected and lists every format the input can become.',
      steps: [
        'Drop one or more files, or paste text in the box.',
        'Check "Detected format" in the result. If it is wrong, choose the right one under "From".',
        'Choose the target under "To". If the input cannot become it, the result lists the formats it can become.',
        'Copy or download the result. Several files come back as one ZIP, with a report of what happened to each.',
      ],
      example: { input: 'id,name,address.city\n1,Ada,London', output: '[\n  {\n    "id": 1,\n    "name": "Ada",\n    "address": {\n      "city": "London"\n    }\n  }\n]', note: 'CSV to JSON: the dotted column becomes a nested object.' },
      notes: [
        'Data formats convert here, any to any: JSON, JSON5, JSONC, JSON Lines (NDJSON), YAML (several documents too), TOML, XML, INI, .env, .properties, HCL, plist (XML and binary), CSV, TSV, Excel, Markdown tables, HTML tables, MessagePack, CBOR, BSON, Avro, Parquet and Protocol Buffers; SQL INSERT statements are written only.',
        'Documents (Word, PowerPoint, PDF, Markdown, HTML, text), pictures, sound and video are converted by the screen that converts them (Word Convert, PDF Convert, Image Converter, Audio Editor, Video Tools and so on), with the same results. A target that needs the engine says so in the list.',
        'Archives (ZIP, TAR, TAR.GZ, 7z, RAR and the others the Archives screen opens) can be repacked as ZIP, TAR or TAR.GZ.',
        'Documents and tables meet in records: a table is a list of records, one per row; a column named address.city becomes city inside address, and nested objects written to a table become dotted columns. Lists inside records are written to a table as JSON text.',
        'XML: attributes are keys with the prefix (default @), element text next to attributes is under #text, and a repeated element becomes a list. Choose "XML elements as lists: Always" for the same shape whatever the count.',
        'Binary values (bytes) are Base64 text in the text formats; 64-bit integers stay exact in the binary formats and become text in JSON when they are too large for a JavaScript number. Dates are ISO 8601 text in formats without a date type.',
        'Protocol Buffers needs the .proto text and the message type: choose Protocol Buffers under From or To to fill them in.',
        'Parquet is read when uncompressed or Snappy-compressed, and written with Snappy. Avro reads null, deflate and snappy containers and writes null or deflate, with the schema worked out from the data.',
        'Comments in YAML, TOML, INI, JSONC and HCL are not carried over.',
        'Everything runs on this device. The libraries for each format load only when that format is used.',
      ],
    },
    run: async (ctx) => (await import('./_formats/convert')).runConvertAnything(ctx),
  }],
});
