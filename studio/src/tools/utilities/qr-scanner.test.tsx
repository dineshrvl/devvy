import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import scanner from './qr-scanner';
import QrScannerView from './_QrScannerView';
import { cameraError, scalesFor, scanPixels } from './_qrscan';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLCanvasElement.prototype.getContext = (() => null) as any;
  URL.createObjectURL ??= () => 'blob:test'; URL.revokeObjectURL ??= () => {};
});
let root: Root | null = null, host: HTMLDivElement;
function mount() {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  act(() => root!.render(<Tooltip.Provider><QrScannerView tabId="t" fullscreen={false} entry="qr-scanner" /></Tooltip.Provider>));
  return host;
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); });
const button = (el: HTMLElement, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;

describe('QR scanner', () => {
  it('is its own screen, found by the catalogue slug', () => {
    expect(scanner.aliases!.map((a) => a.id)).toEqual(['qr-scanner', 'barcode-scanner']);
    expect(scanner.id).not.toBe('qr-scanner'); expect(scanner.view).toBeTypeOf('function');
  });
  it('reads a real QR code from pixels, including an inverted one, and reports the corners', async () => {
    const QR = (await import('qrcode')).default, jsQR = (await import('jsqr')).default;
    const text = 'WIFI:T:WPA;S:Guest Network;P:welcome-2026;;';
    const m = QR.create(text, { errorCorrectionLevel: 'M' }).modules, scale = 6, quiet = 4, side = (m.size + quiet * 2) * scale;
    const paint = (dark: number, light: number) => {
      const data = new Uint8ClampedArray(side * side * 4);
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const r = Math.floor(y / scale) - quiet, c = Math.floor(x / scale) - quiet;
        const v = r >= 0 && c >= 0 && r < m.size && c < m.size && m.get(r, c) ? dark : light;
        data.set([v, v, v, 255], (y * side + x) * 4);
      }
      return { data, width: side, height: side };
    };
    const hit = scanPixels(jsQR, paint(0, 255), false)!;
    expect(hit.text).toBe(text); expect(hit.format).toBe('QR code'); expect(hit.corners).toHaveLength(4);
    expect(scanPixels(jsQR, paint(255, 0), false)).toBeNull();
    expect(scanPixels(jsQR, paint(255, 0), true)!.text).toBe(text);
    expect(scanPixels(jsQR, { data: new Uint8ClampedArray(64 * 64 * 4).fill(255), width: 64, height: 64 })).toBeNull();
  });
  it('tries sensible sizes for big and small pictures', () => {
    expect(scalesFor(4800)).toEqual([0.25, 0.5, 700 / 4800, 400 / 4800]);
    expect(scalesFor(600)).toEqual([1, 400 / 600]);
    expect(scalesFor(300)).toEqual([1]);
  });
  it('explains camera failures in plain words', () => {
    expect(cameraError({ name: 'NotAllowedError' })).toMatch(/blocked/);
    expect(cameraError({ name: 'NotAllowedError' }, true)).toMatch(/VS Code does not let extensions use the camera.*picture or the clipboard/);
    expect(cameraError({ name: 'NotFoundError' })).toMatch(/No camera/);
    expect(cameraError({ name: 'NotReadableError' })).toMatch(/in use by another app/);
    expect(cameraError({ name: 'NoCameraApi' })).toMatch(/secure \(https\) page or the desktop app/);
    expect(cameraError(new Error('boom'))).toMatch(/boom/);
  });
  it('offers camera, picture and paste, and reports a missing camera without crashing', async () => {
    const el = mount();
    expect(el.textContent).toContain('Point the camera at a code');
    expect(button(el, 'Paste picture')).toBeTruthy();
    // The list of formats is long: it is cut short (full text on hover) so it cannot run under the Paste button.
    const reads = [...el.querySelectorAll('span')].find((s) => s.textContent?.startsWith('Reads:'))!;
    expect(reads.className).toMatch(/\btruncate\b/); expect(reads.className).toMatch(/\bmin-w-0\b/);
    expect(reads.title).toMatch(/^Reads: .*QR/);
    await act(async () => { button(el, 'Start camera').click(); await new Promise((r) => setTimeout(r, 10)); });
    expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/cannot use the camera/);
    await act(async () => { button(el, 'Paste picture').click(); await new Promise((r) => setTimeout(r, 10)); });
    expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/Ctrl\+V/);
    act(() => { [...el.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Picture')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(el.textContent).toContain('Choose a picture');
    expect(localStorage.getItem('devvy:qr-scanner:source')).toBe('picture');
  });
});
