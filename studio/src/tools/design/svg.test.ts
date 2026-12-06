import { describe, expect, it } from 'vitest';
import { inspectSvg, jsxAttrName, minifySvg, parseSvg, prettifySvg, svgBase64Uri, svgSize, svgToJsx } from './svg';

const SVG = `<?xml version="1.0"?>
<!-- note -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 48 24" class="logo">
  <title>Logo</title>
  <g id="a" style="fill: #FF0000; stroke-width: 2">
    <rect width="10" height="10" fill="#00f" stroke="none"/>
    <circle cx="5" cy="5" r="4" fill="#00F" fill-opacity="0.5" onclick="alert(1)"/>
  </g>
  <use xlink:href="#a" x="20"/>
  <text x="2" y="20" font-family="'Fira Sans', Arial">A {b} &amp; c</text>
</svg>`;

describe('parsing', () => {
  it('rejects things that are not SVG', () => {
    expect(() => parseSvg('<svg><g></svg>')).toThrow(/not valid SVG/);
    expect(() => parseSvg('<div xmlns="http://www.w3.org/1999/xhtml"/>')).toThrow(/not valid SVG/);
  });
  it('works out the natural size', () => {
    expect(svgSize(parseSvg(SVG))).toMatchObject({ width: 48, height: 24, from: 'viewBox' });
    expect(svgSize(parseSvg('<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="10mm"/>'))).toMatchObject({ width: 192, from: 'width and height attributes' });
    expect(svgSize(parseSvg('<svg xmlns="http://www.w3.org/2000/svg" width="100" viewBox="0 0 10 20"/>'))).toMatchObject({ width: 100, height: 200 });
    expect(svgSize(parseSvg('<svg xmlns="http://www.w3.org/2000/svg" width="100%"/>'))).toMatchObject({ width: 300, height: 150 });
  });
});

describe('transforms', () => {
  it('minifies without touching content', () => {
    const m = minifySvg(SVG);
    expect(m.startsWith('<svg')).toBe(true);
    expect(m).not.toMatch(/<!--|\n|>\s+</);
    expect(m).toContain('A {b} &amp; c');
    expect(parseSvg(m).querySelectorAll('*').length).toBe(parseSvg(SVG).querySelectorAll('*').length);
  });
  it('prettifies to equivalent markup', () => {
    const p = prettifySvg(minifySvg(SVG));
    expect(p.split('\n')[1]).toBe('  <title>Logo</title>');
    expect(p).toContain('\n    <rect width="10" height="10" fill="#00f" stroke="none"/>');
    expect(p).toContain('<text x="2" y="20" font-family="\'Fira Sans\', Arial">A {b} &amp; c</text>');
    expect(minifySvg(p)).toBe(minifySvg(SVG));
    expect(prettifySvg(SVG, '\t')).toContain('\n\t\t<rect');
  });
  it('converts to JSX', () => {
    expect(jsxAttrName('stroke-width')).toBe('strokeWidth');
    expect(jsxAttrName('xlink:href')).toBe('xlinkHref');
    expect(jsxAttrName('class')).toBe('className');
    expect(jsxAttrName('aria-label')).toBe('aria-label');
    const jsx = svgToJsx(SVG, 'Logo');
    expect(jsx).toContain('export default function Logo(props) {');
    expect(jsx).toContain('className="logo" {...props}>');
    expect(jsx).toContain("style={{ fill: '#FF0000', strokeWidth: 2 }}");
    expect(jsx).toContain('<use xlinkHref="#a" x="20" />');
    expect(jsx).toContain('fillOpacity="0.5" />');
    expect(jsx).not.toContain('onclick');
    expect(jsx).toContain("A {'{'}b{'}'} &amp; c");
    expect(svgToJsx(SVG, 'bad name', true)).toContain('function Icon(props: SVGProps<SVGSVGElement>)');
  });
  it('encodes base64 with non-Latin text', () => {
    const uri = svgBase64Uri('<svg xmlns="http://www.w3.org/2000/svg"><text>é✓</text></svg>');
    const bin = atob(uri.split(',')[1]);
    expect(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))).toContain('é✓');
  });
});

describe('inspector', () => {
  it('reports structure, colours and risks', () => {
    const r = inspectSvg(SVG);
    expect(r).toMatchObject({ width: 48, height: 24, viewBox: '0 0 48 24', elements: 7, ids: 1, title: 'Logo', hasXmlns: true, eventHandlers: 1, scripts: 0 });
    expect(r.colours).toEqual([{ value: '#00f', uses: 2, where: ['fill'] }, { value: '#ff0000', uses: 1, where: ['fill (style)'] }]);
    expect(r.fonts).toEqual(['Fira Sans', 'Arial']);
    expect(Object.fromEntries(r.tags)).toMatchObject({ svg: 1, g: 1, rect: 1, circle: 1, use: 1, text: 1, title: 1 });
  });
});
