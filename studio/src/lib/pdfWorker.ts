/**
 * Point pdf.js at its worker. In the browser and the desktop app that is just its URL. Inside an
 * editor's webview (VS Code extension) pdf.js would wrap the URL in a blob worker that cannot load
 * the extension's files, so the worker is started here instead, through the webview's worker
 * loader, and handed to pdf.js as a port.
 */
import { inHost } from '~/platform/host';

let port: Worker | null = null;

export function configurePdfWorker(pdfjs: { GlobalWorkerOptions: { workerSrc: string; workerPort: Worker | null } }, workerUrl: string) {
  if (inHost()) {
    port ??= new Worker(new URL(workerUrl, document.baseURI), { type: 'module' });
    pdfjs.GlobalWorkerOptions.workerPort = port;
  } else {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  }
}

/** pdf.js's own files (CMaps, standard fonts, decoders) as an absolute URL, since the worker resolves them too. */
export const pdfAssetsUrl = (): string => new URL(`${import.meta.env.BASE_URL}pdfjs/`, document.baseURI).href;
