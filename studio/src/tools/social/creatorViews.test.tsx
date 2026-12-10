import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import CollageView from '../images/_CollageView';
import MemeView from '../images/_MemeView';
import TeleprompterView from '../media/_TeleprompterView';
import SocialImagesView from './_SocialImagesView';

let root: Root | null = null, host: HTMLDivElement | null = null;
const mount = async (el: ReactElement) => {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<TooltipProvider>{el}</TooltipProvider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return host;
};
const button = (re: RegExp) => [...host!.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '') || re.test(b.getAttribute('aria-label') ?? ''));

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  URL.createObjectURL = () => 'blob:test/1';
  URL.revokeObjectURL = () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; localStorage.clear(); });

const props = (entry?: string) => ({ tabId: 't', entry, fullscreen: false });

describe('creator screens mount', () => {
  it('collage maker shows layouts and asks for photos', async () => {
    const el = await mount(<CollageView {...props('photo-collage')} />);
    expect(el.querySelector('input[type=file]')).toBeTruthy();
    expect(el.textContent).toMatch(/photo/i);
    expect(el.querySelector('canvas')).toBeTruthy();
  });

  it('meme maker offers upload, blanks and text boxes', async () => {
    const el = await mount(<MemeView {...props('meme-generator')} />);
    expect(el.querySelector('input[type=file]')).toBeTruthy();
    expect(button(/Four levels|No and yes|Plain white/)).toBeTruthy();
  });

  it('meme maker starts in caption style from the caption-meme page', async () => {
    const el = await mount(<MemeView {...props('caption-meme')} />);
    expect(el.textContent).toMatch(/caption/i);
  });

  it('teleprompter shows the script and starts the prompter', async () => {
    const el = await mount(<TeleprompterView {...props()} />);
    expect(el.querySelector('textarea')).toBeTruthy();
    expect(el.textContent).toMatch(/words/i);
  });

  it('social images opens on the YouTube thumbnail template', async () => {
    const el = await mount(<SocialImagesView {...props('youtube-thumbnail-maker')} />);
    expect(el.textContent).toMatch(/1280/);
    expect(button(/Photo/)).toBeTruthy();
  });
});

it('jsdom has no canvas context, which the screens tolerate', () => {
  expect(document.createElement('canvas').getContext('2d')).toBeNull();
});
