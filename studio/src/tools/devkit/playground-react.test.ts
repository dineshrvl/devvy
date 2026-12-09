import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { beforeAll } from 'vitest';
import {
  REACT_AMBIENT, REACT_IMPORT_MAP, REACT_SAMPLE, buildDocument, decodeShare, encodeShare, exportDocument, isReactLang, normalizeCode, reactRuntime, readExported, scriptFile, type PlayCode,
} from './_playground';
import tool from './playground';

// The TypeScript compiler that Monaco bundles: the very one the playground compiles with in the app.
let ts: any;
beforeAll(async () => {
  // Loaded by Node itself, found through the package's exports. A path under ./node_modules breaks
  // when node_modules is a symlink (a second git worktree): Vite resolves it to the real path, which
  // is outside the project, and the jsdom environment refuses to load it.
  ts = createRequire(import.meta.url)('monaco-editor/languages/features/typescript/lib/typescriptServices.js').typescript;
}, 60000);
/** The same transform the editor's worker applies: a .tsx file, classic "react" JSX. */
const compile = (src: string) => ts.transpileModule(src, { fileName: 'run.tsx', compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 }, reportDiagnostics: true });

describe('JSX and TSX in the playground', () => {
  it('keeps the language through normalising, sharing and exporting', () => {
    expect(isReactLang('jsx') && isReactLang('tsx')).toBe(true);
    expect(isReactLang('ts') || isReactLang('js') || isReactLang(undefined)).toBe(false);
    expect(normalizeCode({ html: '', js: 'x', lang: 'tsx' })!.lang).toBe('tsx');
    expect(normalizeCode({ html: '', js: 'x', lang: 'coffee' })!.lang).toBe('js');
    const tsx: PlayCode = { ...REACT_SAMPLE, lang: 'tsx', module: true };
    const link = `https://app.example/#play=${encodeShare(tsx)}`;
    expect(link).toMatch(/#play=v1\.[A-Za-z0-9_-]+$/);
    expect(decodeShare(link)).toMatchObject({ lang: 'tsx', module: true, html: '<div id="root"></div>', js: REACT_SAMPLE.js });
    expect(readExported(exportDocument(tsx, { compiledJs: 'var a;', runtime: ['/*react*/'] }))!.lang).toBe('tsx');
    expect(scriptFile('jsx', 3)).toBe('file:///devvy-playground/run-3.tsx');
    expect(scriptFile('ts', 4)).toBe('file:///devvy-playground/run-4.ts');
  });
  it('inlines the runtime before the script and adds an import map for react and react-dom', () => {
    const doc = buildDocument({ ...REACT_SAMPLE, module: true }, { compiledJs: 'console.log(1)', runtime: ['window.React={v:1};</script><b>', 'window.ReactDOM={};'] });
    const order = ['window.React={v:1};<\\/script><b>', 'window.ReactDOM={};', '<script type="importmap">', '<script type="module">\nconsole.log(1)'].map((x) => doc.indexOf(x));
    expect(order.every((n) => n > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(doc).not.toMatch(/https?:\/\/(unpkg|cdn|esm\.sh)/);
    expect(buildDocument(REACT_SAMPLE, { compiledJs: 'x' })).not.toContain('importmap');
    const map = JSON.parse(/<script type="importmap">(.*)<\/script>/.exec(REACT_IMPORT_MAP)![1]).imports as Record<string, string>;
    expect(Object.keys(map)).toEqual(['react', 'react-dom', 'react-dom/client']);
    const react = decodeURIComponent(map.react.replace('data:text/javascript,', ''));
    expect(react).toMatch(/^const m=window\.React;export default m;export const \{.*useEffect.*useState.*\}=m;$/);
    expect(decodeURIComponent(map['react-dom/client'])).toContain('export const {createRoot,hydrateRoot}=m;');
  });
  it('bundles React and ReactDOM from the installed packages', async () => {
    const [react, dom] = await reactRuntime('production');
    expect(react).toMatch(/react\.production\.min\.js/);
    expect(dom).toMatch(/react-dom\.production\.min\.js/);
    expect(react.length).toBeGreaterThan(5000);
    expect(dom.length).toBeGreaterThan(100_000);
    const dev = await reactRuntime('development');
    expect(dev[0]).toMatch(/react\.development\.js/);
    expect(dev[1].length).toBeGreaterThan(dom.length);
  });
  it('the React sample compiles with the react JSX mode and renders with the bundled runtime', async () => {
    const out = compile(REACT_SAMPLE.js);
    expect(out.diagnostics).toEqual([]);
    expect(out.outputText).toContain('React.createElement("button", { onClick: () => setCount(count + 1) }');
    expect(out.outputText).not.toContain('<main');
    const [react, dom] = await reactRuntime('development');
    document.body.innerHTML = REACT_SAMPLE.html;
    // UMD builds attach to the global object, exactly as the inline <script> tags do in the preview.
    new Function(react).call(globalThis);
    new Function(dom).call(globalThis);
    expect((globalThis as any).React.version).toMatch(/^18\./);
    const { act } = (globalThis as any).React;
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    act(() => { new Function(out.outputText)(); });
    const button = document.querySelector('#root button') as HTMLButtonElement;
    expect(document.querySelector('#root h1')!.textContent).toBe('Hello, React');
    expect(button.textContent).toBe('Clicked 0 times');
    act(() => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(button.textContent).toBe('Clicked 1 times');
  });
  it('TSX with types and module imports compiles to code the import map can serve', () => {
    const src = `import { useState } from 'react';\nimport { createRoot } from 'react-dom/client';\ninterface Props { label: string }\nconst Tag = ({ label }: Props) => <span title={label}>{label}</span>;\nfunction App() { const [n] = useState<number>(1); return <><Tag label={String(n)} /></>; }\ncreateRoot(document.getElementById('root')!).render(<App />);`;
    const out = compile(src);
    expect(out.diagnostics).toEqual([]);
    expect(out.outputText).toContain("import { useState } from 'react';");
    expect(out.outputText).toContain('React.createElement(React.Fragment, null,');
    expect(out.outputText).not.toContain('interface');
    expect(REACT_AMBIENT).toContain('declare module "react-dom/client"');
  });
  it('is offered as a search entry and documented', () => {
    expect(tool.aliases!.map((a) => a.id)).toContain('react-playground');
    expect(tool.help!.notes!.join(' ')).toMatch(/React 18 and ReactDOM are placed in the preview as the globals/);
  });
});
