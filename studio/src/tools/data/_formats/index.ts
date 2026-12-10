/** Every data format's reader and writer, by id. Each loads its own library only when it runs. */
import type { DataFormat } from './meta';
import type { Adapter } from './types';
import { json } from './json';
import { json5 } from './json5';
import { jsonc } from './jsonc';
import { ndjson } from './ndjson';
import { yaml } from './yaml';
import { toml } from './toml';
import { xml } from './xml';
import { ini } from './ini';
import { env } from './env';
import { properties } from './properties';
import { hcl } from './hcl';
import { plist } from './plist';
import { csv } from './csv';
import { tsv } from './tsv';
import { xlsx } from './xlsx';
import { markdownTable } from './markdown-table';
import { htmlTable } from './html-table';
import { sql } from './sql';
import { msgpack } from './msgpack';
import { cbor } from './cbor';
import { bson } from './bson';
import { avro } from './avro';
import { parquet } from './parquet';
import { protobuf } from './protobuf';

export const ADAPTERS: Record<DataFormat, Adapter> = {
  json, json5, jsonc, ndjson, yaml, toml, xml, ini, env, properties, hcl, plist, csv, tsv, xlsx,
  'markdown-table': markdownTable, 'html-table': htmlTable, sql, msgpack, cbor, bson, avro, parquet, protobuf,
};
