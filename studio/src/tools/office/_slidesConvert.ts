/**
 * PowerPoint Convert's "Other presentations" mode: older PowerPoint (.ppt, .pps), OpenDocument (.odp) and
 * Keynote (.key) files to PowerPoint, ODP, PDF or slide pictures, and .pptx to ODP or .ppt. LibreOffice on the
 * engine does the format changes; .pptx pictures and PDF are drawn on this device when it is not there, and a
 * Keynote file falls back to the preview saved inside it. Loaded on first run.
 */
import type { KvRow, Output, RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { engineConvert, engineGap, extOf, needsEngine, officeEngine } from './_engineOffice';

export type SlidesTarget = 'pptx' | 'odp' | 'ppt' | 'pdf' | 'png' | 'jpg';
const LABEL: Record<string, string> = { ppt: 'PowerPoint 97-2003', pps: 'PowerPoint 97-2003 show', pot: 'PowerPoint 97-2003 template', pptx: 'PowerPoint', pptm: 'PowerPoint', ppsx: 'PowerPoint show', odp: 'OpenDocument presentation', fodp: 'OpenDocument presentation', otp: 'OpenDocument template', key: 'Keynote presentation' };

const done = (files: { blob: Blob; filename: string }[], rows: KvRow[]): Output => ({ kind: 'multi', parts: [
  files.length === 1 && /\.(png|jpe?g)$/i.test(files[0].filename) ? { title: 'Slide', output: { kind: 'image', ...files[0] } } : { title: 'Files', output: { kind: 'files', files } },
  { title: 'Notes', output: { kind: 'kv', rows } },
] });

export async function runPresentationConvert(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const ext = extOf(f.name);
  if (!LABEL[ext]) throw new Error('Choose a presentation: .ppt, .pps, .pptx, .odp or .key.');
  const to = String(ctx.opt.to ?? 'pptx') as SlidesTarget;
  if (ext === to || (ext === 'pptm' && to === 'pptx')) throw new Error(`This file is already ${LABEL[ext]}. Choose another format under To.`);
  const st = await officeEngine.state(ctx);
  const lo = !engineGap(st);
  const pictures = to === 'png' || to === 'jpg';
  const rows: KvRow[] = [{ label: 'From', value: LABEL[ext] }];

  if (lo) {
    const pdfOrFile = await engineConvert(ctx, f, pictures ? 'pdf' : to, `Converting ${LABEL[ext]} files`);
    rows.push({ label: 'Made with', value: 'LibreOffice on the Devvy engine' + (pictures ? ', then drawn as pictures on this device' : '') });
    if (!pictures) return done([{ blob: pdfOrFile, filename: rename(f.name, '', to) }], rows);
    const { pdfPages } = await import('~/tools/pdf/_fixedFormats');
    return done(await pdfPages(pdfOrFile, f.name, to, ctx.signal), rows);
  }

  // Without LibreOffice: .pptx can still be drawn here, and Keynote has its preview.
  if ((ext === 'pptx' || ext === 'pptm' || ext === 'ppsx') && (to === 'pdf' || pictures)) {
    rows.push({ label: 'Made on', value: 'This device, because LibreOffice on the Devvy engine is not available. ' + engineGap(st) });
    if (to === 'pdf') {
      const { pptxToPdfBlob } = await import('./_pptxPdf');
      const r = await pptxToPdfBlob(f, ctx.api, ctx.signal);
      return done([{ blob: r.blob, filename: rename(f.name, '', 'pdf') }], [...rows, { label: 'Engine', value: r.engine }]);
    }
    const P = await import('./_pptxPdf');
    const r = await P.renderSlides(f);
    try {
      const files = [];
      const pad = String(r.pages.length).length;
      for (let i = 0; i < r.pages.length; i++) {
        ctx.signal.throwIfAborted();
        files.push({ blob: await P.canvasBlob(await P.slideCanvas(r, i, 1920), to === 'png' ? 'image/png' : 'image/jpeg'), filename: rename(f.name, `-slide-${String(i + 1).padStart(pad, '0')}`, to) });
      }
      return done(files, rows);
    } finally { r.dispose(); }
  }
  if (ext === 'key' && (to === 'pdf' || pictures)) {
    const { runIworkConvert } = await import('~/tools/pdf/_fixedFormats');
    return runIworkConvert({ ...ctx, opt: { ...ctx.opt, to, engine: 'device' } });
  }
  throw new Error(needsEngine(`Converting ${LABEL[ext]} to ${to === 'pptx' ? 'PowerPoint (.pptx)' : to === 'odp' ? 'OpenDocument (.odp)' : to === 'ppt' ? 'PowerPoint 97-2003 (.ppt)' : to.toUpperCase()}`, st));
}
