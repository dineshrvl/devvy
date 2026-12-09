import { describe, expect, it } from 'vitest';
import tool, { gradientValue, meshGradient } from './css-generators';
import { blobPath, boxShadowValue, cornerRadius, cssPattern, ease, elevationScale, gradientValueIn, interpolationClause, noiseSvg, organicRadius, sampledStops, smoothShadowLayers, smoothShadowValue, textShadowValue } from './_cssGeneratorsRun';
import { runMode } from '~/core/runner';
import { hex, hslToRgb, parseHex, rgbToHsl, rgba, rng, svgToDataUri, toHex } from './_lib';

describe('colour helpers', () => {
  it('parses and formats hex', () => {
    expect(parseHex('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(hex('3B82F6')).toBe('#3b82f6');
    expect(rgba('#000000', 0.256)).toBe('rgba(0, 0, 0, 0.26)');
    expect(rgba('#ff0000', 1)).toBe('rgb(255, 0, 0)');
    expect(() => parseHex('blue', 'Fill')).toThrow(/Fill must be a hex colour/);
  });
  it('round-trips HSL', () => {
    for (const c of ['#3b82f6', '#000000', '#ffffff', '#f59e0b', '#808080']) {
      const h = rgbToHsl(parseHex(c));
      expect(toHex(hslToRgb(h.h, h.s, h.l))).toBe(c);
    }
  });
  it('has a repeatable random generator', () => {
    const a = rng(5), b = rng(5), c = rng(6);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect(c()).not.toBe(xs[0]);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});

describe('gradients', () => {
  const stops = [{ color: '#111111' }, { color: '#eeeeee' }];
  it('builds each type', () => {
    expect(gradientValue({ type: 'linear', angle: 90, stops })).toBe('linear-gradient(90deg, #111111, #eeeeee)');
    expect(gradientValue({ type: 'radial', angle: 0, shape: 'ellipse', x: 20, y: 30, stops })).toBe('radial-gradient(ellipse at 20% 30%, #111111, #eeeeee)');
    expect(gradientValue({ type: 'conic', angle: 45, stops: [{ color: '#111111', pos: 0 }, { color: '#eeeeee', pos: 100 }] })).toBe('conic-gradient(from 45deg at 50% 50%, #111111 0%, #eeeeee 100%)');
    expect(gradientValue({ type: 'linear', angle: 0, repeating: true, stops })).toMatch(/^repeating-linear-gradient/);
    expect(() => gradientValue({ type: 'linear', angle: 0, stops: [stops[0]] })).toThrow();
  });
  it('builds a mesh that is stable for a seed', () => {
    const a = meshGradient(['#ff0000', '#00ff00', '#0000ff'], '#000000', 3, 50);
    expect(a).toEqual(meshGradient(['#ff0000', '#00ff00', '#0000ff'], '#000000', 3, 50));
    expect(a.points).toHaveLength(3);
    expect(a.points.every((p) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100)).toBe(true);
    expect(a.backgroundImage.match(/radial-gradient/g)).toHaveLength(3);
  });
});

describe('shadows', () => {
  it('writes a single shadow exactly', () => {
    expect(boxShadowValue({ x: 0, y: 4, blur: 12, spread: -2, color: '#000000', opacity: 0.2, layers: 1 })).toBe('0 4px 12px -2px rgba(0, 0, 0, 0.2)');
    expect(boxShadowValue({ x: 1, y: 1, blur: 0, spread: 0, color: '#000000', opacity: 1, layers: 1, inset: true })).toBe('inset 1px 1px 0 0 rgb(0, 0, 0)');
  });
  it('layers grow up to the requested offset', () => {
    const layers = boxShadowValue({ x: 0, y: 32, blur: 64, spread: 0, color: '#000000', opacity: 0.3, layers: 4 }).split(',\n').map((s) => s.trim());
    expect(layers).toHaveLength(4);
    expect(layers[0]).toMatch(/^0 4px 8px/);
    expect(layers[3]).toMatch(/^0 32px 64px/);
  });
  it('writes text shadow styles', () => {
    const base = { x: 2, y: 3, blur: 4, color: '#000000', opacity: 0.5, depth: 3 };
    expect(textShadowValue({ ...base, style: 'drop' })).toBe('2px 3px 4px rgba(0, 0, 0, 0.5)');
    expect(textShadowValue({ ...base, style: 'long' }).split(/(?<=\)), /)).toEqual(['1px 1px 0 rgba(0, 0, 0, 0.5)', '2px 2px 0 rgba(0, 0, 0, 0.5)', '3px 3px 0 rgba(0, 0, 0, 0.5)']);
    expect(textShadowValue({ ...base, style: 'outline' }).match(/rgba/g)).toHaveLength(8);
    expect(textShadowValue({ ...base, style: 'glow' }).match(/rgba/g)).toHaveLength(4);
    expect(() => textShadowValue({ ...base, x: 0, y: 0, style: 'long' })).toThrow(/direction/);
  });
});

describe('shapes and patterns', () => {
  it('writes border radius', () => {
    expect(cornerRadius(8, 8, 8, 8, 'px')).toBe('8px');
    expect(cornerRadius(8, 0, 16, 4, 'px')).toBe('8px 0 16px 4px');
    expect(organicRadius(30, 40, 60, 70)).toBe('30% 70% 40% 60% / 70% 40% 60% 30%');
  });
  it('draws a closed blob inside its box', () => {
    const d = blobPath(42, 7, 0.5, 400);
    expect(d).toBe(blobPath(42, 7, 0.5, 400));
    expect(d).not.toBe(blobPath(43, 7, 0.5, 400));
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(7);
    // Anchor points (the last pair of each curve) stay inside the box.
    for (const seg of d.split(' C').slice(1)) {
      const [x, y] = seg.trim().replace(' Z', '').split(' ')[2].split(',').map(Number);
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(400);
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(400);
    }
    expect(blobPath(1, 6, 0, 200)).toContain('M100,0');
  });
  it('writes every CSS pattern', () => {
    for (const k of ['stripes', 'dots', 'polka', 'grid', 'checks', 'diamonds', 'crosshatch', 'triangles'] as const) {
      const lines = cssPattern(k, '#111111', '#eeeeee', 20, 4);
      expect(lines.join('\n')).toContain('#111111');
      expect(lines.every((l) => l.endsWith(';'))).toBe(true);
    }
    expect(cssPattern('stripes', '#111111', '#eeeeee', 20, 4, 90)[0]).toBe('background: repeating-linear-gradient(90deg, #111111 0 4px, #eeeeee 4px 20px);');
  });
  it('draws diamonds, not a checkerboard', () => {
    const fg = '#111111', size = 40;
    const lines = cssPattern('diamonds', fg, '#eeeeee', size, 4);
    const image = lines.find((l) => l.startsWith('background-image:'))!;
    const layers = [...image.matchAll(/linear-gradient\((-?\d+)deg, #111111 (\d+)%, transparent (\d+)% (\d+)%, #111111 (\d+)%\)/g)].map((m) => m.slice(1).map(Number));
    expect(layers).toHaveLength(2);
    expect(lines).toContain(`background-size: ${size}px ${size}px;`);
    // Every layer sits on the same tile: a half-tile offset is what turns this recipe into a checkerboard.
    expect(lines.some((l) => l.startsWith('background-position'))).toBe(false);
    // Paint the CSS the way a browser does. On a square tile a gradient line at angle a has length
    // size x (|sin a| + |cos a|) and passes through the centre; 0deg points up and angles turn clockwise.
    const painted = (x: number, y: number) => {
      const px = ((x % size) + size) % size, py = ((y % size) + size) % size;
      return layers.some(([deg, a, b, c, d]) => {
        const rad = (deg * Math.PI) / 180, len = size * (Math.abs(Math.sin(rad)) + Math.abs(Math.cos(rad)));
        const t = (((px - size / 2) * Math.sin(rad) - (py - size / 2) * Math.cos(rad)) / len + 0.5) * 100;
        expect(a).toBe(b); expect(c).toBe(d);
        return t < a || t > c;
      });
    };
    // A square on its point: inside when |dx| + |dy| is under half a tile, measured from the nearest tile corner.
    const diamond = (x: number, y: number) => {
      const dx = Math.abs(x - Math.round(x / size) * size), dy = Math.abs(y - Math.round(y / size) * size);
      return dx + dy < size / 2;
    };
    // A checkerboard of half-tile squares, which is what the old CSS drew.
    const checker = (x: number, y: number) => (Math.floor(x / (size / 2)) + Math.floor(y / (size / 2))) % 2 === 0;
    let same = 0, asChecker = 0, n = 0;
    for (let x = 0.37; x < size * 2; x += 1.9) for (let y = 0.61; y < size * 2; y += 1.7) {
      n++;
      if (painted(x, y) === diamond(x, y)) same++;
      if (painted(x, y) === checker(x, y)) asChecker++;
    }
    expect(same).toBe(n);
    expect(asChecker).toBeLessThan(n * 0.7);
    // The points of one diamond: painted at a tile corner and just inside each tip, bare at the tile centre.
    expect(painted(0.5, 0.5)).toBe(true);
    expect(painted(size / 2 - 1, 0)).toBe(true);
    expect(painted(0, size / 2 - 1)).toBe(true);
    expect(painted(size / 2, size / 2)).toBe(false);
    expect(painted(size / 4 + 1, size / 4 + 1)).toBe(false);
  });
  it('makes a noise SVG that survives the data URI', () => {
    const svg = noiseSvg({ size: 128, frequency: 0.8, octaves: 3, opacity: 0.4, type: 'fractalNoise', mono: true, seed: 2 });
    expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('feTurbulence')?.getAttribute('baseFrequency')).toBe('0.8');
    const uri = svgToDataUri(svg);
    expect(uri).not.toMatch(/[<>"#]/);
    expect(decodeURIComponent(uri.replace('data:image/svg+xml,', ''))).toBe(svg.replace(/"/g, "'"));
  });
});

describe('gradient colour spaces and easing', () => {
  const stops = [{ color: '#0000ff' }, { color: '#ffff00' }];
  it('writes the CSS Color 4 interpolation clause', () => {
    expect(interpolationClause('srgb')).toBe(''); expect(interpolationClause('oklab', 'longer')).toBe('in oklab');
    expect(interpolationClause('oklch', 'longer')).toBe('in oklch longer hue'); expect(interpolationClause('hsl')).toBe('in hsl');
    expect(gradientValueIn({ type: 'linear', angle: 90, stops }, 'oklch')).toBe('linear-gradient(90deg in oklch, #0000ff, #ffff00)');
    expect(gradientValueIn({ type: 'radial', angle: 0, shape: 'circle', stops }, 'oklab')).toBe('radial-gradient(circle at 50% 50% in oklab, #0000ff, #ffff00)');
    expect(gradientValueIn({ type: 'conic', angle: 10, stops }, 'hsl', 'longer')).toBe('conic-gradient(from 10deg at 50% 50% in hsl longer hue, #0000ff, #ffff00)');
    expect(gradientValueIn({ type: 'linear', angle: 90, stops }, 'srgb')).toBe(gradientValue({ type: 'linear', angle: 90, stops }));
  });
  it('has easing curves that start at 0, end at 1 and keep their shape', () => {
    for (const k of ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'sine', 'cubic-in', 'cubic-out', 'smoothstep'] as const) { expect(ease(k, 0)).toBeCloseTo(0); expect(ease(k, 1)).toBeCloseTo(1); }
    expect(ease('ease-in', 0.5)).toBe(0.25); expect(ease('ease-out', 0.5)).toBe(0.75); expect(ease('ease-in-out', 0.5)).toBe(0.5); expect(ease('smoothstep', 0.25)).toBeCloseTo(0.15625);
    expect([0, 0.3, 0.6, 0.99].map((t) => ease('steps', t, 3))).toEqual([0, 0, 0.5, 1]);
  });
  it('samples stops in the chosen space', async () => {
    const srgb = await sampledStops(stops, { space: 'srgb', samples: 2 });
    expect(srgb).toEqual([{ color: '#0000ff', pos: 0 }, { color: '#808080', pos: 50 }, { color: '#ffff00', pos: 100 }]);
    const oklab = await sampledStops(stops, { space: 'oklab', samples: 2 });
    expect(oklab[1].color).not.toBe('#808080'); expect(oklab[0].color).toBe('#0000ff'); expect(oklab[2].color).toBe('#ffff00');
    const longer = await sampledStops([{ color: '#ff0000' }, { color: '#ffff00' }], { space: 'hsl', hue: 'longer', samples: 2 });
    expect(longer[1].color).toBe('#0080ff'); // hue 210, half way round the long arc from 0 to 60
    const three = await sampledStops([{ color: '#000000', pos: 0 }, { color: '#ffffff', pos: 20 }, { color: '#000000', pos: 100 }], { space: 'srgb', samples: 4 });
    expect(three.map((s) => s.pos)).toEqual([0, 5, 10, 15, 20, 40, 60, 80, 100]);
  });
  it('eases and makes hard bands', async () => {
    const eased = await sampledStops([{ color: '#000000' }, { color: '#ffffff' }], { space: 'srgb', easing: 'ease-in', samples: 4 });
    expect(eased[2]).toEqual({ color: '#404040', pos: 50 });
    const bands = await sampledStops([{ color: '#000000' }, { color: '#ffffff' }], { space: 'srgb', easing: 'steps', steps: 3 });
    expect(bands.map((s) => s.color)).toEqual(['#000000', '#000000', '#808080', '#808080', '#ffffff', '#ffffff']);
    expect(bands[1].pos).toBeCloseTo(33.333, 2); expect(bands[2].pos).toBeCloseTo(33.333, 2);
    await expect(sampledStops([{ color: '#000000' }], { space: 'oklab' })).rejects.toThrow();
  });
  it('gives a sampled fallback plus the native form from the mode', async () => {
    const mode = tool.modes!.find((m) => m.id === 'gradient-generator')!;
    const r = await runMode(mode, { input: {}, opt: { space: 'oklch', hue: 'longer' }, files: {} }, [], {} as any, new AbortController().signal);
    const css = (r.output as any).parts[1].output.value as string;
    expect(css).toContain('@supports'); expect(css).toContain('135deg in oklch longer hue'); expect(css.match(/#[0-9a-f]{6} \d/g)!.length).toBeGreaterThan(10);
    const e = await runMode(mode, { input: {}, opt: { easing: 'ease-in-out' }, files: {} }, [], {} as any, new AbortController().signal);
    expect((e.output as any).parts[1].output.value).not.toContain('@supports');
  });
});

describe('smooth shadows', () => {
  const spec = { layers: 4, x: 0, y: 40, blur: 80, spread: 0, color: '#000000', opacity: 0.2, curve: 'cubic-in' as const };
  it('spreads the layers along the curve and ends at the requested values', () => {
    const l = smoothShadowLayers(spec);
    expect(l).toHaveLength(4);
    expect(l[3]).toEqual({ x: 0, y: 40, blur: 80, spread: 0, alpha: 0.2 });
    expect(l[0].y).toBeCloseTo(40 / 64, 1); expect(l[1].y).toBe(5); expect(l[0].alpha).toBe(0.05);
    expect(l.map((x) => x.y)).toEqual([...l.map((x) => x.y)].sort((a, b) => a - b));
    expect(smoothShadowLayers({ ...spec, reverse: true }).map((x) => x.alpha)).toEqual([0.2, 0.15, 0.1, 0.05]);
    expect(smoothShadowLayers({ ...spec, curve: 'linear' }).map((x) => x.y)).toEqual([10, 20, 30, 40]);
  });
  it('writes CSS and an elevation scale', () => {
    const v = smoothShadowValue(spec).split(',\n').map((x) => x.trim());
    expect(v).toHaveLength(4); expect(v[3]).toBe('0 40px 80px 0 rgba(0, 0, 0, 0.2)');
    expect(smoothShadowValue({ ...spec, layers: 1, inset: true })).toBe('inset 0 40px 80px 0 rgba(0, 0, 0, 0.2)');
    const scale = elevationScale(spec);
    for (const n of ['xs', 'sm', 'md', 'lg', 'xl']) expect(scale).toContain(`--shadow-${n}:`);
    expect(scale).toContain('0 40px 80px 0 rgba(0, 0, 0, 0.2);\n  --shadow-xl');
  });
});
