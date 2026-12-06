/** Palette exports shared by the colour screens: Tailwind, CSS variables, SCSS, JSON and design tokens. */
import type { Output } from '~/core/types';

/** A palette is a set of named colours; each is one hex value or a scale keyed by step ("50" to "950"). */
export type Palette = Record<string, string | Record<string, string>>;

const flat = (p: Palette): { name: string; hex: string }[] =>
  Object.entries(p).flatMap(([name, v]) => (typeof v === 'string' ? [{ name, hex: v }] : Object.entries(v).map(([k, hex]) => ({ name: k === 'DEFAULT' ? name : `${name}-${k}`, hex }))));

export const toCssVariables = (p: Palette, prefix = '') => `:root {\n${flat(p).map((c) => `  --${prefix}${c.name}: ${c.hex};`).join('\n')}\n}`;
export const toScss = (p: Palette) => {
  const vars = flat(p).map((c) => `$${c.name}: ${c.hex};`).join('\n');
  const maps = Object.entries(p).filter(([, v]) => typeof v !== 'string').map(([name, v]) =>
    `$${name}: (\n${Object.entries(v as Record<string, string>).filter(([k]) => k !== 'DEFAULT').map(([k, hex]) => `  ${/^\d/.test(k) ? k : `"${k}"`}: ${hex},`).join('\n')}\n);`).join('\n\n');
  return maps ? `${vars}\n\n// Maps, for map.get($${Object.keys(p)[0]}, 500)\n${maps}` : vars;
};
/** Tailwind 3: an object for theme.extend.colors in tailwind.config.js. */
export const toTailwindConfig = (p: Palette) =>
  `/** @type {import('tailwindcss').Config} */\nmodule.exports = {\n  theme: {\n    extend: {\n      colors: ${JSON.stringify(p, null, 2).replace(/\n/g, '\n      ').replace(/"(\d+|[A-Za-z_$][\w$]*)":/g, '$1:').replace(/"/g, "'")},\n    },\n  },\n};`;
/** Tailwind 4: theme variables in CSS. */
export const toTailwindTheme = (p: Palette) => `@import "tailwindcss";\n\n@theme {\n${flat(p).map((c) => `  --color-${c.name}: ${c.hex};`).join('\n')}\n}`;
export const toJson = (p: Palette) => JSON.stringify(p, null, 2);
/**
 * Design Tokens Community Group format ($type / $value). Figma reads it through its variables import and
 * plugins such as Tokens Studio; Style Dictionary 4 reads it directly.
 */
export function toDesignTokens(p: Palette, group = 'color'): string {
  const token = (hex: string) => ({ $type: 'color', $value: hex });
  const body = Object.fromEntries(Object.entries(p).map(([name, v]) => [name, typeof v === 'string' ? token(v) : Object.fromEntries(Object.entries(v).map(([k, hex]) => [k === 'DEFAULT' ? 'base' : k, token(hex)]))]));
  return JSON.stringify({ [group]: body }, null, 2);
}

/** One tab per export format. */
export function paletteExports(p: Palette, filename = 'palette'): { title: string; output: Output }[] {
  return [
    { title: 'CSS variables', output: { kind: 'code', language: 'css', value: toCssVariables(p), filename: `${filename}.css` } },
    { title: 'Tailwind config', output: { kind: 'code', language: 'javascript', value: toTailwindConfig(p), filename: 'tailwind.config.js' } },
    { title: 'Tailwind 4 @theme', output: { kind: 'code', language: 'css', value: toTailwindTheme(p), filename: 'theme.css' } },
    { title: 'SCSS', output: { kind: 'code', language: 'scss', value: toScss(p), filename: `_${filename}.scss` } },
    { title: 'JSON', output: { kind: 'code', language: 'json', value: toJson(p), filename: `${filename}.json` } },
    { title: 'Figma tokens', output: { kind: 'code', language: 'json', value: toDesignTokens(p), filename: `${filename}.tokens.json` } },
  ];
}
