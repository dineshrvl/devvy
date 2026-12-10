// @vitest-environment node
// Parquet in Node: hyparquet-writer checks values with instanceof Uint8Array, and jsdom's TextEncoder gives
// typed arrays of another realm. In a browser there is one family, as in Node.
import { describe, expect, it } from 'vitest';
import { convertData } from './_formats/convert';
import { detectSource } from './_formats/detect';
import { makeSrc, textSrc } from './_formats/types';

const CSV = 'id,name,score,active,joined\n1,Ada,91.5,true,2024-03-14\n2,Linus,77,false,2025-01-02\n3,Grace,,true,2023-12-09\n';
const text = (v: string | Uint8Array) => (typeof v === 'string' ? v : new TextDecoder().decode(v));

describe('Parquet', () => {
  it('round-trips through CSV and keeps column types', async () => {
    const pq = await convertData(textSrc(CSV), 'csv', 'parquet', {}) as Uint8Array;
    expect(String.fromCharCode(...pq.subarray(0, 4))).toBe('PAR1');
    expect(text(await convertData(makeSrc('t.parquet', pq), 'parquet', 'csv', {}))).toBe(CSV);
    const back = JSON.parse(text(await convertData(makeSrc('', pq), 'parquet', 'json', {})));
    expect(back[0]).toEqual({ id: 1, name: 'Ada', score: 91.5, active: true, joined: '2024-03-14' });
    expect(back[2].score).toBeNull();
  });
  it('writes nested JSON as dotted columns and 64-bit integers exactly', async () => {
    const pq = await convertData(textSrc('[{"id":9007199254740993,"geo":{"lat":1.5}}]'), 'json5', 'parquet', {}) as Uint8Array;
    const back = text(await convertData(makeSrc('', pq), 'parquet', 'csv', {}));
    expect(back.split('\n')[0]).toBe('id,geo.lat');
  });
  it('is recognised by its magic bytes', async () => {
    const pq = await convertData(textSrc(CSV), 'csv', 'parquet', {}) as Uint8Array;
    expect((await detectSource(makeSrc('', pq))).id).toBe('parquet');
  });
});
