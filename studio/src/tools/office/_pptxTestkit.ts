/** Fixtures and checks for the PowerPoint tests: real decks made with pptxgenjs, and a package consistency check. */
import JSZip from 'jszip';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDeck, markdownToSlides } from './_pptxBuild';
import { RED_PNG, asFile } from './_testkit';
import { MIME, relsPath, resolveTarget } from './_ooxml';
import { toBase64 } from './_pptx';

export const SAMPLE_MD = `# Roadmap

Spring edition

## Shipped

- New **search** with filters
  - Fast on big folders
- Offline mode

Notes: Start with the demo.

## Numbers

| Metric | Value |
| --- | --- |
| Sync | 14 s |

![logo](red.png)

Notes: Mention Acme Ltd twice. Acme Ltd likes that.

## Next

1. Hire
2. Launch
`;

export async function makeDeck(md = SAMPLE_MD, theme = 'clean', name = 'deck.pptx', ratio: '16:9' | '4:3' = '16:9'): Promise<File> {
  const slides = await markdownToSlides(md, { splitLevel: 2, notesMarker: 'Notes:' });
  const r = await buildDeck(slides, { theme, ratio, slideNumbers: false, image: async () => ({ data: `image/png;base64,${toBase64(RED_PNG)}`, width: 1, height: 1 }) });
  return asFile(r.bytes, name, MIME.pptx);
}

/** Problems that would make PowerPoint offer to repair the file. An empty list means the package is consistent. */
export async function problems(blob: Blob): Promise<string[]> {
  const zip = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
  const out: string[] = [];
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const ct = await zip.file('[Content_Types].xml')!.async('string');
  const defaults = new Set([...ct.matchAll(/<Default[^>]*Extension="([^"]+)"/g)].map((m) => m[1].toLowerCase()));
  const overrides = new Set([...ct.matchAll(/<Override[^>]*PartName="([^"]+)"/g)].map((m) => m[1].slice(1)));
  for (const o of overrides) if (!zip.file(o)) out.push(`content type for a missing part: ${o}`);
  for (const n of names) {
    if (n === '[Content_Types].xml') continue;
    if (!overrides.has(n) && !defaults.has(n.split('.').pop()!.toLowerCase())) out.push(`no content type: ${n}`);
    if (/\.xml$|\.rels$/.test(n)) { const x = await zip.file(n)!.async('string'); if (new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror').length) out.push(`not XML: ${n}`); }
    if (!n.endsWith('.rels')) continue;
    const owner = n === '_rels/.rels' ? '' : n.replace(/_rels\/([^/]+)\.rels$/, '$1');
    if (owner && !zip.file(owner)) out.push(`relationships of a missing part: ${n}`);
    const xml = await zip.file(n)!.async('string');
    const ids = new Set<string>();
    for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0])?.[1] ?? '', target = /\bTarget="([^"]+)"/.exec(m[0])?.[1] ?? '';
      if (ids.has(id)) out.push(`duplicate ${id} in ${n}`);
      ids.add(id);
      if (!/TargetMode="External"/.test(m[0]) && !zip.file(resolveTarget(owner, target))) out.push(`${n}: ${id} points to missing ${target}`);
    }
    if (owner && /\.xml$/.test(owner)) {
      const body = await zip.file(owner)!.async('string');
      for (const m of body.matchAll(/\br:(?:id|embed|link)="([^"]+)"/g)) if (!ids.has(m[1])) out.push(`${owner} uses ${m[1]} which has no relationship`);
    }
  }
  const pres = await zip.file('ppt/presentation.xml')!.async('string');
  const slideIds = [...pres.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]);
  if (new Set(slideIds).size !== slideIds.length) out.push('duplicate slide ids');
  const big: string[] = [...pres.matchAll(/<p:sldMasterId\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]);
  for (const n of names) if (/^ppt\/slideMasters\/[^/]+\.xml$/.test(n)) big.push(...[...(await zip.file(n)!.async('string')).matchAll(/<p:sldLayoutId\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]));
  if (new Set(big).size !== big.length) out.push('duplicate master or layout ids');
  for (const n of names) if (/^ppt\/slides\/[^/]+\.xml$/.test(n)) {
    const x = await zip.file(n)!.async('string');
    if (/<\/a:r><a:pPr/.test(x)) out.push(`paragraph properties after a run in ${n}`);
    const shapeIds = [...x.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]);
    if (new Set(shapeIds).size !== shapeIds.length) out.push(`duplicate shape ids in ${n}`);
    if (!zip.file(relsPath(n))) out.push(`slide without relationships: ${n}`);
  }
  return out;
}

/** With DEVVY_DUMP set to a folder, results are also written there so they can be opened in other software. */
export async function dump(blob: Blob, name: string): Promise<void> {
  const dir = process.env.DEVVY_DUMP;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), new Uint8Array(await blob.arrayBuffer()));
}
export const partText = async (blob: Blob, path: string) => (await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()))).file(path)?.async('string') ?? null;
export const partNames = async (blob: Blob) => Object.keys((await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()))).files).filter((n) => !n.endsWith('/'));
