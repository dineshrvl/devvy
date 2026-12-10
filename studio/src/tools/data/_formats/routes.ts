/**
 * Conversions this screen does not do itself: documents, pictures, sound, video and archives go to the
 * mode of the screen that already converts them (Word Convert, PDF Convert, Image Converter and so on),
 * run through its own `run` with the options below preset. Archives use the Archives screen's readers
 * and writers directly, because that screen has no modes to call.
 */
import type { OptValues } from '~/core/types';
import type { DataFormat, FileKind } from './meta';

export interface Route {
  from: (FileKind | DataFormat)[];
  to: string;
  /** The mode that does it, or 'archive' for the archive repacker in convert.ts. */
  mode: string;
  /** Which of the mode's inputs takes the source: a file input, a text input, or a multi-file input. */
  input: string;
  inputKind: 'file' | 'text';
  opt?: OptValues;
}

const R = (from: Route['from'], to: string, mode: string, input = 'file', opt?: OptValues, inputKind: Route['inputKind'] = 'file'): Route => ({ from, to, mode, input, inputKind, ...(opt ? { opt } : {}) });
const IMAGE_OUT = ['png', 'jpg', 'webp', 'avif', 'jxl', 'gif', 'tiff', 'bmp', 'ico'];
const AUDIO_OUT = ['mp3', 'wav', 'm4a', 'opus', 'ogg', 'flac'];
const DOC_TO = ['docx', 'pdf', 'html', 'markdown', 'text'];

export const ROUTES: Route[] = [
  // Word
  R(['docx'], 'pdf', 'word-to-pdf-office'),
  R(['docx'], 'html', 'docx-to-html'),
  R(['docx'], 'markdown', 'docx-to-markdown'),
  R(['docx'], 'text', 'docx-to-text'),
  R(['docx'], 'png', 'docx-to-images', 'file', { format: 'png' }),
  R(['docx'], 'jpg', 'docx-to-images', 'file', { format: 'jpg' }),
  // PowerPoint
  R(['pptx'], 'pdf', 'pptx-to-pdf-office'),
  R(['pptx'], 'png', 'pptx-to-images', 'file', { format: 'png' }),
  R(['pptx'], 'jpg', 'pptx-to-images', 'file', { format: 'jpg' }),
  R(['pptx'], 'text', 'pptx-to-text'),
  R(['pptx'], 'markdown', 'pptx-to-markdown'),
  // PDF
  R(['pdf'], 'docx', 'pdf-to-docx'),
  R(['pdf'], 'pptx', 'pdf-to-pptx'),
  R(['pdf'], 'html', 'pdf-to-html'),
  R(['pdf'], 'text', 'pdf-to-text'),
  ...['png', 'jpg', 'webp'].map((x) => R(['pdf'], x, 'pdf-to-images', 'file', { format: x })),
  // Markdown, HTML and plain text documents
  R(['markdown'], 'html', 'markdown-to-html', 'src', { full: true }, 'text'),
  R(['markdown'], 'pdf', 'markdown-to-pdf', 'src', undefined, 'text'),
  R(['markdown'], 'docx', 'markdown-to-docx', 'src', undefined, 'text'),
  R(['markdown'], 'pptx', 'markdown-to-pptx', 'src', undefined, 'text'),
  R(['html'], 'markdown', 'html-to-markdown', 'src', undefined, 'text'),
  R(['html'], 'pdf', 'html-to-pdf', 'src', undefined, 'text'),
  R(['html'], 'docx', 'html-to-docx', 'src', undefined, 'text'),
  R(['text'], 'pdf', 'text-to-pdf', 'src', undefined, 'text'),
  R(['text'], 'docx', 'text-to-docx', 'src', undefined, 'text'),
  // E-books
  R(['epub'], 'pdf', 'epub-to-pdf'),
  R(['epub'], 'text', 'epub-to-text', 'file', { format: 'text' }),
  R(['epub'], 'markdown', 'epub-to-text', 'file', { format: 'markdown' }),
  R(['epub'], 'html', 'epub-to-text', 'file', { format: 'html' }),
  R(['mobi'], 'epub', 'mobi-to-epub'),
  R(['pdf', 'docx', 'markdown', 'html', 'text'], 'epub', 'make-epub'),
  // Spreadsheets to PDF
  R(['xlsx', 'csv', 'tsv'], 'pdf', 'xlsx-to-pdf'),
  // Other office formats: OpenDocument, RTF, older Word, iWork, XPS, Visio, Publisher
  ...DOC_TO.map((x) => R(['odt', 'rtf', 'doc'], x, 'document-convert', 'file', { to: x })),
  R(['odt', 'doc', 'docx'], 'rtf', 'document-convert', 'file', { to: 'rtf' }),
  R(['rtf', 'doc', 'docx'], 'odt', 'document-convert', 'file', { to: 'odt' }),
  ...(['odt', 'rtf'] as const).flatMap((x) => [
    R(['markdown'], x, 'to-odt-rtf', 'src', { to: x, from: 'markdown' }, 'text'),
    R(['html'], x, 'to-odt-rtf', 'src', { to: x, from: 'html' }, 'text'),
    R(['text'], x, 'to-odt-rtf', 'src', { to: x, from: 'text' }, 'text'),
  ]),
  R(['docx'], 'xlsx', 'docx-tables-to-xlsx'),
  ...['ods', 'xls'].map((x) => R(['xlsx', 'csv', 'tsv'], x, 'spreadsheet-convert', 'file', { to: x })),
  R(['pptx'], 'odp', 'presentation-convert', 'file', { to: 'odp' }),
  R(['pptx'], 'mp4', 'pptx-to-video', 'file', { format: 'mp4' }),
  R(['pptx'], 'gif', 'pptx-to-video', 'file', { format: 'gif' }),
  ...['pdf', 'png', 'jpg', 'text'].map((x) => R(['iwork'], x, 'iwork-to-pdf', 'file', { to: x })),
  ...['pdf', 'png', 'jpg', 'svg'].map((x) => R(['xps'], x, 'xps-to-pdf', 'file', { to: x })),
  ...['pdf', 'png', 'jpg', 'svg'].map((x) => R(['visio'], x, 'visio-to-pdf', 'file', { to: x })),
  ...['pdf', 'png', 'jpg'].map((x) => R(['publisher'], x, 'publisher-to-pdf', 'file', { to: x })),
  // Email, contacts and calendars
  ...['pdf', 'html'].map((x) => R(['email'], x, 'email-to-pdf', 'file', { to: x })),
  R(['mbox'], 'csv', 'mbox-viewer', 'file', { export: 'csv' }),
  ...['csv', 'xlsx'].map((x) => R(['vcf'], x, 'vcf-to-csv', 'file', { format: x })),
  R(['xlsx', 'csv', 'tsv'], 'vcf', 'csv-to-vcf'),
  R(['xlsx', 'csv', 'tsv'], 'ics', 'excel-to-ics'),
  ...['csv', 'xlsx', 'pdf'].map((x) => R(['ics'], x, 'ics-to-csv', 'file', { format: x })),
  // Pictures to Word and Excel (OCR)
  R(['image'], 'docx', 'image-to-docx'),
  R(['image'], 'xlsx', 'image-to-xlsx'),
  // Pictures
  ...IMAGE_OUT.map((x) => R(['image'], x, 'image-convert', 'file', { target: x })),
  R(['image'], 'pdf', 'images-to-pdf', 'files'),
  R(['image'], 'pptx', 'images-to-pptx', 'files'),
  // Sound and video
  ...AUDIO_OUT.map((x) => R(['audio'], x, 'audio-converter', 'file', { format: x })),
  ...['mp4', 'mkv', 'mov', 'webm'].map((x) => R(['video'], x, 'video-converter', 'file', { preset: 'custom', format: x })),
  R(['video'], 'gif', 'video-to-gif', 'file', { format: 'gif' }),
  ...AUDIO_OUT.map((x) => R(['video'], x, 'extract-audio', 'file', { format: x })),
  // Archives
  ...['zip', 'tar', 'tgz'].map((x) => R(['archive'], x, 'archive')),
];

export const routesFrom = (from: string): Route[] => ROUTES.filter((r) => r.from.includes(from as FileKind));
export const routeFor = (from: string, to: string): Route | undefined => ROUTES.find((r) => r.to === to && r.from.includes(from as FileKind));
