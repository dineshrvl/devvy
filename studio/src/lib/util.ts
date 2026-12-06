import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { toast } from 'sonner';

export const cn = (...a: ClassValue[]) => twMerge(clsx(a));

export async function copyText(text: string, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast.success(what); }
  catch { toast.error('Copy failed. Select the text and copy it manually.'); }
}

export async function copyBlob(blob: Blob) {
  try {
    const png = blob.type === 'image/png' ? blob : await toPng(blob);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast.success('Image copied');
  } catch { toast.error('This browser cannot copy images. Use Download.'); }
}

async function toPng(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/png'));
}

export function download(blob: Blob, filename: string) {
  // Inside an editor, webviews cannot download: the editor shows a save dialog instead.
  const host = (globalThis as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__;
  if (host) { void import('~/platform/host').then((h) => h.hostDownload(blob, filename)); return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const downloadText = (text: string, filename: string, type = 'text/plain') =>
  download(new Blob([text], { type: `${type};charset=utf-8` }), filename);

export function formatBytes(n: number): string {
  if (!isFinite(n)) return '-';
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(n < 10 ? 2 : n < 100 ? 1 : 0)} ${u[i]}`;
}

export function toCsv(columns: string[], rows: (string | number)[][]): string {
  const esc = (v: string | number) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [columns, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}

export const EXT: Record<string, string> = {
  json: 'json', yaml: 'yaml', xml: 'xml', html: 'html', css: 'css', javascript: 'js', typescript: 'ts', sql: 'sql',
  markdown: 'md', plaintext: 'txt', csv: 'csv', shell: 'sh', python: 'py', toml: 'toml', ini: 'ini', go: 'go', java: 'java',
};
