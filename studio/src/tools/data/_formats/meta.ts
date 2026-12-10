/**
 * Convert anything: the formats it knows and the targets it offers, as plain data with no imports, so the
 * screen definition (convert-anything.ts) stays out of the way of the first load. The readers and writers
 * are one file per format in this folder and load on first use, each with its own library.
 */

/** Structured and tabular data formats: converted here, through one internal model (model.ts). */
export type DataFormat =
  | 'json' | 'json5' | 'jsonc' | 'ndjson' | 'yaml' | 'toml' | 'xml' | 'ini' | 'env' | 'properties' | 'hcl' | 'plist'
  | 'csv' | 'tsv' | 'xlsx' | 'markdown-table' | 'html-table' | 'sql' | 'msgpack' | 'cbor' | 'bson' | 'avro' | 'parquet' | 'protobuf';

/** Files that other screens convert (documents, pictures, sound, video, archives): routes.ts sends them there. */
export type FileKind = 'docx' | 'pptx' | 'pdf' | 'markdown' | 'html' | 'text' | 'image' | 'audio' | 'video' | 'archive' | 'epub' | 'mobi'
  | 'odt' | 'rtf' | 'doc' | 'iwork' | 'xps' | 'visio' | 'publisher' | 'email' | 'mbox' | 'vcf' | 'ics';

export type SourceId = DataFormat | FileKind;

export interface DataFormatMeta {
  id: DataFormat;
  label: string;
  /** File extensions, the first one is used for output. */
  ext: string[];
  /** 'tree': a document (objects and lists). 'table': rows and columns. */
  shape: 'tree' | 'table';
  binary: boolean;
  read: boolean;
  write: boolean;
  /** Editor language for text output. */
  language: string;
  mime: string;
}

const D = (id: DataFormat, label: string, ext: string[], shape: 'tree' | 'table', binary: boolean, language: string, mime: string, rw: { read?: boolean; write?: boolean } = {}): DataFormatMeta =>
  ({ id, label, ext, shape, binary, read: rw.read !== false, write: rw.write !== false, language, mime });

export const DATA_FORMATS: DataFormatMeta[] = [
  D('json', 'JSON', ['json'], 'tree', false, 'json', 'application/json'),
  D('json5', 'JSON5', ['json5'], 'tree', false, 'json', 'application/json5'),
  D('jsonc', 'JSON with comments (JSONC)', ['jsonc'], 'tree', false, 'json', 'application/json'),
  D('ndjson', 'JSON Lines / NDJSON', ['jsonl', 'ndjson'], 'tree', false, 'json', 'application/x-ndjson'),
  D('yaml', 'YAML', ['yaml', 'yml'], 'tree', false, 'yaml', 'application/yaml'),
  D('toml', 'TOML', ['toml'], 'tree', false, 'ini', 'application/toml'),
  D('xml', 'XML', ['xml'], 'tree', false, 'xml', 'application/xml'),
  D('ini', 'INI', ['ini', 'cfg', 'conf'], 'tree', false, 'ini', 'text/plain'),
  D('env', '.env', ['env'], 'tree', false, 'shell', 'text/plain'),
  D('properties', 'Java .properties', ['properties'], 'tree', false, 'ini', 'text/plain'),
  D('hcl', 'HCL (Terraform)', ['hcl', 'tf', 'tfvars'], 'tree', false, 'hcl', 'text/plain'),
  D('plist', 'Property list (plist)', ['plist'], 'tree', false, 'xml', 'application/x-plist'),
  D('csv', 'CSV', ['csv'], 'table', false, 'plaintext', 'text/csv'),
  D('tsv', 'TSV', ['tsv', 'tab'], 'table', false, 'plaintext', 'text/tab-separated-values'),
  D('xlsx', 'Excel workbook', ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods'], 'table', true, 'plaintext', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  D('markdown-table', 'Markdown table', ['md', 'markdown'], 'table', false, 'markdown', 'text/markdown'),
  D('html-table', 'HTML table', ['html', 'htm'], 'table', false, 'html', 'text/html'),
  D('sql', 'SQL INSERT statements', ['sql'], 'table', false, 'sql', 'application/sql', { read: false }),
  D('msgpack', 'MessagePack', ['msgpack', 'mpk'], 'tree', true, 'plaintext', 'application/msgpack'),
  D('cbor', 'CBOR', ['cbor'], 'tree', true, 'plaintext', 'application/cbor'),
  D('bson', 'BSON', ['bson'], 'tree', true, 'plaintext', 'application/bson'),
  D('avro', 'Avro container file', ['avro'], 'tree', true, 'plaintext', 'application/avro'),
  D('parquet', 'Parquet', ['parquet'], 'table', true, 'plaintext', 'application/vnd.apache.parquet'),
  D('protobuf', 'Protocol Buffers (binary)', ['pb', 'binpb', 'protobuf'], 'tree', true, 'plaintext', 'application/x-protobuf'),
];
export const DATA_BY_ID = new Map(DATA_FORMATS.map((f) => [f.id, f]));
export const isDataFormat = (id: string): id is DataFormat => DATA_BY_ID.has(id as DataFormat);

export const FILE_KINDS: { id: FileKind; label: string; ext: string[]; dataVia?: DataFormat }[] = [
  { id: 'docx', label: 'Word document', ext: ['docx', 'docm'] },
  { id: 'pptx', label: 'PowerPoint deck', ext: ['pptx', 'pptm', 'ppt', 'odp'] },
  { id: 'pdf', label: 'PDF', ext: ['pdf'] },
  { id: 'epub', label: 'EPUB e-book', ext: ['epub'] },
  { id: 'mobi', label: 'Kindle e-book (MOBI, AZW3)', ext: ['mobi', 'azw', 'azw3', 'prc'] },
  { id: 'odt', label: 'OpenDocument text', ext: ['odt', 'fodt', 'ott'] },
  { id: 'rtf', label: 'Rich Text document', ext: ['rtf'] },
  { id: 'doc', label: 'Older Word, WordPerfect or Works document', ext: ['doc', 'dot', 'wpd', 'wps'] },
  { id: 'iwork', label: 'Apple Pages, Numbers or Keynote file', ext: ['pages', 'numbers', 'key'] },
  { id: 'xps', label: 'XPS document', ext: ['xps', 'oxps'] },
  { id: 'visio', label: 'Visio drawing', ext: ['vsdx', 'vsd', 'vdx', 'vsdm'] },
  { id: 'publisher', label: 'Publisher file', ext: ['pub'] },
  { id: 'email', label: 'Email message', ext: ['eml', 'msg'] },
  { id: 'mbox', label: 'MBOX mailbox', ext: ['mbox', 'mbx'] },
  { id: 'vcf', label: 'vCard contacts', ext: ['vcf', 'vcard'] },
  { id: 'ics', label: 'iCalendar calendar', ext: ['ics', 'ical', 'icalendar'] },
  // Markdown and HTML documents also offer the data targets, through the tables in them.
  { id: 'markdown', label: 'Markdown document', ext: ['md', 'markdown'], dataVia: 'markdown-table' },
  { id: 'html', label: 'HTML page', ext: ['html', 'htm', 'xhtml'], dataVia: 'html-table' },
  { id: 'text', label: 'Plain text', ext: ['txt', 'text', 'log'] },
  { id: 'image', label: 'Picture', ext: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'jxl', 'gif', 'tif', 'tiff', 'bmp', 'ico', 'heic', 'heif', 'svg'] },
  { id: 'audio', label: 'Audio', ext: ['mp3', 'wav', 'flac', 'ogg', 'oga', 'm4a', 'aac', 'opus', 'aif', 'aiff', 'wma', 'mka'] },
  { id: 'video', label: 'Video', ext: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'm4v', 'ts', 'mts', '3gp'] },
  { id: 'archive', label: 'Archive', ext: ['zip', 'tar', 'tgz', 'gz', '7z', 'rar', 'bz2', 'xz', 'iso', 'cab'] },
];
export const KIND_BY_ID = new Map(FILE_KINDS.map((k) => [k.id, k]));

export const sourceLabel = (id: string): string => DATA_BY_ID.get(id as DataFormat)?.label ?? KIND_BY_ID.get(id as FileKind)?.label ?? id;

/** Targets that are not data formats: each is made by another screen's mode (routes.ts). */
export const FILE_TARGETS: { id: string; label: string; ext: string }[] = [
  { id: 'pdf', label: 'PDF', ext: 'pdf' },
  { id: 'docx', label: 'Word document (.docx)', ext: 'docx' },
  { id: 'pptx', label: 'PowerPoint deck (.pptx)', ext: 'pptx' },
  { id: 'html', label: 'HTML page', ext: 'html' },
  { id: 'markdown', label: 'Markdown document', ext: 'md' },
  { id: 'text', label: 'Plain text', ext: 'txt' },
  { id: 'epub', label: 'EPUB e-book', ext: 'epub' },
  { id: 'odt', label: 'OpenDocument text (.odt)', ext: 'odt' },
  { id: 'rtf', label: 'Rich Text (.rtf)', ext: 'rtf' },
  { id: 'ods', label: 'OpenDocument spreadsheet (.ods)', ext: 'ods' },
  { id: 'xls', label: 'Excel 97-2003 workbook (.xls)', ext: 'xls' },
  { id: 'odp', label: 'OpenDocument presentation (.odp)', ext: 'odp' },
  { id: 'vcf', label: 'vCard contacts (.vcf)', ext: 'vcf' },
  { id: 'ics', label: 'iCalendar calendar (.ics)', ext: 'ics' },
  { id: 'svg', label: 'SVG drawing', ext: 'svg' },
  ...['png', 'jpg', 'webp', 'avif', 'jxl', 'gif', 'tiff', 'bmp', 'ico'].map((x) => ({ id: x, label: x === 'jpg' ? 'JPEG picture' : x === 'jxl' ? 'JPEG XL picture' : `${x.toUpperCase()} picture`, ext: x })),
  ...['mp3', 'wav', 'm4a', 'opus', 'ogg', 'flac'].map((x) => ({ id: x, label: `${x.toUpperCase()} audio`, ext: x })),
  ...['mp4', 'mkv', 'mov', 'webm'].map((x) => ({ id: x, label: `${x.toUpperCase()} video`, ext: x })),
  { id: 'zip', label: 'ZIP archive', ext: 'zip' },
  { id: 'tar', label: 'TAR archive', ext: 'tar' },
  { id: 'tgz', label: 'TAR.GZ archive', ext: 'tar.gz' },
];

/** Every target, data formats first. */
export const TARGETS: { id: string; label: string }[] = [
  ...DATA_FORMATS.filter((f) => f.write).map((f) => ({ id: f.id, label: f.label })),
  ...FILE_TARGETS.map((t) => ({ id: t.id, label: t.label })),
];
export const targetLabel = (id: string): string => TARGETS.find((t) => t.id === id)?.label ?? id;
