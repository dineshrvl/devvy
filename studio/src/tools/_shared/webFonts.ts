/**
 * Bundled display fonts for the image makers (memes, thumbnails, collages). Each font file is fetched
 * only the first time a design uses it, so none of them costs anything at start-up.
 *
 * Only fonts under the SIL Open Font License or Apache 2.0 belong here (THIRD_PARTY_NOTICES.md).
 */
export interface WebFont {
  /** CSS family name the canvas draws with. */
  family: string;
  /** A font stack with fallbacks that look alike, for before the file arrives or where it cannot load. */
  stack: string;
  label: string;
  licence: string;
  url: () => Promise<string>;
}

export const WEB_FONTS: Record<string, WebFont> = {
  // Anton (SIL OFL 1.1): a free stand-in for the tall, heavy Impact lettering of classic memes and thumbnails.
  anton: {
    family: 'Anton', label: 'Anton (meme / thumbnail)', licence: 'OFL-1.1',
    stack: 'Anton, Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Black", sans-serif',
    url: async () => (await import('@fontsource/anton/files/anton-latin-400-normal.woff2?url')).default,
  },
};

const pending = new Map<string, Promise<boolean>>();

/**
 * Load a bundled font so canvas text can use it. Resolves true once it is ready, false where fonts cannot be
 * loaded (tests, very old browsers); drawing then falls back to the stack's other fonts.
 */
export function loadWebFont(id: string): Promise<boolean> {
  const f = WEB_FONTS[id];
  if (!f) return Promise.resolve(false);
  let p = pending.get(id);
  if (!p) {
    p = (async () => {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return false;
      try {
        const face = new FontFace(f.family, `url(${await f.url()}) format("woff2")`, { weight: '400', style: 'normal' });
        await face.load();
        document.fonts.add(face);
        return true;
      } catch { return false; }
    })();
    pending.set(id, p);
  }
  return p;
}

/** Fonts a list of font ids needs loaded, deduplicated. */
export const webFontsIn = (ids: (string | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x && x in WEB_FONTS))];
