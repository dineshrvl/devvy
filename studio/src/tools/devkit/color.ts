import { defineTool, type KvRow } from '~/core/types';
import { paletteExports } from '~/tools/design/_export';

const lib = () => import('culori');
const n = (v: number | undefined, d = 0) => String(Number((v ?? 0).toFixed(d)));

/** Read any CSS colour: hex, rgb(), hsl(), oklch(), lab(), named colours and more. */
export async function parseColor(input: string) {
  const { parse } = await lib();
  let s = String(input ?? '').trim();
  if (!s) throw new Error('Enter a colour such as #3b82f6, rgb(59 130 246) or oklch(62% 0.19 260).');
  if (/^[0-9a-f]{3,8}$/i.test(s) && [3, 4, 6, 8].includes(s.length)) s = `#${s}`;
  const m = s.match(/^(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})$/);
  if (m) s = `rgb(${m[1]}, ${m[2]}, ${m[3]})`;
  const c = parse(s);
  if (!c) throw new Error(`"${input.trim()}" is not a colour this tool can read. Try a hex code, rgb(), hsl(), oklch() or a CSS colour name.`);
  return c;
}

export type Gamut = 'sRGB' | 'Display P3' | 'Rec. 2020' | 'outside Rec. 2020';
export interface ColorFormats {
  hex: string; rgb: string; hsl: string; hsv: string; hwb: string; oklch: string; oklab: string; lab: string; lch: string; cmyk: string; alpha: number; inSrgb: boolean;
  /** color(display-p3 r g b), exact when the colour fits P3 and the nearest P3 colour otherwise. */
  p3: string; rec2020: string; srgbLinear: string; xyz: string;
  inP3: boolean; inRec2020: boolean;
  /** The smallest of the three standard gamuts that holds the colour. */
  gamut: Gamut;
  /** Plain-language note when the colour cannot be shown on an sRGB screen. Empty when it can. */
  gamutWarning: string;
}
export async function colorFormats(input: string): Promise<ColorFormats> {
  const { converter, formatHex, formatHex8, clampChroma, displayable, inGamut, toGamut } = await lib();
  const c = await parseColor(input);
  const inSrgb = displayable(c), inP3 = inSrgb || inGamut('p3')(c), inRec2020 = inP3 || inGamut('rec2020')(c);
  const p3 = converter('p3')(inP3 ? c : toGamut('p3', 'oklch')(c)), rec = converter('rec2020')(inRec2020 ? c : toGamut('rec2020', 'oklch')(c));
  const lin = converter('lrgb')(c), xyz = converter('xyz65')(c);
  const gamut: Gamut = inSrgb ? 'sRGB' : inP3 ? 'Display P3' : inRec2020 ? 'Rec. 2020' : 'outside Rec. 2020';
  const z = (v: number) => n(Math.abs(v) < 5e-5 ? 0 : v, 4);
  const safe = inSrgb ? c : clampChroma(c, 'oklch');
  const rgb = converter('rgb')(safe), hsl = converter('hsl')(safe), hsv = converter('hsv')(safe), hwb = converter('hwb')(safe);
  const oklch = converter('oklch')(c), oklab = converter('oklab')(c), lab = converter('lab')(c), lch = converter('lch')(c);
  const a = c.alpha ?? 1, al = a < 1 ? ` / ${n(a, 2)}` : '';
  const R = Math.round(Math.min(1, Math.max(0, rgb.r)) * 255), G = Math.round(Math.min(1, Math.max(0, rgb.g)) * 255), B = Math.round(Math.min(1, Math.max(0, rgb.b)) * 255);
  const k = 1 - Math.max(R, G, B) / 255;
  const cm = (x: number) => (k >= 1 ? 0 : Math.round(((1 - x / 255 - k) / (1 - k)) * 100));
  return {
    hex: a < 1 ? formatHex8(safe) : formatHex(safe), alpha: a, inSrgb, inP3, inRec2020, gamut,
    gamutWarning: inSrgb ? '' : inP3 ? 'Outside sRGB but inside Display P3. Wide-gamut screens show it exactly; others show the hex value, which is the nearest sRGB colour with the same lightness and hue.'
      : inRec2020 ? 'Outside Display P3. Only Rec. 2020 displays can show it; the hex and P3 values are the nearest colours in those gamuts.'
      : 'Outside every standard display gamut. The hex and P3 values are the nearest colours that can be shown.',
    p3: `color(display-p3 ${z(p3.r)} ${z(p3.g)} ${z(p3.b)}${al})`, rec2020: `color(rec2020 ${z(rec.r)} ${z(rec.g)} ${z(rec.b)}${al})`,
    srgbLinear: `color(srgb-linear ${z(lin.r)} ${z(lin.g)} ${z(lin.b)}${al})`, xyz: `color(xyz-d65 ${z(xyz.x)} ${z(xyz.y)} ${z(xyz.z)}${al})`,
    rgb: `rgb(${R} ${G} ${B}${al})`,
    hsl: `hsl(${n(hsl.h)} ${n(hsl.s * 100, 1)}% ${n(hsl.l * 100, 1)}%${al})`,
    hsv: `hsv(${n(hsv.h)}, ${n(hsv.s * 100, 1)}%, ${n(hsv.v * 100, 1)}%)`,
    hwb: `hwb(${n(hwb.h)} ${n(hwb.w * 100, 1)}% ${n(hwb.b * 100, 1)}%${al})`,
    oklch: `oklch(${n(oklch.l * 100, 2)}% ${n(oklch.c, 4)} ${n(oklch.h, 2)}${al})`,
    oklab: `oklab(${n(oklab.l * 100, 2)}% ${n(oklab.a, 4)} ${n(oklab.b, 4)}${al})`,
    lab: `lab(${n(lab.l, 2)} ${n(lab.a, 2)} ${n(lab.b, 2)}${al})`,
    lch: `lch(${n(lch.l, 2)} ${n(lch.c, 2)} ${n(lch.h, 2)}${al})`,
    cmyk: `cmyk(${cm(R)}%, ${cm(G)}%, ${cm(B)}%, ${Math.round(k * 100)}%)`,
  };
}

/** An 11-step scale (50 to 950) around a colour, made by changing OKLCH lightness and easing chroma at the ends. */
export async function shades(input: string): Promise<{ step: number; hex: string }[]> {
  const { converter, formatHex, clampChroma } = await lib();
  const base = converter('oklch')(await parseColor(input));
  const L: [number, number][] = [[50, 0.975], [100, 0.94], [200, 0.885], [300, 0.81], [400, 0.715], [500, 0.625], [600, 0.545], [700, 0.46], [800, 0.385], [900, 0.315], [950, 0.235]];
  return L.map(([step, l]) => {
    const edge = 1 - Math.abs(l - 0.6) / 0.6;
    return { step, hex: formatHex(clampChroma({ mode: 'oklch', l, c: (base.c ?? 0) * (0.35 + 0.65 * Math.max(0, edge) ** 0.7), h: base.h ?? 0 }, 'oklch')) };
  });
}

export async function harmonies(input: string): Promise<{ name: string; colors: string[] }[]> {
  const { converter, formatHex, clampChroma } = await lib();
  const b = converter('oklch')(await parseColor(input));
  const rot = (deg: number) => formatHex(clampChroma({ mode: 'oklch', l: b.l, c: b.c ?? 0, h: (((b.h ?? 0) + deg) % 360 + 360) % 360 }, 'oklch'));
  return [
    { name: 'Complementary', colors: [rot(0), rot(180)] }, { name: 'Analogous', colors: [rot(-30), rot(0), rot(30)] },
    { name: 'Triadic', colors: [rot(0), rot(120), rot(240)] }, { name: 'Split complementary', colors: [rot(0), rot(150), rot(210)] },
    { name: 'Tetradic', colors: [rot(0), rot(90), rot(180), rot(270)] },
  ];
}

/** WCAG 2.x contrast ratio. A translucent foreground is blended over the background first. */
export async function contrast(fg: string, bg: string): Promise<{ ratio: number; fgHex: string; bgHex: string; apca: number }> {
  const { wcagContrast, converter, formatHex } = await lib();
  const b = converter('rgb')(await parseColor(bg)), f = converter('rgb')(await parseColor(fg));
  const a = f.alpha ?? 1;
  const mix = a < 1 ? { mode: 'rgb' as const, r: f.r * a + b.r * (1 - a), g: f.g * a + b.g * (1 - a), b: f.b * a + b.b * (1 - a) } : f;
  const solidBg = { mode: 'rgb' as const, r: b.r, g: b.g, b: b.b };
  const fgHex = formatHex(mix), bgHex = formatHex(solidBg);
  return { ratio: wcagContrast(mix, solidBg), fgHex, bgHex, apca: apcaLc(rgb255(fgHex), rgb255(bgHex)) };
}
/**
 * APCA lightness contrast (Lc) for text on a background, from the public APCA-W3 constants, version 0.0.98G-4g.
 * Channels are 0 to 255 sRGB. Positive values are dark text on a light background, negative values the reverse.
 * APCA is the candidate method for WCAG 3; it is not part of WCAG 2 and does not replace the ratio for conformance.
 */
export function apcaLc(text: [number, number, number], bg: [number, number, number]): number {
  const Y = ([r, g, b]: [number, number, number]) => 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4;
  const clampBlack = (y: number) => (y > 0.022 ? y : y + (0.022 - y) ** 1.414);
  const yt = clampBlack(Y(text)), yb = clampBlack(Y(bg));
  if (Math.abs(yb - yt) < 0.0005) return 0;
  if (yb > yt) { const s = (yb ** 0.56 - yt ** 0.57) * 1.14; return s < 0.1 ? 0 : (s - 0.027) * 100; }
  const s = (yb ** 0.65 - yt ** 0.62) * 1.14;
  return s > -0.1 ? 0 : (s + 0.027) * 100;
}
/** APCA "bronze" use levels: the least |Lc| for each kind of content. */
export const APCA_LEVELS = [
  { label: 'Body text (preferred)', min: 90 }, { label: 'Body text (minimum)', min: 75 }, { label: 'Other content text, 16px bold or 24px', min: 60 },
  { label: 'Headlines and large text, 24px bold or 36px', min: 45 }, { label: 'Placeholder text, icons, disabled labels', min: 30 }, { label: 'Dividers and other non-text', min: 15 },
];
export const apcaVerdict = (lc: number) => { const a = Math.abs(lc); return a >= 90 ? 'Fine for any text' : a >= 75 ? 'Fine for body text' : a >= 60 ? 'Content text at 16px bold or 24px and up' : a >= 45 ? 'Large headlines only' : a >= 30 ? 'Non-essential text and icons only' : a >= 15 ? 'Non-text elements only' : 'Effectively invisible'; };
const rgb255 = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

export const WCAG = [
  { label: 'AA, normal text', min: 4.5 }, { label: 'AA, large text (18pt, or 14pt bold)', min: 3 }, { label: 'AA, icons and interface parts', min: 3 },
  { label: 'AAA, normal text', min: 7 }, { label: 'AAA, large text', min: 4.5 },
];

/** The closest change of lightness to the foreground that reaches a target ratio, or null when none can. */
export async function fixContrast(fg: string, bg: string, target: number): Promise<string | null> {
  const { converter, formatHex, clampChroma, wcagContrast } = await lib();
  const f = converter('oklch')(await parseColor(fg)), b = await parseColor(bg);
  let best: { hex: string; d: number } | null = null;
  for (let i = 0; i <= 200; i++) {
    const l = i / 200, cand = clampChroma({ mode: 'oklch', l, c: f.c ?? 0, h: f.h ?? 0 }, 'oklch');
    if (wcagContrast(cand, b) >= target) { const d = Math.abs(l - f.l); if (!best || d < best.d) best = { hex: formatHex(cand), d }; }
  }
  return best?.hex ?? null;
}

const swatchHtml = (title: string, rows: { name: string; colors: { hex: string; label?: string }[] }[]) => `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:16px;font:12px/1.4 ui-sans-serif,system-ui,sans-serif;background:#fff;color:#111}
h2{font-size:12px;margin:14px 0 6px;font-weight:600}h2:first-child{margin-top:0}
.row{display:flex;border-radius:8px;overflow:hidden;border:1px solid #0001}
.sw{flex:1;min-width:0;height:64px;display:flex;flex-direction:column;justify-content:flex-end;padding:6px;font:10px ui-monospace,monospace}
</style><title>${title}</title>${rows.map((r) => `<h2>${r.name}</h2><div class="row">${r.colors.map((c) => `<div class="sw" style="background:${c.hex};color:${lightText(c.hex) ? '#fff' : '#000'}">${c.label ? `<b>${c.label}</b>` : ''}${c.hex}</div>`).join('')}</div>`).join('')}`;
function lightText(hex: string) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] < 0.36;
}

export default defineTool({
  id: 'colour-tools', name: 'Colour Tools', category: 'developer', icon: 'Palette',
  description: 'Convert colours between hex, RGB, HSL, OKLCH, OKLAB, LAB, LCH and Display P3 with gamut warnings, build shades with Tailwind, SCSS and Figma token exports, and check WCAG 2 and APCA contrast.',
  keywords: ['color', 'hex', 'rgb', 'hsl', 'oklch', 'oklab', 'lab', 'lch', 'display-p3', 'wcag', 'apca', 'palette', 'gamut'],
  modes: [
    { id: 'color-tools', name: 'Convert and shades',
      help: {
        summary: 'Takes one colour and shows it in every common notation (hex, RGB, HSL, OKLCH and more), then builds a scale of eleven lighter and darker shades and a set of matching colours from it. Use it to translate a colour between design tools and code, or to start a palette from a brand colour.',
        steps: [
          'Pick a colour, or type any CSS colour such as #3b82f6, rgb(59 130 246), hsl(217 91% 60%) or teal.',
          'Copy the notation you need from the Formats tab.',
          'Open Shades for the scale from 50 (lightest) to 950 (darkest), and the tabs after it for the same scale as CSS variables and design-tool exports.',
          'Open Harmonies for colours that go with it: complementary, analogous, triadic and others.',
        ],
        notes: [
          'The typed colour, when filled in, is used instead of the picker.',
          'Shades and harmonies are worked out in OKLCH, a colour model where equal steps look equally different to the eye. The scale is similar in spirit to Tailwind\'s 50 to 950 steps but is not a copy of any Tailwind palette, and your input colour may not appear in it exactly.',
          'Gamut says whether ordinary (sRGB) screens can show the colour. If it is outside, the hex and RGB values are the nearest colour that can be shown.',
          'CMYK is a simple calculation without a print profile. Do not use it for print work that needs exact colour.',
        ],
      },
      keywords: ['color converter', 'hex to rgb', 'rgb to hex', 'hsl', 'oklch', 'hsv', 'color picker', 'tints', 'shades', 'palette'],
      options: [
        { id: 'color', label: 'Colour', kind: 'color', default: '#3b82f6' },
        { id: 'text', label: 'Or any CSS colour', kind: 'text', placeholder: 'oklch(62% 0.19 260), hsl(217 91% 60%), teal', help: 'When filled in, this is used instead of the picker.' },
        { id: 'name', label: 'Name for CSS variables', kind: 'text', default: 'brand', help: 'Used in the exports, for example --brand-500.' },
      ],
      run: async ({ opt }) => {
        const src = String(opt.text ?? '').trim() || String(opt.color ?? '');
        const f = await colorFormats(src), sh = await shades(src), har = await harmonies(src);
        const name = String(opt.name || 'brand').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'brand';
        const onWhite = await contrast(src, '#fff'), onBlack = await contrast(src, '#000');
        const rows: KvRow[] = [
          { label: 'HEX', value: f.hex, hint: f.inSrgb ? undefined : 'Nearest sRGB colour' },
          { label: 'RGB', value: f.rgb }, { label: 'HSL', value: f.hsl }, { label: 'OKLCH', value: f.oklch }, { label: 'HSV / HSB', value: f.hsv }, { label: 'HWB', value: f.hwb },
          { label: 'OKLAB', value: f.oklab }, { label: 'LAB', value: f.lab, hint: 'CIE Lab, D50' }, { label: 'LCH', value: f.lch, hint: 'CIE LCH, D50' },
          { label: 'Display P3', value: f.p3, hint: f.inP3 ? undefined : 'Nearest P3 colour' }, { label: 'Rec. 2020', value: f.rec2020, hint: f.inRec2020 ? undefined : 'Nearest Rec. 2020 colour' },
          { label: 'Linear sRGB', value: f.srgbLinear }, { label: 'XYZ (D65)', value: f.xyz },
          { label: 'CMYK', value: f.cmyk, hint: 'Simple conversion without a print profile' },
          { label: 'Gamut', value: f.gamut === 'sRGB' ? 'Inside sRGB' : f.gamut, hint: f.gamutWarning || 'Every screen can show this colour' },
          { label: 'On white', value: `${onWhite.ratio.toFixed(2)}:1`, hint: `WCAG 2 ratio. APCA Lc ${onWhite.apca.toFixed(1)}` },
          { label: 'On black', value: `${onBlack.ratio.toFixed(2)}:1`, hint: `WCAG 2 ratio. APCA Lc ${onBlack.apca.toFixed(1)}` },
        ];
        const html = swatchHtml('Shades', [{ name: 'Shades', colors: sh.map((s) => ({ hex: s.hex, label: String(s.step) })) }, ...har.map((h) => ({ name: h.name, colors: h.colors.map((hex) => ({ hex })) }))]);
        return { kind: 'multi', parts: [
          { title: 'Formats', output: { kind: 'kv', hero: true, rows } },
          { title: 'Shades', output: { kind: 'html', html, source: sh.map((s) => `${s.step}: ${s.hex}`).join('\n'), filename: 'shades.txt' } },
          ...paletteExports({ [name]: Object.fromEntries(sh.map((s) => [String(s.step), s.hex])) }, name),
          { title: 'Harmonies', output: { kind: 'table', filename: 'harmonies.csv', columns: ['Scheme', 'Colours'], rows: har.map((h) => [h.name, h.colors.join('  ')]) } },
        ] };
      } },
    { id: 'contrast-checker', name: 'Contrast checker',
      help: {
        summary: 'Measures how readable text of one colour is on a background of another, and says whether the pair meets the WCAG accessibility guidelines. Use it before choosing text, button and link colours.',
        steps: [
          'Choose the text colour and the background colour, or type any CSS colour for either.',
          'Read the ratio and the pass or fail for each WCAG level. Preview shows real text in the two colours.',
          'If it fails, the result suggests the nearest lighter or darker text colour that passes.',
        ],
        example: { input: 'Text #6b7280 on background #ffffff', output: 'Contrast ratio 4.83:1\nPasses AA' },
        notes: [
          'WCAG 2 ratios run from 1:1 (no contrast) to 21:1 (black on white). AA needs 4.5:1 for normal text and 3:1 for large text; AAA needs 7:1 and 4.5:1.',
          'APCA is a newer method proposed for WCAG 3 that models perception more closely. It is shown for guidance and does not count for WCAG 2 conformance. A negative Lc value means light text on a dark background.',
          'A partly transparent text colour is blended over the background first. Transparency in the background colour is ignored.',
          'The suggested fix changes lightness only and keeps the hue.',
          'A ratio does not cover font weight, very thin fonts or text over images. Check those by eye.',
        ],
      },
      description: 'WCAG 2 contrast ratio and APCA lightness contrast (APCA-W3 0.0.98G-4g) between a text colour and its background.', keywords: ['wcag', 'apca', 'accessibility', 'a11y', 'color contrast', 'aa', 'aaa', 'lc'],
      options: [
        { id: 'fg', label: 'Text colour', kind: 'color', default: '#6b7280' }, { id: 'bg', label: 'Background colour', kind: 'color', default: '#ffffff' },
        { id: 'fgText', label: 'Or any CSS text colour', kind: 'text', placeholder: 'oklch(55% 0.1 250), rgb(0 0 0 / 60%)', help: 'Used instead of the picker when filled in. A translucent colour is blended over the background.' },
        { id: 'bgText', label: 'Or any CSS background', kind: 'text', placeholder: 'hsl(210 40% 98%)' },
        { id: 'swap', label: 'Swap the two colours', kind: 'toggle' },
      ],
      run: async ({ opt }) => {
        const f0 = String(opt.fgText ?? '').trim() || opt.fg, b0 = String(opt.bgText ?? '').trim() || opt.bg;
        const fg = opt.swap ? b0 : f0, bg = opt.swap ? f0 : b0;
        const c = await contrast(fg, bg);
        const fixAA = c.ratio >= 4.5 ? null : await fixContrast(fg, bg, 4.5), fixAAA = c.ratio >= 7 ? null : await fixContrast(fg, bg, 7);
        const grade = c.ratio >= 7 ? 'Passes AAA' : c.ratio >= 4.5 ? 'Passes AA' : c.ratio >= 3 ? 'Passes AA for large text only' : 'Fails';
        const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;min-height:100vh;box-sizing:border-box;padding:28px;background:${c.bgHex};color:${c.fgHex};font-family:ui-sans-serif,system-ui,sans-serif">
<div style="font-size:28px;font-weight:700;margin-bottom:8px">Large heading text</div>
<p style="font-size:16px;line-height:1.5;max-width:60ch">Normal body text at 16 pixels. The quick brown fox jumps over the lazy dog, and reads the small print while doing so.</p>
<p style="font-size:12px">Small text at 12 pixels.</p>
<button style="font:inherit;padding:8px 14px;border-radius:8px;border:2px solid ${c.fgHex};background:transparent;color:${c.fgHex}">Outlined button</button>
<button style="font:inherit;padding:8px 14px;border-radius:8px;border:2px solid ${c.fgHex};background:${c.fgHex};color:${c.bgHex};margin-left:8px">Filled button</button></body>`;
        return { kind: 'multi', parts: [
          { title: 'Result', output: { kind: 'kv', hero: true, rows: [
            { label: 'Contrast ratio', value: `${c.ratio.toFixed(2)}:1`, hint: grade },
            ...WCAG.map((w) => ({ label: w.label, value: c.ratio >= w.min ? 'Pass' : 'Fail', hint: `Needs ${w.min}:1` })),
            { label: 'APCA lightness contrast', value: `Lc ${c.apca.toFixed(1)}`, hint: `${apcaVerdict(c.apca)}. ${c.apca < 0 ? 'Light text on dark' : 'Dark text on light'}` },
            { label: 'Text', value: c.fgHex }, { label: 'Background', value: c.bgHex },
            ...(fixAA ? [{ label: 'Nearest text colour that passes AA', value: fixAA, hint: 'Same hue, lightness changed' }] : []),
            ...(fixAAA ? [{ label: 'Nearest text colour that passes AAA', value: fixAAA, hint: 'Same hue, lightness changed' }] : c.ratio < 7 ? [{ label: 'AAA', value: 'No lightness of this hue reaches 7:1 on this background' }] : []),
          ] } },
          { title: 'APCA', output: { kind: 'table', filename: 'apca.csv', columns: ['Use', 'Needs |Lc|', 'Result'],
            rows: [...APCA_LEVELS.map((l) => [l.label, l.min, Math.abs(c.apca) >= l.min ? 'Pass' : 'Fail']), ['Method', 'APCA-W3 0.0.98G-4g', 'Candidate for WCAG 3, not a WCAG 2 criterion']] } },
          { title: 'Preview', output: { kind: 'html', html, source: `color: ${c.fgHex};\nbackground-color: ${c.bgHex};`, filename: 'colours.css' } },
        ] };
      } },
  ],
});
