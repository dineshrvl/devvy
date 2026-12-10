/**
 * Conversions that need LibreOffice on the Devvy engine (the desktop app): older .doc/.xls/.ppt files,
 * OpenDocument presentations, Apple Pages/Numbers/Keynote documents in full, Publisher and Visio. One place
 * that asks the engine what it has and says plainly what is missing. Import inside `run`.
 */
import type { RunContext } from '~/core/types';

export const LO_INSTALL = 'Install LibreOffice where the engine runs (Windows: winget install TheDocumentFoundation.LibreOffice · macOS: brew install --cask libreoffice · Linux: sudo apt install libreoffice)';

export interface EngineState { up: boolean; libreoffice: boolean }

/** Swapped in tests. */
export const officeEngine = {
  async state(ctx: Pick<RunContext, 'api' | 'signal'>): Promise<EngineState> {
    try {
      const r = await ctx.api.json<{ libreoffice?: boolean }>('GET', '/studio/office/status', undefined, ctx.signal);
      return { up: true, libreoffice: !!r?.libreoffice };
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      return { up: !/backend not connected|no backend|failed to fetch/i.test(String((e as Error)?.message ?? '')), libreoffice: false };
    }
  },
  async convert(ctx: Pick<RunContext, 'api' | 'signal'>, file: File, to: string): Promise<Blob> {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('to', to);
    return ctx.api.blob('/studio/office/convert', form, ctx.signal);
  },
};

/** Why LibreOffice on the engine cannot be used right now, or '' when it can. */
export function engineGap(st: EngineState): string {
  if (!st.up) return 'The Devvy desktop app (its engine) is not running.';
  if (!st.libreoffice) return 'The Devvy engine is running, but LibreOffice is not installed where it runs.';
  return '';
}

/** The message for a conversion only LibreOffice can do: what it needs, what is missing and how to fix it. */
export function needsEngine(what: string, st: EngineState): string {
  return `${what} needs LibreOffice on the Devvy engine (the desktop app). ${engineGap(st)} Nothing was converted. ${st.up ? `${LO_INSTALL}, then run again.` : 'Open the Devvy desktop app, with LibreOffice installed, and run again.'}`;
}

/** Convert with LibreOffice on the engine, or stop with a message that says exactly what is missing. */
export async function engineConvert(ctx: RunContext, file: File, to: string, what: string): Promise<Blob> {
  const st = await officeEngine.state(ctx);
  if (!st.up || !st.libreoffice) throw new Error(needsEngine(what, st));
  return officeEngine.convert(ctx, file, to);
}

export const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
