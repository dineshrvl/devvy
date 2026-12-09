// The web app's backend, of type "none": runs in Devvy's sandboxed worker when the page calls
// devvy.run(). Same reply shape as every backend: { outputs } or { error }.
function channel(hex) {
  const v = parseInt(hex, 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function luminance(colour) {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(colour).trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return 0.2126 * channel(h.slice(0, 2)) + 0.7152 * channel(h.slice(2, 4)) + 0.0722 * channel(h.slice(4, 6));
}
async function run({ inputs }) {
  const a = luminance(inputs.foreground), b = luminance(inputs.background);
  if (a === null || b === null) return { error: 'Give both colours as hex, such as #1f2937.' };
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const r = Math.round(ratio * 100) / 100;
  return { outputs: { ratio: `${r.toFixed(2)}:1`, grades: { 'AA text': r >= 4.5 ? 'pass' : 'fail', 'AA large text': r >= 3 ? 'pass' : 'fail', 'AAA text': r >= 7 ? 'pass' : 'fail' } } };
}
