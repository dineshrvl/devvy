/** Test helpers for the office screens: run a mode the way the workbench does, and read results back. */
import type { Output, Tool } from '~/core/types';
import { runMode } from '~/core/runner';

export const offlineApi = { base: '', json: async () => { throw new Error('Backend not connected.'); }, blob: async () => { throw new Error('Backend not connected.'); }, form: async () => { throw new Error('Backend not connected.'); }, health: async () => false };

export const asFile = (data: Uint8Array | ArrayBuffer | string | Blob, name: string, type = '') => new File([data as BlobPart], name, { type });

export async function run(tool: Tool, modeId: string, files: Record<string, File[]> = {}, opt: Record<string, unknown> = {}, input: Record<string, string> = {}, backend: Record<string, unknown> = {}): Promise<Output> {
  const mode = tool.modes!.find((m) => m.id === modeId);
  if (!mode) throw new Error(`no mode ${modeId}`);
  const r = await runMode(mode, { input, opt, files }, [], { ...offlineApi, ...backend } as never, new AbortController().signal);
  if (r.error) throw new Error(r.error);
  if (!r.output) throw new Error(`idle: ${r.idle}`);
  return r.output;
}
/** Every file in an output, looking inside tabs. */
export function filesOf(o: Output): { blob: Blob; filename: string }[] {
  if (o.kind === 'files') return o.files;
  if (o.kind === 'image') return [{ blob: o.blob, filename: o.filename }];
  if (o.kind === 'multi') return o.parts.flatMap((p) => filesOf(p.output));
  return [];
}
/** The first output of a kind, looking inside tabs. */
export function part<K extends Output['kind']>(o: Output, kind: K, title?: string): Extract<Output, { kind: K }> {
  if (o.kind === kind && !title) return o as never;
  if (o.kind === 'multi') for (const p of o.parts) { if (p.output.kind === kind && (!title || p.title === title)) return p.output as never; }
  throw new Error(`no ${kind} output${title ? ` titled ${title}` : ''}`);
}
export const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
/** 1x1 opaque red PNG. */
export const RED_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
