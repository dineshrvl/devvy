import { describe, expect, it } from 'vitest';
import { blockedResource } from './previewHosts';

const blocked = (uri: string, directive: string) => ({ __devvyCspBlocked: true, uri, directive });

describe('blocked preview resources', () => {
  it('names the origin to allow and what was blocked', () => {
    expect(blockedResource(blocked('https://cdnjs.cloudflare.com/ajax/libs/dayjs/1/dayjs.min.js', 'script-src-elem'))).toEqual({ host: 'https://cdnjs.cloudflare.com', kind: 'script' });
    expect(blockedResource(blocked('https://fonts.googleapis.com/css2?family=Inter', 'style-src-elem'))).toMatchObject({ host: 'https://fonts.googleapis.com', kind: 'style' });
    expect(blockedResource(blocked('https://fonts.gstatic.com/s/inter/v13/x.woff2', 'font-src'))).toMatchObject({ host: 'https://fonts.gstatic.com', kind: 'font' });
    expect(blockedResource(blocked('https://cdn.example.com/demo.mp4', 'media-src'))).toMatchObject({ host: 'https://cdn.example.com', kind: 'media' });
    expect(blockedResource(blocked('http://localhost:5173/src/main.ts', 'script-src'))).toMatchObject({ host: 'http://localhost:5173', kind: 'script' });
  });

  it('maps a blocked WebSocket to the https origin the setting allows', () => {
    expect(blockedResource(blocked('wss://api.example.com/socket', 'connect-src'))).toEqual({ host: 'https://api.example.com', kind: 'connect' });
    expect(blockedResource(blocked('ws://localhost:5173/socket', 'connect-src'))).toEqual({ host: 'http://localhost:5173', kind: 'connect' });
  });

  it('ignores messages, URLs and policies the setting cannot allow', () => {
    expect(blockedResource(undefined)).toBeUndefined();
    expect(blockedResource({ uri: 'https://cdn.example.com/x.js', directive: 'script-src' })).toBeUndefined(); // no marker
    expect(blockedResource(blocked('inline', 'script-src'))).toBeUndefined();
    expect(blockedResource(blocked('eval', 'script-src'))).toBeUndefined();
    expect(blockedResource(blocked('http://cdn.example.com/x.js', 'script-src'))).toBeUndefined(); // http only on this computer
    expect(blockedResource(blocked('https://cdn.example.com/x.js', 'frame-src'))).toBeUndefined(); // frame-src already allows https
    expect(blockedResource(blocked('https://cdn.example.com/x.js', 'img-src'))).toBeUndefined(); // img-src already allows https
    expect(blockedResource({ __devvyCspBlocked: true, uri: 42, directive: 'script-src' })).toBeUndefined();
  });
});
