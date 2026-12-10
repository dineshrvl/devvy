import { expect, it } from 'vitest';
import type { Tool } from '~/core/types';

// Loads only this folder. The list below is every PDF mode that is not a backend mode but uploads when the backend runs.
const modules = import.meta.glob<{ default: Tool }>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true });
const tools = Object.values(modules).map((m) => m.default).filter(Boolean);
const sources = import.meta.glob<string>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true, query: '?raw', import: 'default' });

it('says so on every device mode that sends the file to the backend when it is running', () => {
  const flagged = tools.flatMap((t) => (t.modes ?? []).filter((m) => m.usesBackendWhenAvailable).map((m) => m.id)).sort();
  // HTML to PDF tries the backend's browser engine first; Compress (and Compress to a size) tries the backend's engines first.
  // Search and redact removes text on the backend when it runs, and replaces pages with pictures on this device otherwise.
  // PDF to text reads scanned pages with the backend's OCR when it runs.
  // Image to text reads pictures with the backend's Tesseract when it runs, and with tesseract.js on this device otherwise.
  // Word and PowerPoint to PDF (LibreOffice, then the browser engine) are modes of Word Convert and PowerPoint Convert in office/.
  // Image to Word and Image to Excel read the same way. Pages, Numbers and Keynote to PDF uses LibreOffice on the backend when it runs, and the file's own preview otherwise.
  expect(flagged).toEqual(['html-to-pdf', 'image-to-docx', 'image-to-text', 'image-to-xlsx', 'iwork-to-pdf', 'pdf-compress', 'pdf-compress-target', 'pdf-search-redact', 'pdf-to-text']);
  for (const t of tools) for (const m of t.modes ?? []) if (m.usesBackendWhenAvailable) expect(m.runsOn, m.id).not.toBe('backend');
  // PDF Studio is a custom screen: its true redaction and certificate signing send the PDF to the backend.
  expect(tools.filter((t) => t.usesBackendWhenAvailable).map((t) => t.id)).toEqual(['pdf-workspace']);
});

it('has no backend call in a screen file without a backend or optional-backend mode', () => {
  // A guard for new code: a screen file that talks to the backend must declare it on a mode.
  for (const [path, src] of Object.entries(sources)) {
    if (!/ctx\.api\b|\bfetch\(|htmlToPdf|backendCompress/.test(src)) continue;
    const tool = modules[path]?.default;
    const declared = !!tool?.needsBackend || (tool?.modes ?? []).some((m) => m.runsOn === 'backend' || m.usesBackendWhenAvailable);
    expect(declared, path).toBe(true);
  }
});
