import type { Adapter, Table } from './types';
import { asTable, cellText } from './model';

/**
 * Parquet through hyparquet (read) and hyparquet-writer (write), both plain JavaScript. Each column is
 * written with the narrowest type that holds all its values (BOOLEAN, INT32, INT64, DOUBLE, TIMESTAMP,
 * STRING or BYTE_ARRAY), nullable, with Snappy compression.
 */
const isPAR1 = (b: Uint8Array, at: number) => b[at] === 0x50 && b[at + 1] === 0x41 && b[at + 2] === 0x52 && b[at + 3] === 0x31;

export async function writeParquet(t: Table): Promise<Uint8Array> {
  const { parquetWriteBuffer } = await import('hyparquet-writer');
  const columnData = t.columns.map((name, i) => {
    const vals = t.rows.map((r) => (r[i] === undefined ? null : r[i]));
    const present = vals.filter((v) => v !== null);
    const all = (f: (v: unknown) => boolean) => present.length > 0 && present.every(f);
    if (all((v) => typeof v === 'boolean')) return { name, data: vals, type: 'BOOLEAN' as const, nullable: true };
    if (all((v) => (typeof v === 'number' && Number.isInteger(v)) || typeof v === 'bigint')) {
      const small = present.every((v) => typeof v === 'number' && v >= -2147483648 && v <= 2147483647);
      return small ? { name, data: vals, type: 'INT32' as const, nullable: true } : { name, data: vals.map((v) => (v === null ? null : BigInt(v as number))), type: 'INT64' as const, nullable: true };
    }
    if (all((v) => typeof v === 'number')) return { name, data: vals, type: 'DOUBLE' as const, nullable: true };
    if (all((v) => v instanceof Date)) return { name, data: vals, type: 'TIMESTAMP' as const, nullable: true };
    if (all((v) => v instanceof Uint8Array)) return { name, data: vals, type: 'BYTE_ARRAY' as const, nullable: true };
    return { name, data: vals.map((v) => (v === null ? null : cellText(v))), type: 'STRING' as const, nullable: true };
  });
  return new Uint8Array(parquetWriteBuffer({ columnData: columnData as any }));
}

export async function readParquet(bytes: Uint8Array, notes: string[] = []): Promise<Table> {
  const { parquetReadObjects, parquetMetadata } = await import('hyparquet');
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const meta = parquetMetadata(buf);
  // Top-level fields only: in the flattened schema a field's children follow it.
  const schema = meta.schema;
  const after = (k: number): number => { let j = k + 1; for (let n = schema[k].num_children ?? 0; n > 0; n--) j = after(j); return j; };
  const columns: string[] = [];
  for (let k = 1; k < schema.length; k = after(k)) columns.push(schema[k].name);
  let rows: Record<string, unknown>[];
  try { rows = await parquetReadObjects({ file: buf, utf8: true }); }
  catch (e) {
    const msg = (e as Error).message;
    throw new Error(/compress|codec|GZIP|ZSTD|BROTLI|LZ4/i.test(msg) ? `This Parquet file uses a compression this reader cannot undo (only uncompressed and Snappy are supported). ${msg}` : `This Parquet file could not be read. ${msg}`);
  }
  if (Number(meta.num_rows) > rows.length) notes.push(`Read ${rows.length} of ${meta.num_rows} rows.`);
  return { columns, rows: rows.map((r) => columns.map((c) => (r[c] === undefined ? null : r[c]))) };
}

export const parquet: Adapter = {
  id: 'parquet',
  detect: (s) => (s.bytes.length > 12 && isPAR1(s.bytes, 0) && isPAR1(s.bytes, s.bytes.length - 4) ? 99 : 0),
  read: async (s, _o, notes) => ({ kind: 'table', table: await readParquet(s.bytes, notes) }),
  write: async (d, _o, notes) => writeParquet(asTable(d, notes)),
};
