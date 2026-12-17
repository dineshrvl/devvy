import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { toast } from 'sonner';

export const cn = (...a: ClassValue[]) => twMerge(clsx(a));

export async function copyText(text: string, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast.success(what); }
  catch { toast.error('Copy failed. Select the text and copy it manually.'); }
}

/** Copies HTML as rich text (pasted into an email editor it keeps its formatting), with plain text for other targets. */
export async function copyHtml(html: string, plain: string, what = 'Copied as rich text') {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('no rich clipboard');
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
    toast.success(what);
  } catch {
    // Fallback: select the rendered HTML in a hidden element and use the legacy copy command, which keeps formatting.
    try {
      const div = document.createElement('div');
      div.innerHTML = html;
      Object.assign(div.style, { position: 'fixed', left: '-9999px', top: '0' });
      document.body.appendChild(div);
      const range = document.createRange(); range.selectNodeContents(div);
      const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(range);
      const ok = document.execCommand('copy');
      sel?.removeAllRanges(); div.remove();
      if (!ok) throw new Error('copy refused');
      toast.success(what);
    } catch { toast.error('Copy failed. Open the preview, select the signature and copy it manually.'); }
  }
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

/** Where downloads go instead of the browser's own (the mobile edition's share sheet, mobile/install.ts). */
let downloadHandler: ((blob: Blob, filename: string) => void) | null = null;
export function setDownloadHandler(fn: ((blob: Blob, filename: string) => void) | null) { downloadHandler = fn; }

export function download(blob: Blob, filename: string) {
  if (downloadHandler) { downloadHandler(blob, filename); return; }
  // Inside an editor, webviews cannot download: the editor shows a save dialog instead.
  const host = (globalThis as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__;
  if (host) { void import('~/platform/host').then((h) => h.hostDownload(blob, filename)); return; }
  // The desktop app: its system webview cancels a download link (on macOS nothing happens at all),
  // so the app writes the file itself. The phone app is Tauri too, but set a downloadHandler above.
  if ('__TAURI_INTERNALS__' in globalThis) { void desktopDownload(blob, filename); return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
/** The desktop app: into the Downloads folder, as a browser would (src-tauri/src/downloads.rs), and say where. */
async function desktopDownload(blob: Blob, filename: string): Promise<void> {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    // The name travels in a header, which is ASCII only: the hex of its UTF-8 bytes.
    const name = [...new TextEncoder().encode(filename)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const path = await invoke<string>('save_download', new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-file-name': name } });
    toast.success(`Saved ${path.split(/[\\/]/).pop()} to Downloads`, { description: path });
  } catch (e) {
    toast.error(`${filename} could not be saved`, { description: String((e as Error)?.message ?? e) });
  }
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
