import { describe, expect, it } from 'vitest';
import { transformSource, pageInstallScript } from '../../src/webviewWorkers';

const URL_ = 'https://res.example/app/assets/w.js';

describe('worker source transform', () => {
  it('replaces import.meta.url with the real URL', () => {
    expect(transformSource('new URL(`a.wasm`,import.meta.url)', URL_)).toBe(`new URL(\`a.wasm\`,${JSON.stringify(URL_)})`);
  });
  it('routes relative dynamic imports through the page', () => {
    const out = transformSource('let m=await import(`./chunk-1.js`);x(import("../b.js"))', URL_);
    expect(out).toContain(`__devvyImport(new URL("./chunk-1.js", ${JSON.stringify(URL_)}).href)`);
    expect(out).toContain(`__devvyImport(new URL("../b.js", ${JSON.stringify(URL_)}).href)`);
  });
  it('leaves bare, template and method imports alone', () => {
    const src = 'import("module");import(x);a.import("./y.js");import(`./${n}.js`)';
    expect(transformSource(src, URL_)).toBe(src);
  });
});

describe('page install script', () => {
  it('is valid JavaScript after bundling to source text', () => {
    expect(() => new Function(pageInstallScript())).not.toThrow();
  });
});
