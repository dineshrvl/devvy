/**
 * Every file a tool gives you on a phone comes here instead of a plain download: a bottom sheet with
 * Share (the phone's share sheet: WhatsApp, Mail, Drive, Files…, through the Web Share API with files),
 * Save to the phone, and what to do with it next. The file is also kept in the Files tab.
 *
 * Inside the Android/iOS app (Tauri), a WebView cannot download: Save asks where to put the file with
 * the system dialog and writes it there (the dialog and fs plugins).
 */
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { toast } from 'sonner';
import { Icon } from '~/components/ui';
import { formatBytes } from '~/lib/util';
import { keepFile } from './files';
import { openWith, suggestionsFor } from './openWith';
import { Sheet } from './Sheet';
import { useStore } from '~/state/store';

interface Offer { file: File; tool?: string }
const useOffer = create<{ offer: Offer | null; set(o: Offer | null): void }>((set) => ({ offer: null, set: (offer) => set({ offer }) }));

/** True while a save goes through as a real download (so the interceptor lets it pass). */
let passThrough = false;
export const isPassingThrough = () => passThrough;

/** Offer a file a tool made: keep it in Files and show the sheet. */
export function offerFile(blob: Blob, filename: string) {
  const tool = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTabId)?.toolId;
  const file = blob instanceof File && blob.name === filename ? blob : new File([blob], filename, { type: blob.type });
  void keepFile(file, filename, 'made', tool);
  useOffer.getState().set({ file, tool });
}

/** Open the sheet for a file already in Files. */
export function offerStored(file: File) { useOffer.getState().set({ file }); }

export const canShareFiles = (file: File): boolean => {
  try { return typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [file] }); } catch { return false; }
};

export async function shareFile(file: File) {
  try { await navigator.share({ files: [file], title: file.name }); }
  catch (e) { if ((e as Error)?.name !== 'AbortError') toast.error('Sharing did not work here. Use Save instead.'); }
}

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function saveToDevice(file: File) {
  if (inTauri()) {
    try {
      const [{ save }, { writeFile }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs')]);
      const path = await save({ defaultPath: file.name });
      if (!path) return;
      await writeFile(path, new Uint8Array(await file.arrayBuffer()));
      toast.success('Saved');
      return;
    } catch (e) { console.warn('[devvy] native save failed, trying a download', e); }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  passThrough = true;
  try { document.body.appendChild(a); a.click(); a.remove(); } finally { passThrough = false; }
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** The sheet itself; MobileApp renders it once. */
export function ExportSheet() {
  const { offer, set } = useOffer();
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!offer || !offer.file.type.startsWith('image/')) { setPreview(''); return; }
    const u = URL.createObjectURL(offer.file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [offer]);
  const f = offer?.file;
  const next = f ? suggestionsFor(f).filter((s) => s.slug !== offer?.tool).slice(0, 4) : [];
  return (
    <Sheet open={!!offer} onOpenChange={(o) => { if (!o) set(null); }} title="Your file is ready">
      {f && (
        <div className="space-y-4" data-testid="export-sheet">
          <div className="flex items-center gap-3">
            {preview ? <img src={preview} alt="" className="h-14 w-14 rounded-lg border border-line object-cover" />
              : <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-raised text-fg-muted"><Icon name="File" size={24} /></div>}
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-fg">{f.name}</div>
              <div className="text-xs text-fg-subtle">{formatBytes(f.size)} · kept in Files on this phone</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <BigButton icon="Share2" label="Share" primary disabled={!canShareFiles(f)} onClick={() => void shareFile(f)} />
            <BigButton icon="Download" label="Save" onClick={() => void saveToDevice(f)} />
          </div>
          {!canShareFiles(f) && <p className="text-xs text-fg-subtle">This browser cannot hand files to other apps. Save it, then share it from your Files or Gallery app.</p>}
          {next.length > 0 && (
            <div>
              <div className="eyebrow mb-2">Do more with it</div>
              <div className="grid grid-cols-2 gap-2">
                {next.map((s) => (
                  <button key={s.slug} type="button" onClick={() => { set(null); void openWith(s.slug, f); }}
                    className="flex min-h-[48px] items-center gap-2 rounded-xl border border-line bg-raised px-3 text-left text-sm text-fg active:bg-hover">
                    <Icon name={s.icon} size={18} className="shrink-0 text-accent" /><span className="min-w-0 leading-tight">{s.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

export function BigButton({ icon, label, onClick, primary, disabled }: { icon: string; label: string; onClick: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`flex h-12 items-center justify-center gap-2 rounded-xl text-sm font-medium transition-colors disabled:opacity-40 ${primary ? 'bg-accent text-accent-fg active:brightness-110' : 'border border-line-strong bg-raised text-fg active:bg-hover'}`}>
      <Icon name={icon} size={18} />{label}
    </button>
  );
}
