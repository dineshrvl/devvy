import { afterEach, describe, expect, it } from 'vitest';
import { frameDocument, renameHandlers, withNonce } from './frameHtml';

describe('frame documents under a webview policy', () => {
  afterEach(() => { delete (window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__; document.head.innerHTML = ''; });

  it('gives every script the nonce and turns inline handlers into data attributes', () => {
    const out = withNonce('<!doctype html><html><head><script>var a=1</script></head><body><button onclick="go()">Go</button><script type="module" src="x.js"></script></body></html>', 'abc');
    const doc = new DOMParser().parseFromString(out, 'text/html');
    const scripts = Array.from(doc.querySelectorAll('script'));
    expect(scripts.length).toBe(3); // the handler shim first, then the document's two
    expect(scripts.every((s) => s.getAttribute('nonce') === 'abc')).toBe(true);
    const b = doc.querySelector('button')!;
    expect(b.hasAttribute('onclick')).toBe(false);
    expect(b.getAttribute('data-devvy-onclick')).toBe('go()');
    expect(out.startsWith('<!DOCTYPE html>')).toBe(true);
  });

  it('renames handlers only where they are attributes', () => {
    expect(renameHandlers('<a title="say onclick=1" onClick=\'go()\' href=x>t</a> onload=1 <p\n onmouseover="a>b">'))
      .toBe('<a title="say onclick=1" data-devvy-onclick=\'go()\' href=x>t</a> onload=1 <p\n data-devvy-onmouseover="a>b">');
  });

  it('leaves the document alone outside an editor webview', () => {
    const s = document.createElement('script'); s.setAttribute('nonce', 'abc'); document.head.appendChild(s);
    expect(frameDocument('<p onclick="x()">hi</p>')).toBe('<p onclick="x()">hi</p>');
    (window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__ = { kind: 'vscode', view: 'tool' };
    expect(frameDocument('<p onclick="x()">hi</p>')).toContain('data-devvy-onclick');
  });
});
