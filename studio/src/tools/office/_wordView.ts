/** Helpers for the Word viewer: search highlighting over rendered HTML, outline targets and document figures. */
import { readProps, type Props } from './_ooxml';
import { Pkg, bodyOf, countWords, docxText, listComments, listRevisions, outlineOf, paragraphTexts, type Outline } from './_word';

const BLOCK = 'p, li, td, th, h1, h2, h3, h4, h5, h6';

/** Remove marks added by `highlight` and rejoin the text nodes they split. */
export function clearHighlights(root: HTMLElement): void {
  for (const m of Array.from(root.querySelectorAll('mark[data-hit]'))) {
    const parent = m.parentNode!;
    while (m.firstChild) parent.insertBefore(m.firstChild, m);
    parent.removeChild(m);
    parent.normalize();
  }
}

/**
 * Wrap every occurrence of `query` in <mark>. A match may run across several inline elements
 * (Word splits text into formatting runs), so text is matched per block and each piece is marked.
 * Returns the first mark of each match, in document order.
 */
export function highlight(root: HTMLElement, query: string, o: { matchCase?: boolean; limit?: number } = {}): HTMLElement[] {
  clearHighlights(root);
  if (!query) return [];
  const needle = o.matchCase ? query : query.toLowerCase();
  const limit = o.limit ?? 5000;
  const hits: HTMLElement[] = [];
  const doc = root.ownerDocument;
  // Innermost blocks only, so text is not searched twice.
  const blocks = Array.from(root.querySelectorAll<HTMLElement>(BLOCK)).filter((b) => !b.querySelector(BLOCK));
  let id = 0;
  for (const block of blocks.length ? blocks : [root]) {
    if (hits.length >= limit) break;
    const walker = doc.createTreeWalker(block, 4 /* NodeFilter.SHOW_TEXT */);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    const starts: number[] = [];
    let full = '';
    for (const n of nodes) { starts.push(full.length); full += n.data; }
    const hay = o.matchCase ? full : full.toLowerCase();
    if (hay.length !== full.length) continue; // case folding changed the length (rare scripts): skip rather than mis-mark
    const found: number[] = [];
    for (let at = hay.indexOf(needle); at >= 0 && found.length + hits.length < limit; at = hay.indexOf(needle, at + needle.length)) found.push(at);
    if (!found.length) continue;
    const firsts: HTMLElement[] = [];
    // Work backwards so earlier offsets stay valid while nodes are split.
    for (let k = found.length - 1; k >= 0; k--) {
      const s = found[k], e = s + needle.length;
      let first: HTMLElement | null = null;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const a = starts[i], b = a + nodes[i].data.length;
        if (b <= s || a >= e) continue;
        let node = nodes[i];
        const from = Math.max(0, s - a), to = Math.min(node.data.length, e - a);
        if (to < node.data.length) node.splitText(to);
        if (from > 0) node = node.splitText(from);
        const mark = doc.createElement('mark');
        mark.setAttribute('data-hit', String(id + k));
        node.parentNode!.insertBefore(mark, node);
        mark.appendChild(node);
        first = mark;
      }
      if (first) firsts.unshift(first);
    }
    id += found.length;
    hits.push(...firsts);
  }
  return hits;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The rendered element for each outline entry: the next block, in order, whose text is the heading's text. */
export function outlineTargets(root: HTMLElement, outline: Outline[]): (HTMLElement | null)[] {
  const ps = Array.from(root.querySelectorAll<HTMLElement>('section.docx article p, section.docx > p, article p')).filter((p, i, all) => all.indexOf(p) === i);
  const list = ps.length ? ps : Array.from(root.querySelectorAll<HTMLElement>('p'));
  const texts = list.map((p) => squash(p.textContent ?? ''));
  let at = 0;
  return outline.map((o) => {
    const i = texts.indexOf(squash(o.text), at);
    if (i < 0) return null;
    at = i + 1;
    return list[i];
  });
}

export interface DocFacts { props: Props; outline: Outline[]; words: number; characters: number; charactersNoSpaces: number; paragraphs: number; comments: number; revisions: number; images: number; tables: number; sections: number; pageSize: string }
/** Everything the viewer shows about a document besides its pages. */
export async function docFacts(src: Blob | Uint8Array): Promise<DocFacts> {
  const pkg = await Pkg.open(src);
  const doc = await pkg.need('word/document.xml');
  const body = bodyOf(doc);
  const text = await docxText(pkg, { notes: false, headers: false });
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const sect = Array.from(doc.getElementsByTagNameNS(W, 'pgSz')).pop();
  const mm = (tw: string | null | undefined) => Math.round((Number(tw) / 1440) * 25.4);
  return {
    props: await readProps(pkg.zip), outline: await outlineOf(pkg), words: countWords(text), characters: text.replace(/\n/g, '').length, charactersNoSpaces: text.replace(/\s/g, '').length,
    paragraphs: paragraphTexts(body).length, comments: (await listComments(pkg)).length, revisions: (await listRevisions(pkg)).length,
    images: pkg.paths(/^word\/media\//).length, tables: body.getElementsByTagNameNS(W, 'tbl').length, sections: doc.getElementsByTagNameNS(W, 'sectPr').length || 1,
    pageSize: sect ? `${mm(sect.getAttributeNS(W, 'w'))} x ${mm(sect.getAttributeNS(W, 'h'))} mm` : '',
  };
}
