import { it } from 'vitest';
import { findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import { api } from '~/platform/api';
const desc = (o: any): any => o.kind === 'multi' ? { kind: 'multi', parts: o.parts.map((p: any) => [p.title, desc(p.output)]) } : o.kind === 'code' ? { kind: 'code', lang: o.language, v: o.value.slice(0, 150) } : o.kind === 'kv' ? { kind: 'kv', rows: o.rows.slice(0, 6) } : o.kind === 'table' ? { kind: 'table', cols: o.columns, r: o.rows.slice(0, 2) } : o.kind === 'files' ? { kind: 'files', n: o.files.map((f: any) => f.filename + ':' + f.blob.type) } : o.kind === 'html' ? { kind: 'html', v: o.html.slice(0, 80) } : { kind: o.kind, fn: o.filename, t: o.blob?.type };
it('dump', async () => {
  const csv = 'name, email\nAda ,ada@x.com\nAda ,ada@x.com\nBob,bob@x.com\n';
  const cases: [string, any][] = [
    ['csv-cleaner', { src: csv }], ['csv-duplicates', { src: csv }], ['csv-to-json', { src: 'a,b\n1,2' }],
    ['json-path', { src: '{"store":{"books":[{"title":"x","price":5}]}}' }], ['json-to-csv', { src: '[{"a":1}]' }],
    ['markdown-to-html', { src: '# Hi\n\ntext' }], ['markdown-to-pdf', { src: '# Hi' }], ['html-to-pdf', { src: '<h1>x</h1>' }],
    ['jwt-decoder', { src: 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjF9.abc' }], ['extract-emails', { src: 'a@b.com c@d.com a@b.com' }],
    ['remove-duplicate-lines', { src: 'b\na\nb' }], ['sort-lines', { src: 'b\na' }], ['json-to-typescript', { src: '{"a":1}' }],
    ['hash-generator', { src: 'abc' }],
  ];
  for (const [id, input] of cases) {
    const e = findEntry(id)!;
    const r = await runMode(e.mode ?? e.tool.modes![0], { input, opt: {}, files: {} }, [], api, new AbortController().signal);
    console.log(id, JSON.stringify(r.error ?? desc(r.output)));
  }
  const fh = findEntry('file-hash')!.mode!;
  const r = await runMode(fh, { input: {}, opt: {}, files: { file: [new File(['abc'], 'a.txt')] } }, [], api, new AbortController().signal);
  console.log('file-hash', JSON.stringify(r.error ?? desc(r.output)));
}, 60000);
