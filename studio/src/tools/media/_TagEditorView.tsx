/**
 * Audio tag editor. Tags are read and written on this device for MP3, M4A, FLAC and Ogg (the audio is copied packet for
 * packet, never re-encoded); other formats, and anything the device cannot read, go through the backend's ffmpeg.
 * Open, Save and Save As use the file service, so Save writes back to the opened file where the platform allows it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MetadataTags } from 'mediabunny';
import type { ToolViewProps } from '~/core/types';
import { api } from '~/platform/api';
import { openFile, refForDropped, saveFile, saveFileAs, saveSupport, type FileRef, type FileType } from '~/platform/files';
import { Badge, Button, Icon, Segmented, TextInput } from '~/components/ui';
import { PaneHead } from '~/workbench/Workbench';
import { useScreenState } from '~/state/screenState';
import { fileNames, isRec, pickOpts, ReopenNote, useScreenStart } from '~/tools/_shared/screenSave';
import { cn, formatBytes } from '~/lib/util';
import { readTags, TAG_CONTAINER, writeTags } from './_device';
import { AUDIO_ACCEPT } from './_formats';
import { isAbort, isOffline, MEDIA, runJob, type JobStatus } from './_jobs';
import { JobBar } from './_progress';
import { EMPTY_FORM, ffmpegTags, FIELDS, formFromProbeTags, formFromTags, formProblem, GENRES, guessFromName, imageMime, nameFromTags, otherTags, tagsFromForm, type CoverChange, type TagForm } from './_tags';
import { stamp } from './_wave';

const AUDIO_TYPES: FileType[] = [{ description: 'Audio files', extensions: ['mp3', 'm4a', 'flac', 'ogg', 'opus', 'oga', 'aac', 'wav', 'aiff', 'aif', 'wma', 'mka', 'mp4'], mime: 'audio/*' }];
const BACKEND_EXT = ['mp3', 'm4a', 'mp4', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'aiff', 'aif', 'wma', 'mka'];
const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');
type Engine = 'device' | 'backend';
interface Doc { ref: FileRef; file: File; container: string; original: MetadataTags; duration: number; codec: string | null; deviceOk: boolean; deviceWhy: string }
interface Cover { url: string; bytes: number; mime: string }

export default function TagEditorView({ tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  // The audio file is not saved: tags edited before saving the tab come back when a file of the same name is opened.
  const [pending, setPending] = useState(() => { const [file] = fileNames(s0?.file); return file ? { file, form: isRec(s0?.form) ? pickOpts(EMPTY_FORM, s0.form) : null } : null; });
  const [doc, setDoc] = useState<Doc | null>(null);
  const [form, setForm] = useState<TagForm>(EMPTY_FORM);
  const [saved, setSaved] = useState<TagForm>(EMPTY_FORM);
  const [cover, setCover] = useState<CoverChange>({ action: 'keep' });
  const [shown, setShown] = useState<Cover | null>(null);
  const [engine, setEngine] = useState<Engine>('device');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const coverPicker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  useScreenState(tabId, doc ? { file: doc.file.name, ...(FIELDS.some((f) => form[f.id] !== saved[f.id]) ? { form } : {}) } : pending ? { file: pending.file, ...(pending.form ? { form: pending.form } : {}) } : {});
  useEffect(() => () => { abort.current?.abort(); }, []);
  const edits = (f: TagForm, name: string) => { const p = pending; if (p) setPending(null); return p?.form && p.file === name ? p.form : f; };
  useEffect(() => () => { if (shown) URL.revokeObjectURL(shown.url); }, [shown]);
  const showCover = useCallback((data: Uint8Array | null, mime = 'image/jpeg') => {
    setShown(data && data.length ? { url: URL.createObjectURL(new Blob([data as BlobPart], { type: mime })), bytes: data.length, mime } : null);
  }, []);

  const load = useCallback(async (file: File, ref: FileRef) => {
    setError(''); setNote(''); setBusy('Reading the tags');
    try {
      const read = await readTags(file).catch(() => null);
      const ext = extOf(file.name);
      if (read && read.codec) {
        const writable = !!TAG_CONTAINER[read.container] && !(read.hasVideo && read.container !== 'mp4' && read.container !== 'mov');
        const f = formFromTags(read.tags, read.container);
        setDoc({ ref, file, container: read.container, original: read.tags, duration: read.duration, codec: read.codec, deviceOk: writable,
          deviceWhy: writable ? '' : `Tags in ${read.container.toUpperCase()} files cannot be written on this device, so saving uses the backend (ffmpeg).` });
        setForm(edits(f, file.name)); setSaved(f); setCover({ action: 'keep' }); setEngine(writable ? 'device' : 'backend');
        const pic = read.tags.images?.find((i) => i.kind === 'coverFront') ?? read.tags.images?.[0];
        showCover(pic?.data ?? null, pic?.mimeType);
        return;
      }
      // The device cannot read this kind of file: ask the backend what tags it has.
      if (!BACKEND_EXT.includes(ext)) throw new Error(`.${ext || 'this kind of'} files are not audio files this editor can tag. It handles MP3, M4A, FLAC, Ogg and Opus on this device, and WAV, AIFF, WMA and MKA through the backend.`);
      const body = new FormData();
      body.append('file', file); body.append('cover', 'true');
      let info: { format?: { tags?: Record<string, string>; duration?: string }; streams?: { codec_type?: string; codec_name?: string; tags?: Record<string, string> }[]; cover?: string | null };
      try { info = await api.form(`${MEDIA}/inspect`, body); }
      catch (e) { throw new Error(isOffline(e) ? `This device cannot read the tags of this file, and the Devvy backend, which can, is not running. Start the backend and open the file again.` : (e as Error).message); }
      const audio = info.streams?.find((s) => s.codec_type === 'audio');
      const f = formFromProbeTags({ ...(audio?.tags ?? {}), ...(info.format?.tags ?? {}) });
      setDoc({ ref, file, container: ext, original: {}, duration: Number(info.format?.duration) || 0, codec: audio?.codec_name ?? null, deviceOk: false, deviceWhy: 'This device cannot read this kind of file, so its tags are read and written by the backend (ffmpeg).' });
      setForm(edits(f, file.name)); setSaved(f); setCover({ action: 'keep' }); setEngine('backend');
      if (info.cover?.startsWith('data:')) { const bin = atob(info.cover.split(',')[1] ?? ''); showCover(Uint8Array.from(bin, (c) => c.charCodeAt(0))); } else showCover(null);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }, [showCover, pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async () => {
    try { const o = await openFile(AUDIO_TYPES); if (o) await load(o.file, o.ref); }
    catch (e) { setError((e as Error).message); }
  };
  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); setOver(false); void load(f, refForDropped(f)); } },
  };

  const dirty = useMemo(() => !!doc && (cover.action !== 'keep' || FIELDS.some((f) => form[f.id].trim() !== saved[f.id].trim())), [doc, form, saved, cover]);
  const problem = formProblem(form);
  const others = useMemo(() => (doc ? otherTags(doc.original, doc.container) : []), [doc]);

  async function pickCover(list: File[]) {
    const f = list[0];
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer()), mime = imageMime(bytes);
    if (!mime) { setError('Cover art must be a JPEG or PNG picture; those are the two kinds every player shows.'); return; }
    if (bytes.length > 10 * 1024 * 1024) { setError('That picture is over 10 MB. Cover art is stored inside the file, so use a smaller one (about 1000 pixels a side is plenty).'); return; }
    setError(''); setCover({ action: 'replace', data: bytes, mimeType: mime, name: f.name }); showCover(bytes, mime);
  }

  /** Build the tagged file on the chosen engine. */
  async function build(d: Doc, signal: AbortSignal): Promise<Blob> {
    if (engine === 'device') {
      if (!d.deviceOk) throw new Error(d.deviceWhy);
      return writeTags(d.file, tagsFromForm(form, d.original, d.container, cover), signal);
    }
    const files = [d.file];
    if (cover.action === 'replace') files.push(new File([cover.data as BlobPart], `cover.${cover.mimeType === 'image/png' ? 'png' : 'jpg'}`, { type: cover.mimeType }));
    const { blob, status: st } = await runJob(api, 'audio-tags', files.length > 1 ? { files } : { file: d.file }, { tags: ffmpegTags(form), cover: cover.action }, { signal, onProgress: setStatus });
    const notes = (st.extra?.notes as string[] | undefined) ?? [];
    if (notes.length) setNote(notes.join(' '));
    return blob;
  }

  async function save(as: boolean) {
    if (!doc || busy) return;
    if (problem) { setError(problem); return; }
    setError(''); setNote('');
    const ac = new AbortController();
    abort.current = ac;
    setBusy('Writing the tags');
    try {
      const blob = await build(doc, ac.signal);
      const ext = extOf(doc.ref.name);
      const ref = as ? await saveFileAs(nameFromTags(form, ext) || doc.ref.name, blob, AUDIO_TYPES) : await saveFile(doc.ref, blob, AUDIO_TYPES, doc.ref.name);
      if (!ref) return;                                            // the user cancelled the save dialog
      const file = new File([blob], ref.name, { type: doc.file.type });
      // Read the saved file back, so what is shown is what is really in it.
      const read = doc.deviceOk || TAG_CONTAINER[doc.container] ? await readTags(file).catch(() => null) : null;
      setDoc({ ...doc, ref, file, original: read?.tags ?? doc.original });
      const f = read ? formFromTags(read.tags, read.container) : form;
      setForm(f); setSaved(f); setCover({ action: 'keep' });
      setNote((n) => [`Saved ${ref.name} (${formatBytes(blob.size)})${ref.writable && !as ? ' in place' : saveSupport() === 'download' ? ' to your downloads' : ''}. The audio itself was copied, not re-encoded.`, n].filter(Boolean).join(' '));
    } catch (e) {
      if (isAbort(e)) return;
      setError(isOffline(e) ? 'The Devvy backend is offline. Start it to save this kind of file, or switch Engine to "This device" if it is offered.' : (e as Error).message);
    } finally { setBusy(''); setStatus(null); }
  }

  const onKey = (e: React.KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(e.shiftKey); } };
  const set = (id: keyof TagForm, v: string) => setForm((f) => ({ ...f, [id]: v }));
  const fill = () => { if (doc) setForm((f) => { const g = guessFromName(doc.ref.name); return { ...f, ...Object.fromEntries(Object.entries(g).filter(([k]) => !f[k as keyof TagForm].trim())) }; }); };

  return (
    <div className="flex h-full min-h-0" {...drop} onKeyDown={onKey}>
      <input ref={picker} type="file" hidden accept={AUDIO_ACCEPT} onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f, refForDropped(f)); e.target.value = ''; }} />
      <input ref={coverPicker} type="file" hidden accept="image/jpeg,image/png" onChange={(e) => { void pickCover([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <div className="flex w-72 shrink-0 flex-col border-r border-line bg-canvas/40">
        <PaneHead title="File" />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3 scroll-thin">
          <Button className="w-full" onClick={open}><Icon name="FolderOpen" size={13} />Open an audio file</Button>
          {doc && <>
            <div className="rounded-lg border border-line bg-raised/60 p-2">
              <div className="truncate text-xs text-fg" title={doc.ref.name}>{doc.ref.name}</div>
              <div className="font-mono text-2xs text-fg-subtle">{[doc.codec?.toUpperCase(), doc.duration ? stamp(doc.duration, 1) : '', formatBytes(doc.file.size)].filter(Boolean).join(' · ')}</div>
              <div className="mt-1 text-2xs text-fg-subtle">{doc.ref.writable ? 'Save writes back to this file.' : saveSupport() === 'in-place' ? 'Dropped files cannot be written back; Save asks where to put the new file. Use Open to edit in place.' : 'This browser cannot write files in place; Save downloads the tagged copy.'}</div>
            </div>
            <div>
              <div className="mb-1 text-xs text-fg-muted">Cover art</div>
              <div className={cn('flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-raised/60', !shown && 'checker')}>
                {shown && cover.action !== 'remove' ? <img src={shown.url} alt="Cover art" className="h-full w-full object-contain" /> : <div className="text-center text-2xs text-fg-subtle"><Icon name="Image" size={22} className="mx-auto mb-1" />{cover.action === 'remove' ? 'The cover will be removed' : 'No cover art'}</div>}
              </div>
              {shown && cover.action !== 'remove' && <div className="mt-1 font-mono text-2xs text-fg-subtle">{shown.mime.replace('image/', '').toUpperCase()} · {formatBytes(shown.bytes)}{cover.action === 'replace' ? ' · new' : ''}</div>}
              <div className="mt-1.5 flex gap-1.5">
                <Button className="flex-1" onClick={() => coverPicker.current?.click()}><Icon name="ImagePlus" size={13} />{shown ? 'Replace' : 'Add'}</Button>
                <Button className="flex-1" disabled={!shown || cover.action === 'remove'} onClick={() => setCover({ action: 'remove' })}><Icon name="Trash2" size={13} />Remove</Button>
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs text-fg-muted">Engine</div>
              <Segmented className="w-full [&>button]:flex-1" value={engine} onChange={(v) => { if (v === 'device' && !doc.deviceOk) { setNote(doc.deviceWhy); return; } setEngine(v); }} items={[{ value: 'device', label: 'This device' }, { value: 'backend', label: 'Backend (ffmpeg)' }]} />
              <div className="mt-1 text-2xs text-fg-subtle">{engine === 'device' ? 'Tags are written on this device. Nothing is uploaded and the audio is copied untouched.' : doc.deviceOk ? 'The file is uploaded to the Devvy backend on this machine, which rewrites the tags with ffmpeg.' : doc.deviceWhy}</div>
            </div>
          </>}
        </div>
        <div className="shrink-0 space-y-2 border-t border-line bg-panel p-2">
          {busy && status && <JobBar status={status} title="Writing the tags" onCancel={() => abort.current?.abort()} className="shadow-none" />}
          <div className="flex gap-1.5">
            <Button variant="primary" size="md" className="flex-1" disabled={!doc || !!busy || !dirty} onClick={() => save(false)} title="Ctrl or Cmd + S"><Icon name={busy ? 'LoaderCircle' : 'Save'} size={14} className={busy ? 'animate-spin' : ''} />Save</Button>
            <Button size="md" className="flex-1" disabled={!doc || !!busy} onClick={() => save(true)}>Save As</Button>
          </div>
        </div>
      </div>

      <div className={cn('flex min-w-0 flex-1 flex-col', over && 'ring-2 ring-inset ring-accent/60')}>
        <PaneHead title="Tags">{doc && dirty && <Badge tone="warn">Unsaved changes</Badge>}</PaneHead>
        {error && <div className="m-3 mb-0 flex gap-2.5 rounded-lg border border-danger/30 bg-danger/[0.07] p-3"><Icon name="CircleAlert" size={15} className="mt-0.5 shrink-0 text-danger" /><div className="min-w-0 whitespace-pre-wrap text-xs text-fg-muted">{error}</div></div>}
        {note && !error && <div className="m-3 mb-0 flex gap-2.5 rounded-lg border border-line bg-raised/60 p-3"><Icon name="Info" size={15} className="mt-0.5 shrink-0 text-accent" /><div className="min-w-0 text-xs text-fg-muted">{note}</div></div>}
        {!doc ? (
          <div role="button" tabIndex={0} onClick={open} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && void open()}
            className={cn('m-3 flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors', over ? 'border-accent bg-accent/5' : 'border-line-strong bg-raised/40 hover:bg-raised/70')}>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-muted"><Icon name={busy ? 'LoaderCircle' : 'Tags'} size={18} strokeWidth={1.6} className={busy ? 'animate-spin' : ''} /></div>
            <div><div className="text-[13px] font-medium text-fg">{busy || 'Open or drop an audio file'}</div>
              <div className="mt-1 text-xs text-fg-subtle">MP3, M4A, FLAC, Ogg and Opus are tagged on this device. Open a file (rather than dropping it) to save changes back into it.</div></div>
            <button type="button" className="text-2xs text-fg-subtle underline" onClick={(e) => { e.stopPropagation(); picker.current?.click(); }}>Use the plain file picker</button>
            {pending && <ReopenNote names={[pending.file]} />}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto p-3 scroll-thin">
            <div className="grid max-w-2xl grid-cols-4 gap-x-2 gap-y-2.5">
              {FIELDS.map((f) => (
                <label key={f.id} className={cn('block min-w-0', f.wide ? 'col-span-4' : f.numeric ? 'col-span-1' : 'col-span-2')}>
                  <span className="mb-1 block text-xs text-fg-muted">{f.label}</span>
                  <TextInput value={form[f.id]} aria-label={f.label === 'of' ? `${f.id === 'trackTotal' ? 'Tracks' : 'Discs'} in total` : f.label} placeholder={f.placeholder} inputMode={f.numeric ? 'numeric' : undefined} list={f.id === 'genre' ? 'devvy-tag-genres' : undefined}
                    className={cn(form[f.id].trim() !== saved[f.id].trim() && 'border-accent/60')} onChange={(e) => set(f.id, e.target.value)} />
                </label>
              ))}
            </div>
            <datalist id="devvy-tag-genres">{GENRES.map((g) => <option key={g} value={g} />)}</datalist>
            {problem && <div className="mt-2 text-2xs text-warn">{problem}</div>}
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Button onClick={fill} title="Fills only the fields that are empty">Fill empty fields from the file name</Button>
              <Button disabled={!dirty} onClick={() => { setForm(saved); setCover({ action: 'keep' }); const pic = doc.original.images?.find((i) => i.kind === 'coverFront') ?? doc.original.images?.[0]; if (pic) showCover(pic.data, pic.mimeType); else if (cover.action === 'replace') showCover(null); }}><Icon name="Undo2" size={13} />Revert</Button>
              <Button onClick={() => setForm(EMPTY_FORM)}>Clear every field</Button>
            </div>
            {others.length > 0 && (
              <div className="mt-4 max-w-2xl">
                <div className="eyebrow mb-1">Other tags in this file (kept as they are)</div>
                <div className="overflow-hidden rounded-lg border border-line">
                  {others.map((o) => <div key={o.key} className="flex gap-3 border-b border-line px-2 py-1 text-2xs last:border-b-0"><span className="w-40 shrink-0 truncate font-mono text-fg-muted">{o.key}</span><span className="min-w-0 truncate text-fg-subtle">{o.value}</span></div>)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
