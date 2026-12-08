/** A pdf.js loading task: its promise rejects with a PasswordException for a password problem. */
export type PdfOpener = (data: Uint8Array, password?: string) => { promise: Promise<unknown>; destroy(): Promise<void> | void };

/**
 * Whether a PDF opens with this password (or with none, as the backend also tries), checked on the device so a
 * wrong password is reported without a failed request. 'ok' also for files pdf.js cannot judge: the backend decides.
 */
export async function checkPassword(src: Blob, password: string, open: PdfOpener): Promise<'ok' | 'wrong' | 'needed'> {
  const raw = new Uint8Array(await src.arrayBuffer());
  const opens = async (pw?: string) => {
    const task = open(raw.slice(), pw);
    try { await task.promise; return true; }
    catch (e) { return (e as Error)?.name !== 'PasswordException'; }
    finally { void task.destroy(); }
  };
  if (await opens(password || undefined)) return 'ok';
  if (password && await opens(undefined)) return 'ok';
  return password ? 'wrong' : 'needed';
}
