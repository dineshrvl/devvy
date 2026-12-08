import { describe, expect, it, vi } from 'vitest';
vi.mock('vscode', () => ({}));
import { isFromApp, plainFiles, plainText } from '../../src/protocol';
import { needsBrowser } from '../../src/core';

describe('messages from the app', () => {
  it('accepts known messages and rejects others', () => {
    expect(isFromApp({ type: 'ready' })).toBe(true);
    expect(isFromApp({ type: 'request', id: '1', method: 'write', params: {} })).toBe(true);
    expect(isFromApp({ type: 'request', id: '2', method: 'secrets', params: { op: 'list' } })).toBe(true);
    expect(isFromApp({ type: 'request', method: 'write' })).toBe(false);
    expect(isFromApp({ type: 'runResult', id: 'r' })).toBe(true);
    expect(isFromApp({ type: 'shared', name: 'devvy-studio-v2', value: '{}' })).toBe(true);
    expect(isFromApp({ type: 'shared', name: 'devvy-studio-v2' })).toBe(false);
    expect(isFromApp({ type: 'evil' })).toBe(false);
    expect(isFromApp(null)).toBe(false);
  });
});

describe('results', () => {
  const multi = { kind: 'multi' as const, parts: [
    { title: 'img', output: { kind: 'binary' as const, base64: 'AA==', filename: 'a.png', mime: 'image/png' } },
    { title: 'html', output: { kind: 'text' as const, value: '<p>', language: 'html' } },
  ] };
  it('finds the first text part', () => { expect(plainText(multi)).toEqual({ value: '<p>', language: 'html' }); });
  it('collects binary files', () => { expect(plainFiles(multi).map((f) => f.filename)).toEqual(['a.png']); });
});

describe('browser fallback', () => {
  it('detects missing DOM APIs, not input errors', () => {
    expect(needsBrowser('DOMParser is not defined')).toBe(true);
    expect(needsBrowser('(intermediate value).default.sanitize is not a function')).toBe(true);
    expect(needsBrowser('Markdown to HTML: This step needs the Devvy app: it runs when the workflow runs in the app, not in scheduled or command-line runs.')).toBe(true);
    expect(needsBrowser('Unexpected token } in JSON at position 4')).toBe(false);
  });
});
