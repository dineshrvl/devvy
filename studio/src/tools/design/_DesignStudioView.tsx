// Design Studio: a home screen (sizes, templates, recent designs, related tools) and the lazy editor.
import { askConfirm } from '~/components/ask';
import * as React from 'react';
import { toast } from 'sonner';
import type { ToolViewProps } from '~/core/types';
import { Button, Icon, IconButton, TextInput } from '~/components/ui';
import { useNarrow } from '~/components/panels';
import { useStore } from '~/state/store';
import { useScreenState } from '~/state/screenState';
import { isRec, useScreenStart } from '~/tools/_shared/screenSave';
import { newDesign, parseDesign, pruneAssets, type Design } from './_ds/model';
import { FORMATS } from './_ds/formats';
import { TemplateGrid } from './_ds/Panels';
import { FILE_EXT, deleteDesign, listDesigns, loadDesign, readDesignFile, saveDesign, type DesignMeta } from './_ds/storage';
import { Thumb } from './_ds/ui';

const Editor = React.lazy(() => import('./_ds/Editor'));

/** Which template kind an entry alias opens on. */
const ENTRY_CAT: Record<string, string> = {
  'poster-maker': 'Poster & flyer', 'flyer-maker': 'Poster & flyer', 'logo-maker': 'Logo', 'instagram-story-maker': 'Story',
  'instagram-post-maker': 'Instagram post', 'business-card-maker': 'Business card', 'invitation-maker': 'Invitation',
  'banner-maker': 'Banner', 'infographic-maker': 'Infographic', 'presentation-maker': 'Presentation', 'quote-card-maker': 'Quote card',
};

const QUICK = ['instagram-post-image', 'instagram-story-image', 'facebook-post', 'youtube-thumbnail-image', 'a4', 'a5', 'invitation', 'business-card', 'presentation', 'logo'];

const RELATED: { slug: string; label: string; icon: string }[] = [
  { slug: 'collage-maker', label: 'Make a collage', icon: 'LayoutGrid' },
  { slug: 'meme-maker', label: 'Make a meme', icon: 'FaceGrinning' },
  { slug: 'social-images', label: 'Resize a picture for every network', icon: 'Share2' },
  { slug: 'post-splitter', label: 'Split a picture into a carousel', icon: 'Columns3' },
  { slug: 'background-remover', label: 'Remove a background', icon: 'Eraser' },
  { slug: 'photo-editor-view', label: 'Edit a photo', icon: 'SlidersHorizontal' },
  { slug: 'image-markup', label: 'Mark up a screenshot', icon: 'PenLine' },
  { slug: 'screenshot-beautifier', label: 'Beautify a screenshot', icon: 'Sparkles' },
  { slug: 'device-mockups', label: 'Put a screen in a device mockup', icon: 'Smartphone' },
  { slug: 'card-maker', label: 'Greeting and gift cards', icon: 'Gift' },
  { slug: 'certificate-generator', label: 'Certificates from a list', icon: 'Award' },
  { slug: 'business-documents', label: 'Invoices and quotes', icon: 'Receipt' },
  { slug: 'resume-builder', label: 'Build a CV', icon: 'FileUser' },
  { slug: 'svg-studio', label: 'Edit an SVG or logo file', icon: 'PenTool' },
  { slug: 'colour-palettes', label: 'Find a colour palette', icon: 'Palette' },
  { slug: 'type-layout', label: 'Pair fonts', icon: 'Type' },
  { slug: 'codes', label: 'QR codes and barcodes', icon: 'QrCode' },
  { slug: 'image-generators', label: 'Placeholders and patterns', icon: 'Image' },
];

/** Pictures in a design are saved with it in a collection while their data stays under this many characters in all. */
const ASSET_BUDGET = 900_000;

/** What a tab saves: the design's id and the design itself, so a saved item opens on another device too. */
function designState(d: Design, changed: number): Record<string, unknown> {
  const clean = pruneAssets(d);
  const size = Object.values(clean.assets).reduce((n, a) => n + (a.data?.length ?? 0), 0);
  return size <= ASSET_BUDGET ? { id: d.id, design: { ...clean, updated: changed } } : { id: d.id, design: { ...clean, assets: {}, updated: changed }, picturesLeftOut: Object.keys(clean.assets).length };
}

export default function DesignStudioView({ entry, tabId }: ToolViewProps) {
  const s0 = useScreenStart(tabId);
  const narrow = useNarrow();
  const [design, setDesign] = React.useState<Design | null>(null);
  const [recent, setRecent] = React.useState<DesignMeta[]>([]);
  const [live, setLive] = React.useState<{ d: Design; at: number } | null>(null);
  const refresh = React.useCallback(() => { listDesigns().then(setRecent).catch(() => setRecent([])); }, []);
  React.useEffect(refresh, [refresh]);
  const onChange = React.useCallback((d: Design) => setLive((cur) => (cur?.d === d ? cur : { d, at: cur ? Date.now() : d.updated ?? Date.now() })), []);
  const [opening, setOpening] = React.useState(() => (s0 && isRec(s0.design) ? s0 : null));
  const saved = React.useMemo(() => (live && design ? designState(live.d, live.at) : opening ?? {}), [live, design, opening]);
  useScreenState(tabId, saved);

  const open = (d: Design) => { setOpening(null); setDesign(d); saveDesign(d).catch(() => {}); };
  const home = (d: Design) => { setLive(null); saveDesign(d).catch(() => {}).finally(() => { setDesign(null); refresh(); }); };

  // A saved item (or a copied tab) opens its design: the copy on this device when it is the newer one, else the saved one.
  React.useEffect(() => {
    if (!s0 || !isRec(s0.design)) return;
    let d: Design;
    try { d = parseDesign(s0.design); } catch { setOpening(null); toast.error('The saved design could not be read.'); return; }
    let stale = false;
    loadDesign(d.id).catch(() => null).then((here) => {
      if (stale) return;
      const mine = here && (here.updated ?? 0) >= (d.updated ?? 0) ? here : { ...d, assets: { ...(here?.assets ?? {}), ...d.assets } };
      open(mine);
      if (mine !== here && s0.picturesLeftOut) toast.message('Pictures in this design were too large to keep in the saved item. Add them again.');
    });
    return () => { stale = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (design) {
    return (
      <React.Suspense fallback={<div className="p-6 text-sm text-fg-muted">Opening the editor…</div>}>
        <Editor key={design.id} initial={design} onHome={home} narrow={narrow} onChange={onChange} />
      </React.Suspense>
    );
  }
  return <Home entry={entry} narrow={narrow} recent={recent} open={open} refresh={refresh} />;
}

function Home({ entry, narrow, recent, open, refresh }: { entry?: string; narrow: boolean; recent: DesignMeta[]; open: (d: Design) => void; refresh: () => void }) {
  const [w, setW] = React.useState(1080);
  const [h, setH] = React.useState(1080);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const startFormat = (id: string) => { const f = FORMATS.find((x) => x.id === id)!; open(newDesign(f.w, f.h, f.name, f.id)); };
  const openFile = async (f: File) => {
    try { open(await readDesignFile(f)); } catch (e) { toast.error(`Could not open ${f.name}: ${(e as Error).message}`); }
  };
  const openRecent = async (id: string) => {
    const d = await loadDesign(id);
    if (d) open(d); else { toast.error('That design is gone.'); refresh(); }
  };
  return (
    <div className="h-full overflow-y-auto scroll-thin" data-testid="design-studio-home">
      <div className={narrow ? 'space-y-6 p-3' : 'mx-auto max-w-6xl space-y-7 p-6'}>
        <section aria-labelledby="ds-create">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 id="ds-create" className="text-base font-semibold">Create a design</h2>
            <div className="flex items-center gap-1.5">
              <input ref={fileRef} type="file" accept={`${FILE_EXT},application/json`} className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) openFile(f); e.target.value = ''; }} />
              <Button onClick={() => fileRef.current?.click()}><Icon name="FolderOpen" size={13} />Open {FILE_EXT} file</Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map((id) => { const f = FORMATS.find((x) => x.id === id)!; return (
              <Button key={id} onClick={() => startFormat(id)} title={`${f.w} × ${f.h} px`}>{f.name}</Button>
            ); })}
            <span className="inline-flex items-center gap-1 rounded-md border border-line px-1.5">
              <TextInput aria-label="Custom width" type="number" min={16} max={8000} value={w} onChange={(e) => setW(+e.target.value)} className="h-6 w-16" />
              <span className="text-xs text-fg-muted">×</span>
              <TextInput aria-label="Custom height" type="number" min={16} max={8000} value={h} onChange={(e) => setH(+e.target.value)} className="h-6 w-16" />
              <Button variant="primary" onClick={() => {
                const cw = Math.round(Math.min(8000, Math.max(16, w || 0))); const ch = Math.round(Math.min(8000, Math.max(16, h || 0)));
                open(newDesign(cw, ch, `Custom ${cw} × ${ch}`));
              }}>Custom size</Button>
            </span>
          </div>
        </section>

        {recent.length > 0 && <section aria-labelledby="ds-recent">
          <h2 id="ds-recent" className="mb-2 text-base font-semibold">Recent designs</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
            {recent.slice(0, 24).map((m) => (
              <div key={m.id} className="group relative flex flex-col items-center gap-1 rounded-lg p-1.5 hover:bg-hover">
                <button type="button" className="flex w-full flex-col items-center gap-1" onClick={() => openRecent(m.id)} title={`Open ${m.name}`}>
                  <div className="flex h-[120px] w-full items-center justify-center"><Thumb svg={m.thumb} w={m.w} h={m.h} max={120} label={m.name} /></div>
                  <span className="w-full truncate text-[11px]">{m.name}</span>
                  <span className="w-full truncate text-[10px] text-fg-muted">{m.w} × {m.h}{m.pages > 1 ? ` · ${m.pages} pages` : ''}</span>
                </button>
                <IconButton label={`Delete ${m.name}`} icon="Trash2" size={13} className="absolute right-1 top-1 opacity-0 group-hover:opacity-100 focus:opacity-100"
                  onClick={async () => { if (await askConfirm(`Delete "${m.name}" from this device?`)) deleteDesign(m.id).then(refresh); }} />
              </div>
            ))}
          </div>
        </section>}

        <section aria-labelledby="ds-templates">
          <h2 id="ds-templates" className="mb-2 text-base font-semibold">Start from a template</h2>
          <TemplateGrid onPick={(d) => open(d)} initialCat={entry ? ENTRY_CAT[entry] : undefined} compact={narrow} />
        </section>

        <section aria-labelledby="ds-related">
          <h2 id="ds-related" className="mb-2 text-base font-semibold">Other picture tools</h2>
          <div className="flex flex-wrap gap-1.5">
            {RELATED.map((r) => (
              <Button key={r.slug} onClick={() => useStore.getState().openEntry(r.slug, { newTab: true })}>
                <Icon name={r.icon} size={13} />{r.label}
              </Button>
            ))}
          </div>
        </section>
        <p className="text-[11px] text-fg-muted">Designs are saved in this browser only. Download a {FILE_EXT} file to move one to another device.</p>
      </div>
    </div>
  );
}
