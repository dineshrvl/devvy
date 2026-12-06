/** Pixel-art grid logic. A grid is n x n cells; each cell is 0 (empty) or 0xFFRRGGBB. Pure functions. */
export type Grid = Uint32Array;

export const hexToCell = (hex: string): number => {
  let h = hex.replace(/^#/, '');
  if (h.length === 3) h = h.replace(/./g, '$&$&');
  const v = parseInt(h.slice(0, 6), 16);
  return isNaN(v) ? 0 : (0xff000000 | v) >>> 0;
};
export const cellToHex = (c: number): string => `#${(c & 0xffffff).toString(16).padStart(6, '0')}`;

/** Fill the connected area of same-coloured cells around (x, y). Returns a new grid. */
export function floodFill(grid: Grid, n: number, x: number, y: number, color: number): Grid {
  const out = new Uint32Array(grid), target = grid[y * n + x];
  if (x < 0 || y < 0 || x >= n || y >= n || target === color) return out;
  const stack = [y * n + x];
  out[y * n + x] = color;
  while (stack.length) {
    const p = stack.pop()!, px = p % n;
    for (const q of [px > 0 ? p - 1 : -1, px < n - 1 ? p + 1 : -1, p - n, p + n]) {
      if (q >= 0 && q < out.length && out[q] === target) { out[q] = color; stack.push(q); }
    }
  }
  return out;
}

/** Cells on the straight line between two cells (Bresenham), so a fast drag leaves no gaps. */
export function linePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const pts: [number, number][] = [], dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    pts.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return pts;
}

/** Copy a grid into a new size, keeping the top-left cells. */
export function resizeGrid(grid: Grid, from: number, to: number): Grid {
  const out = new Uint32Array(to * to), m = Math.min(from, to);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) out[y * to + x] = grid[y * from + x];
  return out;
}

/** RGBA bytes for the grid at 1 pixel per cell. */
export function gridToRgba(grid: Grid, n: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const c = grid[i];
    if (!c) continue;
    d[i * 4] = (c >> 16) & 255; d[i * 4 + 1] = (c >> 8) & 255; d[i * 4 + 2] = c & 255; d[i * 4 + 3] = 255;
  }
  return d;
}

export const serialize = (grid: Grid, n: number): string => JSON.stringify({ n, cells: Array.from(grid, (c) => (c ? (c & 0xffffff).toString(36) : '')).join(',') });
export function deserialize(text: string | null): { n: number; grid: Grid } | null {
  try {
    const v = JSON.parse(text ?? '');
    const n = Number(v.n), parts = String(v.cells).split(',');
    if (!Number.isInteger(n) || n < 2 || n > 128 || parts.length !== n * n) return null;
    return { n, grid: Uint32Array.from(parts, (p) => (p === '' ? 0 : (0xff000000 | parseInt(p, 36)) >>> 0)) };
  } catch { return null; }
}

export const PALETTE = ['#000000', '#ffffff', '#7f7f7f', '#c3c3c3', '#880015', '#ed1c24', '#ff7f27', '#fff200', '#22b14c', '#00a2e8', '#3f48cc', '#a349a4', '#b97a57', '#ffaec9', '#b5e61d', '#99d9ea'];
