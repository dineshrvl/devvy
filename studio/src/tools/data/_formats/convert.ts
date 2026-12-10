/**
 * Convert anything: detect each input, then either convert it here (data formats, through model.ts) or hand
 * it to the screen that already converts that kind of file (routes.ts). Loaded on first run.
 */
import { Idle, type KvRow, type Mode, type OptValues, type Output, type RunContext } from '~/core/types';
import { DATA_BY_ID, FILE_TARGETS, KIND_BY_ID, isDataFormat, sourceLabel, targetLabel, type DataFormat } from './meta';
import { ADAPTERS } from './index';
import { detectSource, type Detection } from './detect';
import { routeFor, routesFrom, type Route } from './routes';
import { makeSrc, textSrc, type Data, type Src } from './types';

export interface Reachable { id: string; label: string; via?: string; engine?: boolean }

/** The data format a source is read as, when it can be read as data at all. */
export function dataReader(from: string): DataFormat | undefined {
  if (isDataFormat(from)) return DATA_BY_ID.get(from)!.read ? from : undefined;
  return KIND_BY_ID.get(from as never)?.dataVia;
}

async function modeById(id: string): Promise<{ mode: Mode; tool: string } | undefined> {
  const { findEntry } = await import('~/core/registry');
  const e = findEntry(id);
  return e?.mode ? { mode: e.mode, tool: e.tool.name } : undefined;
}

/** Every target a source can become, data formats first, with the screen that makes the others. */
export async function reachable(from: string): Promise<Reachable[]> {
  const out: Reachable[] = [];
  if (dataReader(from)) for (const f of DATA_BY_ID.values()) if (f.write) out.push({ id: f.id, label: f.label });
  for (const r of routesFrom(from)) {
    if (out.some((x) => x.id === r.to)) continue;
    if (r.mode === 'archive') { out.push({ id: r.to, label: targetLabel(r.to), via: 'Archives' }); continue; }
    const m = await modeById(r.mode);
    if (m) out.push({ id: r.to, label: targetLabel(r.to), via: `${m.tool}: ${m.mode.name}`, engine: m.mode.runsOn === 'backend' });
  }
  return out;
}

const baseName = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.(tar\.gz|tar\.bz2|tar\.xz)$/i, '').replace(/\.[^.]+$/, '') || 'converted';
export function outName(name: string, to: string): string {
  if (to === 'env') return '.env';
  const ext = DATA_BY_ID.get(to as DataFormat)?.ext[0] ?? FILE_TARGETS.find((t) => t.id === to)?.ext ?? to;
  return `${baseName(name || 'converted')}.${ext}`;
}

export interface Converted { detected: Detection; output: Output; notes: string[]; route?: string }

/** Converts one data source between data formats. */
export async function convertData(src: Src, from: DataFormat, to: DataFormat, opt: OptValues, notes: string[] = []): Promise<string | Uint8Array> {
  const reader = ADAPTERS[from];
  const writer = ADAPTERS[to];
  if (!reader.read) throw new Error(`${sourceLabel(from)} can only be written here, not read.`);
  if (!writer.write) throw new Error(`${sourceLabel(to)} can only be read here, not written.`);
  const data: Data = await reader.read(src, opt, notes);
  return writer.write(data, opt, notes);
}

/** Every output of another screen's mode as files, for a batch (ZIP) or as the one result. */
async function asFiles(out: Output, fallback: string): Promise<{ blob: Blob; filename: string }[]> {
  switch (out.kind) {
    case 'files': return out.files;
    case 'image': case 'media': return [{ blob: out.blob, filename: out.filename }];
    case 'code': return [{ blob: new Blob([out.value], { type: 'text/plain' }), filename: out.filename ?? fallback }];
    case 'html': return [{ blob: new Blob([out.source ?? out.html], { type: 'text/html' }), filename: out.filename ?? fallback }];
    case 'multi': return (await Promise.all(out.parts.map((p) => asFiles(p.output, fallback)))).flat();
    default: return [];
  }
}

async function runRoute(route: Route, src: Src, file: File | undefined, ctx: RunContext, from: string): Promise<Output> {
  if (route.mode === 'archive') return repack(src, route.to);
  const hit = await modeById(route.mode);
  if (!hit) throw new Error(`The screen that converts to ${targetLabel(route.to)} is not available in this edition.`);
  const { withDefaults } = await import('~/core/runner');
  const opt = withDefaults(hit.mode, { ...(route.opt ?? {}) });
  const input: Record<string, string> = {};
  const files: Record<string, File[]> = {};
  if (route.inputKind === 'text') input[route.input] = src.text();
  // Pasted text has no name: give it the extension of what it was detected as, which the other screens read.
  else files[route.input] = [file ?? new File([src.bytes as BlobPart], src.name || `input.${DATA_BY_ID.get(from as DataFormat)?.ext[0] ?? KIND_BY_ID.get(from as never)?.ext[0] ?? 'bin'}`)];
  return hit.mode.run({ ...ctx, input, files, opt });
}

/** Repacks any archive the Archives screen can open as ZIP, TAR or TAR.GZ. */
async function repack(src: Src, to: string): Promise<Output> {
  const { openArchive } = await import('~/tools/files/_archive');
  const arc = await openArchive(new File([src.bytes as BlobPart], src.name || 'archive'));
  try {
    const items = await arc.extract(null);
    const name = outName(src.name || 'archive', to);
    if (to === 'zip') {
      const { packZip } = await import('~/tools/files/_zipjs');
      return { kind: 'files', files: [{ blob: await packZip(items.map((i) => ({ path: i.name, data: i.blob }))), filename: name }] };
    }
    const { packTar } = await import('~/tools/files/_tar');
    return { kind: 'files', files: [{ blob: await packTar(items.map((i) => ({ path: i.name, data: i.blob })), { gzip: to === 'tgz' }), filename: name }] };
  } finally { await arc.close(); }
}

export async function convertOne(src: Src, file: File | undefined, ctx: RunContext): Promise<Converted> {
  const opt = ctx.opt;
  const to = String(opt.to || 'json');
  const notes: string[] = [];
  const detected = await detectSource(src, opt.from);
  const reader = dataReader(detected.id);
  if (reader && isDataFormat(to)) {
    const viaNote = reader !== detected.id ? `Read the ${sourceLabel(reader)} in this ${detected.label}.` : '';
    if (viaNote) notes.push(viaNote);
    const out = await convertData(src, reader, to, opt, notes);
    const meta = DATA_BY_ID.get(to)!;
    const filename = outName(src.name, to);
    const output: Output = typeof out === 'string'
      ? (to === 'html-table' ? { kind: 'html', html: out, source: out, filename } : { kind: 'code', value: out, language: meta.language, filename })
      : { kind: 'files', files: [{ blob: new Blob([out as BlobPart], { type: meta.mime }), filename }] };
    return { detected, output, notes };
  }
  const route = routeFor(detected.id, to);
  if (!route) {
    const can = await reachable(detected.id);
    throw new Unreachable(detected, to, can);
  }
  const output = await runRoute(route, src, file, ctx, detected.id);
  const m = route.mode === 'archive' ? undefined : await modeById(route.mode);
  return { detected, output, notes, route: m ? `${m.tool}: ${m.mode.name}` : 'Archives' };
}

export class Unreachable extends Error {
  constructor(public detected: Detection, public to: string, public can: Reachable[]) {
    super(`${detected.label} cannot become ${targetLabel(to)}.${can.length ? ` It can become: ${can.map((c) => c.label).join(', ')}.` : ''}`);
  }
}

const canRow = (can: Reachable[]): KvRow => ({ label: 'Can become', value: can.map((c) => `${c.label}${c.engine ? ' (needs the engine)' : ''}`).join(', ') || 'nothing here yet',
  hint: 'Choose one under "To". Targets made by another screen say which in the result.' });
const detectedRow = (d: Detection): KvRow => ({ label: 'Detected format', value: d.label, hint: d.by === 'chosen' ? 'As chosen under "From".' : d.note ?? (d.by === 'extension' ? 'From the file extension.' : 'From the content.') });

export async function runConvertAnything(ctx: RunContext): Promise<Output> {
  const files = ctx.files.file ?? [];
  const pasted = ctx.input.src ?? '';
  if (!files.length && !pasted.trim()) throw new Idle('Drop files or paste text to convert');
  const to = String(ctx.opt.to || 'json');
  const sources = files.length
    ? await Promise.all(files.map(async (f) => ({ src: makeSrc(f.name, new Uint8Array(await f.arrayBuffer())), file: f as File | undefined })))
    : [{ src: textSrc(pasted), file: undefined }];

  if (sources.length === 1) {
    let r: Converted;
    try { r = await convertOne(sources[0].src, sources[0].file, ctx); }
    catch (e) {
      if (!(e instanceof Unreachable)) throw e;
      // Not an error: show what was found and what it can become.
      return { kind: 'kv', rows: [detectedRow(e.detected), { label: `Cannot become`, value: targetLabel(e.to) }, canRow(e.can)] };
    }
    const rows: KvRow[] = [detectedRow(r.detected), { label: 'Converted to', value: targetLabel(to), ...(r.route ? { hint: `By ${r.route}.` } : {}) },
      canRow(await reachable(r.detected.id)), ...r.notes.map((n) => ({ label: 'Note', value: n }))];
    return { kind: 'multi', parts: [{ title: targetLabel(to), output: r.output }, { title: 'Detected', output: { kind: 'kv', rows } }] };
  }

  // Many files: each converted on its own, all results in one ZIP, and a line per file saying what happened.
  const out: { blob: Blob; filename: string }[] = [];
  const report: (string | number)[][] = [];
  const used = new Set<string>();
  for (const { src, file } of sources) {
    if (ctx.signal.aborted) break;
    try {
      const r = await convertOne(src, file, ctx);
      const made = await asFiles(r.output, outName(src.name, to));
      for (const f of made) {
        let name = f.filename, k = 2;
        while (used.has(name)) name = f.filename.replace(/(\.[^.]+)?$/, `-${k++}$1`);
        used.add(name);
        out.push({ blob: f.blob, filename: name });
      }
      report.push([src.name, r.detected.label, made.map((f) => f.filename).join(', '), r.notes.join(' ')]);
    } catch (e) {
      report.push([src.name, '', '', `Not converted: ${(e as Error).message}`]);
    }
  }
  if (!out.length) throw new Error(`None of the ${sources.length} files could be converted to ${targetLabel(to)}. ${report.map((r) => `${r[0]}: ${r[3]}`).slice(0, 3).join(' ')}`);
  return { kind: 'multi', parts: [
    { title: `${out.length} files`, output: { kind: 'files', files: out } },
    { title: 'Report', output: { kind: 'table', columns: ['File', 'Detected', 'Result', 'Notes'], rows: report, filename: 'conversion-report.csv' } },
  ] };
}
