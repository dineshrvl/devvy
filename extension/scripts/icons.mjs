// Tool icons for the editor: the app's lucide icon for each tool, in its category's colour, as SVG
// files (a webview panel's tab icon and a tree row's icon must be image files). One light and one
// dark file per icon and colour: media/icons/<Icon>-<hue>-<light|dark>.svg, the names
// src/browse.ts asks for.
import fs from 'node:fs';
import path from 'node:path';

/** Names from older lucide releases the app still uses (studio/src/components/ui.tsx). */
const ALIAS = { History: 'RotateCcwClock', Fingerprint: 'FingerprintPattern', TerminalSquare: 'SquareTerminal', Code2: 'CodeXml' };

const pascal = (kebab) => kebab.split('-').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : '')).join('');

/** Every lucide icon by PascalCase name (and its aliases), as its list of SVG elements. */
function lucideIcons(dir) {
  const out = new Map();
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.mjs')) continue;
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const m = /const __iconData = (\{[\s\S]*?\n\});/.exec(text);
    if (!m) continue;
    // The module's own object literal (a build-time read of an installed package).
    const data = new Function(`return (${m[1]});`)();
    for (const n of [data.name, ...(data.aliases ?? [])]) out.set(pascal(n), data.node);
  }
  return out;
}

function resolve(icons, name) {
  return icons.get(name) ?? icons.get(ALIAS[name] ?? '') ?? icons.get(name.replace('Alert', 'ExclamationPoint')) ?? icons.get(name.replace(/2$/, '')) ?? icons.get('Box');
}

const attr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function svg(node, colour) {
  const body = node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${attr(v)}"`).join(' ')}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`;
}

export const iconFile = (icon, hue, theme) => `${icon}-${hue}-${theme}.svg`;

/** Write an icon file for each icon and colour the entries use. Returns how many. */
export function writeIcons(entries, lucideDir, outDir) {
  const icons = lucideIcons(lucideDir);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const done = new Set();
  for (const e of entries) {
    const key = `${e.icon}-${e.hue}`;
    if (done.has(key)) continue;
    done.add(key);
    const node = resolve(icons, e.icon);
    if (!node) continue;
    fs.writeFileSync(path.join(outDir, iconFile(e.icon, e.hue, 'dark')), svg(node, `hsl(${e.hue}, 75%, 62%)`));
    fs.writeFileSync(path.join(outDir, iconFile(e.icon, e.hue, 'light')), svg(node, `hsl(${e.hue}, 70%, 38%)`));
  }
  return done.size;
}
