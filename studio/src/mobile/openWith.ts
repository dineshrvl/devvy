/**
 * "Open with": what to do with a file on a phone (shared in from another app, picked in Files, or just
 * made by a tool), and handing it to the tool picked. A standard tool screen gets the file in its first
 * file input that takes it; the PDF, Word and PowerPoint screens open it as their document.
 */
import { findEntry } from '~/core/registry';
import type { InputSpec } from '~/core/types';
import { setLaunchFile } from '~/platform/host';
import { stateKey, tabFiles, useStore } from '~/state/store';

export type FileKind = 'pdf' | 'image' | 'word' | 'slides' | 'sheet' | 'video' | 'audio' | 'archive' | 'text' | 'other';

export function kindOf(f: { name: string; type: string }): FileKind {
  const n = f.name.toLowerCase();
  const t = f.type;
  if (t === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (t.startsWith('image/') || /\.(heic|heif|avif|jxl|tiff?)$/.test(n)) return 'image';
  if (/\.(docx?|odt|rtf)$/.test(n) || t.includes('wordprocessingml')) return 'word';
  if (/\.(pptx?|odp)$/.test(n) || t.includes('presentationml')) return 'slides';
  if (/\.(xlsx?|ods|csv)$/.test(n) || t.includes('spreadsheetml')) return 'sheet';
  if (t.startsWith('video/') || /\.(mp4|mov|webm|mkv|3gp)$/.test(n)) return 'video';
  if (t.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|opus|aac|flac)$/.test(n)) return 'audio';
  if (/\.(zip|rar|7z|tar|gz|tgz)$/.test(n)) return 'archive';
  if (t.startsWith('text/') || /\.(txt|md)$/.test(n)) return 'text';
  return 'other';
}

/** Slugs (screens, modes) that can take the file, best first. Only tools that take a handed-over file. */
const BY_KIND: Record<FileKind, { slug: string; label: string; icon: string }[]> = {
  pdf: [
    { slug: 'pdf-workspace', label: 'Read, sign or annotate', icon: 'FilePen' },
    { slug: 'pdf-compress', label: 'Compress', icon: 'FileDown' },
    { slug: 'pdf-merge', label: 'Merge with others', icon: 'Combine' },
    { slug: 'pdf-split', label: 'Split', icon: 'Scissors' },
    { slug: 'pdf-to-images', label: 'Turn into images', icon: 'Image' },
    { slug: 'pdf-page-numbers', label: 'Add page numbers', icon: 'ListOrdered' },
    { slug: 'pdf-watermark', label: 'Watermark', icon: 'Stamp' },
    { slug: 'pdf-to-text', label: 'Copy the text', icon: 'TextInitial' },
  ],
  image: [
    { slug: 'png-to-jpg', label: 'Convert to JPG', icon: 'RefreshCw' },
    { slug: 'image-resize', label: 'Resize', icon: 'Scaling' },
    { slug: 'images-to-pdf', label: 'Make a PDF', icon: 'FileText' },
    { slug: 'photo-metadata', label: 'Remove location / metadata', icon: 'MapPinOff' },
    { slug: 'image-filters', label: 'Filters', icon: 'Wand' },
    { slug: 'image-combine', label: 'Collage', icon: 'LayoutGrid' },
    { slug: 'circle-crop', label: 'Round profile picture', icon: 'Circle' },
  ],
  word: [
    { slug: 'word-viewer', label: 'Read', icon: 'FileText' },
    { slug: 'word-to-pdf-office', label: 'Convert to PDF', icon: 'FileDown' },
    { slug: 'docx-to-text', label: 'Copy the text', icon: 'TextInitial' },
  ],
  slides: [
    { slug: 'powerpoint-viewer', label: 'View slides', icon: 'Presentation' },
    { slug: 'pptx-to-pdf-office', label: 'Convert to PDF', icon: 'FileDown' },
    { slug: 'pptx-to-images', label: 'Slides to images', icon: 'Images' },
  ],
  sheet: [
    { slug: 'xlsx-to-pdf', label: 'Convert to PDF', icon: 'FileDown' },
    { slug: 'xlsx-to-csv', label: 'Convert to CSV', icon: 'Table2' },
  ],
  video: [
    { slug: 'video-compress', label: 'Compress', icon: 'FilePlay' },
    { slug: 'mute-video', label: 'Remove the sound', icon: 'VolumeX' },
    { slug: 'video-to-gif', label: 'Make a GIF', icon: 'Film' },
    { slug: 'extract-audio', label: 'Save the audio', icon: 'FileMusic' },
    { slug: 'video-converter', label: 'Convert', icon: 'RefreshCw' },
  ],
  audio: [
    { slug: 'audio-converter', label: 'Convert', icon: 'RefreshCw' },
    { slug: 'audio-volume', label: 'Change volume', icon: 'Volume2' },
    { slug: 'audio-speed', label: 'Change speed', icon: 'Gauge' },
  ],
  archive: [],
  text: [],
  other: [],
};

export function suggestionsFor(f: { name: string; type: string }) {
  return BY_KIND[kindOf(f)].filter((s) => !!findEntry(s.slug));
}

/** The screens that read a handed-over document themselves (platform/host.ts useLaunchFile). */
const LAUNCH = new Set(['pdf-workspace', 'word-viewer', 'powerpoint-viewer']);

function accepts(spec: Extract<InputSpec, { kind: 'file' }>, file: File): boolean {
  if (!spec.accept) return true;
  const n = file.name.toLowerCase();
  return spec.accept.split(',').map((a) => a.trim().toLowerCase()).some((a) =>
    a.startsWith('.') ? n.endsWith(a) : a.endsWith('/*') ? file.type.startsWith(a.slice(0, -1)) : file.type === a);
}

/** Open a tool with the file in it. Returns false when the tool could not take it (it is still opened). */
export async function openWith(slug: string, file: File): Promise<boolean> {
  const st = useStore.getState();
  st.openEntry(slug, { newTab: true });
  const tab = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTabId);
  if (!tab) return false;
  const tool = findEntry(tab.toolId)?.tool;
  if (!tool) return false;
  if (LAUNCH.has(tool.id)) {
    setLaunchFile(stateKey(tab), { id: `m-${Date.now()}`, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), writable: false });
    return true;
  }
  const mode = tool.modes?.find((m) => m.id === tab.modeId) ?? tool.modes?.[0];
  const spec = mode?.inputs?.find((i): i is Extract<InputSpec, { kind: 'file' }> => i.kind === 'file' && accepts(i, file));
  if (!mode || !spec) return false;
  tabFiles.set(`${tab.id}:${mode.id}`, spec.id, [file]);
  return true;
}
